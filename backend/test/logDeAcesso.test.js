import { test } from "node:test";
import assert from "node:assert/strict";
import { resolverModoLogAcesso, omitirDoLogDeAcesso, logDeAcesso } from "../src/middlewares/logDeAcesso.js";

test("modo do log de acesso: essencial em produção, tudo fora dela, ou o que LOG_ACESSO mandar", () => {
  assert.equal(resolverModoLogAcesso({ NODE_ENV: "production" }), "essencial");
  assert.equal(resolverModoLogAcesso({ NODE_ENV: "development" }), "tudo");
  assert.equal(resolverModoLogAcesso({}), "tudo");
  assert.equal(resolverModoLogAcesso({ NODE_ENV: "production", LOG_ACESSO: " Tudo " }), "tudo");
  assert.equal(resolverModoLogAcesso({ NODE_ENV: "development", LOG_ACESSO: "essencial" }), "essencial");
  // valor desconhecido cai no padrão do ambiente
  assert.equal(resolverModoLogAcesso({ NODE_ENV: "production", LOG_ACESSO: "nada" }), "essencial");
});

test("no modo essencial, só leitura que deu certo fica fora do log", () => {
  const omite = (method, statusCode, modo = "essencial") => omitirDoLogDeAcesso({ method }, { statusCode }, modo);
  assert.equal(omite("GET", 200), true);
  assert.equal(omite("HEAD", 304), true);
  assert.equal(omite("OPTIONS", 204), true);
  assert.equal(omite("GET", 401), false, "erro de leitura entra");
  assert.equal(omite("GET", 500), false);
  assert.equal(omite("POST", 201), false, "escrita entra");
  assert.equal(omite("PATCH", 200), false);
  assert.equal(omite("DELETE", 204), false);
  assert.equal(omite("GET", 200, "tudo"), false, "no modo tudo, entra tudo");
});

test("logDeAcesso devolve um middleware do Express", () => {
  assert.equal(typeof logDeAcesso({ NODE_ENV: "production" }), "function");
  assert.equal(logDeAcesso({}).length, 3);
});
