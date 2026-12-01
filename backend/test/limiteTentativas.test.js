import { test } from "node:test";
import assert from "node:assert/strict";
import { JanelaDeFalhas } from "../src/utils/limiteTentativas.js";
import { resolverTrustProxy } from "../src/app.js";

function relogio() {
  let t = 1_000_000;
  return { agora: () => t, andar: (ms) => (t += ms) };
}

test("bloqueia na N-ésima falha dentro da janela e libera depois", () => {
  const r = relogio();
  const j = new JanelaDeFalhas({ maximo: 3, janelaMs: 60_000, bloqueioMs: 10_000, agora: r.agora });
  assert.equal(j.registrarFalha("a"), 0);
  assert.equal(j.registrarFalha("a"), 0);
  assert.equal(j.segundosBloqueado("a"), 0);
  assert.equal(j.registrarFalha("a"), 10);
  assert.equal(j.segundosBloqueado("a"), 10);
  assert.equal(j.segundosBloqueado("b"), 0, "outra chave não é afetada");
  r.andar(10_001);
  assert.equal(j.segundosBloqueado("a"), 0);
});

test("falhas fora da janela não acumulam", () => {
  const r = relogio();
  const j = new JanelaDeFalhas({ maximo: 2, janelaMs: 1000, bloqueioMs: 5000, agora: r.agora });
  j.registrarFalha("a");
  r.andar(1500);
  assert.equal(j.registrarFalha("a"), 0);
});

test("bloqueios seguidos dobram até o teto e o sucesso zera as falhas", () => {
  const r = relogio();
  const j = new JanelaDeFalhas({ maximo: 1, janelaMs: 60_000, bloqueioMs: 1000, bloqueioMaximoMs: 3000, agora: r.agora });
  assert.equal(j.registrarFalha("a"), 1);
  r.andar(1001);
  assert.equal(j.registrarFalha("a"), 2);
  r.andar(2001);
  assert.equal(j.registrarFalha("a"), 3, "4 s passaria do teto de 3 s");

  const k = new JanelaDeFalhas({ maximo: 2, janelaMs: 60_000, bloqueioMs: 1000, agora: r.agora });
  k.registrarFalha("x");
  k.limpar("x");
  assert.equal(k.registrarFalha("x"), 0);
  k.limpar("ninguem");
});

test("histórico some depois de um dia sem falhas e reiniciar limpa tudo", () => {
  const r = relogio();
  const j = new JanelaDeFalhas({ maximo: 1, janelaMs: 60_000, bloqueioMs: 1000, agora: r.agora });
  j.registrarFalha("a");
  r.andar(25 * 60 * 60 * 1000);
  assert.equal(j.segundosBloqueado("a"), 0);
  assert.equal(j.registrarFalha("a"), 1, "voltou ao primeiro nível de bloqueio");
  j.reiniciar();
  assert.equal(j.segundosBloqueado("a"), 0);
});

test("resolverTrustProxy", () => {
  assert.equal(resolverTrustProxy({ NODE_ENV: "production" }), 1);
  assert.equal(resolverTrustProxy({}), false);
  assert.equal(resolverTrustProxy({ TRUST_PROXY: "2" }), 2);
  assert.equal(resolverTrustProxy({ TRUST_PROXY: "true" }), true);
  assert.equal(resolverTrustProxy({ TRUST_PROXY: "false", NODE_ENV: "production" }), false);
});
