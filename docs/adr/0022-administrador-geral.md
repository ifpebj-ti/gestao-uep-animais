# 0022. Administrador geral (SUPERADMIN)

- **Status:** Aceito
- **Data:** 2026-12-17

## Contexto

A gestão de contas tem dois níveis (ADR 0009 e ADR 0013):

- **Diretoria (`ADMIN`):** cuida dos Professores e das UEPs a que cada um tem acesso.
- **Professor:** cuida da própria equipe (Aluno, Técnico e Estagiário) e aprova quem entrou pelo Google.

Ninguém enxerga todas as equipes ao mesmo tempo. Quando um Professor sai, troca de UEP ou não aprova uma conta pendente, a Diretoria não alcança a equipe dele (só as contas sem Professor). O setor pediu um perfil que veja todo mundo, saiba qual Professor é responsável por cada pessoa e de qual UEP ela é, e possa agir como o Professor.

## Decisão

- **Papel novo, `SUPERADMIN` ("Administrador geral"),** acima da Diretoria, que continua como está.
- **Tudo o que a Diretoria faz:** todas as UEPs, relatórios, auditoria, gestão de UEPs e de Professores. No código, as checagens de Diretoria passam a usar `ehDiretoria(role)` e `DIRETORIA_ROLES` (`config/roles.js`), que incluem os dois papéis.
- **E as equipes de todos os Professores:**
  - `GET /api/users` sem `?role=` traz Professores e equipes, com `professor_nome` e `uep_nome`; aceita `?professorId=` de qualquer Professor;
  - ativa (aprova) e desativa qualquer conta de equipe;
  - troca o perfil só entre Aluno, Técnico e Estagiário (um Professor não vira integrante, nem o contrário);
  - move a pessoa para a equipe e a UEP de outro Professor (`PATCH /api/users/:id { professorId, uepId }`), e a UEP precisa ser uma das UEPs desse Professor;
  - cadastra direto na equipe de um Professor (`POST /api/users` com `professorId`).
- **Só nasce no servidor,** como a Diretoria: `conta-diretoria.js criar <email> "<nome>" --geral`. Ninguém vira administrador geral pela tela, e o papel não aparece nas listas da Diretoria.
- **Tela:** as abas da Diretoria e a aba **Todas as Contas**, com filtros por perfil, status e Professor.
- **Sem segundo fator** nesta versão.

## Alternativas consideradas

- **Ampliar a Diretoria:** daria a todas as contas da Diretoria o alcance sobre as equipes, sem escolha de quem recebe esse poder.
- **Professor "coordenador":** exigiria regras de hierarquia entre Professores, mais complexas do que um papel fixo.

## Consequências

- O alcance sobre as equipes fica restrito a quem a equipe da VM criou com `--geral`.
- Toda ação passa pela trilha de auditoria (`PATCH /api/users/:id` registra os campos mudados, inclusive `professorId`).
- **Risco aceito:** uma conta de administrador geral comprometida alcança todas as contas de equipe. Por isso ela só é criada no servidor, e a Diretoria é avisada por e-mail quando ele redefine uma senha.
