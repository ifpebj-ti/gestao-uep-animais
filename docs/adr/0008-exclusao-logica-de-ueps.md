# 0008. Exclusão lógica de UEP com confirmação no backend

- **Status:** Aceito
- **Data:** 2026-12-01

## Contexto

`DELETE /api/ueps/:id` apagava em cascata o setor, os animais, os insumos, as movimentações e as atividades numa requisição só, sem confirmação no backend e sem volta (CONS-04). A única recuperação era o backup do Postgres.

## Decisão

- A UEP não é mais apagada: recebe `excluida_em`, `excluida_por` e `motivo_exclusao` (migration 018) e some de listas, relatórios, buscas e da tela de setores; o acesso fecha para todos os perfis.
- `DELETE` exige `{ confirmar: "<nome exato>", motivo }`. `GET /api/ueps/:id/impacto` mostra antes o que será afetado.
- A Diretoria lista as excluídas (`GET /api/ueps/excluidas`) e restaura (`POST /api/ueps/:id/restaurar`).
- O nome só precisa ser único entre as UEPs não excluídas.
- Para a Diretoria, "todas as UEPs" passa a ser a lista explícita das não excluídas, e não "sem filtro": é isso que tira os dados da UEP excluída das consultas entre setores.

## Alternativas consideradas

- **Só exigir confirmação e manter o apagamento:** não protege de um token de Diretoria roubado nem de engano.
- **Arquivar os dados em outra tabela:** mais complexo e sem ganho para o volume do projeto.

## Consequências

- **Positivas:** um engano ou um ataque com conta de Diretoria vira algo reversível.
- **Custo:** toda consulta nova que juntar UEPs precisa respeitar a exclusão (via `uepsAcessiveis` ou `findAll`).
- **Riscos aceitos:** os dados continuam no banco; para apagar de verdade (por exemplo, pedido de eliminação de dados), é uma operação manual.
