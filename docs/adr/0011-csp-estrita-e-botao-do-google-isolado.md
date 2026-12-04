# 0011. CSP estrita nos estilos e botão do Google isolado

- **Status:** Aceito
- **Data:** 2026-12-04
- **Complementa:** [0010](0010-sessao-em-cookie-httponly.md)

## Contexto

Depois da #170, a CSP do front já bloqueava scripts inline, mas `style-src` mantinha `'unsafe-inline'`, porque o front usava 131 atributos `style="..."` (104 no `index.html` e 27 no HTML montado pelo `script.js`). Com isso, um HTML injetado não executava código, mas ainda podia cobrir a tela com um elemento por cima, esconder um aviso de confirmação ou desenhar um falso formulário de login (#283).

Trocar os atributos por classes resolve o nosso código, mas não o do Google. O SDK do botão "Continuar com o Google" (`gsi/client`) monta o botão dentro da nossa página e injeta um `<style>` e atributos `style` próprios. Com `style-src` estrito, o navegador bloqueia esses estilos e o botão aparece quebrado (o logo ocupa a tela toda). Incluir a folha `https://accounts.google.com/gsi/style` na página não muda isso.

## Decisão

- **Sem `style=` no nosso código.** Os 131 atributos viraram classes no fim do `style.css` (seção 17), onde valem por cima das regras anteriores, como valia o atributo. A comparação dos estilos calculados de todas as telas e janelas, no desktop e no celular, ficou idêntica antes e depois.
  - Duas cores vêm de tabelas do código (selo do setor e bloco da agenda). Elas vão em `data-cor` e são aplicadas por `elemento.style`, que a CSP não bloqueia.
- **Botão do Google isolado.** O SDK roda em `google-login.html`, uma página só do botão, carregada num iframe do próprio site na tela de login.
  - Ela tem uma CSP própria, que aceita estilo inline e o SDK do Google, com `frame-ancestors 'self'`.
  - Ela não mostra dado da API nem da URL e não fala com a API. Quando a pessoa escolhe a conta, ela entrega o `credential` à página principal por `postMessage`.
  - A página principal aceita a mensagem só se ela vier da mesma origem e do próprio iframe, e só então chama `POST /api/auth/google`.
- **Página principal.** `script-src 'self'` e `style-src` sem `'unsafe-inline'`, sem nenhum domínio do Google. Ela só aceita iframes do próprio site (`frame-src 'self'`).
- **Testes.** O servidor dos testes manda as duas CSPs, e a fixture reprova qualquer bloqueio.

## Alternativas consideradas

- **Manter `'unsafe-inline'` em `style-src`:** deixa aberto justamente o ataque de aparência que a #283 quer fechar.
- **Hash do `<style>` do Google:** quebra sem aviso a cada atualização do SDK. Também não cobre os atributos `style`, que exigiriam `'unsafe-hashes'`.
- **Nonce:** exige gerar um valor por resposta, e o front é servido como arquivo estático pelo nginx.
- **Botão próprio chamando `prompt()`:** o `prompt()` não aparece para quem não tem sessão do Google aberta (aba anônima), motivo pelo qual o botão nativo foi escolhido.

## Consequências

- **Positivas:**
  - Um HTML injetado na página principal não executa script nem muda a aparência.
  - O código do Google fica fora da página que mostra os dados do sistema.
- **Negativas:**
  - O botão do Google depende de um iframe e de troca de mensagens.
  - Mudanças no botão passam a ser feitas em `js/google-login.js`.
  - Estilo novo precisa ir para o `style.css`, porque `style="..."` quebra os testes.
- **Riscos aceitos:** a página do botão mantém `'unsafe-inline'` nos estilos. Ela não tem conteúdo vindo de fora, então não há onde injetar HTML nela.
