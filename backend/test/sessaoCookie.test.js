import { test } from "node:test";
import assert from "node:assert/strict";
import { signToken } from "../src/utils/jwt.js";
import {
  opcoesDoCookie,
  gravarCookieDeSessao,
  apagarCookieDeSessao,
  lerCookieDeSessao,
} from "../src/utils/sessaoCookie.js";

const PRODUCAO = { NODE_ENV: "production" };
const DEV = { NODE_ENV: "development" };

function respostaFalsa() {
  const chamadas = [];
  return {
    chamadas,
    cookie: (...args) => chamadas.push(["cookie", ...args]),
    clearCookie: (...args) => chamadas.push(["clearCookie", ...args]),
  };
}

test("em produção o cookie é __Host-, HttpOnly, Secure e SameSite=Strict", () => {
  const { nome, atributos } = opcoesDoCookie(PRODUCAO);
  assert.equal(nome, "__Host-sisgep_sessao");
  assert.deepEqual(atributos, { httpOnly: true, secure: true, sameSite: "strict", path: "/" });
});

test("fora de produção o cookie vai sem Secure e sem o prefixo __Host-", () => {
  const { nome, atributos } = opcoesDoCookie(DEV);
  assert.equal(nome, "sisgep_sessao");
  assert.equal(atributos.secure, false);
  assert.equal(atributos.httpOnly, true);
});

test("gravarCookieDeSessao faz o cookie vencer junto com o token", () => {
  const token = signToken({ sub: 1 });
  const res = respostaFalsa();
  gravarCookieDeSessao(res, token, PRODUCAO);
  const [[metodo, nome, valor, opcoes]] = res.chamadas;
  assert.equal(metodo, "cookie");
  assert.equal(nome, "__Host-sisgep_sessao");
  assert.equal(valor, token);
  const exp = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()).exp;
  assert.equal(opcoes.expires.getTime(), exp * 1000);
  assert.equal(opcoes.httpOnly, true);
});

test("apagarCookieDeSessao usa os mesmos atributos do cookie gravado", () => {
  const res = respostaFalsa();
  apagarCookieDeSessao(res, PRODUCAO);
  assert.deepEqual(res.chamadas, [["clearCookie", "__Host-sisgep_sessao", opcoesDoCookie(PRODUCAO).atributos]]);
});

test("lerCookieDeSessao acha o cookie da sessão entre outros", () => {
  const req = { headers: { cookie: "tema=escuro; sisgep_sessao=abc.def.ghi; outro=1" } };
  assert.equal(lerCookieDeSessao(req, DEV), "abc.def.ghi");
});

test("lerCookieDeSessao ignora cookie de nome parecido e cabeçalho ausente", () => {
  assert.equal(lerCookieDeSessao({ headers: { cookie: "xsisgep_sessao=a; sisgep_sessao_2=b" } }, DEV), null);
  assert.equal(lerCookieDeSessao({ headers: {} }, DEV), null);
  assert.equal(lerCookieDeSessao({ headers: { cookie: "sisgep_sessao=%E0%A4%A" } }, DEV), null);
});

test("lerCookieDeSessao em produção só aceita o nome com __Host-", () => {
  assert.equal(lerCookieDeSessao({ headers: { cookie: "sisgep_sessao=a" } }, PRODUCAO), null);
  assert.equal(lerCookieDeSessao({ headers: { cookie: "__Host-sisgep_sessao=a" } }, PRODUCAO), "a");
});
