import { test } from "node:test";
import assert from "node:assert/strict";
import { signToken, verifyToken } from "../src/utils/jwt.js";

test("signToken gera um token que verifyToken consegue decodificar", () => {
  const payload = { sub: "user-1", role: "ADMIN" };
  const token = signToken(payload);

  assert.equal(typeof token, "string");
  assert.ok(token.split(".").length === 3, "deve ter formato JWT (header.payload.signature)");

  const decoded = verifyToken(token);
  assert.equal(decoded.sub, payload.sub);
  assert.equal(decoded.role, payload.role);
});

test("verifyToken rejeita token invalido", () => {
  assert.throws(() => verifyToken("token.invalido.aqui"));
});

test("resolverSegredo: em producao exige JWT_SECRET e recusa o valor de exemplo", async () => {
  const { resolverSegredo, SEGREDO_PADRAO } = await import("../src/utils/jwt.js");
  assert.throws(() => resolverSegredo({ NODE_ENV: "production" }), /JWT_SECRET/);
  assert.throws(
    () => resolverSegredo({ NODE_ENV: "production", JWT_SECRET: SEGREDO_PADRAO }),
    /JWT_SECRET/
  );
  assert.equal(resolverSegredo({ NODE_ENV: "production", JWT_SECRET: "abc123forte" }), "abc123forte");
});

test("resolverSegredo: fora de producao usa o padrao quando nao ha JWT_SECRET", async () => {
  const { resolverSegredo, SEGREDO_PADRAO } = await import("../src/utils/jwt.js");
  assert.equal(resolverSegredo({}), SEGREDO_PADRAO);
  assert.equal(resolverSegredo({ NODE_ENV: "development", JWT_SECRET: "x" }), "x");
});

test("verifyToken só aceita HS256 (algoritmo fixo)", async () => {
  const jwt = (await import("jsonwebtoken")).default;
  const { resolverSegredo } = await import("../src/utils/jwt.js");
  const segredo = resolverSegredo();
  const hs512 = jwt.sign({ sub: 1 }, segredo, { algorithm: "HS512" });
  assert.throws(() => verifyToken(hs512), /invalid algorithm/);
  const semAssinatura = jwt.sign({ sub: 1 }, null, { algorithm: "none" });
  assert.throws(() => verifyToken(semAssinatura));
});

test("tokenDeSessao leva a versão de sessão da conta", async () => {
  const { tokenDeSessao } = await import("../src/utils/jwt.js");
  assert.equal(verifyToken(tokenDeSessao({ id: 1, email: "a", role: "ADMIN", sessao_versao: 4 })).ver, 4);
  assert.equal(verifyToken(tokenDeSessao({ id: 1, email: "a", role: "ADMIN" })).ver, 0);
});

test("resolverSegredo: em produção avisa quando o segredo é curto", async () => {
  const { resolverSegredo } = await import("../src/utils/jwt.js");
  const avisos = [];
  const original = console.warn;
  console.warn = (m) => avisos.push(m);
  try {
    assert.equal(resolverSegredo({ NODE_ENV: "production", JWT_SECRET: "curto-demais" }), "curto-demais");
    resolverSegredo({ NODE_ENV: "production", JWT_SECRET: "x".repeat(32) });
  } finally {
    console.warn = original;
  }
  assert.equal(avisos.length, 1);
  assert.match(avisos[0], /menos de 32/);
});
