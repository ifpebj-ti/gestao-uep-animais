import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, api, criarCenario } from "./apoio.js";

describe("Integração: exclusão de insumo", { skip: MOTIVO_SKIP }, () => {
  let c;
  before(async () => {
    await iniciarApi();
    c = await criarCenario("Insumo");
  });
  after(async () => {
    if (c) await c.limpar();
    await encerrarApi();
  });

  it("apaga o insumo e o histórico, registra na auditoria e respeita perfil e UEP", async () => {
    const base = `/ueps/${c.uep.id}/insumos`;
    const insumo = (await api(base, { metodo: "POST", token: c.tokenProf, body: { nome: "Ração exclusão", unidade: "kg", saldoInicial: 10 } })).dados;
    await api(`/ueps/${c.uep.id}/estoque/movimentacoes`, {
      metodo: "POST", token: c.tokenProf, body: { insumoId: insumo.id, tipo: "SAIDA", quantidade: 2 },
    });

    assert.equal((await api(`${base}/${insumo.id}`, { metodo: "DELETE", token: c.tokenAluno })).status, 403);
    assert.equal((await api(`/ueps/${c.outra.id}/insumos/${insumo.id}`, { metodo: "DELETE", token: c.tokenAdmin })).status, 404);
    assert.equal((await api(`${base}/abc`, { metodo: "DELETE", token: c.tokenProf })).status, 400);

    assert.equal((await api(`${base}/${insumo.id}`, { metodo: "DELETE", token: c.tokenProf })).status, 204);
    assert.equal((await api(`${base}/${insumo.id}`, { token: c.tokenProf })).status, 404);
    assert.equal((await api(`${base}/${insumo.id}`, { metodo: "DELETE", token: c.tokenProf })).status, 404);
    const movs = (await api(`/ueps/${c.uep.id}/estoque/movimentacoes?insumoId=${insumo.id}`, { token: c.tokenProf })).dados;
    assert.equal(movs.length, 0);

    const trilha = await api(`/auditoria?acao=estoque.insumo_excluido&alvoId=${insumo.id}`, { token: c.tokenAdmin });
    assert.equal(trilha.dados.total, 1);
    assert.equal(trilha.dados.itens[0].detalhes.nome, "Ração exclusão");
    assert.equal(trilha.dados.itens[0].detalhes.movimentacoes, 2);
  });
});
