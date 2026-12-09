/*
 * Uma conta de demonstração por perfil, criada quando as migrations rodam,
 * para toda a equipe ter os mesmos logins de teste no banco local. O e-mail
 * e a senha de cada uma podem ser sobrescritos por variável de ambiente
 * (SEED_<PERFIL>_EMAIL / SEED_<PERFIL>_PASSWORD, ver backend/.env.example).
 *
 * As senhas padrão abaixo são públicas (estão no repositório). Por isso, em
 * produção (NODE_ENV=production), a conta só é criada se a senha vier da
 * variável de ambiente; se uma conta semente já existente ainda usar a
 * senha padrão, o login dela é recusado e a migração para com erro, o que
 * impede o backend de subir até a senha ser trocada. Para não criar nenhuma
 * conta de demonstração, use SEED_DEMO_USERS=false.
 */
export const DEMO_USERS = Object.freeze([
  { envPrefix: "ADMIN", nome: "Administrador", role: "ADMIN", defaultEmail: "admin@ifpe.edu.br", defaultPassword: "admin123" },
  { envPrefix: "PROFESSOR", nome: "Professor Demo", role: "PROFESSOR", defaultEmail: "professor@ifpe.edu.br", defaultPassword: "professor123" },
  { envPrefix: "TECNICO", nome: "Tecnico Demo", role: "TECNICO", defaultEmail: "tecnico@ifpe.edu.br", defaultPassword: "tecnico123" },
  { envPrefix: "ESTAGIARIO", nome: "Estagiario Demo", role: "ESTAGIARIO", defaultEmail: "estagiario@ifpe.edu.br", defaultPassword: "estagiario123" },
  { envPrefix: "ALUNO", nome: "Aluno Demo", role: "ALUNO", defaultEmail: "aluno@ifpe.edu.br", defaultPassword: "aluno123" },
]);

/* Em produção, conta semente com a senha padrão pública faz a migração parar
   (recomendação 1 do relatório de segurança): antes ela só avisava no log, e
   o aviso podia passar despercebido. O comando de correção usa "run" porque,
   com a migração falhando, o contêiner do backend não fica de pé para "exec". */
export function erroSenhaPadraoEmProducao(emails) {
  if (!emails.length) return null;
  return new Error(
    `Conta(s) com a senha padrão de demonstração, que é pública no repositório: ${emails.join(", ")}. ` +
      "Em produção a migração não continua assim. Troque a senha de cada uma, na VM, na pasta do projeto, com: " +
      "docker compose run --rm backend node src/db/redefinir-senha.js <email>"
  );
}

export function resolverContaSemente(conta, env = process.env) {
  const email = env[`SEED_${conta.envPrefix}_EMAIL`] || conta.defaultEmail;
  const senha = env[`SEED_${conta.envPrefix}_PASSWORD`] || conta.defaultPassword;
  return { email, senha, usaSenhaPadrao: senha === conta.defaultPassword };
}

/* Em produção, entrar numa conta semente com a senha padrão (pública no
   repositório) é recusado no login (CONS-01): quem leu o código não pode
   virar Diretoria. A conta volta a funcionar depois de redefinir a senha
   no servidor (node src/db/redefinir-senha.js <email>). */
export function usaSenhaPadraoPublica(email, senha, env = process.env) {
  if (env.NODE_ENV !== "production") return false;
  const alvo = String(email ?? "").trim().toLowerCase();
  return DEMO_USERS.some((conta) => {
    const emails = [conta.defaultEmail, env[`SEED_${conta.envPrefix}_EMAIL`]]
      .filter(Boolean)
      .map((e) => e.toLowerCase());
    return emails.includes(alvo) && senha === conta.defaultPassword;
  });
}
