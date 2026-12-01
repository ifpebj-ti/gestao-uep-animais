import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as esperar } from "node:timers/promises";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, api, criarCenario } from "./apoio.js";

describe("Integração: estados do animal e atividades coerentes", { skip: MOTIVO_SKIP }, () => {
  let c;
  let base;
  let tecnicoToken;
  before(async () => {
    await iniciarApi();
    c = await criarCenario("Estados");
    base = `/ueps/${c.uep.id}/animais`;
    const email = `int.tec.estados.${c.sfx}@teste.com`;
    await api("/users", { metodo: "POST", token: c.tokenProf, body: { nome: "Tec", email, senha: "senha123", role: "TECNICO" } });
    tecnicoToken = (await api("/auth/login", { metodo: "POST", body: { email, senha: "senha123" } })).dados.token;
  });
  after(async () => {
    if (c) await c.limpar();
    await encerrarApi();
  });

  const criar = (body) => api(base, { metodo: "POST", token: c.tokenProf, body: { categoria: "VACA", sexo: "FEMEA", ...body } });
  const mudar = (id, body, token = c.tokenProf) => api(`${base}/${id}`, { metodo: "PATCH", token, body });

  it("óbito: Técnico não tira o animal do óbito; Diretoria corrige com justificativa auditada", async () => {
    const vaca = (await criar({ statusReprodutivo: "VAZIA", dataNascimento: "2020-01-01" })).dados;
    assert.equal((await mudar(vaca.id, { motivoIndisponibilidade: "OBITO", indisponivelDesde: "2026-03-01" })).status, 200);
    assert.equal((await mudar(vaca.id, { statusReprodutivo: "PRENHE" }, tecnicoToken)).status, 400);
    assert.equal((await mudar(vaca.id, { disponivel: true }, c.tokenProf)).status, 400);
    assert.equal((await mudar(vaca.id, { disponivel: true, justificativa: "óbito lançado no animal errado" }, c.tokenProf)).status, 400);

    const atividade = (data) => api(`/ueps/${c.uep.id}/atividades`, {
      metodo: "POST", token: c.tokenAluno, body: { tipo: "VACINA", data, animalId: vaca.id },
    });
    assert.equal((await atividade("2026-04-01")).status, 400, "vacina depois do óbito");
    assert.equal((await atividade("2026-02-01")).status, 201, "registro anterior ao óbito vale");

    const r = await mudar(vaca.id, { disponivel: true, justificativa: "óbito lançado no animal errado" }, c.tokenAdmin);
    assert.equal(r.status, 200);
    assert.equal(r.dados.disponivel, true);
    // gravado antes da resposta, mas confere com folga
    let trilha;
    for (let i = 0; i < 30; i++) {
      trilha = await api(`/auditoria?acao=animais.correcao_de_estado&alvoId=${vaca.id}`, { token: c.tokenAdmin });
      if (trilha.dados.total > 0) break;
      await esperar(100);
    }
    assert.equal(trilha.dados.total, 1);
    assert.equal(trilha.dados.itens[0].detalhes.justificativa, "óbito lançado no animal errado");
    assert.equal(trilha.dados.itens[0].detalhes.de.motivo, "OBITO");
  });

  it("gestação retroativa ou em animal jovem é recusada", async () => {
    const novilha = (await criar({ categoria: "BEZERRA", statusReprodutivo: "EM_CRESCIMENTO", dataNascimento: "2026-08-01" })).dados;
    assert.equal((await mudar(novilha.id, { statusReprodutivo: "PRENHE" })).status, 400);
    const gest = (data) => api(`/ueps/${c.uep.id}/atividades`, {
      metodo: "POST", token: c.tokenAluno, body: { tipo: "GESTACAO", data, animalId: novilha.id },
    });
    assert.equal((await gest("2000-01-01")).status, 400, "antes de nascer");
    assert.equal((await gest("2026-10-01")).status, 400, "com 2 meses");
    assert.equal((await criar({ statusReprodutivo: "PRENHE", dataNascimento: "2026-11-01" })).status, 400);
  });
});
