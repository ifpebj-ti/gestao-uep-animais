export const ROLES = Object.freeze({
  // Administrador geral: tudo o que a Diretoria faz e, além disso, enxerga e
  // gerencia as equipes de todos os Professores. Só é criado no servidor.
  SUPERADMIN: "SUPERADMIN",
  ADMIN: "ADMIN",
  PROFESSOR: "PROFESSOR",
  TECNICO: "TECNICO",
  ESTAGIARIO: "ESTAGIARIO",
  ALUNO: "ALUNO",
});

export const ALL_ROLES = Object.values(ROLES);

export const WRITE_ROLES = [ROLES.SUPERADMIN, ROLES.ADMIN, ROLES.PROFESSOR, ROLES.TECNICO];

// Perfis com os poderes da Diretoria (todas as UEPs, relatórios, auditoria,
// gestão de UEPs e de Professores).
export const DIRETORIA_ROLES = [ROLES.ADMIN, ROLES.SUPERADMIN];

export function ehDiretoria(role) {
  return DIRETORIA_ROLES.includes(role);
}

export const READ_ONLY_ROLES = [ROLES.ESTAGIARIO, ROLES.ALUNO];

export const TEAM_ROLES = [ROLES.ALUNO, ROLES.TECNICO, ROLES.ESTAGIARIO];

// Quem pode entrar nas rotas de gestão de usuários. O QUE cada um enxerga
// lá dentro é decidido por MANAGEABLE_ROLES_BY + users.policy.js:
//   SUPERADMIN        -> Professores e as equipes de todos eles
//   ADMIN (Diretoria) -> só contas de PROFESSOR
//   PROFESSOR         -> só a própria equipe (professor_id = ele mesmo)
export const USER_MANAGEMENT_ROLES = [ROLES.SUPERADMIN, ROLES.ADMIN, ROLES.PROFESSOR];

export const MANAGEABLE_ROLES_BY = Object.freeze({
  [ROLES.SUPERADMIN]: [ROLES.PROFESSOR, ...TEAM_ROLES],
  [ROLES.ADMIN]: [ROLES.PROFESSOR],
  [ROLES.PROFESSOR]: TEAM_ROLES,
});
