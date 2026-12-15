import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, api, login, criarCenario, desativarConta, sufixo } from "./apoio.js";

describe("Integração: contas sem vínculo e desativação da própria conta", { skip: MOTIVO_SKIP }, () => {
  let c;
  let query;
  before(async () => {
    await iniciarApi();
    ({ query } = await import("../../src/config/db.js"));
    c = await criarCenario("Contas");
  });
  after(async () => {
    if (c) await c.limpar();
    await encerrarApi();
  });

  it("Diretoria lista, desativa e remove conta de equipe sem professor", async () => {
    const email = `int.solto.${sufixo()}@teste.com`;
    const { rows } = await query(
      "INSERT INTO users (nome, email, password_hash, role) VALUES ('Solto', $1, 'x', 'ALUNO') RETURNING id",
      [email]
    );
    const id = rows[0].id;

    const lista = await api("/users?semVinculo=true", { token: c.tokenAdmin });
    assert.equal(lista.status, 200);
    assert.ok(lista.dados.some((u) => u.id === id));
    assert.ok(lista.dados.every((u) => u.professor_id === null && u.role !== "PROFESSOR"));
    assert.ok(!lista.dados.some((u) => u.id === c.aluno.id), "aluno com professor não aparece");

    assert.equal((await api(`/users/${id}`, { metodo: "PATCH", token: c.tokenAdmin, body: { ativo: false } })).status, 200);
    // contas não são apagadas (ADR 0021): a rota de exclusão não existe mais
    assert.equal((await api(`/users/${id}`, { metodo: "DELETE", token: c.tokenAdmin })).status, 404);
    assert.equal((await query("SELECT ativo FROM users WHERE id = $1", [id])).rows[0].ativo, false);
    assert.equal((await api("/users?semVinculo=talvez", { token: c.tokenAdmin })).status, 400);
  });

  it("Diretoria vê a lista da Diretoria; Professor não", async () => {
    const r = await api("/users?role=ADMIN", { token: c.tokenAdmin });
    assert.equal(r.status, 200);
    assert.ok(r.dados.length >= 1 && r.dados.every((u) => u.role === "ADMIN"));
    assert.equal((await api("/users?role=ADMIN", { token: c.tokenProf })).status, 403);
  });

  it("qualquer pessoa desativa a própria conta confirmando a senha; quem gerencia reativa", async () => {
    const email = `int.auto.${sufixo()}@teste.com`;
    const criado = await api("/users", { metodo: "POST", token: c.tokenProf, body: { nome: "Auto", email, senha: "senha123", role: "TECNICO" } });
    const t = await login(email, "senha123");
    const desativar = (body) => api("/users/me/desativar", { metodo: "PATCH", token: t, body });
    assert.equal((await api("/users/me", { metodo: "DELETE", token: t, body: { senhaAtual: "senha123" } })).status, 404);
    assert.equal((await desativar({})).status, 400);
    assert.equal((await desativar({ senhaAtual: "errada" })).status, 403);
    assert.equal((await desativar({ senhaAtual: "senha123" })).status, 204);
    assert.equal((await api("/users/me", { token: t })).status, 401);
    assert.equal((await api("/auth/login", { metodo: "POST", body: { email, senha: "senha123" } })).status, 401);
    // a conta continua no banco, só inativa
    assert.equal((await query("SELECT ativo FROM users WHERE id = $1", [criado.dados.id])).rows[0].ativo, false);

    assert.equal((await api(`/users/${criado.dados.id}`, { metodo: "PATCH", token: c.tokenProf, body: { ativo: true } })).status, 200);
    assert.ok(await login(email, "senha123"), "reativada, a conta volta a entrar");
    await desativarConta(c.tokenProf, criado.dados.id);
  });

  it("a última Diretoria ativa não se desativa", async () => {
    const bcrypt = (await import("bcryptjs")).default;
    const email = `int.unica.${sufixo()}@ifpe.edu.br`;
    await query(
      "INSERT INTO users (nome, email, password_hash, role) VALUES ('Admin Temp', $1, $2, 'ADMIN')",
      [email, await bcrypt.hash("admin-temp-123", 4)]
    );
    const t = await login(email, "admin-temp-123");
    // com a Diretoria semente ativa, são duas: pode desativar
    assert.equal((await api("/users/me/desativar", { metodo: "PATCH", token: t, body: { senhaAtual: "admin-temp-123" } })).status, 204);

    // simula ser a única (a Diretoria semente continua ativa no banco de teste)
    const { usersRepository } = await import("../../src/modules/users/users.repository.js");
    const original = usersRepository.contarDiretoriaAtiva;
    usersRepository.contarDiretoriaAtiva = async () => 1;
    try {
      await query("UPDATE users SET ativo = true WHERE email = $1", [email]);
      const t2 = await login(email, "admin-temp-123");
      const r = await api("/users/me/desativar", { metodo: "PATCH", token: t2, body: { senhaAtual: "admin-temp-123" } });
      assert.equal(r.status, 409);
      assert.match(r.dados.error, /única conta ativa da Diretoria/);
    } finally {
      usersRepository.contarDiretoriaAtiva = original;
      await query("DELETE FROM users WHERE email = $1", [email]);
    }
  });
});
