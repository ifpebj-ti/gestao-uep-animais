// Aceita @ifpe.edu.br e qualquer subdomínio (ex.: @discente.ifpe.edu.br).
// Âncora no "@" e no fim da string: "fulano@ifpe.edu.br.golpe.com" e
// "fulano@naoifpe.edu.br" NÃO passam.
const EMAIL_IFPE = /@(?:[a-z0-9-]+\.)*ifpe\.edu\.br$/;

/* Estudante: @discente.ifpe.edu.br. Servidores (Professor, Técnico) usam
   @ifpe.edu.br ou o domínio do campus. */
const EMAIL_DISCENTE = /@discente\.ifpe\.edu\.br$/;

export function isEmailDiscente(email) {
  return typeof email === "string" && EMAIL_DISCENTE.test(email.trim().toLowerCase());
}

export function isEmailInstitucional(email) {
  return typeof email === "string" && EMAIL_IFPE.test(email.trim().toLowerCase());
}
