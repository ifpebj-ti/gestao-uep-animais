import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, api, criarCenario } from "./apoio.js";
import { resolverOrigensCors } from "../../src/middlewares/seguranca.js";

describe("Integração: sessão no cookie HttpOnly", { skip: MOTIVO_SKIP }, () => {
  let c;
  const ORIGEM_DO_FRONT = resolverOrigensCors()[0];

  before(async () => {
    await iniciarApi();
    c = await criarCenario("Cookie");
  });
  after(async () => {
    if (c) await c.limpar();
    await encerrarApi();
  });

  const entrar = () => api("/auth/login", { metodo: "POST", origem: ORIGEM_DO_FRONT, body: { email: c.aluno.email, senha: "senha123" } });

  it("login grava o cookie HttpOnly e SameSite=Strict e não devolve o token no corpo", async () => {
    const r = await entrar();
    assert.equal(r.status, 200);
    assert.equal(r.dados.token, undefined);
    assert.equal(r.dados.user.email, c.aluno.email);
    assert.ok(r.sessao);
    const cookie = r.headers.getSetCookie().find((l) => l.startsWith("sisgep_sessao="));
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Strict/i);
    assert.match(cookie, /Path=\//);
    assert.match(cookie, /Expires=/);
  });

  it("o cookie autentica as chamadas, como faz o navegador", async () => {
    const { sessao } = await entrar();
    const eu = await api("/users/me", { cookie: sessao });
    assert.equal(eu.status, 200);
    assert.equal(eu.dados.email, c.aluno.email);
    assert.equal((await api("/users/me", { cookie: "nao.e.um.jwt" })).status, 401);
  });

  it("escrita com cookie vinda de outra origem é recusada (CSRF)", async () => {
    const { sessao } = await entrar();
    const r = await api("/auth/logout", { metodo: "POST", cookie: sessao, origem: "https://site-malicioso.example" });
    assert.equal(r.status, 403);
    assert.equal((await api("/users/me", { cookie: sessao })).status, 200, "a sessão continua aberta");
  });

  it("logout apaga o cookie e encerra a sessão no servidor", async () => {
    const { sessao } = await entrar();
    const r = await api("/auth/logout", { metodo: "POST", cookie: sessao, origem: ORIGEM_DO_FRONT });
    assert.equal(r.status, 204);
    const apagado = r.headers.getSetCookie().find((l) => l.startsWith("sisgep_sessao="));
    assert.match(apagado, /Expires=Thu, 01 Jan 1970/);
    assert.equal((await api("/users/me", { cookie: sessao })).status, 401);
  });
});
