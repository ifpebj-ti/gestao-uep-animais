import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, api, login, criarCenario, sufixo } from "./apoio.js";

describe("Integração: autoria e idempotência de atividades", { skip: MOTIVO_SKIP }, () => {
  let c;
  let outroProf;
  let tokenOutroProf;
  before(async () => {
    await iniciarApi();
    c = await criarCenario("Autoria");
    const email = `int.prof2.${sufixo()}@ifpe.edu.br`;
    outroProf = (await api("/users", {
      metodo: "POST", token: c.tokenAdmin,
      body: { nome: "Outro Prof", email, senha: "senha123", role: "PROFESSOR", uepIds: [c.uep.id] },
    })).dados;
    tokenOutroProf = await login(email, "senha123");
  });
  after(async () => {
    if (outroProf) await api(`/users/${outroProf.id}`, { metodo: "DELETE", token: c.tokenAdmin });
    if (c) await c.limpar();
    await encerrarApi();
  });

  const base = () => `/ueps/${c.uep.id}/atividades`;

  it("CONS-08: outro Professor com acesso à UEP não edita nem apaga atividade alheia", async () => {
    const doAluno = (await api(base(), { metodo: "POST", token: c.tokenAluno, body: { tipo: "OUTRO", data: "2026-06-01", observacao: "do aluno" } })).dados;
    const doProf = (await api(base(), { metodo: "POST", token: c.tokenProf, body: { tipo: "OUTRO", data: "2026-06-02" } })).dados;

    for (const a of [doAluno, doProf]) {
      assert.equal((await api(`${base()}/${a.id}`, { metodo: "PATCH", token: tokenOutroProf, body: { observacao: "x" } })).status, 403);
      assert.equal((await api(`${base()}/${a.id}`, { metodo: "DELETE", token: tokenOutroProf })).status, 403);
    }

    // o professor do aluno edita, e a edição fica registrada
    const editada = await api(`${base()}/${doAluno.id}`, { metodo: "PATCH", token: c.tokenProf, body: { observacao: "revisada" } });
    assert.equal(editada.status, 200);
    assert.equal(editada.dados.atualizado_por, c.prof.id);
    assert.equal(editada.dados.criado_por, c.aluno.id);

    // virando responsável pela UEP, o outro professor passa a poder
    await api(`/ueps/${c.uep.id}`, { metodo: "PATCH", token: c.tokenAdmin, body: { responsavelId: outroProf.id } });
    assert.equal((await api(`${base()}/${doProf.id}`, { metodo: "DELETE", token: tokenOutroProf })).status, 204);
    assert.equal((await api(`${base()}/${doAluno.id}`, { metodo: "DELETE", token: c.tokenAdmin })).status, 204);
  });

  it("CONS-17: a mesma atividade reenviada em seguida é recusada com 409", async () => {
    const corpo = { tipo: "OUTRO", data: "2026-07-01", observacao: `repetida ${sufixo()}` };
    const respostas = [];
    for (let i = 0; i < 5; i++) respostas.push(await api(base(), { metodo: "POST", token: c.tokenAluno, body: corpo }));
    assert.equal(respostas.filter((r) => r.status === 201).length, 1);
    assert.equal(respostas.filter((r) => r.status === 409).length, 4);
    // outra pessoa registrando o mesmo é outro registro
    assert.equal((await api(base(), { metodo: "POST", token: c.tokenProf, body: corpo })).status, 201);
    // e diferente em qualquer campo também
    assert.equal((await api(base(), { metodo: "POST", token: c.tokenAluno, body: { ...corpo, data: "2026-07-02" } })).status, 201);
  });
});
