# 0023. Pedido de acesso de estudante no primeiro login com Google

- **Status:** Aceito
- **Data:** 2026-12-17

## Contexto

Quem entrava com o Google sem ter conta virava um **Professor pendente** (ADR 0009), à espera da Diretoria no Controle de Acesso. Isso valia até para estudantes (`@discente.ifpe.edu.br`), que nunca são Professores: o aluno caía na fila errada, e a pessoa que conhece a equipe (o Professor) não ficava sabendo.

## Decisão

- **O domínio separa estudante de servidor.** `@discente.ifpe.edu.br` é estudante (Aluno ou Estagiário). Os outros e-mails institucionais continuam como antes: Professor pendente para a Diretoria ou o administrador geral aprovar.
- **Estudante sem conta pede acesso.** O login com Google não cria a conta. Ele devolve um desafio de 15 minutos (JWT com `tipo: "pedido"`, que nunca vale como sessão). Com ele, a pessoa vê as UEPs e os Professores ativos de cada uma (`POST /api/auth/pedido/opcoes`) e escolhe um (`POST /api/auth/pedido`). A conta nasce inativa, como Aluno, na equipe e na UEP pedidas (`pedido_status = PENDENTE`, migration 024), e o Professor recebe um e-mail.
- **Quem aprova:**
  - o **Professor** escolhido, na Minha Equipe, com o perfil (Aluno, Técnico ou Estagiário);
  - o **administrador geral**, em Todas as Contas, que vê o Professor e a UEP pedidos.
  - Para isso existe `POST /api/users/:id/aprovar`, e `POST /api/users/:id/recusar` para recusar.
  - **Recusar** deixa a conta inativa e sem equipe (não é apagada, ADR 0021), e a pessoa pode pedir de novo no próximo login.
- **Professor pendente:** o administrador geral e a Diretoria aprovam pela mesma rota, escolhendo as UEPs (`uepIds`).
- **Senha depois da aprovação:**
  - Aprovada sem senha própria, a conta fica com `criar_senha`. Com SMTP, vai o link para criar a senha, o mesmo do convite.
  - No próximo login com Google, a resposta traz `criarSenha: true`, e o front leva à tela de criar a senha (`POST /api/users/me/senha-inicial`, que só vale enquanto a conta não tem senha).

## Alternativas consideradas

- **Só cadastro prévio pelo Professor:** mais simples, mas o aluno fica parado até alguém cadastrá-lo.
- **Pendente sem Professor, e qualquer Professor "puxa":** ninguém fica claramente responsável, e um Professor poderia levar o aluno de outro.

## Consequências

- O Professor continua dono da equipe, e o administrador geral é o caminho quando o Professor não responde.
- A lista de Professores por UEP aparece para quem tem um e-mail `@discente` verificado pelo Google (só nomes, durante os 15 minutos do desafio).
- **Risco aceito:** um estudante pode pedir a um Professor que não é o dele. O Professor recusa, e a pessoa pede de novo.
