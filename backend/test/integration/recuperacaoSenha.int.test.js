import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, api, login, criarCenario } from "./apoio.js";

describe("Integração: recuperação de senha por e-mail", { skip: MOTIVO_SKIP }, () => {
  let c;
  let limites;
  let mensagensEnviadas;
  before(async () => {
    process.env.MAIL_TRANSPORT = "json";
    process.env.APP_URL = "https://app.teste";
    await iniciarApi();
    ({ limites } = await import("../../src/utils/limiteTentativas.js"));
    ({ mensagensEnviadas } = await import("../../src/utils/email.js"));
    c = await criarCenario("Recup");
  });
  beforeEach(() => limites.reiniciar());
  after(async () => {
    delete process.env.MAIL_TRANSPORT;
    limites.reiniciar();
    if (c) await c.limpar();
    await encerrarApi();
  });

  const pedir = (email) => api("/auth/esqueci-senha", { metodo: "POST", body: { email } });
  const redefinir = (token, novaSenha) => api("/auth/redefinir-senha", { metodo: "POST", body: { token, novaSenha } });
  // cada e-mail é devolvido uma vez só: assim um teste nunca pega o link
  // antigo (já invalidado) que um teste anterior pediu
  const vistas = new Set();
  const esperarEmail = async (para, assunto = /nova senha/) => {
    for (let i = 0; i < 200; i++) {
      const m = mensagensEnviadas.find((x) => x.to === para && assunto.test(x.subject) && !vistas.has(x));
      if (m) {
        vistas.add(m);
        return m;
      }
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error(`nenhum e-mail novo para ${para}`);
  };
  const tokenDo = (mensagem) => decodeURIComponent(/token=([^\s]+)/.exec(mensagem.text)[1]);

  it("mesma resposta para conta existente e inexistente; e-mail só para quem existe", async () => {
    const inexistente = await pedir("ninguem.mesmo@ifpe.edu.br");
    const existente = await pedir(c.aluno.email.toUpperCase());
    assert.equal(inexistente.status, 202);
    assert.equal(existente.status, 202);
    assert.deepEqual(inexistente.dados, existente.dados);
    const m = await esperarEmail(c.aluno.email);
    assert.ok(m.text.includes("https://app.teste/#/redefinir-senha?token="));
    assert.ok(!mensagensEnviadas.some((x) => x.to === "ninguem.mesmo@ifpe.edu.br"));
    assert.equal((await pedir("")).status, 400);
  });

  it("o link troca a senha uma vez só e derruba as sessões", async () => {
    const sessao = await login(c.aluno.email, "senha123");
    await pedir(c.aluno.email);
    const token = tokenDo(await esperarEmail(c.aluno.email));

    assert.equal((await redefinir(token, "123")).status, 400, "senha fraca");
    assert.equal((await redefinir(token, "recuperada123")).status, 204);
    assert.equal((await redefinir(token, "outra12345")).status, 400, "segundo uso");
    assert.equal((await api("/users/me", { token: sessao })).status, 401);
    assert.ok(await login(c.aluno.email, "recuperada123"));

    // aviso de senha alterada
    for (let i = 0; i < 200 && !mensagensEnviadas.some((x) => x.to === c.aluno.email && /alterada/.test(x.subject)); i++) {
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.ok(mensagensEnviadas.some((x) => x.to === c.aluno.email && /alterada/.test(x.subject)));

    // volta ao cenário
    await api(`/users/${c.aluno.id}/senha`, { metodo: "PATCH", token: c.tokenProf, body: { novaSenha: "senha123" } });
  });

  it("pedir um link novo invalida o anterior; token inventado ou expirado é recusado", async () => {
    await pedir(c.aluno.email);
    const primeiro = tokenDo(await esperarEmail(c.aluno.email));
    await pedir(c.aluno.email);
    let segundo = primeiro;
    for (let i = 0; i < 200 && segundo === primeiro; i++) {
      segundo = tokenDo(await esperarEmail(c.aluno.email));
      if (segundo === primeiro) await new Promise((r) => setTimeout(r, 25));
    }
    assert.notEqual(primeiro, segundo);
    assert.equal((await redefinir(primeiro, "valida12345")).status, 400);
    assert.equal((await redefinir("x".repeat(43), "valida12345")).status, 400);
    assert.equal((await redefinir("curto", "valida12345")).status, 400);

    const { query } = await import("../../src/config/db.js");
    const { hashDoToken } = await import("../../src/modules/auth/recuperacao.service.js");
    await query("UPDATE senha_recuperacao SET expira_em = now() - interval '1 minute' WHERE token_hash = $1", [hashDoToken(segundo)]);
    assert.equal((await redefinir(segundo, "valida12345")).status, 400);
  });

  it("limite: 5 pedidos por IP por hora; por conta o limite é silencioso", async () => {
    const antes = mensagensEnviadas.filter((m) => m.to === c.prof.email).length;
    for (let i = 0; i < 3; i++) assert.equal((await pedir(c.prof.email)).status, 202);
    // os 3 e-mails saem em segundo plano: espera chegarem antes de zerar a lista
    for (let i = 0; i < 200 && mensagensEnviadas.filter((m) => m.to === c.prof.email).length < antes + 3; i++) {
      await new Promise((r) => setTimeout(r, 25));
    }
    mensagensEnviadas.length = 0;
    assert.equal((await pedir(c.prof.email)).status, 202, "4º pedido da conta: mesma resposta");
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(mensagensEnviadas.filter((m) => m.to === c.prof.email).length, 0, "mas não envia");
    assert.equal((await pedir("outro@ifpe.edu.br")).status, 202);
    const bloqueado = await pedir("mais.um@ifpe.edu.br");
    assert.equal(bloqueado.status, 429);
    assert.ok(Number(bloqueado.headers.get("retry-after")) > 0);
    assert.equal((await pedir("mais.dois@ifpe.edu.br")).status, 429);
  });

  it("sem e-mail configurado responde 503 explicando o caminho alternativo", async () => {
    process.env.MAIL_TRANSPORT = "";
    try {
      const r = await pedir(c.aluno.email);
      assert.equal(r.status, 503);
      assert.match(r.dados.error, /professor ou à Diretoria/);
    } finally {
      process.env.MAIL_TRANSPORT = "json";
    }
  });

  it("Diretoria trocando a senha de um Professor avisa o titular", async () => {
    const r = await api(`/users/${c.prof.id}/senha`, {
      metodo: "PATCH", token: c.tokenAdmin,
      body: { novaSenha: "senha123", senhaAtual: process.env.SEED_ADMIN_PASSWORD || "admin123" },
    });
    assert.equal(r.status, 204);
    const aviso = await esperarEmail(c.prof.email, /alterada/);
    assert.match(aviso.text, /redefinida por/);
    c.tokenProf = await login(c.prof.email, "senha123");
  });
});
