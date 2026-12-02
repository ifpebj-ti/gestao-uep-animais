# Como contribuir

Fluxo: **issue → branch → commits → Pull Request → revisão → merge**.

## 1. Comece por uma issue
Todo trabalho parte de uma issue (`#N`) com critérios de aceite. Sem issue, crie uma pelos templates.

## 2. Branches
Sempre a partir da `main` atualizada, no formato `tipo/issue-N-descricao-curta`.

Tipos: `feat`, `fix`, `docs`, `chore`, `test`, `ci`, `refactor`, `hotfix`.
Exemplo: `fix/issue-178-server-tokens`.

Nunca faça commit direto na `main`.

## 3. Commits
Conventional Commits em português: `tipo(escopo): descrição`.
Exemplos: `feat(backend): limita tentativas de login`, `fix(frontend): escapa HTML nos textos`.

## 4. Antes de abrir o PR
- Backend: `cd backend && npm run test:coverage`
- Dados: `cd data && pytest` e `flake8`
- Frontend: `cd frontend && npm run lint:css && npm run lint:html && npm run test:e2e`
- O CI repete tudo isso, mais Semgrep, Gitleaks, Trivy e ZAP.

## 5. Pull Request
- Título no padrão dos commits.
- Template preenchido, com `Closes #N` (obrigatório) e o checklist de DoD marcado.
- CI verde e **1 aprovação de outro integrante** (definido no CODEOWNERS). Ninguém aprova o próprio PR.

## 6. Segurança
- Nunca commite `.env`, tokens, senhas ou chaves; use `.env.example`.
- Não ignore alertas do Dependabot, do Trivy ou do Gitleaks sem registrar o motivo.
- Falhas de segurança: veja o [SECURITY.md](./SECURITY.md).

## 7. Releases
Tags e releases patch são geradas automaticamente a cada merge na `main`. O CHANGELOG registra as versões minor.

## 8. Documentação
Se a mudança afeta o uso, a arquitetura ou a segurança, atualize o README, a Wiki ou o ADR correspondente.