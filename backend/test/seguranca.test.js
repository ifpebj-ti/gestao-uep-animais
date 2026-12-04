import { test } from "node:test";
import assert from "node:assert/strict";
import { conferirOrigem, resolverOrigensCors, rotasCanonicas, cabecalhosDeSeguranca, securityTxt } from "../src/middlewares/seguranca.js";

test("CORS_ORIGINS: padrão local, lista válida e erros na subida", () => {
  assert.deepEqual(resolverOrigensCors({}), ["http://localhost:8080", "http://127.0.0.1:5500"]);
  assert.deepEqual(resolverOrigensCors({ CORS_ORIGINS: "https://uepanimais.me, http://localhost:8080/" }), [
    "https://uepanimais.me",
    "http://localhost:8080",
  ]);
  assert.throws(() => resolverOrigensCors({ NODE_ENV: "production" }), /obrigatório em produção/);
  assert.throws(() => resolverOrigensCors({ CORS_ORIGINS: "*" }), /inválida/);
  assert.throws(() => resolverOrigensCors({ CORS_ORIGINS: "https://a.b/caminho" }), /sem caminho/);
  assert.throws(() => resolverOrigensCors({ CORS_ORIGINS: "ftp://a.b" }), /sem caminho/);
});

test("rotasCanonicas recusa maiúsculas, barra final e barra dupla", () => {
  const passa = (path) => {
    let erro;
    rotasCanonicas({ path }, {}, (e) => (erro = e));
    return erro ? erro.statusCode : 200;
  };
  assert.equal(passa("/api/ueps"), 200);
  assert.equal(passa("/"), 200);
  assert.equal(passa("/api/UEPS"), 404);
  assert.equal(passa("/api/ueps/"), 404);
  assert.equal(passa("/api//ueps"), 404);
});

test("cabeçalhos: HSTS só em produção", () => {
  const cabecalhos = (producao) => {
    const h = {};
    cabecalhosDeSeguranca(producao)({}, { set: (obj, v) => (typeof obj === "string" ? (h[obj] = v) : Object.assign(h, obj)) }, () => {});
    return h;
  };
  const dev = cabecalhos(false);
  assert.equal(dev["X-Content-Type-Options"], "nosniff");
  assert.equal(dev["X-Frame-Options"], "DENY");
  assert.equal(dev["Strict-Transport-Security"], undefined);
  assert.match(cabecalhos(true)["Strict-Transport-Security"], /max-age=31536000/);
});

test("securityTxt tem contato e validade de um ano", () => {
  const txt = securityTxt("mailto:seg@ifpe.edu.br", new Date("2026-01-01T00:00:00Z"));
  assert.match(txt, /Contact: mailto:seg@ifpe.edu.br/);
  assert.match(txt, /Expires: 2027-01-01T00:00:00.000Z/);
});

test("conferirOrigem recusa escrita vinda de outra origem e deixa o resto passar", () => {
  const meio = conferirOrigem(["https://uepanimais.me"]);
  const rodar = (method, origin) => {
    let erro = "não chamou next";
    meio({ method, headers: origin ? { origin } : {} }, {}, (e) => { erro = e; });
    return erro;
  };
  assert.equal(rodar("POST", "https://uepanimais.me"), undefined);
  assert.equal(rodar("DELETE"), undefined, "sem Origin (curl, scripts) passa");
  assert.equal(rodar("GET", "https://outro.site"), undefined, "leitura não muda nada");
  assert.equal(rodar("OPTIONS", "https://outro.site"), undefined, "o preflight fica com o CORS");
  for (const metodo of ["POST", "PUT", "PATCH", "DELETE"]) {
    const erro = rodar(metodo, "https://outro.site");
    assert.equal(erro?.statusCode, 403, metodo);
  }
  assert.equal(rodar("POST", "null")?.statusCode, 403, "Origin null (iframe sandbox, arquivo local) é recusada");
});
