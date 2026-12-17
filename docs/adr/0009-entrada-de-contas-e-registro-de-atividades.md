# 0009. Entrada de contas sem autocadastro e registro de atividades pela equipe

- **Status:** Aceito
- **Data:** 2026-12-01

## Contexto

O autocadastro público criava conta **ativa** para qualquer e-mail (inclusive Técnico, com escrita), sem limite, e o 409 de e-mail duplicado revelava quem tinha cadastro (CONS-09, 10, 32). Essas contas nasciam sem professor e sem UEP, fora de qualquer tela.

A auditoria também apontou que Aluno e Estagiário, perfis de leitura, registram atividades no calendário (CONS-17).

## Decisão

- **Autocadastro desligado.** `POST /api/auth/register` responde sempre 403 com a orientação de como entrar. As contas entram por dois caminhos: o Professor cadastra a equipe em Minha Equipe, e Professores entram pelo Google com e-mail institucional, pendentes até a Diretoria aprovar.
- A Diretoria passa a ver e gerir contas de equipe **sem professor** (`GET /api/users?semVinculo=true`), e qualquer pessoa pode apagar a própria conta confirmando a senha (`DELETE /api/users/me`). A última conta ativa da Diretoria não pode se apagar. *(Substituído pelo ADR 0021: a conta passa a ser desativada, em `PATCH /api/users/me/desativar`, e nunca apagada.)*
- **Atividades:** Aluno e Estagiário **continuam** registrando atividades, porque é o trabalho deles no campo (vacina aplicada, manejo). Editar e apagar fica com o autor, o professor dele, o responsável pela UEP e a Diretoria. Registro idêntico repetido em 60 s é recusado.

## Alternativas consideradas

- **Manter o autocadastro, com conta pendente:** nenhuma tela do front lista alunos pendentes para aprovar, então as contas ficariam presas.
- **Tirar o registro de atividades dos perfis de leitura:** quebraria o uso real do calendário no campo.

## Consequências

- **Positivas:** ninguém de fora cria conta; toda conta tem um responsável que a alcança.
- **Riscos aceitos:** um aluno pode registrar uma atividade errada; o professor dele corrige ou apaga, e tudo fica na trilha de auditoria.
