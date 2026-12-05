import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, api, criarCenario } from "./apoio.js";
import { resolverOrigensCors } from "../../src/middlewares/seguranca.js";
import { resolverSegredo } from "../../src/utils/jwt.js";

// Sessão curta renovada pelo uso (#166, ADR 0012): os tokens abaixo são
// reassinados com horários do passado para simular o tempo passando.
describe("Integração: renovação da sessão no cookie", { skip: MOTIVO_SKIP }, () => {
  let c;
  const ORIGEM_DO_FRONT = resolverOrigensCors()[0];
  const SEGREDO = resolverSegredo();
  const agora = () => Math.floor(Date.now() / 1000);

  before(async () => {
    await iniciarApi();
    c = await criarCenario("Renova");
  });
  after(async () => {
    if (c) await c.limpar();
    await encerrarApi();
  });

  async function tokenComHorario({ iat, ini, validade = 7200 }) {
    const r = await api("/auth/login", { metodo: "POST", origem: ORIGEM_DO_FRONT, body: { email: c.aluno.email, senha: "senha123" } });
    const { sub, email, role, ver } = jwt.decode(r.sessao);
    return jwt.sign({ sub, email, role, ver, ini, iat, exp: iat + validade }, SEGREDO, { algorithm: "HS256" });
  }
  const cookieNovo = (r) => r.headers.getSetCookie().find((l) => l.startsWith("sisgep_sessao="));

  it("token novo não é trocado", async () => {
    const r = await api("/users/me", { cookie: await tokenComHorario({ iat: agora(), ini: agora() }) });
    assert.equal(r.status, 200);
    assert.equal(cookieNovo(r), undefined);
  });

  it("passada a metade da validade, a resposta traz um token novo com a mesma hora de login", async () => {
    const login = agora() - 4000;
    const r = await api("/users/me", { cookie: await tokenComHorario({ iat: login, ini: login }) });
    assert.equal(r.status, 200);
    assert.ok(cookieNovo(r), "deveria renovar o cookie");
    const novo = jwt.decode(r.sessao);
    assert.equal(novo.ini, login);
    assert.ok(novo.exp > agora() + 7000, "o token novo vale 2 h a partir de agora");
    assert.equal((await api("/users/me", { cookie: r.sessao })).status, 200);
  });

  it("depois do teto da sessão, não renova mais", async () => {
    const r = await api("/users/me", { cookie: await tokenComHorario({ iat: agora() - 4000, ini: agora() - 13 * 3600 }) });
    assert.equal(r.status, 200, "o token ainda vale até vencer");
    assert.equal(cookieNovo(r), undefined);
  });

  it("Bearer não é renovado", async () => {
    const r = await api("/users/me", { token: await tokenComHorario({ iat: agora() - 4000, ini: agora() - 4000 }) });
    assert.equal(r.status, 200);
    assert.equal(cookieNovo(r), undefined);
  });

  it("token vencido continua recusado", async () => {
    const r = await api("/users/me", { cookie: await tokenComHorario({ iat: agora() - 8000, ini: agora() - 8000 }) });
    assert.equal(r.status, 401);
  });
});
