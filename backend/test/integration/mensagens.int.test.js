import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, api, criarCenario, sufixo } from "./apoio.js";

describe("Integração: mensagens sem enumeração", { skip: MOTIVO_SKIP }, () => {
  let c;
  before(async () => {
    await iniciarApi();
    c = await criarCenario("Msg");
  });
  after(async () => {
    if (c) await c.limpar();
    await encerrarApi();
  });

  it("CONS-26: 400/403 não listam papéis, enums nem tipos de relatório", async () => {
    const respostas = [
      await api("/users", { metodo: "POST", token: c.tokenProf, body: { nome: "X", email: `m.${sufixo()}@t.com`, senha: "cavalo2026", role: "PROFESSOR" } }),
      await api("/users?role=ADMIN", { token: c.tokenProf }),
      await api("/ueps", { metodo: "POST", token: c.tokenAdmin, body: { nome: `Msg ${sufixo()}`, tipo: "XPTO" } }),
      await api(`/ueps/${c.uep.id}/animais?categoria=XPTO`, { token: c.tokenProf }),
      await api("/relatorios/xpto/gerar", { metodo: "POST", token: c.tokenAdmin, body: {} }),
      await api("/ueps", { metodo: "POST", token: c.tokenProf, body: { nome: "x", tipo: "OUTRO" } }),
    ];
    for (const r of respostas) {
      assert.ok([400, 403].includes(r.status), `status ${r.status}`);
      assert.doesNotMatch(r.dados.error, /ALUNO|TECNICO|ESTAGIARIO|BOVINOCULTURA|censo-geral|aceitos|XPTO|PROFESSOR'/);
    }
  });

  it("CONS-28: SISBOV repetido em outra UEP tem a mesma resposta que um inválido", async () => {
    const sisbov = String(Date.now()).slice(-15).padStart(15, "1");
    const criarEm = (uepId, token) => api(`/ueps/${uepId}/animais`, {
      metodo: "POST", token, body: { categoria: "VACA", sexo: "FEMEA", sisbov },
    });
    assert.equal((await criarEm(c.outra.id, c.tokenAdmin)).status, 201);
    const r = await criarEm(c.uep.id, c.tokenProf);
    assert.equal(r.status, 409);
    assert.match(r.dados.error, /não pode ser usado/);
    assert.doesNotMatch(r.dados.error, /Já existe/);
  });
});
