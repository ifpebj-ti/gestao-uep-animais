# 0010. Sessão em cookie HttpOnly

- **Status:** Aceito
- **Data:** 2026-12-04
- **Complementa:** [0001](0001-autenticacao-jwt.md), [0006](0006-sessao-revogavel-e-protecao-do-login.md)

## Contexto

O front guardava o JWT em `localStorage` e o mandava no cabeçalho `Authorization`. Qualquer script que rodasse na página conseguia ler o token e usá-lo de outro lugar por até 8 h. Os ADRs 0001 e 0006 aceitaram esse risco, contando com o escape da saída (`escaparHtml`). Com a CSP que bloqueia scripts inline (#170), injetar um script ficou mais difícil. Mas uma única falha de escape ainda entregaria a sessão inteira.

O front fica em `APP_DOMAIN` e a API em `api.APP_DOMAIN`. São hosts diferentes, mas do mesmo site.

## Decisão

- **Cookie de sessão.** Login por senha, login com Google e troca da própria senha gravam o JWT num cookie `HttpOnly`, `SameSite=Strict` e `Path=/`, que vence junto com o token. O token não vai mais no corpo da resposta.
  - Em produção o cookie é `__Host-sisgep_sessao` e `Secure`: só trafega por HTTPS, fica preso ao host da API e não pode ser sobrescrito por um subdomínio.
  - Fora de produção ele é `sisgep_sessao`, sem `Secure`, para funcionar em `http://localhost`.
- **Leitura.** O `authenticate` lê o cookie. `Authorization: Bearer` continua aceito para scripts e ferramentas que falam com a API.
- **Logout.** `POST /api/auth/logout` apaga o cookie, porque o JavaScript da página não consegue apagar um cookie `HttpOnly`. O botão "Sair" passou a chamar essa rota. Ela encerra todas as sessões da conta, conforme o ADR 0006.
- **CSRF.** O `SameSite=Strict` já impede que outro site mande o cookie. Além dele, a API recusa com 403 qualquer `POST`, `PUT`, `PATCH` ou `DELETE` cujo `Origin` não esteja em `CORS_ORIGINS` (`conferirOrigem`). Requisição sem `Origin`, como curl ou scripts, passa: ela não carrega o cookie de ninguém.
- **Front.**
  - Todas as chamadas usam `credentials: 'include'`.
  - O `localStorage` guarda só os dados do usuário, para redesenhar a tela no F5. A sessão é conferida em `GET /users/me`.
  - O `sisgep_token` deixado por versões antigas é apagado ao abrir a página.

## Alternativas consideradas

- **Manter o `localStorage` e confiar no escape e na CSP:** um único escape esquecido continuaria entregando o token.
- **Token em memória com refresh token em cookie:** também protege o token, mas exige uma rota de refresh e uma segunda credencial. O cookie com o próprio JWT resolve com menos peças. O refresh fica para quando a validade de 8 h for reduzida (ADR 0006).
- **Token CSRF sincronizado:** é redundante com `SameSite=Strict` mais a conferência de `Origin`, já que o front e a API são do mesmo site.

## Consequências

- **Positivas:** um script injetado não consegue ler nem exportar a sessão. Ele ainda age na página enquanto ela está aberta, mas o token não sai dela.
- **Negativas:** a API precisa estar no mesmo site do front (hoje `api.APP_DOMAIN`). Com outro domínio, o `SameSite=Strict` impede o cookie de ir. Em desenvolvimento, front e API precisam usar o mesmo host (`localhost` com `localhost`, não `127.0.0.1` com `localhost`).
- **Riscos aceitos:**
  - Abas abertas antes do deploy perdem a sessão no próximo F5 e a pessoa entra de novo.
  - "Sair" encerra as sessões da conta em todos os aparelhos.
