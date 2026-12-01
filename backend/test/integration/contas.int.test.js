import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, api, login, criarCenario, sufixo } from "./apoio.js";

describe("Integração: contas sem vínculo e autoexclusão", { skip: MOTIVO_SKIP }, () => {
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
    assert.equal((await api(`/users/${id}`, { metodo: "DELETE", token: c.tokenAdmin })).status, 204);
    assert.equal((await api(`/users/${c.aluno.id}`, { metodo: "DELETE", token: c.tokenAdmin })).status, 404);
    assert.equal((await api("/users?semVinculo=talvez", { token: c.tokenAdmin })).status, 400);
  });

  it("Diretoria vê a lista da Diretoria; Professor não", async () => {
    const r = await api("/users?role=ADMIN", { token: c.tokenAdmin });
    assert.equal(r.status, 200);
    assert.ok(r.dados.length >= 1 && r.dados.every((u) => u.role === "ADMIN"));
    assert.equal((await api("/users?role=ADMIN", { token: c.tokenProf })).status, 403);
  });

  it("qualquer pessoa apaga a própria conta confirmando a senha", async () => {
    const email = `int.auto.${sufixo()}@teste.com`;
    const criado = await api("/users", { metodo: "POST", token: c.tokenProf, body: { nome: "Auto", email, senha: "senha123", role: "TECNICO" } });
    const t = await login(email, "senha123");
    assert.equal((await api("/users/me", { metodo: "DELETE", token: t, body: {} })).status, 400);
    assert.equal((await api("/users/me", { metodo: "DELETE", token: t, body: { senhaAtual: "errada" } })).status, 403);
    assert.equal((await api("/users/me", { metodo: "DELETE", token: t, body: { senhaAtual: "senha123" } })).status, 204);
    assert.equal((await api("/users/me", { token: t })).status, 401);
    assert.equal((await query("SELECT 1 FROM users WHERE id = $1", [criado.dados.id])).rowCount, 0);
  });

  it("a última Diretoria ativa não se apaga", async () => {
    const bcrypt = (await import("bcryptjs")).default;
    const email = `int.unica.${sufixo()}@ifpe.edu.br`;
    await query(
      "INSERT INTO users (nome, email, password_hash, role) VALUES ('Admin Temp', $1, $2, 'ADMIN')",
      [email, await bcrypt.hash("admin-temp-123", 4)]
    );
    const t = await login(email, "admin-temp-123");
    // com a Diretoria semente ativa, são duas: pode apagar
    assert.equal((await api("/users/me", { metodo: "DELETE", token: t, body: { senhaAtual: "admin-temp-123" } })).status, 204);

    // simula ser a única (a Diretoria semente continua ativa no banco de teste)
    const { usersRepository } = await import("../../src/modules/users/users.repository.js");
    const original = usersRepository.contarDiretoriaAtiva;
    usersRepository.contarDiretoriaAtiva = async () => 1;
    try {
      await query(
        "INSERT INTO users (nome, email, password_hash, role) VALUES ('Admin Temp', $1, $2, 'ADMIN')",
        [email, await bcrypt.hash("admin-temp-123", 4)]
      );
      const t2 = await login(email, "admin-temp-123");
      const r = await api("/users/me", { metodo: "DELETE", token: t2, body: { senhaAtual: "admin-temp-123" } });
      assert.equal(r.status, 409);
      assert.match(r.dados.error, /única conta ativa da Diretoria/);
    } finally {
      usersRepository.contarDiretoriaAtiva = original;
      await query("DELETE FROM users WHERE email = $1", [email]);
    }
  });
});
