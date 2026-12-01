import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, api } from "./apoio.js";

describe("Integração: borda da API (cabeçalhos, CORS, rotas, health)", { skip: MOTIVO_SKIP }, () => {
  let base;
  before(async () => {
    base = await iniciarApi();
  });
  after(encerrarApi);

  it("CONS-13: respostas trazem os cabeçalhos de segurança", async () => {
    const r = await api("/health");
    assert.equal(r.headers.get("x-content-type-options"), "nosniff");
    assert.equal(r.headers.get("x-frame-options"), "DENY");
    assert.match(r.headers.get("content-security-policy"), /default-src 'none'/);
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.equal(r.headers.get("x-powered-by"), null);
  });

  it("CONS-34: health não expõe o nome do serviço; robots e security.txt", async () => {
    assert.deepEqual((await api("/health")).dados, { status: "ok" });
    const raiz = base.replace(/\/api$/, "");
    const robots = await fetch(`${raiz}/robots.txt`);
    assert.match(await robots.text(), /Disallow: \//);
    const sec = await fetch(`${raiz}/.well-known/security.txt`);
    assert.match(await sec.text(), /Contact: /);
  });

  it("CONS-37: preflight com max-age e origem desconhecida sem liberação", async () => {
    const pre = await fetch(`${base}/auth/login`, {
      method: "OPTIONS",
      headers: { Origin: "http://localhost:8080", "Access-Control-Request-Method": "POST" },
    });
    assert.equal(pre.headers.get("access-control-max-age"), "600");
    assert.equal(pre.headers.get("access-control-allow-origin"), "http://localhost:8080");
    const estranha = await fetch(`${base}/health`, { headers: { Origin: "https://atacante.example" } });
    assert.equal(estranha.headers.get("access-control-allow-origin"), null);
  });

  it("CONS-38: rotas não canônicas respondem 404", async () => {
    assert.equal((await api("/HEALTH")).status, 404);
    assert.equal((await api("/health/")).status, 404);
    assert.equal((await api("//health")).status, 404);
  });
});
