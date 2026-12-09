# 0020. Auditoria na mesma transação das ações críticas e migração que recusa senha padrão

- **Status:** Aceito
- **Data:** 2026-12-08

## Contexto

O relatório de segurança recomendou, entre outras coisas:

- **Recomendação 1:** a migração deve recusar senha padrão em produção, em vez de só avisar no log.
- **Recomendação 4:** a trilha de auditoria deve ser transacional para toda ação privilegiada.

Situação até aqui:

- **Migração:** em produção, ela já recusava *criar* conta semente com a senha padrão. Já para uma conta que existia com essa senha, só escrevia um aviso no log e seguia; quem barrava era o login, com 403 (#215).
- **Auditoria (ADR 0007):** o middleware `auditarEscritas` gravava o registro *depois* que a resposta saía. Se a gravação falhasse (o banco cai naquele instante, a conexão estoura), a ação já estava feita e o erro ia só para o log do servidor. Rara na prática, mas uma exclusão de UEP sem rastro é justamente o que a trilha existe para impedir.
- **Comandos do servidor:**
  - `conta-diretoria.js` gravava a auditoria numa query separada, depois da ação;
  - `redefinir-senha.js` não gravava nada.

## Decisão

- **Transação da ação e do registro.** Excluir e restaurar UEP, mudar nome, perfil, ativo ou UEPs de uma conta, trocar a senha de outra pessoa e remover uma conta passam por `executarComAuditoria`. A ação e o `INSERT` na `auditoria` rodam na mesma transação: se o registro falhar, a ação é desfeita e a API responde erro. O middleware não grava de novo essas requisições. As demais escritas seguem com o registro depois da resposta (ADR 0007).
- **Sem passar a conexão de mão em mão.** `withTransaction` guarda a conexão num `AsyncLocalStorage`, e toda `query()` do mesmo fluxo a usa, inclusive nos repositories, que continuam sem receber o `client`. Uma transação aberta dentro de outra reaproveita a de fora. O que for disparado de dentro e terminar depois do `COMMIT` volta a usar o pool.
- **Comandos do servidor também.** `conta-diretoria.js` (criar, desativar e reativar) e `redefinir-senha.js` gravam a ação e o registro na mesma transação, com `origem: "comando no servidor"`.
- **A migração para.** Em produção, se uma conta semente ainda tiver a senha padrão pública, a migração termina com erro e o backend não sobe. A mensagem lista as contas e o comando para trocar a senha com o backend parado: `docker compose run --rm backend node src/db/redefinir-senha.js <email>`.

## Alternativas consideradas

- **Passar o `client` como parâmetro em todos os repositories envolvidos:** mais explícito, mas exige mudar a assinatura de dezenas de funções de UEP e de usuários, com risco de esquecer uma no meio da transação. O `AsyncLocalStorage` resolve no ponto único da `query()`.
- **Gatilhos no banco gravando a auditoria:** seriam transacionais por natureza, mas o banco não conhece o usuário nem o IP da requisição. Seria preciso repassá-los por variável de sessão do Postgres a cada requisição.
- **Manter a migração só avisando:** o login já barrava a senha padrão, mas um aviso no log passa despercebido. Parar o deploy obriga a corrigir na hora, e as 5 contas de produção já tiveram as senhas trocadas (#181), então o deploy atual não é afetado.

## Consequências

- **Positivas:**
  - nenhuma ação de alto impacto fica sem registro, inclusive as feitas pelos comandos no servidor;
  - a trilha mostra os campos mudados numa conta e o motivo de uma exclusão de UEP, sem valores sensíveis;
  - senha padrão em produção vira erro de deploy, não um aviso esquecido.
- **Negativas:**
  - se a tabela `auditoria` estiver indisponível, essas ações falham, em vez de acontecer sem registro. É a troca pretendida;
  - uma query disparada de dentro da transação e que termine depois dela usa o pool, e não vê o que ainda não foi confirmado. Hoje nenhuma ação crítica faz isso;
  - os e-mails de aviso saem durante a ação. Se o registro falhar depois, o aviso já saiu sobre algo que foi desfeito. Em produção sem SMTP, isso não ocorre.
