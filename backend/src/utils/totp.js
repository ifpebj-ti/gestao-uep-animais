import crypto from "node:crypto";

/*
 * TOTP (RFC 6238, a mesma conta dos aplicativos Google Authenticator,
 * Microsoft Authenticator e Aegis): HMAC-SHA1 do número de períodos de 30 s
 * desde 1970, truncado em 6 dígitos. Implementado aqui (poucas linhas) para
 * não trazer uma dependência só para isso.
 */
const ALFABETO = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const PERIODO_SEGUNDOS = 30;
export const DIGITOS = 6;

export function base32Codificar(buffer) {
  let bits = 0;
  let valor = 0;
  let saida = "";
  for (const byte of buffer) {
    valor = (valor << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      saida += ALFABETO[(valor >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) saida += ALFABETO[(valor << (5 - bits)) & 31];
  return saida;
}

export function base32Decodificar(texto) {
  const limpo = String(texto).toUpperCase().replace(/[\s=-]/g, "");
  let bits = 0;
  let valor = 0;
  const bytes = [];
  for (const letra of limpo) {
    const i = ALFABETO.indexOf(letra);
    if (i < 0) throw new Error("base32 inválido");
    valor = (valor << 5) | i;
    bits += 5;
    if (bits >= 8) {
      bytes.push((valor >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** Segredo novo de 160 bits (o tamanho do SHA-1), em base32. */
export function gerarSegredo() {
  return base32Codificar(crypto.randomBytes(20));
}

export function passoAtual(agoraMs = Date.now()) {
  return Math.floor(agoraMs / 1000 / PERIODO_SEGUNDOS);
}

export function codigoDoPasso(segredoBase32, passo, digitos = DIGITOS) {
  const contador = Buffer.alloc(8);
  contador.writeBigUInt64BE(BigInt(passo));
  const hmac = crypto.createHmac("sha1", base32Decodificar(segredoBase32)).update(contador).digest();
  const deslocamento = hmac[hmac.length - 1] & 0x0f;
  const numero = hmac.readUInt32BE(deslocamento) & 0x7fffffff;
  return String(numero % 10 ** digitos).padStart(digitos, "0");
}

/**
 * Confere o código aceitando um passo de diferença para cada lado (relógio
 * do celular um pouco adiantado ou atrasado). Devolve o passo que bateu, ou
 * null. Código de um passo já usado (ultimoPasso) é recusado: o mesmo código
 * não serve duas vezes.
 */
export function verificarCodigo(segredoBase32, codigo, { agoraMs = Date.now(), janela = 1, ultimoPasso = null } = {}) {
  if (typeof codigo !== "string" || !/^\d{6}$/.test(codigo.trim())) return null;
  const alvo = codigo.trim();
  const atual = passoAtual(agoraMs);
  for (let d = -janela; d <= janela; d++) {
    const passo = atual + d;
    if (ultimoPasso !== null && passo <= Number(ultimoPasso)) continue;
    const esperado = codigoDoPasso(segredoBase32, passo);
    if (crypto.timingSafeEqual(Buffer.from(esperado), Buffer.from(alvo))) return passo;
  }
  return null;
}

/** URL que o QR code carrega para o aplicativo cadastrar a conta. */
export function urlOtpauth(segredoBase32, conta, emissor = "SISGEP") {
  const rotulo = encodeURIComponent(`${emissor}:${conta}`);
  const params = new URLSearchParams({ secret: segredoBase32, issuer: emissor, algorithm: "SHA1", digits: String(DIGITOS), period: String(PERIODO_SEGUNDOS) });
  return `otpauth://totp/${rotulo}?${params.toString()}`;
}
