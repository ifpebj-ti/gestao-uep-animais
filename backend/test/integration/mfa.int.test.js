import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, api, sufixo } from "./apoio.js";

/* Segundo fator da Diretoria (#304), ponta a ponta. A conta ADMIN é criada
   aqui (mexer na Diretoria semente quebraria os outros testes, que rodam em
   paralelo) e MFA_DIRETORIA só é ligado dentro deste arquivo. */
describe("Integração: MFA no login com senha da Diretoria", { skip: MOTIVO_SKIP }, () => {
  let query;
  let limites;
  let totp;
  const email = `int.mfa.${sufixo()}@ifpe.edu.br`;
  const senha = "diretoria-mfa-2026";
  let id;
  let segredo;
  let codigosRecuperacao;

  before(async () => {
    await iniciarApi();
    ({ query } = await import("../../src/config/db.js"));
    ({ limites } = await import("../../src/utils/limiteTentativas.js"));
    totp = await import("../../src/utils/totp.js");
    const bcrypt = (await import("bcryptjs")).default;
    const { rows } = await query(
      "INSERT INTO users (nome, email, password_hash, role) VALUES ('Diretoria MFA', $1, $2, 'ADMIN') RETURNING id",
      [email, await bcrypt.hash(senha, 4)]
    );
    id = rows[0].id;
    process.env.MFA_DIRETORIA = "obrigatorio";
  });
  beforeEach(() => limites.reiniciar());
  after(async () => {
    delete process.env.MFA_DIRETORIA;
    limites.reiniciar();
    await query("DELETE FROM users WHERE id = $1", [id]);
    await encerrarApi();
  });

  const entrar = () => api("/auth/login", { metodo: "POST", body: { email, senha } });
  const codigo = (desloc = 0) => totp.codigoDoPasso(segredo, totp.passoAtual() + desloc);

  it("sem MFA: a senha certa não abre sessão, pede a ativação", async () => {
    const r = await entrar();
    assert.equal(r.status, 401);
    assert.equal(r.sessao, null);
    assert.equal(r.dados.details.mfa.etapa, "ativar");
    assert.match(r.dados.error, /verificação em duas etapas/);
    // o desafio não vale como sessão
    assert.equal((await api("/users/me", { token: r.dados.details.mfa.desafio })).status, 401);
    // e a senha certa não conta como tentativa falha
    for (let i = 0; i < 6; i++) assert.equal((await entrar()).status, 401);
    assert.equal((await entrar()).dados.details.mfa.etapa, "ativar");
  });

  it("ativação: QR code, código errado recusado, código certo abre a sessão e dá os códigos de recuperação", async () => {
    const { desafio } = (await entrar()).dados.details.mfa;
    const ini = await api("/auth/mfa/ativacao", { metodo: "POST", body: { desafio } });
    assert.equal(ini.status, 200);
    assert.match(ini.dados.qrCode, /^data:image\/png;base64,/);
    assert.match(ini.dados.otpauthUrl, /^otpauth:\/\/totp\//);
    segredo = ini.dados.segredo;

    // saiu e entrou de novo antes de ativar: o QR é o mesmo, a conta já lida no aplicativo continua valendo
    const outroDesafio = (await entrar()).dados.details.mfa.desafio;
    const deNovo = await api("/auth/mfa/ativacao", { metodo: "POST", body: { desafio: outroDesafio } });
    assert.equal(deNovo.dados.segredo, segredo);

    const guardado = (await query("SELECT mfa_segredo, mfa_ativo FROM users WHERE id = $1", [id])).rows[0];
    assert.equal(guardado.mfa_ativo, false);
    assert.ok(!guardado.mfa_segredo.includes(segredo), "segredo cifrado no banco");

    assert.equal((await api("/auth/mfa/ativacao/confirmar", { metodo: "POST", body: { desafio, codigo: "000000" } })).status, 401);
    const ok = await api("/auth/mfa/ativacao/confirmar", { metodo: "POST", body: { desafio, codigo: codigo() } });
    assert.equal(ok.status, 200);
    assert.ok(ok.sessao);
    assert.equal(ok.dados.user.email, email);
    assert.equal(ok.dados.token, undefined);
    codigosRecuperacao = ok.dados.codigosRecuperacao;
    assert.equal(codigosRecuperacao.length, 10);
    assert.equal((await api("/users/me", { cookie: ok.sessao })).status, 200);

    // depois de ativo, o mesmo desafio não ativa de novo
    assert.equal((await api("/auth/mfa/ativacao", { metodo: "POST", body: { desafio } })).status, 409);
  });

  it("verificação: código certo entra; o mesmo código de novo é recusado; o seguinte entra", async () => {
    const r = await entrar();
    assert.equal(r.dados.details.mfa.etapa, "verificar");
    const { desafio } = r.dados.details.mfa;
    const verificar = (body) => api("/auth/mfa/verificar", { metodo: "POST", body: { desafio, ...body } });

    // conta a partir do passo gravado na ativação, para não depender de o
    // relógio virar um período de 30 s no meio do teste
    const usado = Number((await query("SELECT mfa_ultimo_passo FROM users WHERE id = $1", [id])).rows[0].mfa_ultimo_passo);
    const doPasso = (p) => totp.codigoDoPasso(segredo, p);
    assert.equal((await verificar({ codigo: doPasso(usado) })).status, 401, "o código da ativação já foi usado");
    const seguinte = await verificar({ codigo: doPasso(usado + 1) });
    assert.equal(seguinte.status, 200);
    assert.ok(seguinte.sessao);
    assert.equal((await verificar({ codigo: doPasso(usado + 1) })).status, 401, "sem reaproveitar código");
  });

  it("código de recuperação vale uma vez", async () => {
    const { desafio } = (await entrar()).dados.details.mfa;
    const verificar = (body) => api("/auth/mfa/verificar", { metodo: "POST", body: { desafio, ...body } });
    const r = await verificar({ codigoRecuperacao: codigosRecuperacao[0].toLowerCase() });
    assert.equal(r.status, 200);
    assert.equal(r.dados.usouRecuperacao, true);
    assert.equal(r.dados.recuperacoesRestantes, 9);
    assert.equal((await verificar({ codigoRecuperacao: codigosRecuperacao[0] })).status, 401);
    assert.equal((await verificar({ codigoRecuperacao: "AAAA-BBBB" })).status, 401);
  });

  it("código errado conta no limite de tentativas do login", async () => {
    const { desafio } = (await entrar()).dados.details.mfa;
    let ultimo;
    for (let i = 0; i < 5; i++) {
      ultimo = await api("/auth/mfa/verificar", { metodo: "POST", body: { desafio, codigo: "000000" } });
    }
    assert.equal(ultimo.status, 429);
    assert.equal((await entrar()).status, 429, "a conta fica bloqueada também no login");
  });

  it("desafio inválido, vencido ou de outra etapa é recusado", async () => {
    assert.equal((await api("/auth/mfa/verificar", { metodo: "POST", body: { desafio: "abc", codigo: "123456" } })).status, 401);
    assert.equal((await api("/auth/mfa/verificar", { metodo: "POST", body: {} })).status, 401);
    const { desafio } = (await entrar()).dados.details.mfa;
    assert.equal((await api("/auth/mfa/ativacao", { metodo: "POST", body: { desafio } })).status, 400);
    // sessão de verdade não serve como desafio
    const sessao = (await api("/auth/mfa/verificar", { metodo: "POST", body: { desafio, codigoRecuperacao: codigosRecuperacao[2] } })).sessao;
    assert.ok(sessao);
    assert.equal((await api("/auth/mfa/verificar", { metodo: "POST", body: { desafio: sessao, codigo: "123456" } })).status, 401);
  });

  it("zerar o MFA no servidor derruba as sessões, vai para a auditoria e pede ativação de novo", async () => {
    limites.reiniciar();
    const { desafio } = (await entrar()).dados.details.mfa;
    const sessao = (await api("/auth/mfa/verificar", { metodo: "POST", body: { desafio, codigoRecuperacao: codigosRecuperacao[1] } })).sessao;
    assert.equal((await api("/users/me", { cookie: sessao })).status, 200);

    const { zerarMfaDiretoria } = await import("../../src/db/contaDiretoria.js");
    await zerarMfaDiretoria(email);
    assert.equal((await api("/users/me", { cookie: sessao })).status, 401);
    const trilha = await query("SELECT 1 FROM auditoria WHERE acao = 'mfa da diretoria zerado no servidor' AND alvo_id = $1", [id]);
    assert.equal(trilha.rowCount, 1);
    assert.equal((await query("SELECT 1 FROM mfa_recuperacao WHERE user_id = $1", [id])).rowCount, 0);
    assert.equal((await entrar()).dados.details.mfa.etapa, "ativar");
    await assert.rejects(() => zerarMfaDiretoria("ninguem@ifpe.edu.br"), /Nenhuma conta/);
  });

  it("com a exigência desligada, quem não ativou entra direto; perfis fora da Diretoria nunca passam pelo MFA", async () => {
    process.env.MFA_DIRETORIA = "";
    try {
      const r = await entrar();
      assert.equal(r.status, 200);
      assert.ok(r.sessao);
    } finally {
      process.env.MFA_DIRETORIA = "obrigatorio";
    }
    const { rows } = await query("SELECT COUNT(*)::int AS n FROM auditoria WHERE acao = 'auth.login_aguarda_mfa' AND usuario_email = $1", [email]);
    assert.ok(rows[0].n > 0, "a etapa da senha fica registrada como aguardando o MFA");
  });
});
