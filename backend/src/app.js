import "dotenv/config";
import express from "express";
import cors from "cors";
import apiRoutes from "./routes/index.js";
import { notFoundHandler, errorHandler } from "./middlewares/errorHandler.js";
import { cabecalhosDeSeguranca, conferirOrigem, rotasCanonicas, resolverOrigensCors, securityTxt } from "./middlewares/seguranca.js";
import { limiteGlobal } from "./middlewares/limiteGlobal.js";
import { logDeAcesso } from "./middlewares/logDeAcesso.js";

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

const corsOrigins = resolverOrigensCors();

app.use(cabecalhosDeSeguranca());
app.use(rotasCanonicas);
app.use(limiteGlobal);

app.use(
  cors({
    origin: corsOrigins,
    credentials: true,
    // O front lê o nome do arquivo baixado (relatórios/PDFs) deste header.
    exposedHeaders: ["Content-Disposition", "Retry-After"],
    // O navegador guarda o preflight por 10 min em vez de repetir a cada chamada.
    maxAge: 600,
  })
);
app.use(conferirOrigem(corsOrigins));

app.use(express.json());

if (process.env.NODE_ENV !== "test") {
  // em produção, só erros e escritas (LOG_ACESSO, ver logDeAcesso.js)
  app.use(logDeAcesso());
}

// Só o estado: o nome e a versão do serviço não precisam ser públicos (CONS-34).
function health(_req, res) {
  res.json({ status: "ok" });
}

// A API não tem nada para indexar; security.txt diz onde reportar falhas.
app.get("/robots.txt", (_req, res) => res.type("text/plain").send("User-agent: *\nDisallow: /\n"));
const SECURITY_TXT = securityTxt(
  process.env.SECURITY_CONTACT || "https://github.com/ifpebj-ti/gestao-uep-animais/security"
);
app.get("/.well-known/security.txt", (_req, res) => res.type("text/plain").send(SECURITY_TXT));

// /health é usado pelo healthcheck do Docker; /api/health é o mesmo check
// atrás do prefixo da API (útil quando o proxy reverso só repassa /api).
app.get("/health", health);
app.get("/api/health", health);

app.use("/api", apiRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
