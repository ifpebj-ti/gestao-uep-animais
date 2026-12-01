import { test } from "node:test";
import assert from "node:assert/strict";
import { validarTransicao, mesesEntre, TRANSICOES } from "../src/modules/animais/animais.estados.js";

const hoje = "2026-12-01";
const status = (e) => e?.statusCode;
const tentar = (fn) => {
  try {
    return fn();
  } catch (e) {
    return status(e);
  }
};

test("mesesEntre conta meses completos", () => {
  assert.equal(mesesEntre("2026-01-15", "2026-07-15"), 6);
  assert.equal(mesesEntre("2026-01-15", "2026-07-14"), 5);
  assert.equal(mesesEntre("2025-12-01", "2026-12-01"), 12);
});

test("transições normais passam sem justificativa", () => {
  assert.equal(validarTransicao({ status_reprodutivo: "VAZIA" }, { status_reprodutivo: "PRENHE" }, { role: "TECNICO", hoje }), null);
  assert.equal(validarTransicao({ status_reprodutivo: "PRENHE" }, { status_reprodutivo: "PRENHE" }, { role: "TECNICO", hoje }), null, "mesmo status");
  assert.equal(validarTransicao({ status_reprodutivo: "LACTANTE" }, { status_reprodutivo: "DESCARTE" }, { role: "TECNICO", hoje }), null);
  assert.deepEqual(TRANSICOES.DESCARTE, []);
});

test("sair do DESCARTE e transições fora da tabela exigem Professor/Diretoria com justificativa", () => {
  const descarte = { status_reprodutivo: "DESCARTE", motivo_indisponibilidade: "DESCARTE" };
  assert.equal(tentar(() => validarTransicao(descarte, { status_reprodutivo: "VAZIA" }, { role: "PROFESSOR", hoje })), 400);
  assert.equal(tentar(() => validarTransicao(descarte, { status_reprodutivo: "VAZIA" }, { role: "TECNICO", justificativa: "lançado por engano", hoje })), 400);
  assert.equal(validarTransicao(descarte, { status_reprodutivo: "VAZIA" }, { role: "PROFESSOR", justificativa: "lançado por engano", hoje }), "lançado por engano");
  assert.equal(tentar(() => validarTransicao({ status_reprodutivo: "PRENHE" }, { status_reprodutivo: "NAO_APLICAVEL" }, { role: "ADMIN", hoje })), 400);
  assert.equal(tentar(() => validarTransicao(descarte, { status_reprodutivo: "VAZIA" }, { role: "ADMIN", justificativa: "curta", hoje })), 400);
});

test("óbito e venda encerram o registro; só a Diretoria corrige", () => {
  const morto = { status_reprodutivo: "VAZIA", disponivel: false, motivo_indisponibilidade: "OBITO" };
  assert.equal(tentar(() => validarTransicao(morto, { status_reprodutivo: "PRENHE" }, { role: "PROFESSOR", hoje })), 400);
  assert.equal(tentar(() => validarTransicao(morto, { motivo_indisponibilidade: null }, { role: "PROFESSOR", justificativa: "registrado errado", hoje })), 400);
  assert.equal(tentar(() => validarTransicao(morto, { disponivel: true }, { role: "TECNICO", hoje })), 400);
  assert.equal(validarTransicao(morto, { disponivel: false, motivo_indisponibilidade: "OBITO" }, { role: "TECNICO", hoje }), null, "reenviar o mesmo estado");
  assert.equal(validarTransicao(morto, { motivo_indisponibilidade: null }, { role: "ADMIN", justificativa: "registrado no animal errado", hoje }), "registrado no animal errado");
  const vendido = { status_reprodutivo: "NAO_APLICAVEL", disponivel: false, motivo_indisponibilidade: "VENDIDO" };
  assert.equal(tentar(() => validarTransicao(vendido, { disponivel: true }, { role: "PROFESSOR", hoje })), 400);
});

test("prenhe/lactante exigem idade mínima pela data de nascimento", () => {
  assert.equal(tentar(() => validarTransicao({ status_reprodutivo: "EM_CRESCIMENTO", data_nascimento: "2026-10-01" }, { status_reprodutivo: "PRENHE" }, { role: "TECNICO", hoje })), 400);
  assert.equal(tentar(() => validarTransicao({}, { status_reprodutivo: "LACTANTE", data_nascimento: "2026-09-01" }, { hoje })), 400);
  assert.equal(validarTransicao({ status_reprodutivo: "VAZIA", data_nascimento: "2024-01-01" }, { status_reprodutivo: "PRENHE" }, { role: "TECNICO", hoje }), null);
  assert.equal(validarTransicao({}, { status_reprodutivo: "PRENHE" }, { hoje }), null, "sem data de nascimento não há como conferir");
});
