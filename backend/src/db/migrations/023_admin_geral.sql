-- Perfil de administrador geral (SUPERADMIN): tudo o que a Diretoria faz e,
-- além disso, enxerga e gerencia as equipes de todos os Professores. A conta
-- só é criada no servidor (conta-diretoria.js criar ... --geral).
ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'SUPERADMIN';
