# 0021. Contas são desativadas, nunca apagadas

- **Status:** Aceito
- **Data:** 2026-12-15

## Contexto

Até aqui, a API tinha duas formas de apagar uma conta de verdade (`DELETE FROM users`):

- **`DELETE /api/users/:id`:** a Diretoria apagava a conta de um Professor, e o Professor a de alguém da equipe. As telas chamavam isso de "remover".
- **`DELETE /api/users/me`:** qualquer pessoa apagava a própria conta em **Meu perfil**, confirmando a senha (ADR 0009).

A avaliação dos professores pediu que nenhuma conta seja apagada, só desativada. Apagar a linha tem custos:

- **Autoria:** o que a pessoa registrou (animais, atividades, notas fiscais, movimentações de estoque) perde a referência de quem fez.
- **Sem volta:** uma conta apagada por engano não pode ser recuperada; é preciso criar outra.

Já existia a desativação (`ativo = false` por `PATCH /api/users/:id`). A conta desativada não entra (login com a resposta genérica) e o middleware recusa o token dela na requisição seguinte.

## Decisão

- **Sem rota de exclusão de conta.** `DELETE /api/users/:id` e `DELETE /api/users/me` deixam de existir (respondem 404), e o repository não tem mais `remove`.
- **Gestores desativam e reativam** pelo `PATCH /api/users/:id { ativo }`, no mesmo escopo de antes: a Diretoria cuida dos Professores, e o Professor cuida da própria equipe. A mudança já era auditada na mesma transação (ADR 0020), com `detalhes.campos = ["ativo"]`. Ao desativar, a versão de sessão da conta sobe e os tokens abertos deixam de valer.
- **A pessoa desativa a própria conta** em `PATCH /api/users/me/desativar { senhaAtual }`. As regras de antes continuam: precisa da senha atual, e a última conta ativa da Diretoria é recusada (409). A ação é auditada na mesma transação, as sessões caem e o cookie é apagado.
- **Nas telas**, "remover" e "Apagar minha conta" viram **desativar** e **Desativar minha conta**. A conta inativa continua na lista com o status **Inativo** e um link **ativar**. Esse status também cobre a conta criada pelo Google que espera aprovação.
- **Login com Google de conta inativa:** a conta recém-criada recebe o aviso de aprovação pendente. Uma conta que já existia e está inativa recebe outro aviso: está inativa e a pessoa deve falar com o professor ou a Diretoria.

## Alternativas consideradas

- **Manter o DELETE só para a Diretoria:** ainda apagaria a autoria e contraria o pedido da avaliação.
- **Coluna `excluido_em`, como nos insumos:** criaria um terceiro estado ("excluída") ao lado de ativa e inativa, sem diferença prática para quem usa. O `ativo` já dá o que se precisa, com reativação.

## Consequências

- O histórico guarda sempre quem fez cada registro, e uma desativação por engano se desfaz com um clique.
- O e-mail de uma conta desativada continua ocupado: para voltar, a pessoa é reativada, não recadastrada.
- **LGPD:** a desativação não é eliminação. Um pedido de eliminação dos dados pessoais vai para a Diretoria, que decide caso a caso, porque a autoria dos registros é necessária para a rastreabilidade do setor.
- **Testes:** os testes de integração passam a desativar as contas que criam, em vez de apagá-las.
