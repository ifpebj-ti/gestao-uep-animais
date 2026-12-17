import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, api, criarCenario } from "./apoio.js";

describe("Integração: apagar movimentação de estoque lançada por engano", { skip: MOTIVO_SKIP }, () => {
  let c;
  before(async () => {
    await iniciarApi();
    c = await criarCenario("ApagarMov");
  });
  after(async () => {
    if (c) await c.limpar();
    await encerrarApi();
  });

  const movimentar = (insumoId, tipo, quantidade) =>
    api(`/ueps/${c.uep.id}/estoque/movimentacoes`, { metodo: "POST", token: c.tokenProf, body: { insumoId, tipo, quantidade } });
  const saldo = async (id) => (await api(`/ueps/${c.uep.id}/insumos/${id}`, { token: c.tokenProf })).dados.saldo_atual;

  it("apagar uma saída devolve o saldo, apagar uma entrada tira, e a trilha guarda o lançamento", async () => {
    const insumo = (await api(`/ueps/${c.uep.id}/insumos`, {
      metodo: "POST", token: c.tokenProf, body: { nome: `Milho ${c.sfx}`, unidade: "kg", saldoInicial: 10 },
    })).dados;
    const saida = (await movimentar(insumo.id, "SAIDA", 3)).dados;
    const entrada = (await movimentar(insumo.id, "ENTRADA", 5)).dados;
    assert.equal(await saldo(insumo.id), 12);

    const base = `/ueps/${c.uep.id}/estoque/movimentacoes`;
    assert.equal((await api(`${base}/${saida.id}`, { metodo: "DELETE", token: c.tokenAluno })).status, 403);
    assert.equal((await api(`/ueps/${c.outra.id}/estoque/movimentacoes/${saida.id}`, { metodo: "DELETE", token: c.tokenAdmin })).status, 404);
    assert.equal((await api(`${base}/abc`, { metodo: "DELETE", token: c.tokenProf })).status, 400);

    const r = await api(`${base}/${saida.id}`, { metodo: "DELETE", token: c.tokenProf });
    assert.equal(r.status, 200);
    assert.deepEqual(r.dados, { id: saida.id, insumoId: insumo.id, saldoAtual: 15 });
    assert.equal(await saldo(insumo.id), 15);
    assert.equal((await api(`${base}/${saida.id}`, { metodo: "DELETE", token: c.tokenProf })).status, 404);

    assert.equal((await api(`${base}/${entrada.id}`, { metodo: "DELETE", token: c.tokenProf })).status, 200);
    assert.equal(await saldo(insumo.id), 10);
    const restantes = (await api(`${base}?insumoId=${insumo.id}`, { token: c.tokenProf })).dados;
    assert.deepEqual(restantes.map((m) => m.tipo), ["ENTRADA"]);

    const trilha = await api(`/auditoria?acao=estoque.movimentacao_apagada&alvoId=${saida.id}`, { token: c.tokenAdmin });
    assert.equal(trilha.dados.total, 1);
    assert.deepEqual(
      { tipo: trilha.dados.itens[0].detalhes.tipo, quantidade: trilha.dados.itens[0].detalhes.quantidade, saldoAtual: trilha.dados.itens[0].detalhes.saldoAtual },
      { tipo: "SAIDA", quantidade: 3, saldoAtual: 15 }
    );
  });

  it("não apaga entrada que deixaria o saldo negativo nem movimentação de insumo excluído", async () => {
    const insumo = (await api(`/ueps/${c.uep.id}/insumos`, {
      metodo: "POST", token: c.tokenProf, body: { nome: `Farelo ${c.sfx}`, unidade: "kg" },
    })).dados;
    const entrada = (await movimentar(insumo.id, "ENTRADA", 4)).dados;
    await movimentar(insumo.id, "SAIDA", 3);

    const base = `/ueps/${c.uep.id}/estoque/movimentacoes`;
    const negativo = await api(`${base}/${entrada.id}`, { metodo: "DELETE", token: c.tokenProf });
    assert.equal(negativo.status, 400);
    assert.match(negativo.dados.error, /ficaria negativo/);
    assert.equal(await saldo(insumo.id), 1);

    assert.equal((await api(`/ueps/${c.uep.id}/insumos/${insumo.id}`, { metodo: "DELETE", token: c.tokenProf })).status, 204);
    assert.equal((await api(`${base}/${entrada.id}`, { metodo: "DELETE", token: c.tokenProf })).status, 404);
  });
});
