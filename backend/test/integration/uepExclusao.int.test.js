import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, api, criarCenario, excluirUep } from "./apoio.js";

/* CONS-04: excluir UEP exige confirmação no backend, é lógica e reversível. */
describe("Integração: exclusão lógica de UEP", { skip: MOTIVO_SKIP }, () => {
  let c;
  let animal;
  before(async () => {
    await iniciarApi();
    c = await criarCenario("Exclusao");
    animal = (await api(`/ueps/${c.uep.id}/animais`, {
      metodo: "POST", token: c.tokenProf, body: { categoria: "VACA", sexo: "FEMEA", brinco: `EXC-${c.sfx}` },
    })).dados;
  });
  after(async () => {
    if (c) await c.limpar();
    await encerrarApi();
  });

  it("impacto mostra o que será afetado (só Diretoria)", async () => {
    const r = await api(`/ueps/${c.uep.id}/impacto`, { token: c.tokenAdmin });
    assert.equal(r.status, 200);
    assert.equal(r.dados.uep.nome, c.uep.nome);
    assert.equal(r.dados.animais, 1);
    assert.equal(r.dados.professores, 1);
    assert.equal(r.dados.equipe, 1);
    assert.equal((await api(`/ueps/${c.uep.id}/impacto`, { token: c.tokenProf })).status, 403);
  });

  it("sem confirmação ou com nome errado: 400 e nada muda", async () => {
    const del = (body) => api(`/ueps/${c.uep.id}`, { metodo: "DELETE", token: c.tokenAdmin, body });
    assert.equal((await del(undefined)).status, 400);
    assert.equal((await del({ confirmar: "outro nome", motivo: "motivo valido" })).status, 400);
    assert.equal((await del({ confirmar: c.uep.nome })).status, 400, "sem motivo");
    assert.equal((await del({ confirmar: c.uep.nome, motivo: "x" })).status, 400, "motivo curto");
    assert.equal((await api(`/ueps/${c.uep.id}/animais`, { token: c.tokenProf })).status, 200);
    assert.equal((await api(`/ueps/${c.uep.id}`, { metodo: "DELETE", token: c.tokenProf, body: { confirmar: c.uep.nome, motivo: "tentativa" } })).status, 403);
  });

  it("excluída: some das listas e das consultas, para todo mundo; dados preservados", async () => {
    assert.equal((await excluirUep(c.tokenAdmin, c.uep)).status, 204);
    assert.equal((await excluirUep(c.tokenAdmin, c.uep)).status, 404, "não exclui duas vezes");

    const lista = await api("/ueps", { token: c.tokenAdmin });
    assert.ok(!lista.dados.some((u) => u.id === c.uep.id));
    assert.equal((await api(`/ueps/${c.uep.id}`, { token: c.tokenAdmin })).status, 404);
    assert.equal((await api(`/ueps/${c.uep.id}/animais`, { token: c.tokenAdmin })).status, 404);
    assert.equal((await api(`/ueps/${c.uep.id}/animais`, { token: c.tokenProf })).status, 403);
    assert.equal((await api(`/ueps/${c.uep.id}/animais`, { token: c.tokenAluno })).status, 403);
    assert.equal((await api(`/animais/${animal.id}`, { token: c.tokenAdmin })).status, 404);
    const me = await api("/users/me", { token: c.tokenProf });
    assert.ok(!me.dados.ueps.some((u) => u.id === c.uep.id));

    const excluidas = await api("/ueps/excluidas", { token: c.tokenAdmin });
    const marcada = excluidas.dados.find((u) => u.id === c.uep.id);
    assert.equal(marcada.motivo_exclusao, "limpeza do teste de integração");
    assert.ok(marcada.excluida_em);
    assert.equal((await api("/ueps/excluidas", { token: c.tokenProf })).status, 403);

    const { query } = await import("../../src/config/db.js");
    assert.equal((await query("SELECT 1 FROM animais WHERE id = $1", [animal.id])).rowCount, 1);
  });

  it("nome da UEP excluída pode ser reusado; restaurar com nome ocupado é 409", async () => {
    const nova = await api("/ueps", { metodo: "POST", token: c.tokenAdmin, body: { nome: c.uep.nome, tipo: "OUTRO" } });
    assert.equal(nova.status, 201);
    assert.equal((await api(`/ueps/${c.uep.id}/restaurar`, { metodo: "POST", token: c.tokenAdmin })).status, 409);
    assert.equal((await excluirUep(c.tokenAdmin, nova.dados)).status, 204);
  });

  it("restaurar devolve tudo como estava", async () => {
    const r = await api(`/ueps/${c.uep.id}/restaurar`, { metodo: "POST", token: c.tokenAdmin });
    assert.equal(r.status, 200);
    assert.equal(r.dados.excluida_em, null);
    assert.equal(r.dados.ativo, true);
    assert.equal((await api(`/ueps/${c.uep.id}/animais/${animal.id}`, { token: c.tokenProf })).status, 200);
    assert.equal((await api(`/ueps/${c.uep.id}/restaurar`, { metodo: "POST", token: c.tokenAdmin })).status, 404);
  });
});
