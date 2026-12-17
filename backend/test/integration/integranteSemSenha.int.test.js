import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, api, login, criarCenario, sufixo } from "./apoio.js";

/* Integrante cadastrado sem "senha temporária": entra pelo Google (e-mail
   institucional) ou pelo link do convite enviado por e-mail. */
describe("Integração: integrante sem senha temporária", { skip: MOTIVO_SKIP }, () => {
  let c;
  let mensagensEnviadas;
  const vistas = new Set();
  before(async () => {
    process.env.MAIL_TRANSPORT = "json";
    process.env.APP_URL = "https://app.teste";
    await iniciarApi();
    ({ mensagensEnviadas } = await import("../../src/utils/email.js"));
    c = await criarCenario("SemSenha");
  });
  after(async () => {
    delete process.env.MAIL_TRANSPORT;
    if (c) await c.limpar();
    await encerrarApi();
  });

  const esperarConvite = async (para) => {
    for (let i = 0; i < 200; i++) {
      const m = mensagensEnviadas.find((x) => x.to === para && /crie sua senha/.test(x.subject) && !vistas.has(x));
      if (m) {
        vistas.add(m);
        return m;
      }
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error(`nenhum convite para ${para}`);
  };
  const tokenDo = (m) => decodeURIComponent(/token=([^\s]+)/.exec(m.text)[1]);
  const criar = (body, token = c.tokenProf) => api("/users", { metodo: "POST", token, body: { role: "ALUNO", ...body } });

  it("sem senha: conta criada, convite enviado e a pessoa cria a própria senha pelo link", async () => {
    const email = `int.convite.${sufixo()}@teste.com`;
    const r = await criar({ nome: "Convidado", email });
    assert.equal(r.status, 201);
    assert.deepEqual(r.dados.acesso, { semSenha: true, google: false, conviteEnviado: true });
    assert.equal(r.dados.sem_senha, true);
    const naLista = (await api(`/users/${r.dados.id}`, { token: c.tokenProf })).dados;
    assert.equal(naLista.sem_senha, true, "a equipe vê quem ainda não criou senha");

    const convite = await esperarConvite(email);
    assert.match(convite.text, /cadastrou você no SISGEP/);
    assert.ok(convite.text.includes("https://app.teste/#/redefinir-senha?token="));
    assert.doesNotMatch(convite.text, /Continuar com o Google/, "e-mail não institucional não cita o Google");

    // antes de criar a senha não entra por senha nenhuma
    assert.equal((await api("/auth/login", { metodo: "POST", body: { email, senha: "qualquer123" } })).status, 401);

    const def = await api("/auth/redefinir-senha", { metodo: "POST", body: { token: tokenDo(convite), novaSenha: "minhaSenha2026" } });
    assert.equal(def.status, 204);
    assert.ok(await login(email, "minhaSenha2026"));
    assert.equal((await api(`/users/${r.dados.id}`, { token: c.tokenProf })).dados.sem_senha, false);

    // já tem senha: reenviar convite é 409
    assert.equal((await api(`/users/${r.dados.id}/convite`, { metodo: "POST", token: c.tokenProf })).status, 409);
    await api(`/users/${r.dados.id}`, { metodo: "PATCH", token: c.tokenProf, body: { ativo: false } }); // contas não são apagadas (ADR 0021)
  });

  it("e-mail institucional: convite cita o Google; reenviar troca o link e só o novo vale", async () => {
    const email = `int.convite.${sufixo()}@discente.ifpe.edu.br`;
    const r = await criar({ nome: "Discente", email, senha: "" });
    assert.equal(r.status, 201);
    assert.equal(r.dados.acesso.google, true);
    const primeiro = await esperarConvite(email);
    assert.match(primeiro.text, /Continuar com o Google/);

    const outro = await api(`/users/${r.dados.id}/convite`, { metodo: "POST", token: c.tokenProf });
    assert.equal(outro.status, 202);
    const segundo = await esperarConvite(email);
    assert.equal((await api("/auth/redefinir-senha", { metodo: "POST", body: { token: tokenDo(primeiro), novaSenha: "minhaSenha2026" } })).status, 400);
    assert.equal((await api("/auth/redefinir-senha", { metodo: "POST", body: { token: tokenDo(segundo), novaSenha: "minhaSenha2026" } })).status, 204);

    // fora da equipe de quem pede: 404
    assert.equal((await api(`/users/${r.dados.id}/convite`, { metodo: "POST", token: c.tokenAdmin })).status, 404);
    await api(`/users/${r.dados.id}`, { metodo: "PATCH", token: c.tokenProf, body: { ativo: false } }); // contas não são apagadas (ADR 0021)
  });

  it("sem envio de e-mail no servidor: institucional entra pelo Google; o resto exige senha temporária", async () => {
    process.env.MAIL_TRANSPORT = "";
    try {
      const fora = await criar({ nome: "Sem caminho", email: `int.sem.${sufixo()}@teste.com` });
      assert.equal(fora.status, 400);
      assert.match(fora.dados.error, /senha temporária/);

      const email = `int.google.${sufixo()}@discente.ifpe.edu.br`;
      const ok = await criar({ nome: "Só Google", email });
      assert.equal(ok.status, 201);
      assert.deepEqual(ok.dados.acesso, { semSenha: true, google: true, conviteEnviado: false });
      assert.equal((await api(`/users/${ok.dados.id}/convite`, { metodo: "POST", token: c.tokenProf })).status, 503);
      await api(`/users/${ok.dados.id}`, { metodo: "PATCH", token: c.tokenProf, body: { ativo: false } }); // contas não são apagadas (ADR 0021)

      // com senha temporária continua funcionando como antes
      const comSenha = await criar({ nome: "Com senha", email: `int.com.${sufixo()}@teste.com`, senha: "cavalo2026" });
      assert.equal(comSenha.status, 201);
      assert.equal(comSenha.dados.acesso, undefined);
      await api(`/users/${comSenha.dados.id}`, { metodo: "PATCH", token: c.tokenProf, body: { ativo: false } }); // contas não são apagadas (ADR 0021)
    } finally {
      process.env.MAIL_TRANSPORT = "json";
    }
  });

  it("Diretoria também cadastra Professor sem senha", async () => {
    const email = `int.prof.convite.${sufixo()}@ifpe.edu.br`;
    const r = await criar({ nome: "Prof Convite", email, role: "PROFESSOR", uepIds: [c.uep.id] }, c.tokenAdmin);
    assert.equal(r.status, 201);
    assert.equal(r.dados.acesso.conviteEnviado, true);
    await esperarConvite(email);
    await api(`/users/${r.dados.id}`, { metodo: "PATCH", token: c.tokenAdmin, body: { ativo: false } }); // contas não são apagadas (ADR 0021)
  });
});
