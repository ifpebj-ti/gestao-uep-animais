import morgan from "morgan";

/*
 * Log de acesso (uma linha por requisição). Em produção, cada linha passa
 * pelo Docker e pelo agente de observabilidade, que disputam a mesma CPU
 * fraca da VM; numa sala cheia são milhares de linhas por minuto, quase
 * todas de leituras que deram certo (loadtest/README.md, recomendação 2).
 *
 * LOG_ACESSO:
 * - "essencial" (padrão em produção): só erros (status 400 ou mais) e
 *   escritas (POST, PUT, PATCH, DELETE). Leituras que deram certo ficam de
 *   fora; elas continuam aparecendo nos traces da API (OpenTelemetry).
 * - "tudo" (padrão fora de produção): toda requisição, como antes. Serve
 *   para investigar um problema sem novo deploy: basta mudar o .env e
 *   reiniciar o backend.
 */
const MODOS = ["essencial", "tudo"];
const LEITURAS = new Set(["GET", "HEAD", "OPTIONS"]);

export function resolverModoLogAcesso(env = process.env) {
  const valor = (env.LOG_ACESSO ?? "").trim().toLowerCase();
  if (MODOS.includes(valor)) return valor;
  return env.NODE_ENV === "production" ? "essencial" : "tudo";
}

export function omitirDoLogDeAcesso(req, res, modo) {
  return modo === "essencial" && LEITURAS.has(req.method) && res.statusCode < 400;
}

export function logDeAcesso(env = process.env) {
  const modo = resolverModoLogAcesso(env);
  return morgan(env.NODE_ENV === "production" ? "combined" : "dev", {
    skip: (req, res) => omitirDoLogDeAcesso(req, res, modo),
  });
}
