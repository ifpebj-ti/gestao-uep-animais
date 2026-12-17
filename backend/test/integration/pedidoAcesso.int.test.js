import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, api, login, criarCenario, sufixo } from "./apoio.js";

/*
 * Pedido de acesso no primeiro login com Google. O verificador de assinatura
 * do Google é trocado por um falso (como em authGoogle.int.test.js); o resto
 * (desafio, opções, conta pendente, aprovação, senha inicial) é o real.
 */
describe("Integração: pedido de acesso pelo Google", { skip: MOTIVO_SKIP }, () => {
  let c;
  let definirVerificadorGoogle;
  let mensagensEnviadas;
  let query;
  let tokenGeral;
  const emails = [];

  before(async () => {
    process.env.MAIL_TRANSPORT = "json";
    process.env.APP_URL = "https://app.teste";
    await iniciarApi();
    ({ definirVerificadorGoogle } = await import("../../src/modules/auth/auth.service.js"));
    ({ mensagensEnviadas } = await import("../../src/utils/email.js"));
    ({ query } = await import("../../src/config/db.js"));
    c = await criarCenario("Pedido");
    const cmd = await import("../../src/db/contaDiretoria.js");
    const emailGeral = `geral.pedido.${c.sfx}@ifpe.edu.br`;
    emails.push(emailGeral);
    await cmd.criarDiretoria({ nome: "Geral Pedido", email: emailGeral, senha: "Uepanimais2026", geral: true });
    tokenGeral = await login(emailGeral, "Uepanimais2026");
  });
  afterEach(() => definirVerificadorGoogle(undefined));
  after(async () => {
    delete process.env.MAIL_TRANSPORT;
    if (query && emails.length) await query("UPDATE users SET ativo = false WHERE email = ANY($1::text[])", [emails]);
    if (c) await c.limpar();
    await encerrarApi();
  });

  const comoGoogle = (email, nome = "Estudante Teste") => {
    definirVerificadorGoogle(async () => ({ email, email_verified: true, name: nome, sub: `g-${email}` }));
    return api("/auth/google", { metodo: "POST", body: { credential: "x" } });
  };
  const esperarEmail = async (para, assunto) => {
    for (let i = 0; i < 200; i++) {
      const m = mensagensEnviadas.find((x) => x.to === para && assunto.test(x.subject));
      if (m) return m;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error(`nenhum e-mail "${assunto}" para ${para}`);
  };
  const conta = async (email) => (await query("SELECT * FROM users WHERE email = $1", [email])).rows[0];

  it("estudante sem conta escolhe UEP e Professor; o Professor aprova e a pessoa cria a senha", async () => {
    const email = `est.${sufixo()}@discente.ifpe.edu.br`;
    emails.push(email);

    const primeiro = await comoGoogle(email, "Estudante Um");
    assert.equal(primeiro.status, 202);
    assert.equal(primeiro.dados.pedido, true);
    assert.equal(primeiro.sessao, null);
    assert.equal(await conta(email), undefined, "nenhuma conta antes do pedido");
    const { desafio } = primeiro.dados;
    // o desafio não vale como sessão
    assert.equal((await api("/users/me", { token: desafio })).status, 401);

    const opcoes = await api("/auth/pedido/opcoes", { metodo: "POST", body: { desafio } });
    assert.equal(opcoes.status, 200);
    const uep = opcoes.dados.ueps.find((u) => u.id === c.uep.id);
    assert.ok(uep.professores.some((p) => p.id === c.prof.id && p.nome === "Prof Pedido"));
    assert.equal((await api("/auth/pedido/opcoes", { metodo: "POST", body: { desafio: "x" } })).status, 401);

    // o Professor precisa ter acesso à UEP escolhida
    assert.equal((await api("/auth/pedido", { metodo: "POST", body: { desafio, uepId: c.outra.id, professorId: c.prof.id } })).status, 400);
    const pedido = await api("/auth/pedido", { metodo: "POST", body: { desafio, uepId: c.uep.id, professorId: c.prof.id } });
    assert.equal(pedido.status, 202);
    assert.match(pedido.dados.message, /Prof Pedido/);
    const pendente = await conta(email);
    assert.deepEqual([pendente.role, pendente.ativo, pendente.pedido_status, pendente.professor_id], ["ALUNO", false, "PENDENTE", c.prof.id]);
    await esperarEmail(c.prof.email, /pedido de acesso/);
    // pedir de novo com a conta pendente: 409; entrar de novo: avisa com quem está o pedido
    assert.equal((await api("/auth/pedido", { metodo: "POST", body: { desafio, uepId: c.uep.id, professorId: c.prof.id } })).status, 409);
    const deNovo = await comoGoogle(email);
    assert.equal(deNovo.status, 202);
    assert.equal(deNovo.dados.pendente, true);
    assert.match(deNovo.dados.message, /Prof Pedido/);

    // o Professor vê o pedido na equipe; Aluno e Diretoria não aprovam
    const daEquipe = (await api("/users", { token: c.tokenProf })).dados.find((u) => u.email === email);
    assert.equal(daEquipe.pedido_status, "PENDENTE");
    assert.equal((await api(`/users/${daEquipe.id}/aprovar`, { metodo: "POST", token: c.tokenAluno })).status, 403);
    assert.equal((await api(`/users/${daEquipe.id}/aprovar`, { metodo: "POST", token: c.tokenAdmin })).status, 404);
    assert.equal((await api(`/users/${daEquipe.id}/aprovar`, { metodo: "POST", token: c.tokenProf, body: { role: "PROFESSOR" } })).status, 400);

    const aprovado = await api(`/users/${daEquipe.id}/aprovar`, { metodo: "POST", token: c.tokenProf, body: { role: "ESTAGIARIO" } });
    assert.equal(aprovado.status, 200);
    assert.deepEqual([aprovado.dados.ativo, aprovado.dados.role, aprovado.dados.pedido_status, aprovado.dados.conviteEnviado], [true, "ESTAGIARIO", null, true]);
    await esperarEmail(email, /acesso aprovado, crie sua senha/);
    assert.equal((await api(`/users/${daEquipe.id}/aprovar`, { metodo: "POST", token: c.tokenProf })).status, 409);

    // entrar com o Google: sessão aberta e aviso para criar a senha
    const entrou = await comoGoogle(email);
    assert.equal(entrou.status, 200);
    assert.equal(entrou.dados.criarSenha, true);
    assert.ok(entrou.sessao);
    assert.equal((await api("/users/me/senha-inicial", { metodo: "POST", cookie: entrou.sessao, body: { novaSenha: "12" } })).status, 400);
    const criou = await api("/users/me/senha-inicial", { metodo: "POST", cookie: entrou.sessao, body: { novaSenha: "Fazenda2026" } });
    assert.equal(criou.status, 204);
    assert.ok(criou.sessao, "sessão nova depois de criar a senha");
    assert.ok(await login(email, "Fazenda2026"));
    assert.equal((await comoGoogle(email)).dados.criarSenha, false);
    assert.equal((await api("/users/me/senha-inicial", { metodo: "POST", token: await login(email, "Fazenda2026"), body: { novaSenha: "Outra2026x" } })).status, 409);
  });

  it("pedido recusado pode ser feito de novo; o administrador geral aprova para o Professor pedido", async () => {
    const email = `est2.${sufixo()}@discente.ifpe.edu.br`;
    emails.push(email);
    const { desafio } = (await comoGoogle(email, "Estudante Dois")).dados;
    await api("/auth/pedido", { metodo: "POST", body: { desafio, uepId: c.uep.id, professorId: c.prof.id } });
    const { id } = await conta(email);

    // o administrador geral vê o pedido, com o Professor e a UEP pedidos
    const visto = (await api("/users?ativo=false", { token: tokenGeral })).dados.find((u) => u.id === id);
    assert.deepEqual([visto.pedido_status, visto.professor_nome, visto.uep_nome], ["PENDENTE", "Prof Pedido", c.uep.nome]);

    assert.equal((await api(`/users/${id}/recusar`, { metodo: "POST", token: tokenGeral })).status, 200);
    await esperarEmail(email, /recusado/);
    assert.equal((await api(`/users/${id}/recusar`, { metodo: "POST", token: tokenGeral })).status, 409);
    const recusado = await conta(email);
    assert.deepEqual([recusado.pedido_status, recusado.professor_id, recusado.ativo], ["RECUSADO", null, false]);

    // entra de novo: pede outra vez (a mesma conta é reaproveitada)
    const outra = await comoGoogle(email);
    assert.equal(outra.dados.pedido, true);
    assert.match(outra.dados.message, /recusado/);
    const repedido = await api("/auth/pedido", { metodo: "POST", body: { desafio: outra.dados.desafio, uepId: c.uep.id, professorId: c.prof.id } });
    assert.equal(repedido.status, 202);
    assert.equal((await conta(email)).id, id);

    const aprovado = await api(`/users/${id}/aprovar`, { metodo: "POST", token: tokenGeral });
    assert.equal(aprovado.status, 200);
    assert.deepEqual([aprovado.dados.ativo, aprovado.dados.role, aprovado.dados.professor_id], [true, "ALUNO", c.prof.id]);
  });

  it("Professor novo pelo Google: o administrador geral aprova escolhendo as UEPs", async () => {
    const email = `prof.novo.${sufixo()}@ifpe.edu.br`;
    emails.push(email);
    const r = await comoGoogle(email, "Prof Novo");
    assert.equal(r.status, 202);
    assert.equal(r.dados.pendente, true, "servidor sem conta continua pendente como Professor");
    const { id, role } = await conta(email);
    assert.equal(role, "PROFESSOR");

    assert.equal((await api(`/users/${id}/recusar`, { metodo: "POST", token: tokenGeral })).status, 409);
    assert.equal((await api(`/users/${id}/aprovar`, { metodo: "POST", token: tokenGeral })).status, 400);
    const ok = await api(`/users/${id}/aprovar`, { metodo: "POST", token: tokenGeral, body: { uepIds: [c.outra.id] } });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.dados.ueps.map((u) => u.id), [c.outra.id]);
    const entrou = await comoGoogle(email);
    assert.equal(entrou.status, 200);
    assert.equal(entrou.dados.criarSenha, true);
  });

  it("conta sem pedido ou de equipe sem Professor não é aprovada às cegas", async () => {
    const semVinculo = await api("/users", {
      metodo: "POST", token: tokenGeral,
      body: { nome: "Sem Vinculo", email: `semv.${sufixo()}@teste.com`, senha: "senha123", role: "ALUNO", professorId: c.prof.id },
    });
    emails.push(semVinculo.dados.email);
    await query("UPDATE users SET professor_id = NULL, ativo = false WHERE id = $1", [semVinculo.dados.id]);
    const r = await api(`/users/${semVinculo.dados.id}/aprovar`, { metodo: "POST", token: tokenGeral });
    assert.equal(r.status, 400);
    assert.match(r.dados.error, /mover/);
    // com senha: aprovar só ativa e avisa por e-mail
    await query("UPDATE users SET professor_id = $2 WHERE id = $1", [semVinculo.dados.id, c.prof.id]);
    const ok = await api(`/users/${semVinculo.dados.id}/aprovar`, { metodo: "POST", token: tokenGeral });
    assert.equal(ok.dados.conviteEnviado, false);
    await esperarEmail(semVinculo.dados.email, /^SISGEP: acesso aprovado$/);
  });
});
