import crypto from "node:crypto";
import { resolverSegredo } from "./jwt.js";

/*
 * Cifra simétrica para segredos guardados no banco (o segredo do MFA): quem
 * lê um backup ou faz um SELECT não consegue gerar códigos. AES-256-GCM, com
 * a chave de MFA_CHAVE (64 caracteres hex, `openssl rand -hex 32`). Sem ela,
 * a chave é derivada do JWT_SECRET (HKDF), com aviso em produção: aí trocar
 * o JWT_SECRET também invalida os MFA cadastrados.
 */
let chaveCache = null;

export function resolverChave(env = process.env) {
  if (env.MFA_CHAVE) {
    if (!/^[0-9a-f]{64}$/i.test(env.MFA_CHAVE)) {
      throw new Error("MFA_CHAVE precisa ter 64 caracteres hexadecimais (openssl rand -hex 32).");
    }
    return Buffer.from(env.MFA_CHAVE, "hex");
  }
  if (env.NODE_ENV === "production") {
    console.warn("ATENÇÃO: MFA_CHAVE não definida; a chave do MFA é derivada do JWT_SECRET.");
  }
  return Buffer.from(crypto.hkdfSync("sha256", resolverSegredo(env), "sisgep", "mfa-segredo", 32));
}

function chave() {
  if (!chaveCache) chaveCache = resolverChave();
  return chaveCache;
}

export function cifrar(texto, k = chave()) {
  const iv = crypto.randomBytes(12);
  const cifra = crypto.createCipheriv("aes-256-gcm", k, iv);
  const dados = Buffer.concat([cifra.update(String(texto), "utf8"), cifra.final()]);
  return ["v1", iv.toString("base64"), cifra.getAuthTag().toString("base64"), dados.toString("base64")].join(":");
}

export function decifrar(guardado, k = chave()) {
  const [versao, iv, tag, dados] = String(guardado).split(":");
  if (versao !== "v1" || !iv || !tag || !dados) throw new Error("segredo cifrado em formato desconhecido");
  const decifra = crypto.createDecipheriv("aes-256-gcm", k, Buffer.from(iv, "base64"));
  decifra.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decifra.update(Buffer.from(dados, "base64")), decifra.final()]).toString("utf8");
}
