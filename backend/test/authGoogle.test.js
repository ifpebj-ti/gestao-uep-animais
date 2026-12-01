import { test } from "node:test";
import assert from "node:assert/strict";
import { criarVerificadorGoogle } from "../src/modules/auth/auth.service.js";

test("sem Client ID não há verificador (login com Google desligado)", () => {
  assert.equal(criarVerificadorGoogle(""), null);
  assert.equal(criarVerificadorGoogle(undefined), null);
});

test("com Client ID devolve a função que confere o token", () => {
  assert.equal(typeof criarVerificadorGoogle("cliente-de-teste.apps.googleusercontent.com"), "function");
});
