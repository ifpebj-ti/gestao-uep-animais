/*
 * Traces da API (#51, ADR 0017). É carregado antes do app, com
 * "node --import ./src/telemetria.js", porque as instrumentações precisam
 * se registrar antes de o Express e o pg serem importados.
 *
 * Sem OTEL_EXPORTER_OTLP_ENDPOINT não faz nada: fora da produção, e na
 * produção sem o agente de observabilidade, a API sobe como antes.
 *
 * Os spans vão para o agente (Alloy), na própria VM, que tira IP e query
 * string antes de enviar ao Grafana Cloud. As consultas SQL saem sem os
 * valores dos parâmetros (padrão da instrumentação do pg).
 */
import { register } from "node:module";

const ROTAS_IGNORADAS = ["/health", "/api/health"];

if (process.env.OTEL_EXPORTER_OTLP_ENDPOINT) {
  // só traces: métricas e logs são coletados pelo agente, de fora da API
  process.env.OTEL_METRICS_EXPORTER ??= "none";
  process.env.OTEL_LOGS_EXPORTER ??= "none";
  process.env.OTEL_SERVICE_NAME ??= "gestao-uep-backend";
  // atributos HTTP no formato estável (client.address, url.query...), que o agente sabe remover
  process.env.OTEL_SEMCONV_STABILITY_OPT_IN ??= "http";

  register("@opentelemetry/instrumentation/hook.mjs", import.meta.url);

  const { NodeSDK } = await import("@opentelemetry/sdk-node");
  const { HttpInstrumentation } = await import("@opentelemetry/instrumentation-http");
  const { ExpressInstrumentation } = await import("@opentelemetry/instrumentation-express");
  const { PgInstrumentation } = await import("@opentelemetry/instrumentation-pg");

  const sdk = new NodeSDK({
    instrumentations: [
      new HttpInstrumentation({
        // healthcheck do Docker a cada 30 s só geraria ruído
        ignoreIncomingRequestHook: (req) => ROTAS_IGNORADAS.includes((req.url || "").split("?")[0]),
      }),
      new ExpressInstrumentation(),
      new PgInstrumentation({ requireParentSpan: true }),
    ],
  });
  sdk.start();

  // envia os últimos spans antes de sair; o listener tira a saída padrão do
  // sinal, então a saída precisa ser explícita
  const encerrar = () => sdk.shutdown().catch(() => {}).finally(() => process.exit(0));
  process.once("SIGTERM", encerrar);
  process.once("SIGINT", encerrar);
}
