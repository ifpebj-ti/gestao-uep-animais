import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, api, login, criarCenario, sufixo } from "./apoio.js";

/*
 * Login com Google ponta a ponta. Não há como gerar um ID token real do
 * Google no CI, então o verificador de assinatura é trocado por um falso que
 * devolve o payload que cada teste quer (definirVerificadorGoogle). Todo o
 * resto (domínio institucional, criação pendente, vínculo, token) é o real.
 */
describe("Integração: login com Google", { skip: MOTIVO_SKIP }, () => {
  let c;
  let definirVerificadorGoogle;
  const criados = [];

  before(async () => {
    await iniciarApi();
    ({ definirVerificadorGoogle } = await import("../../src/modules/auth/auth.service.js"));
    c = await criarCenario("Google");
  });

  afterEach(() => definirVerificadorGoogle(undefined));

  after(async () => {
    const { query } = await import("../../src/config/db.js");
    if (criados.length) await query("DELETE FROM users WHERE email = ANY($1::text[])", [criados]);
    if (c) await c.limpar();
    await encerrarApi();
  });

  const google = (credential = "credencial-de-teste") =>
    api("/auth/google", { metodo: "POST", body: { credential } });

  function aceitar(payload) {
    definirVerificadorGoogle(async (credential) => {
      assert.equal(credential, "credencial-de-teste");
      return payload;
    });
  }

  it("sem GOOGLE_CLIENT_ID configurado responde 400 explicando", async () => {
    definirVerificadorGoogle(null);
    const r = await google();
    assert.equal(r.status, 400);
    assert.match(r.dados.error, /não está configurado/);
  });

  it("sem credential responde 400", async () => {
    aceitar({});
    assert.equal((await api("/auth/google", { metodo: "POST", body: {} })).status, 400);
  });

  it("assinatura inválida ou expirada responde 401", async () => {
    definirVerificadorGoogle(async () => {
      throw new Error("Token used too late");
    });
    const r = await google();
    assert.equal(r.status, 401);
    assert.match(r.dados.error, /inválido ou expirado/);
  });

  it("e-mail não verificado pelo Google responde 401", async () => {
    aceitar({ email: `nv.${sufixo()}@ifpe.edu.br`, email_verified: false, sub: "g-nv" });
    assert.equal((await google()).status, 401);
  });

  it("payload vazio responde 401", async () => {
    aceitar(null);
    assert.equal((await google()).status, 401);
  });

  it("e-mail fora do IFPE responde 403 e não cria conta", async () => {
    const email = `fora.${sufixo()}@gmail.com`;
    aceitar({ email, email_verified: true, sub: `g-${sufixo()}`, name: "Fora" });
    const r = await google();
    assert.equal(r.status, 403);
    const { query } = await import("../../src/config/db.js");
    assert.equal((await query("SELECT 1 FROM users WHERE email = $1", [email])).rowCount, 0);
  });

  it("primeiro acesso com e-mail institucional cria Professor pendente (202, sem token)", async () => {
    const email = `novo.${sufixo()}@ifpe.edu.br`;
    criados.push(email);
    aceitar({ email: email.toUpperCase(), email_verified: true, sub: `g-${sufixo()}`, name: "Novo Professor" });

    const r = await google();
    assert.equal(r.status, 202);
    assert.equal(r.dados.pendente, true);
    assert.equal(r.dados.token, undefined);

    const { query } = await import("../../src/config/db.js");
    const { rows } = await query("SELECT role, ativo, google_id, password_hash FROM users WHERE email = $1", [email]);
    assert.equal(rows[0].role, "PROFESSOR");
    assert.equal(rows[0].ativo, false);
    assert.ok(rows[0].google_id);
    assert.equal(rows[0].password_hash, null);

    // tentar de novo continua pendente, sem duplicar a conta
    assert.equal((await google()).status, 202);
    assert.equal((await query("SELECT 1 FROM users WHERE email = $1", [email])).rowCount, 1);

    // conta só do Google não entra por senha
    const porSenha = await api("/auth/login", { metodo: "POST", body: { email, senha: "qualquer123" } });
    assert.equal(porSenha.status, 401);

    // mesmo depois de aprovada, a conta sem senha é orientada a usar o Google
    await query("UPDATE users SET ativo = true WHERE email = $1", [email]);
    const aprovada = await api("/auth/login", { metodo: "POST", body: { email, senha: "qualquer123" } });
    assert.equal(aprovada.status, 401);
    assert.match(aprovada.dados.error, /Google/);
    const entrou = await google();
    assert.equal(entrou.status, 200);
    assert.ok(entrou.dados.token);
  });

  it("conta já cadastrada e ativa entra com token e fica vinculada ao Google", async () => {
    const sub = `g-${sufixo()}`;
    aceitar({ email: c.prof.email, email_verified: true, sub, name: "Prof" });

    const r = await google();
    assert.equal(r.status, 200);
    assert.ok(r.dados.token);
    assert.equal(r.dados.user.email, c.prof.email);
    assert.equal(r.dados.user.role, "PROFESSOR");
    assert.equal((await api("/users/me", { token: r.dados.token })).status, 200);

    const { query } = await import("../../src/config/db.js");
    const { rows } = await query("SELECT google_id FROM users WHERE id = $1", [c.prof.id]);
    assert.equal(rows[0].google_id, sub);

    // segundo login com o vínculo já feito
    assert.equal((await google()).status, 200);
    // a senha da conta continua funcionando
    assert.ok(await login(c.prof.email, "senha123"));
  });

  it("conta desativada pela Diretoria não recebe token pelo Google", async () => {
    const email = `int.gdesat.${sufixo()}@ifpe.edu.br`;
    const criado = await api("/users", {
      metodo: "POST", token: c.tokenProf,
      body: { nome: "Desativado", email, senha: "senha123", role: "TECNICO" },
    });
    assert.equal(criado.status, 201);
    await api(`/users/${criado.dados.id}`, { metodo: "PATCH", token: c.tokenProf, body: { ativo: false } });

    aceitar({ email, email_verified: true, sub: `g-${sufixo()}` });
    const r = await google();
    assert.equal(r.status, 202);
    assert.equal(r.dados.token, undefined);

    await api(`/users/${criado.dados.id}`, { metodo: "DELETE", token: c.tokenProf });
  });
});
