import { ApiError } from "../utils/ApiError.js";

/*
 * Defesas na borda da API, independentes do proxy (CONS-13, CONS-37, CONS-38).
 * O Caddy também deve mandar os cabeçalhos do front; estes valem para a API
 * mesmo se ela for exposta sem ele.
 */

/* A API só responde JSON e arquivos: nada nela deve ser renderizado em
   frame, executar script ou ficar em cache compartilhado. */
export function cabecalhosDeSeguranca(producao = process.env.NODE_ENV === "production") {
  return (_req, res, next) => {
    res.set({
      "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cache-Control": "no-store",
    });
    if (producao) res.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    next();
  };
}

/* Rotas canônicas (CONS-38): /api/UEPS, /api/ueps/ e /api//ueps eram aceitas
   como /api/ueps, o que confunde regras de proxy, cache e auditoria. */
export function rotasCanonicas(req, _res, next) {
  const caminho = req.path;
  const naoCanonico =
    caminho !== caminho.toLowerCase() || caminho.includes("//") || (caminho.length > 1 && caminho.endsWith("/"));
  if (naoCanonico) return next(ApiError.notFound("Rota não encontrada"));
  next();
}

/* CORS_ORIGINS conferido na subida (CONS-37): uma origem malformada ou "*"
   não pode virar CORS aberto sem ninguém perceber. Em produção é obrigatório. */
export function resolverOrigensCors(env = process.env) {
  const bruto = env.CORS_ORIGINS;
  if (!bruto || !bruto.trim()) {
    if (env.NODE_ENV === "production") {
      throw new Error("CORS_ORIGINS é obrigatório em produção (ex.: https://uepanimais.me).");
    }
    return ["http://localhost:8080", "http://127.0.0.1:5500"];
  }
  return bruto.split(",").map((origem) => {
    const valor = origem.trim();
    let url;
    try {
      url = new URL(valor);
    } catch {
      throw new Error(`CORS_ORIGINS tem uma origem inválida: "${valor}"`);
    }
    if (!["http:", "https:"].includes(url.protocol) || url.origin !== valor.replace(/\/$/, "")) {
      throw new Error(`CORS_ORIGINS deve ter só origens como https://dominio (sem caminho): "${valor}"`);
    }
    return url.origin;
  });
}

export function securityTxt(contato, agora = new Date()) {
  const expira = new Date(agora.getTime() + 365 * 24 * 60 * 60 * 1000).toISOString();
  return `Contact: ${contato}\nExpires: ${expira}\nPreferred-Languages: pt-BR, en\n`;
}
