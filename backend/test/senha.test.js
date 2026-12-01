import { test } from "node:test";
import assert from "node:assert/strict";
import { problemaDaSenha, validarSenha } from "../src/utils/senha.js";

test("aceita senha com 8+ caracteres, letras e números", () => {
  assert.equal(problemaDaSenha("cavalo42"), null);
  assert.equal(problemaDaSenha("Ração-do-gado-2026"), null);
});

test("recusa curta, sem número, sem letra, conhecida, longa demais e com o e-mail", () => {
  assert.match(problemaDaSenha("abc1234"), /ao menos 8/);
  assert.match(problemaDaSenha(undefined), /ao menos 8/);
  assert.match(problemaDaSenha("somenteletras"), /letras e números/);
  assert.match(problemaDaSenha("1234567890123"), /letras e números/);
  assert.match(problemaDaSenha("Admin123"), /conhecida/);
  assert.match(problemaDaSenha("a1".repeat(37)), /no máximo 72/);
  assert.match(problemaDaSenha("ç1".repeat(25)), /no máximo 72/, "acento ocupa 2 bytes");
  assert.match(problemaDaSenha("joao.silva2026", { email: "joao.silva@ifpe.edu.br" }), /e-mail/);
  assert.equal(problemaDaSenha("zebra2026", { email: "ana@ifpe.edu.br" }), null, "parte curta do e-mail não conta");
});

test("validarSenha lança 400 com o motivo", () => {
  assert.throws(() => validarSenha("curta1"), (e) => e.statusCode === 400 && /8/.test(e.message));
  assert.doesNotThrow(() => validarSenha("valida2026"));
});
