import { test } from "node:test";
import assert from "node:assert/strict";
import {
  base32Codificar, base32Decodificar, codigoDoPasso, verificarCodigo, passoAtual, urlOtpauth, gerarSegredo,
} from "../src/utils/totp.js";
import { cifrar, decifrar, resolverChave } from "../src/utils/cifra.js";
import { gerarCodigosRecuperacao, precisaDeMfa, mfaObrigatorio } from "../src/modules/auth/mfa.service.js";

// RFC 6238, apêndice B (SHA-1, 8 dígitos): segredo ASCII "12345678901234567890"
const RFC = base32Codificar(Buffer.from("12345678901234567890"));

test("TOTP bate com os vetores da RFC 6238", () => {
  assert.equal(codigoDoPasso(RFC, Math.floor(59 / 30), 8), "94287082");
  assert.equal(codigoDoPasso(RFC, Math.floor(1111111109 / 30), 8), "07081804");
  assert.equal(codigoDoPasso(RFC, Math.floor(1234567890 / 30), 8), "89005924");
  assert.equal(codigoDoPasso(RFC, Math.floor(2000000000 / 30), 8), "69279037");
});

test("base32 vai e volta e recusa caractere inválido", () => {
  const b = Buffer.from([0, 1, 2, 250, 255, 7]);
  assert.deepEqual(base32Decodificar(base32Codificar(b)), b);
  assert.deepEqual(base32Decodificar("gezd gnbv-"), base32Decodificar("GEZDGNBV"));
  assert.throws(() => base32Decodificar("1189"), /base32/);
  assert.equal(base32Decodificar(gerarSegredo()).length, 20);
});

test("verificarCodigo: janela de 1 passo, recusa replay, formato e passo antigo", () => {
  const agoraMs = 1_000_000 * 30_000;
  const passo = passoAtual(agoraMs);
  const atual = codigoDoPasso(RFC, passo);
  assert.equal(verificarCodigo(RFC, atual, { agoraMs }), passo);
  assert.equal(verificarCodigo(RFC, ` ${atual} `, { agoraMs }), passo);
  assert.equal(verificarCodigo(RFC, codigoDoPasso(RFC, passo - 1), { agoraMs }), passo - 1);
  assert.equal(verificarCodigo(RFC, codigoDoPasso(RFC, passo + 1), { agoraMs }), passo + 1);
  assert.equal(verificarCodigo(RFC, codigoDoPasso(RFC, passo + 2), { agoraMs }), null);
  assert.equal(verificarCodigo(RFC, atual, { agoraMs, ultimoPasso: passo }), null, "mesmo código de novo");
  assert.equal(verificarCodigo(RFC, "12345", { agoraMs }), null);
  assert.equal(verificarCodigo(RFC, undefined, { agoraMs }), null);
});

test("urlOtpauth leva emissor, conta e segredo", () => {
  const url = urlOtpauth("ABC", "dir@ifpe.edu.br");
  assert.match(url, /^otpauth:\/\/totp\/SISGEP%3Adir%40ifpe\.edu\.br\?/);
  assert.match(url, /secret=ABC/);
  assert.match(url, /issuer=SISGEP/);
});

test("cifra AES-GCM: vai e volta, adulteração é recusada, chave conferida", () => {
  const k = resolverChave({ MFA_CHAVE: "a".repeat(64) });
  const c = cifrar("SEGREDO", k);
  assert.notEqual(c, cifrar("SEGREDO", k), "iv aleatório");
  assert.equal(decifrar(c, k), "SEGREDO");
  const partes = c.split(":");
  partes[3] = Buffer.from("outra coisa").toString("base64");
  assert.throws(() => decifrar(partes.join(":"), k));
  assert.throws(() => decifrar("v2:x:y:z", k), /formato/);
  assert.throws(() => resolverChave({ MFA_CHAVE: "curta" }), /64 caracteres/);
  assert.equal(resolverChave({ JWT_SECRET: "abc" }).length, 32, "derivada do JWT_SECRET");
});

test("códigos de recuperação: 10, únicos, formato XXXX-XXXX", () => {
  const codigos = gerarCodigosRecuperacao();
  assert.equal(codigos.length, 10);
  assert.equal(new Set(codigos).size, 10);
  for (const c of codigos) assert.match(c, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
});

test("quem precisa de MFA", () => {
  const ligado = { MFA_DIRETORIA: "obrigatorio" };
  assert.equal(mfaObrigatorio(ligado), true);
  assert.equal(mfaObrigatorio({}), false);
  assert.equal(precisaDeMfa({ role: "ADMIN", mfa_ativo: false }, ligado), true);
  assert.equal(precisaDeMfa({ role: "ADMIN", mfa_ativo: false }, {}), false);
  assert.equal(precisaDeMfa({ role: "ADMIN", mfa_ativo: true }, {}), true, "quem ativou continua pedindo");
  assert.equal(precisaDeMfa({ role: "PROFESSOR", mfa_ativo: true }, ligado), false);
  assert.equal(precisaDeMfa(null, ligado), false);
});
