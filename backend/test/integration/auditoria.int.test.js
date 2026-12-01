import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as esperar } from "node:timers/promises";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, api, criarCenario } from "./apoio.js";

describe("Integração: trilha de auditoria", { skip: MOTIVO_SKIP }, () => {
  let c;
  before(async () => {
    await iniciarApi();
    c = await criarCenario("Audit");
  });
  after(async () => {
    if (c) await c.limpar();
    await encerrarApi();
  });

  // a escrita é gravada logo depois da resposta: tenta por até 5 s
  async function buscar(qs, pronto = (r) => r.dados.total > 0) {
    let r;
    for (let i = 0; i < 50; i++) {
      r = await api(`/auditoria${qs}`, { token: c.tokenAdmin });
      if (pronto(r)) return r;
      await esperar(100);
    }
    return r;
  }

  it("só a Diretoria consulta; sem token 401", async () => {
    assert.equal((await api("/auditoria")).status, 401);
    assert.equal((await api("/auditoria", { token: c.tokenProf })).status, 403);
    assert.equal((await api("/auditoria", { token: c.tokenAluno })).status, 403);
    const r = await api("/auditoria?limit=5", { token: c.tokenAdmin });
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.dados.itens));
    assert.equal(r.dados.limit, 5);
    assert.equal((await api("/auditoria?limit=500", { token: c.tokenAdmin })).status, 400);
    assert.equal((await api("/auditoria?de=ontem", { token: c.tokenAdmin })).status, 400);
  });

  it("registra a escrita com autor, alvo e UEP, sem o corpo", async () => {
    const criado = await api(`/ueps/${c.uep.id}/insumos`, {
      metodo: "POST", token: c.tokenProf, body: { nome: "Ração auditada", unidade: "kg" },
    });
    assert.equal(criado.status, 201);
    const r = await buscar(`?alvoTipo=insumos&alvoId=${criado.dados.id}`);
    assert.equal(r.dados.total, 1);
    const ev = r.dados.itens[0];
    assert.equal(ev.acao, "POST /api/ueps/:id/insumos");
    assert.equal(ev.usuario_id, c.prof.id);
    assert.equal(ev.usuario_role, "PROFESSOR");
    assert.equal(ev.uep_id, c.uep.id);
    assert.deepEqual(ev.detalhes, {});
    assert.ok(!JSON.stringify(ev).includes("Ração auditada"));
  });

  it("registra escrita negada (403) e ignora leitura", async () => {
    const negado = await api(`/ueps/${c.uep.id}/insumos`, {
      metodo: "POST", token: c.tokenAluno, body: { nome: "x", unidade: "kg" },
    });
    assert.equal(negado.status, 403);
    const r = await buscar(`?usuarioId=${c.aluno.id}&uepId=${c.uep.id}`, (x) => x.dados.itens.some((e) => e.status_http === 403));
    assert.ok(r.dados.itens.some((e) => e.status_http === 403 && e.detalhes.negado === true));
    assert.ok(r.dados.itens.every((e) => !e.acao.startsWith("GET")));
  });

  it("registra login com sucesso e com falha", async () => {
    await api("/auth/login", { metodo: "POST", body: { email: c.prof.email, senha: "errada-de-proposito" } });
    const falhas = await buscar(`?acao=auth.login_falhou&de=2000-01-01&ate=2999-12-31`);
    assert.ok(falhas.dados.itens.some((e) => e.usuario_email === c.prof.email && e.status_http === 401));
    const ok = await buscar(`?acao=auth.login&usuarioId=${c.prof.id}`);
    assert.ok(ok.dados.itens.some((e) => e.acao === "auth.login"));
  });

  it("a trilha não pode ser alterada nem apagada", async () => {
    const { query } = await import("../../src/config/db.js");
    await assert.rejects(() => query("UPDATE auditoria SET acao = 'x'"), /somente inserção/);
    await assert.rejects(() => query("DELETE FROM auditoria"), /somente inserção/);
  });
});
