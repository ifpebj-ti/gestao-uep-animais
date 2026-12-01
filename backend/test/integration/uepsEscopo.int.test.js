import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, api, criarCenario, excluirUep } from "./apoio.js";

describe("Integração: escopo de leitura e validação de UEPs", { skip: MOTIVO_SKIP }, () => {
  let c;
  before(async () => {
    await iniciarApi();
    c = await criarCenario("Escopo");
  });
  after(async () => {
    if (c) await c.limpar();
    await encerrarApi();
  });

  it("CONS-14: cada perfil lista e abre só as próprias UEPs", async () => {
    const doProf = await api("/ueps", { token: c.tokenProf });
    assert.deepEqual(doProf.dados.map((u) => u.id), [c.uep.id]);
    const doAluno = await api("/ueps", { token: c.tokenAluno });
    assert.deepEqual(doAluno.dados.map((u) => u.id), [c.uep.id]);
    assert.equal((await api(`/ueps/${c.outra.id}`, { token: c.tokenProf })).status, 404);
    assert.equal((await api(`/ueps/${c.outra.id}`, { token: c.tokenAluno })).status, 404);
    assert.equal((await api(`/ueps/${c.uep.id}`, { token: c.tokenAluno })).status, 200);
    const daDiretoria = await api("/ueps", { token: c.tokenAdmin });
    assert.ok(daDiretoria.dados.some((u) => u.id === c.outra.id));
  });

  it("CONS-19: nome objeto, longo demais ou descrição gigante viram 400", async () => {
    const criar = (body) => api("/ueps", { metodo: "POST", token: c.tokenAdmin, body });
    assert.equal((await criar({ nome: { $ne: 1 }, tipo: "OUTRO" })).status, 400);
    assert.equal((await criar({ nome: "x".repeat(151), tipo: "OUTRO" })).status, 400);
    assert.equal((await criar({ nome: "Valida", tipo: "OUTRO", descricao: "d".repeat(1001) })).status, 400);
    assert.equal((await criar({ nome: "Valida", tipo: ["OUTRO"] })).status, 400);
    assert.equal((await criar({ nome: "   ", tipo: "OUTRO" })).status, 400);
    assert.equal((await api("/ueps", { metodo: "POST", token: c.tokenAdmin, cru: "[1,2]" })).status, 400);
    assert.equal((await api(`/ueps/${c.uep.id}`, { metodo: "PATCH", token: c.tokenAdmin, body: { ativo: "talvez" } })).status, 400);
  });

  it("CONS-30: responsável precisa ser Professor ativo", async () => {
    const criar = (responsavelId) =>
      api("/ueps", { metodo: "POST", token: c.tokenAdmin, body: { nome: `Resp ${c.sfx} ${responsavelId}`, tipo: "OUTRO", responsavelId } });
    assert.equal((await criar(c.aluno.id)).status, 400);
    assert.equal((await criar(99999999)).status, 400);
    const ok = await criar(c.prof.id);
    assert.equal(ok.status, 201);
    assert.equal(ok.dados.responsavel_id, c.prof.id);
    // o responsável recebe o acesso à UEP nova junto
    const me = await api("/users/me", { token: c.tokenProf });
    assert.ok(me.dados.ueps.some((u) => u.id === ok.dados.id));
    assert.equal((await api(`/ueps/${ok.dados.id}`, { metodo: "PATCH", token: c.tokenAdmin, body: { responsavelId: c.aluno.id } })).status, 400);
    // numa UEP existente, Professor sem acesso a ela não vira responsável
    const r = await api(`/ueps/${c.outra.id}`, { metodo: "PATCH", token: c.tokenAdmin, body: { responsavelId: c.prof.id } });
    assert.equal(r.status, 400);
    assert.match(r.dados.error, /acesso a esta UEP/);
    assert.equal((await api(`/ueps/${c.uep.id}`, { metodo: "PATCH", token: c.tokenAdmin, body: { responsavelId: c.prof.id } })).status, 200);
    assert.equal((await excluirUep(c.tokenAdmin, ok.dados)).status, 204);
  });
});
