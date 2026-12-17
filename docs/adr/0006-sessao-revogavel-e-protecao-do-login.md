# 0006. Sessão revogável e proteção do login

- **Status:** Aceito
- **Data:** 2026-12-01
- **Complementa:** [0001](0001-autenticacao-jwt.md)

## Contexto

A auditoria de segurança de 29 e 30/11/2026 confirmou em produção: login sem limite de tentativas (10 senhas erradas em 7 s, todas 401), resposta mais rápida para e-mail inexistente, token de 8 h que continuava valendo depois de a senha ser trocada, nenhum logout no servidor, verificação do JWT sem algoritmo fixo e contas de demonstração entrando com a senha pública do repositório (CONS-01, 02, 06, 07, 11, 20, 27). O ADR 0001 já listava parte disso como pendência.

A API roda numa instância só, atrás de um Caddy, sem Redis. O front guarda o token em `localStorage` e não renova o token sozinho.

## Decisão

- **Versão de sessão por conta.** `users.sessao_versao` vai dentro do token (`ver`) e o `authenticate`, que já relia a conta a cada requisição, confere a versão. Trocar a senha, por qualquer caminho, e `POST /api/auth/logout` incrementam a versão: todos os tokens anteriores da conta caem na hora. A validade continua 8 h, porque reduzir sem refresh token deslogaria as pessoas no meio do turno.
- **Algoritmo fixo.** Assinatura e verificação só em HS256.
- **Limite de falhas em memória.** 5 falhas por conta ou 20 por IP em 15 min bloqueiam por 15 min, dobrando a cada novo bloqueio (até 24 h), com 429 e `Retry-After`. Só falhas contam, para uma turma na mesma rede não ser barrada. *(Atualização de 17/12/2026: o padrão por IP passou a 200, porque 20 erros de senha numa sala inteira já bloqueavam o login de todos.)* `trust proxy` = 1 em produção, para o IP ser o do cliente e não o do Caddy.
- **Tempo e mensagem constantes.** Toda falha de login compara a senha com um hash (fictício quando a conta não existe) e devolve a mesma mensagem.
- **Senha padrão bloqueada.** Em produção, conta semente com a senha padrão não entra (403).
- **Troca de senha de terceiro** pela Diretoria exige a senha de quem age; o titular é avisado por e-mail.
- **Recuperação por e-mail.** Token aleatório de 256 bits, só o SHA-256 no banco, uso único, 30 min, envio por SMTP configurado no `.env`.

## Alternativas consideradas

- **Lista de tokens revogados (por `jti`):** revoga um token específico, mas cresce sem parar e exige limpeza. A versão por conta resolve os casos reais (senha trocada, logout, conta comprometida) com uma coluna.
- **Refresh token com validade curta:** é o caminho para baixar de 8 h, mas exige mudança no front. Fica para quando o front for alterado.
- **`express-rate-limit`:** conta requisições, não falhas, e não tem bloqueio por conta. Seria preciso o contador próprio de qualquer forma.
- **Redis para o limite:** desnecessário com uma instância só.

## Consequências

- **Positivas:** força bruta e enumeração deixam de funcionar; um token roubado cai quando a senha é trocada; a Diretoria consegue trocar a própria senha e qualquer pessoa recupera a senha sozinha.
- **Custo:** a contagem de falhas some quando a API reinicia, e com mais de uma réplica precisaria ir para um armazenamento comum.
- **Riscos aceitos:** o token continua em `localStorage` (risco que depende do escape no front; resolvido no [ADR 0010](0010-sessao-em-cookie-httponly.md)); `POST /auth/logout` encerra todas as sessões da conta, não só a do aparelho; sem SMTP configurado a recuperação responde 503 e o caminho continua sendo o professor ou a Diretoria.
