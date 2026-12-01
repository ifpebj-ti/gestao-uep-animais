import { test } from "node:test";
import assert from "node:assert/strict";
import { descreverRota, ipDe, eventoDaRequisicao } from "../src/modules/auditoria/auditoria.service.js";
import { parsePaginacao } from "../src/utils/paginacao.js";

test("descreverRota: rota dentro de uma UEP", () => {
  assert.deepEqual(descreverRota("DELETE", "/api/ueps/3/animais/12"), {
    acao: "DELETE /api/ueps/:id/animais/:id", alvoTipo: "animais", alvoId: 12, uepId: 3,
  });
});

test("descreverRota: a própria UEP e criação com id devolvido", () => {
  assert.deepEqual(descreverRota("PATCH", "/api/ueps/7?x=1"), {
    acao: "PATCH /api/ueps/:id", alvoTipo: "ueps", alvoId: 7, uepId: 7,
  });
  assert.deepEqual(descreverRota("POST", "/api/users", 40), {
    acao: "POST /api/users", alvoTipo: "users", alvoId: 40, uepId: null,
  });
  assert.deepEqual(descreverRota("PATCH", "/api/users/5/senha"), {
    acao: "PATCH /api/users/:id/senha", alvoTipo: "senha", alvoId: null, uepId: null,
  });
});

test("ipDe e eventoDaRequisicao", () => {
  assert.equal(ipDe({ ip: "10.0.0.1" }), "10.0.0.1");
  assert.equal(ipDe({ socket: { remoteAddress: "::1" } }), "::1");
  assert.equal(ipDe({}), null);
  const ev = eventoDaRequisicao({ ip: "1.2.3.4", user: { id: 1, email: "a@b", role: "ADMIN" } }, "x", { alvoId: 2 });
  assert.deepEqual(ev, { usuarioId: 1, usuarioEmail: "a@b", usuarioRole: "ADMIN", acao: "x", ip: "1.2.3.4", alvoId: 2 });
  assert.equal(eventoDaRequisicao({}, "y").usuarioId, null);
});

test("parsePaginacao: padrão, teto e valores inválidos", () => {
  assert.deepEqual(parsePaginacao({}), { page: 1, limit: 20, offset: 0 });
  assert.deepEqual(parsePaginacao({ page: "3", limit: "10" }), { page: 3, limit: 10, offset: 20 });
  assert.throws(() => parsePaginacao({ limit: "101" }), /no máximo 100/);
  assert.throws(() => parsePaginacao({ page: "0" }), /page/);
  assert.throws(() => parsePaginacao({ limit: "abc" }), /limit/);
  assert.deepEqual(parsePaginacao({ limit: "" }, { padrao: 5, maximo: 5 }), { page: 1, limit: 5, offset: 0 });
});
