import { ApiError } from "./ApiError.js";

/*
 * Política de senha (CONS-12, CONS-29): de 8 a 72 bytes, com letra e número,
 * sem ser uma senha conhecida e sem repetir o e-mail. 72 bytes é o máximo
 * que o bcrypt usa: acima disso o resto era ignorado e os 72 primeiros
 * caracteres já entravam sozinhos.
 */
export const SENHA_MINIMA = 8;
export const SENHA_MAXIMA_BYTES = 72;

const CONHECIDAS = new Set([
  "12345678", "123456789", "1234567890", "87654321", "11111111", "00000000",
  "password", "password1", "qwerty123", "qwertyui", "abc12345", "abcd1234",
  "senha1234", "mudar123", "ifpe1234", "admin123", "admin1234",
  "professor123", "tecnico123", "estagiario123", "aluno123",
]);

/** Devolve o motivo pelo qual a senha é recusada, ou null se ela serve. */
export function problemaDaSenha(senha, { email } = {}) {
  if (typeof senha !== "string" || senha.length < SENHA_MINIMA) {
    return `A senha deve ter ao menos ${SENHA_MINIMA} caracteres.`;
  }
  if (Buffer.byteLength(senha, "utf8") > SENHA_MAXIMA_BYTES) {
    return `A senha pode ter no máximo ${SENHA_MAXIMA_BYTES} caracteres (menos, se tiver acentos).`;
  }
  if (!/\p{L}/u.test(senha) || !/\d/.test(senha)) {
    return "A senha precisa ter letras e números.";
  }
  if (CONHECIDAS.has(senha.toLowerCase())) {
    return "Essa senha é conhecida demais. Escolha outra.";
  }
  const usuario = typeof email === "string" ? email.split("@")[0].toLowerCase() : "";
  if (usuario.length >= 4 && senha.toLowerCase().includes(usuario)) {
    return "A senha não pode conter o seu e-mail.";
  }
  return null;
}

export function validarSenha(senha, contexto) {
  const problema = problemaDaSenha(senha, contexto);
  if (problema) throw ApiError.badRequest(problema);
}
