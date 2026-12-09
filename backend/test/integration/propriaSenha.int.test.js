import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, api, login, criarCenario } from "./apoio.js";

describe("Integração: troca da própria senha", { skip: MOTIVO_SKIP }, () => {
  let c;
  let limites;
  before(async () => {
    await iniciarApi();
    ({ limites } = await import("../../src/utils/limiteTentativas.js"));
    c = await criarCenario("Propria");
  });
  after(async () => {
    limites.reiniciar();
    if (c) await c.limpar();
    await encerrarApi();
  });

  const trocar = (token, body) => api("/users/me/senha", { metodo: "PATCH", token, body });

  it("exige a senha atual e uma nova válida e diferente", async () => {
    const t = await login(c.aluno.email, "senha123");
    assert.equal((await trocar(t, { novaSenha: "nova12345" })).status, 400);
    assert.equal((await trocar(t, { senhaAtual: "errada", novaSenha: "nova12345" })).status, 403);
    assert.equal((await trocar(t, { senhaAtual: "senha123", novaSenha: "123" })).status, 400);
    assert.equal((await trocar(t, { senhaAtual: "senha123", novaSenha: "senha123" })).status, 400);
    assert.equal((await trocar(undefined, { senhaAtual: "senha123", novaSenha: "nova12345" })).status, 401);
  });

  it("troca, grava um cookie de sessão novo e derruba as outras sessões", async () => {
    const outraSessao = await login(c.aluno.email, "senha123");
    const t = await login(c.aluno.email, "senha123");
    const r = await trocar(t, { senhaAtual: "senha123", novaSenha: "nova12345" });
    assert.equal(r.status, 204);
    assert.ok(r.sessao);
    assert.equal((await api("/users/me", { cookie: r.sessao })).status, 200);
    assert.equal((await api("/users/me", { token: t })).status, 401);
    assert.equal((await api("/users/me", { token: outraSessao })).status, 401);
    // o cookie novo só leva a identificação da sessão, nada da senha (CodeQL #7)
    const payload = JSON.parse(Buffer.from(r.sessao.split(".")[1], "base64url").toString());
    assert.deepEqual(Object.keys(payload).sort(), ["email", "exp", "iat", "ini", "role", "sub", "ver"]);
    assert.ok(!r.sessao.includes("nova12345") && !JSON.stringify(payload).includes("$2"));
    assert.ok(await login(c.aluno.email, "nova12345"));
    // devolve a senha do cenário
    const t2 = await login(c.aluno.email, "nova12345");
    assert.equal((await trocar(t2, { senhaAtual: "nova12345", novaSenha: "senha123" })).status, 204);
  });

  it("a Diretoria também troca a própria senha", async () => {
    // conta ADMIN própria do teste: mexer na Diretoria semente quebraria os
    // outros testes de integração, que rodam em paralelo com ela
    const { query } = await import("../../src/config/db.js");
    const bcrypt = (await import("bcryptjs")).default;
    const email = `int.admin.${Date.now()}@ifpe.edu.br`;
    await query(
      "INSERT INTO users (nome, email, password_hash, role) VALUES ('Admin Temp', $1, $2, 'ADMIN')",
      [email, await bcrypt.hash("admin-temp-123", 4)]
    );
    try {
      const t = await login(email, "admin-temp-123");
      const r = await trocar(t, { senhaAtual: "admin-temp-123", novaSenha: "admin-nova-456" });
      assert.equal(r.status, 204);
      assert.ok(await login(email, "admin-nova-456"));
    } finally {
      await query("DELETE FROM users WHERE email = $1", [email]);
    }
  });

  it("errar a senha atual várias vezes bloqueia como no login", async () => {
    limites.reiniciar();
    const t = await login(c.aluno.email, "senha123");
    for (let i = 0; i < 4; i++) assert.equal((await trocar(t, { senhaAtual: "x", novaSenha: "nova12345" })).status, 403);
    assert.equal((await trocar(t, { senhaAtual: "x", novaSenha: "nova12345" })).status, 429);
    assert.equal((await trocar(t, { senhaAtual: "senha123", novaSenha: "nova12345" })).status, 429);
    limites.reiniciar();
  });

  it("conta só do Google é orientada a usar a recuperação", async () => {
    const { query } = await import("../../src/config/db.js");
    const email = `int.gsenha.${Date.now()}@ifpe.edu.br`;
    const { rows } = await query(
      "INSERT INTO users (nome, email, password_hash, role, ativo) VALUES ('G', $1, NULL, 'PROFESSOR', true) RETURNING id",
      [email]
    );
    const { tokenDeSessao } = await import("../../src/utils/jwt.js");
    const t = tokenDeSessao({ id: rows[0].id, email, role: "PROFESSOR" });
    const r = await trocar(t, { senhaAtual: "x", novaSenha: "nova12345" });
    assert.equal(r.status, 400);
    assert.match(r.dados.error, /Google/);
    await query("DELETE FROM users WHERE id = $1", [rows[0].id]);
  });
});
