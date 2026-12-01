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
const EXPIRES_IN = process.env.JWT_EXPIRES_IN || "8h";

export function signToken(payload) {
  return jwt.sign(payload, SECRET, { expiresIn: EXPIRES_IN, algorithm: ALGORITMO });
}

export function verifyToken(token) {
  return jwt.verify(token, SECRET, { algorithms: [ALGORITMO] });
}

/* Token de sessão de um usuário do banco. "ver" é a versão de sessão da
   conta: quando ela muda (troca de senha, logout), o token deixa de valer. */
export function tokenDeSessao(user) {
  return signToken({ sub: user.id, email: user.email, role: user.role, ver: user.sessao_versao ?? 0 });
}
