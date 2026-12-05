import { test } from "node:test";
import assert from "node:assert/strict";
import { validarNovaDiretoria } from "../src/db/contaDiretoria.js";

const SENHA = "Diretoria-2026-forte";

test("validarNovaDiretoria: exige nome sem HTML, e-mail institucional e senha da política", () => {
  assert.deepEqual(validarNovaDiretoria({ nome: " Ana ", email: " Ana@IFPE.edu.br ", senha: SENHA }), {
    nome: "Ana",
    email: "ana@ifpe.edu.br",
  });
  assert.throws(() => validarNovaDiretoria({ nome: "", email: "ana@ifpe.edu.br", senha: SENHA }), /nome/);
  assert.throws(() => validarNovaDiretoria({ nome: "<b>Ana</b>", email: "ana@ifpe.edu.br", senha: SENHA }), /HTML/);
  assert.throws(() => validarNovaDiretoria({ nome: "Ana", email: "ana@gmail.com", senha: SENHA }), /institucional/);
  assert.throws(() => validarNovaDiretoria({ nome: "Ana", email: "", senha: SENHA }), /e-mail/);
  assert.throws(() => validarNovaDiretoria({ nome: "Ana", email: "ana@ifpe.edu.br", senha: "123" }));
});
