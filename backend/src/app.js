import "dotenv/config";
import express from "express";
import cors from "cors";
import morgan from "morgan";
import apiRoutes from "./routes/index.js";
import { notFoundHandler, errorHandler } from "./middlewares/errorHandler.js";

/*
 * Monta a aplicação Express sem abrir porta. O index.js é quem chama
 * listen(); os testes de integração importam este arquivo e sobem a API numa
 * porta livre (listen(0)), sem precisar de um processo separado.
 */
const app = express();

app.disable("x-powered-by");

/* Atrás do Caddy, o IP do cliente vem no X-Forwarded-For. Sem confiar no
   proxy, todo mundo teria o IP do Caddy e o limite de tentativas por IP
   bloquearia o site inteiro. TRUST_PROXY: número de proxies na frente
   (padrão 1 em produção, nenhum fora dela), "true" ou "false". */
export function resolverTrustProxy(env = process.env) {
  const valor = (env.TRUST_PROXY ?? "").trim().toLowerCase();
  if (valor === "true") return true;
  if (valor === "false") return false;
  if (/^\d+$/.test(valor)) return Number(valor);
  return env.NODE_ENV === "production" ? 1 : false;
}
app.set("trust proxy", resolverTrustProxy());

const corsOrigins = (
  process.env.CORS_ORIGINS || "http://localhost:8080,http://127.0.0.1:5500"
)
  .split(",")
  .map((origem) => origem.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: corsOrigins,
    credentials: true,
    // O front lê o nome do arquivo baixado (relatórios/PDFs) deste header.
    exposedHeaders: ["Content-Disposition"],
  })
);

app.use(express.json());

if (process.env.NODE_ENV !== "test") {
  app.use(morgan(process.env.NODE_ENV === "production" ? "combined" : "dev"));
}

function health(_req, res) {
  res.json({ status: "ok", service: "gestao-uep-backend" });
}

// /health é usado pelo healthcheck do Docker; /api/health é o mesmo check
// atrás do prefixo da API (útil quando o proxy reverso só repassa /api).
app.get("/health", health);
app.get("/api/health", health);

app.use("/api", apiRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
