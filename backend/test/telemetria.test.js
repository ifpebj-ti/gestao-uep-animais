import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

/* Traces da API (#51). O módulo é carregado com --import, como no
   Dockerfile, num processo separado, e os spans chegam a um receptor OTLP
   falso, no lugar do agente (Alloy). */

const BACKEND = fileURLToPath(new URL("..", import.meta.url));

// App mínimo, passado pela entrada padrão: um arquivo em test/ seria rodado
// pelo node --test como teste, e um script em -e iria parar nos atributos do
// span (process.command_args).
// Encerra pelo SIGTERM, como o Docker faz, o que obriga o telemetria.js a
// enviar os spans antes de sair.
const APP = `
import express from "express";

const app = express();
app.get("/health", (_req, res) => res.send("ok"));
app.get("/x", (_req, res) => res.send("ok"));

const servidor = app.listen(0, async () => {
  const base = "http://127.0.0.1:" + servidor.address().port;
  await fetch(base + "/health");
  await fetch(base + "/x?email=fulano@ifpe.edu.br");
  servidor.close(() => process.emit("SIGTERM"));
});
`;

/** Sobe um receptor OTLP/HTTP e devolve { endpoint, recebido(), fechar() }. */
async function receptorOtlp() {
  const corpos = [];
  const servidor = createServer((req, res) => {
    const partes = [];
    req.on("data", (p) => partes.push(p));
    req.on("end", () => {
      if (req.url === "/v1/traces") corpos.push(Buffer.concat(partes));
      res.writeHead(200, { "content-type": "application/x-protobuf" }).end();
    });
  });
  await new Promise((ok) => servidor.listen(0, "127.0.0.1", ok));
  return {
    endpoint: `http://127.0.0.1:${servidor.address().port}`,
    // o corpo é protobuf; os textos dos atributos aparecem nele como estão
    recebido: () => Buffer.concat(corpos).toString("latin1"),
    fechar: () => new Promise((ok) => servidor.close(ok)),
  };
}

function rodar(env) {
  const base = { ...process.env };
  delete base.OTEL_EXPORTER_OTLP_ENDPOINT;
  return new Promise((ok, falha) => {
    const filho = spawn(process.execPath, ["--import", "./src/telemetria.js", "--input-type=module"], {
      cwd: BACKEND,
      env: { ...base, ...env },
    });
    let erro = "";
    filho.stderr.on("data", (p) => (erro += p));
    const limite = setTimeout(() => filho.kill(), 30_000);
    filho.on("error", falha);
    filho.stdin.end(APP);
    filho.on("exit", (status) => {
      clearTimeout(limite);
      ok({ status, erro });
    });
  });
}

test("com OTEL_EXPORTER_OTLP_ENDPOINT, envia os spans da API ao sair e ignora o /health", async () => {
  const receptor = await receptorOtlp();
  try {
    const r = await rodar({ OTEL_EXPORTER_OTLP_ENDPOINT: receptor.endpoint });
    assert.equal(r.status, 0, r.erro);
    const spans = receptor.recebido();
    assert.ok(spans.includes("gestao-uep-backend"), "o serviço deveria se identificar");
    assert.ok(spans.includes("/x"), "a requisição a /x deveria virar span");
    assert.ok(!spans.includes("/health"), "o healthcheck não deveria virar span");
  } finally {
    await receptor.fechar();
  }
});

test("sem OTEL_EXPORTER_OTLP_ENDPOINT, não envia nada e a aplicação roda igual", async () => {
  const receptor = await receptorOtlp();
  try {
    const r = await rodar({ OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: `${receptor.endpoint}/v1/traces` });
    assert.equal(r.status, 0, r.erro);
    assert.equal(receptor.recebido(), "");
  } finally {
    await receptor.fechar();
  }
});
