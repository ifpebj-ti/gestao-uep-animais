import jwt from "jsonwebtoken";
import "dotenv/config";

export const SEGREDO_PADRAO = "troque-este-segredo-em-producao";

/*
 * Em produção o segredo do JWT é obrigatório e não pode ser o valor de
 * exemplo: com ele qualquer pessoa que leu o .env.example consegue assinar
 * um token de ADMIN. Fora de produção o padrão continua valendo para ninguém
 * precisar configurar nada ao rodar localmente.
 */
export function resolverSegredo(env = process.env) {
  const segredo = env.JWT_SECRET;
  if (env.NODE_ENV === "production" && (!segredo || segredo === SEGREDO_PADRAO)) {
    throw new Error(
      "JWT_SECRET ausente ou com o valor de exemplo em produção. " +
        "Gere um segredo forte (ex.: openssl rand -hex 32) e defina no .env."
    );
  }
  if (env.NODE_ENV === "production" && segredo.length < 32) {
    console.warn(
      "ATENÇÃO: JWT_SECRET tem menos de 32 caracteres. Gere um mais forte (openssl rand -hex 32); " +
        "trocar o segredo encerra todas as sessões abertas."
    );
  }
  return segredo || SEGREDO_PADRAO;
}

// O algoritmo é fixo nas duas pontas (CONS-20): um token com outro "alg" no
// cabeçalho é recusado mesmo que a assinatura bata.
const ALGORITMO = "HS256";

const SECRET = resolverSegredo();
// Token curto (CONS-27, #166): renovado enquanto a pessoa usa o sistema
// (ver deveRenovar), então 2 h é o tempo máximo parado antes de cair.
const EXPIRES_IN = process.env.JWT_EXPIRES_IN || "2h";

/* Teto de uma sessão renovada, contado do login: passou disso, a renovação
   para e a pessoa entra de novo quando o token vencer. */
export function resolverSessaoMaximaSegundos(env = process.env) {
  const horas = Number(env.SESSAO_MAXIMA_HORAS);
  return (Number.isFinite(horas) && horas > 0 ? horas : 12) * 3600;
}
const SESSAO_MAXIMA_SEGUNDOS = resolverSessaoMaximaSegundos();

export function signToken(payload) {
  return jwt.sign(payload, SECRET, { expiresIn: EXPIRES_IN, algorithm: ALGORITMO });
}

export function verifyToken(token) {
  return jwt.verify(token, SECRET, { algorithms: [ALGORITMO] });
}

const agoraEmSegundos = () => Math.floor(Date.now() / 1000);

/* Token de sessão de um usuário do banco. "ver" é a versão de sessão da
   conta: quando ela muda (troca de senha, logout), o token deixa de valer.
   "ini" é a hora do login, mantida nas renovações (teto da sessão). */
export function tokenDeSessao(user, { inicio } = {}) {
  return signToken({
    sub: user.id,
    email: user.email,
    role: user.role,
    ver: user.sessao_versao ?? 0,
    ini: inicio ?? agoraEmSegundos(),
  });
}

/* Renova quando já passou metade da validade do token, até o teto da sessão.
   Token sem "ini" (emitido antes desta regra) conta do próprio iat. */
export function deveRenovar(payload, { agora = agoraEmSegundos(), sessaoMaxima = SESSAO_MAXIMA_SEGUNDOS } = {}) {
  if (!payload?.exp || !payload?.iat) return false;
  const inicio = payload.ini ?? payload.iat;
  if (agora - inicio >= sessaoMaxima) return false;
  return payload.exp - agora < (payload.exp - payload.iat) / 2;
}

/* Desafio do segundo fator (#304): prova de que a senha da etapa 1 estava
   certa, válido por 5 minutos e só para as rotas /auth/mfa/*. Tem "tipo",
   e o authenticate recusa qualquer token com "tipo": um desafio nunca vale
   como sessão. */
export function assinarDesafioMfa(user, etapa) {
  return jwt.sign(
    { tipo: "mfa", etapa, sub: user.id, ver: user.sessao_versao ?? 0 },
    SECRET,
    { expiresIn: "5m", algorithm: ALGORITMO }
  );
}

export function verificarDesafioMfa(desafio) {
  const payload = jwt.verify(desafio, SECRET, { algorithms: [ALGORITMO] });
  if (payload.tipo !== "mfa") throw new Error("não é um desafio de MFA");
  return payload;
}
