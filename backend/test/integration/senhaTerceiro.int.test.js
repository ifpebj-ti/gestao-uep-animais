import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, api, login, criarCenario } from "./apoio.js";

const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || "admin123";

/* CONS-02: trocar a senha de outra pessoa exige reautenticação da Diretoria
   e derruba a sessão da vítima. */
describe("Integração: senha de terceiro", { skip: MOTIVO_SKIP }, () => {
  let c;
  before(async () => {
    await iniciarApi();
    c = await criarCenario("Terceiro");
  });
  after(async () => {
    if (c) await c.limpar();
    await encerrarApi();
  });

  const trocar = (token, id, body) => api(`/users/${id}/senha`, { metodo: "PATCH", token, body });

  it("Diretoria sem a própria senha: 400; senha errada: 403", async () => {
    assert.equal((await trocar(c.tokenAdmin, c.prof.id, { novaSenha: "nova12345" })).status, 400);
    assert.equal((await trocar(c.tokenAdmin, c.prof.id, { novaSenha: "nova12345", senhaAtual: "errada" })).status, 403);
    assert.ok(await login(c.prof.email, "senha123"), "a senha do professor não mudou");
  });

  it("Diretoria confirmando: troca e a sessão antiga do professor cai", async () => {
    const sessaoDoProfessor = await login(c.prof.email, "senha123");
    const r = await trocar(c.tokenAdmin, c.prof.id, { novaSenha: "nova12345", senhaAtual: ADMIN_PASSWORD });
    assert.equal(r.status, 204);
    assert.equal((await api("/users/me", { token: sessaoDoProfessor })).status, 401);
    assert.ok(await login(c.prof.email, "nova12345"));
    // volta ao cenário
    await trocar(c.tokenAdmin, c.prof.id, { novaSenha: "senha123", senhaAtual: ADMIN_PASSWORD });
    c.tokenProf = await login(c.prof.email, "senha123");
  });

  it("Professor na equipe: sem confirmação continua funcionando; com confirmação errada, 403", async () => {
    assert.equal((await trocar(c.tokenProf, c.aluno.id, { novaSenha: "nova12345" })).status, 204);
    assert.equal((await trocar(c.tokenProf, c.aluno.id, { novaSenha: "senha123", senhaAtual: "errada" })).status, 403);
    assert.equal((await trocar(c.tokenProf, c.aluno.id, { novaSenha: "senha123", senhaAtual: "senha123" })).status, 204);
  });
});
