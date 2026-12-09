# 0007. Trilha de auditoria somente inserção

- **Status:** Aceito, complementado pelo [0020](0020-auditoria-transacional-nas-acoes-criticas.md) (ações críticas gravadas na mesma transação)
- **Data:** 2026-12-01

## Contexto

Não havia registro de quem fez o quê: a auditoria apagou um setor inteiro, trocou senhas e tentou força bruta sem deixar rastro (CONS-03). Os logs do container não servem para isso: rodam, somem e já vazaram dados (ver ADR 0005).

## Decisão

- Tabela `auditoria` (migration 015) com autor, papel, IP, ação, alvo, UEP, status HTTP e detalhes em JSON.
- Um middleware grava **toda escrita autenticada** (POST, PUT, PATCH, DELETE) que deu certo ou foi negada com 403. Assim nenhuma rota nova fica de fora por esquecimento. O corpo da requisição **nunca** é gravado.
- Eventos que não passam por ele são gravados explicitamente: login e login com Google (sucesso e falha), pedido e uso de recuperação de senha, e correções de estado de animal com a justificativa.
- Um trigger recusa `UPDATE` e `DELETE` na tabela. `usuario_id` não é chave estrangeira, para a trilha sobreviver à remoção da conta.
- Consulta só pela Diretoria: `GET /api/auditoria`, com filtros e paginação. Não há rota de alteração nem de exclusão.

## Alternativas consideradas

- **Gravar dentro da mesma transação de cada operação:** garante que não existe ação sem registro, mas exigiria passar a conexão por todos os services. Fica como evolução se a trilha virar requisito legal.
- **Só logs estruturados:** dependem de retenção externa, que o projeto não tem.

## Consequências

- **Positivas:** dá para responder "quem apagou, quando e de onde" e ver tentativas negadas.
- **Custo:** um INSERT por escrita, feito depois da resposta.
- **Riscos aceitos:** se o INSERT falhar (banco fora), a ação acontece sem registro e o erro vai só para o log; a tabela cresce sem limite e vai precisar de uma política de retenção.
