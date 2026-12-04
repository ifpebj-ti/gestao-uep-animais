import jwt from "jsonwebtoken";

/*
 * O token de sessão viaja num cookie HttpOnly, e não no corpo da resposta:
 * um script injetado na página (XSS) não consegue lê-lo nem levá-lo embora.
 *
 * - HttpOnly: invisível para o JavaScript da página.
 * - Secure + prefixo __Host- (produção): só vai por HTTPS, só para este host
 *   e não pode ser sobrescrito por um subdomínio.
 * - SameSite=Strict: o navegador não manda o cookie em requisições vindas de
 *   outro site, o que já barra CSRF (a conferência de Origin reforça).
 *
 * Fora de produção o front roda em http://localhost, então o cookie vai sem
 * Secure e sem o prefixo (que exige Secure).
 */
export function opcoesDoCookie(env = process.env) {
  const producao = env.NODE_ENV === "production";
  return {
    nome: producao ? "__Host-sisgep_sessao" : "sisgep_sessao",
    atributos: { httpOnly: true, secure: producao, sameSite: "strict", path: "/" },
  };
}

/* O cookie vence junto com o token (exp do JWT). */
export function gravarCookieDeSessao(res, token, env = process.env) {
  const { nome, atributos } = opcoesDoCookie(env);
  const { exp } = jwt.decode(token) || {};
  res.cookie(nome, token, exp ? { ...atributos, expires: new Date(exp * 1000) } : atributos);
}

export function apagarCookieDeSessao(res, env = process.env) {
  const { nome, atributos } = opcoesDoCookie(env);
  res.clearCookie(nome, atributos);
}

/* Lê o token do cabeçalho Cookie (sem depender do cookie-parser). */
export function lerCookieDeSessao(req, env = process.env) {
  const { nome } = opcoesDoCookie(env);
  const cabecalho = req.headers.cookie;
  if (!cabecalho) return null;
  for (const parte of cabecalho.split(";")) {
    const i = parte.indexOf("=");
    if (i < 0) continue;
    if (parte.slice(0, i).trim() !== nome) continue;
    const valor = parte.slice(i + 1).trim();
    try {
      return decodeURIComponent(valor) || null;
    } catch {
      return null;
    }
  }
  return null;
}
