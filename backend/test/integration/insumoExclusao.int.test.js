import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, api, criarCenario } from "./apoio.js";

describe("Integração: exclusão lógica de insumo", { skip: MOTIVO_SKIP }, () => {
  let c;
  before(async () => {
    await iniciarApi();
    c = await criarCenario("Insumo");
  });
  after(async () => {
    if (c) await c.limpar();
    await encerrarApi();
  });

  it("exclui sem apagar o histórico, registra na auditoria e respeita perfil e UEP", async () => {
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
    // exclusão lógica: some da lista, mas o histórico continua
    assert.ok(!(await api(base, { token: c.tokenProf })).dados.some((i) => i.id === insumo.id));
    const movs = (await api(`/ueps/${c.uep.id}/estoque/movimentacoes?insumoId=${insumo.id}`, { token: c.tokenProf })).dados;
    assert.equal(movs.length, 2);
    assert.ok(movs.every((m) => m.insumo_excluido === true));
    // não aceita movimentação nova nem edição
    assert.equal((await api(`/ueps/${c.uep.id}/estoque/movimentacoes`, {
      metodo: "POST", token: c.tokenProf, body: { insumoId: insumo.id, tipo: "ENTRADA", quantidade: 1 },
    })).status, 404);
    assert.equal((await api(`${base}/${insumo.id}`, { metodo: "PATCH", token: c.tokenProf, body: { estoqueMinimo: 1 } })).status, 404);

    const trilha = await api(`/auditoria?acao=estoque.insumo_excluido&alvoId=${insumo.id}`, { token: c.tokenAdmin });
    assert.equal(trilha.dados.total, 1);
    assert.equal(trilha.dados.itens[0].detalhes.nome, "Ração exclusão");
    assert.equal(trilha.dados.itens[0].detalhes.movimentacoes, 2);
  });

  it("lista os excluídos, restaura e libera o nome para um insumo novo", async () => {
    const base = `/ueps/${c.uep.id}/insumos`;
    const nome = `Sal mineral ${c.sfx}`;
    const a = (await api(base, { metodo: "POST", token: c.tokenProf, body: { nome, unidade: "kg", saldoInicial: 5 } })).dados;
    assert.equal((await api(`${base}/${a.id}`, { metodo: "DELETE", token: c.tokenProf })).status, 204);

    const excluidos = (await api(`${base}/excluidos`, { token: c.tokenAluno })).dados;
    assert.ok(excluidos.some((i) => i.id === a.id && i.excluido_em));

    // o nome fica livre para um insumo novo...
    const b = await api(base, { metodo: "POST", token: c.tokenProf, body: { nome, unidade: "kg" } });
    assert.equal(b.status, 201);
    // ...e aí restaurar o antigo dá conflito
    assert.equal((await api(`${base}/${a.id}/restaurar`, { metodo: "POST", token: c.tokenProf })).status, 409);
    await api(`${base}/${b.dados.id}`, { metodo: "DELETE", token: c.tokenProf });

    assert.equal((await api(`${base}/${a.id}/restaurar`, { metodo: "POST", token: c.tokenAluno })).status, 403);
    const r = await api(`${base}/${a.id}/restaurar`, { metodo: "POST", token: c.tokenProf });
    assert.equal(r.status, 200);
    assert.equal(r.dados.saldo_atual, 5);
    assert.equal(r.dados.excluido_em, null);
    assert.equal((await api(`${base}/${a.id}/restaurar`, { metodo: "POST", token: c.tokenProf })).status, 404);
  });

  it("relatório de movimentação mantém o histórico do insumo excluído", async () => {
    const { relatoriosRepository } = await import("../../src/modules/relatorios/relatorios.repository.js");
    const base = `/ueps/${c.uep.id}/insumos`;
    const x = (await api(base, { metodo: "POST", token: c.tokenProf, body: { nome: `Milho ${c.sfx}`, unidade: "kg", saldoInicial: 3 } })).dados;
    const parado = (await api(base, { metodo: "POST", token: c.tokenProf, body: { nome: `Parado ${c.sfx}`, unidade: "kg" } })).dados;
    await api(`${base}/${x.id}`, { metodo: "DELETE", token: c.tokenProf });
    await api(`${base}/${parado.id}`, { metodo: "DELETE", token: c.tokenProf });
    const linhas = await relatoriosRepository.movimentacoes([c.uep.id], "2000-01-01", "2999-12-31");
    assert.ok(linhas.some((l) => l.insumo === `Milho ${c.sfx} (excluído)`));
    const resumo = await relatoriosRepository.resumoMovimentacoes([c.uep.id], "2000-01-01", "2999-12-31");
    assert.ok(resumo.some((l) => l.insumo === `Milho ${c.sfx} (excluído)`));
    assert.ok(!resumo.some((l) => l.insumo.startsWith(`Parado ${c.sfx}`)), "excluído sem movimentação some do resumo");
  });
});
