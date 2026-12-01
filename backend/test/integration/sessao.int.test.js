import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, api, login, criarCenario } from "./apoio.js";

describe("Integração: revogação de sessão", { skip: MOTIVO_SKIP }, () => {
  let c;
  before(async () => {
    await iniciarApi();
    c = await criarCenario("Sessao");
  });
  after(async () => {
    if (c) await c.limpar();
    await encerrarApi();
  });

  it("logout no servidor invalida o token usado e os outros abertos", async () => {
    const t1 = await login(c.aluno.email, "senha123");
    const t2 = await login(c.aluno.email, "senha123");
    assert.equal((await api("/users/me", { token: t1 })).status, 200);
    assert.equal((await api("/auth/logout", { metodo: "POST", token: t1 })).status, 204);
    const depois = await api("/users/me", { token: t1 });
    assert.equal(depois.status, 401);
    assert.match(depois.dados.error, /Sessão encerrada/);
    assert.equal((await api("/users/me", { token: t2 })).status, 401);
    // login novo funciona
    assert.equal((await api("/users/me", { token: await login(c.aluno.email, "senha123") })).status, 200);
    assert.equal((await api("/auth/logout", { metodo: "POST" })).status, 401);
  });

  it("trocar a senha derruba o token antigo da conta", async () => {
    const antigo = await login(c.aluno.email, "senha123");
    const r = await api(`/users/${c.aluno.id}/senha`, { metodo: "PATCH", token: c.tokenProf, body: { novaSenha: "outra123" } });
    assert.equal(r.status, 204);
    assert.equal((await api("/users/me", { token: antigo })).status, 401);
    assert.ok(await login(c.aluno.email, "outra123"));
    // volta a senha do cenário
    await api(`/users/${c.aluno.id}/senha`, { metodo: "PATCH", token: c.tokenProf, body: { novaSenha: "senha123" } });
  });

  it("comando de redefinição no servidor também derruba as sessões", async () => {
    const antigo = await login(c.aluno.email, "senha123");
    const { redefinirSenha } = await import("../../src/db/redefinirSenha.js");
    await redefinirSenha(c.aluno.email, "senha123");
    assert.equal((await api("/users/me", { token: antigo })).status, 401);
  });
});
