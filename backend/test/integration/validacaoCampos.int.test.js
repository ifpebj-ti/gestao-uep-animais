import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, api, criarCenario, sufixo } from "./apoio.js";

describe("Integração: senha forte e campos de texto", { skip: MOTIVO_SKIP }, () => {
  let c;
  before(async () => {
    await iniciarApi();
    c = await criarCenario("Campos");
  });
  after(async () => {
    if (c) await c.limpar();
    await encerrarApi();
  });

  const criar = (body) => api("/users", { metodo: "POST", token: c.tokenProf, body: { role: "ALUNO", ...body } });

  it("CONS-12/29: senha fraca, sem número ou acima de 72 bytes é recusada", async () => {
    const email = `int.forte.${sufixo()}@teste.com`;
    assert.equal((await criar({ nome: "A", email, senha: "123456" })).status, 400);
    assert.equal((await criar({ nome: "A", email, senha: "semnumeros" })).status, 400);
    assert.equal((await criar({ nome: "A", email, senha: "12345678" })).status, 400);
    assert.equal((await criar({ nome: "A", email, senha: "a1".repeat(40) })).status, 400);
    const ok = await criar({ nome: "A", email, senha: "cavalo2026" });
    assert.equal(ok.status, 201);
    await api(`/users/${ok.dados.id}`, { metodo: "DELETE", token: c.tokenProf });
  });

  it("CONS-21/32: e-mail inválido, nome gigante ou objeto viram 400, não 500", async () => {
    assert.equal((await criar({ nome: "A", email: "nao-e-email", senha: "cavalo2026" })).status, 400);
    assert.equal((await criar({ nome: "A", email: `${"x".repeat(150)}@ifpe.edu.br`, senha: "cavalo2026" })).status, 400);
    assert.equal((await criar({ nome: "n".repeat(151), email: `int.n.${sufixo()}@teste.com`, senha: "cavalo2026" })).status, 400);
    assert.equal((await criar({ nome: { a: 1 }, email: `int.o.${sufixo()}@teste.com`, senha: "cavalo2026" })).status, 400);
  });

  it("texto maior que a coluna do banco responde 400 (rede de segurança)", async () => {
    const { mapPgError } = await import("../../src/middlewares/errorHandler.js");
    const erro = mapPgError({ code: "22001" });
    assert.equal(erro.statusCode, 400);
    // caso real: raça do animal tem 100 caracteres no banco
    const r = await api(`/ueps/${c.uep.id}/animais`, {
      metodo: "POST", token: c.tokenProf, body: { categoria: "VACA", sexo: "FEMEA", raca: "r".repeat(101) },
    });
    assert.equal(r.status, 400);
  });
});
