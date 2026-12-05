# 0013. Contas da Diretoria geridas pelo servidor

- **Status:** Aceito
- **Data:** 2026-12-05
- **Complementa:** [0006](0006-sessao-revogavel-e-protecao-do-login.md)

## Contexto

A auditoria apontou que a Diretoria (ADMIN) não se gerencia (CONS-16): pela API, uma conta da Diretoria não cria, não desativa e não reativa outra. Uma segunda conta só nascia pelo seed ou por SQL direto no banco, sem validação e sem registro. Se a única conta perdesse a senha, a recuperação dependia de mexer no banco.

## Decisão

- **Comando no servidor.** `src/db/conta-diretoria.js` lista, cria, desativa e reativa contas da Diretoria. Roda na VM, dentro do contêiner do backend, ao lado do `redefinir-senha.js`.
- **Pela API, nada muda:** a Diretoria continua gerenciando só Professores. Um token de ADMIN roubado não cria uma Diretoria nova nem desativa as outras.
- **Regras do comando:**
  - e-mail institucional (`@ifpe.edu.br`), nome sem HTML e a mesma política de senha da API, pedida no terminal;
  - desativar encerra as sessões abertas da conta e nunca desativa a última conta ativa;
  - cada criação, desativação e reativação vai para a trilha de auditoria.
- **Rotina:** manter duas contas da Diretoria ativas. O passo a passo está no README, em "Contas da Diretoria".

## Alternativas consideradas

- **Diretoria cria Diretoria pela API, confirmando a própria senha:** um token roubado mais a senha (por exemplo, de phishing) bastariam para criar um ADMIN permanente.
- **Deixar como estava:** a segunda conta continuaria nascendo por SQL, sem validação nem registro.

## Consequências

- **Positivas:** criar ou desativar uma Diretoria exige acesso à VM, além de credenciais do sistema, e deixa registro.
- **Negativas:** a troca de Diretoria depende de alguém com acesso ao servidor.
- **Riscos aceitos:** quem tem acesso à VM continua podendo tudo no banco; essa é a fronteira de confiança do sistema.
