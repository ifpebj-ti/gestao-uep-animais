# 0012. Sessão curta renovada pelo uso

- **Status:** Aceito
- **Data:** 2026-12-05
- **Complementa:** [0001](0001-autenticacao-jwt.md), [0006](0006-sessao-revogavel-e-protecao-do-login.md), [0010](0010-sessao-em-cookie-httponly.md)

## Contexto

O token de sessão valia 8 h (CONS-27, #166). Os ADRs 0001 e 0006 mantiveram esse prazo para cobrir um turno de trabalho sem pedir login de novo, e deixaram a redução para quando houvesse renovação. O ADR 0010 tirou o token do alcance do JavaScript, mas um computador esquecido aberto no setor continuava com a sessão valendo por até 8 h.

## Decisão

- **Validade de 2 h** (`JWT_EXPIRES_IN`, padrão `2h`).
- **Renovação pelo uso.** Quando o token do cookie já passou da metade da validade, o `authenticate` grava na resposta um cookie com token novo, de mais 2 h. Quem usa o sistema não percebe nada. Quem fica 2 h sem nenhuma chamada à API volta para o login.
- **Teto da sessão.** O token leva `ini`, a hora do login, que se mantém nas renovações. Passadas `SESSAO_MAXIMA_HORAS` (padrão 12) desde o login, a renovação para e a sessão acaba quando o token vencer.
- **Só o cookie é renovado.** Token enviado como `Authorization: Bearer` (scripts e ferramentas) não ganha renovação.
- Sem rota de refresh nem segunda credencial: a renovação reaproveita o próprio cookie `HttpOnly` e a versão de sessão do ADR 0006 (logout e troca de senha continuam derrubando tudo na hora).

## Alternativas consideradas

- **Manter 8 h:** deixa a sessão aberta por um turno inteiro num computador esquecido.
- **2 h sem renovação:** joga a pessoa para o login no meio do uso.
- **Refresh token separado:** exige rota de refresh e uma segunda credencial guardada. A renovação no próprio cookie dá o mesmo resultado com menos peças.

## Consequências

- **Positivas:** uma sessão parada morre em até 2 h; uma sessão em uso morre em até 12 h depois do login, mesmo com renovações.
- **Negativas:** quem fica mais de 2 h com a tela aberta sem usar volta para o login e perde o que não tinha salvo.
- **Riscos aceitos:** várias chamadas simultâneas podem renovar o token mais de uma vez; o navegador fica com o último cookie, e todos valem até vencer.
