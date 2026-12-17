# Testes do frontend

Testes de interface com [Playwright](https://playwright.dev/) rodando no Chromium. A API do backend é
**simulada** (`tests/apoio/api.js`), então não precisam de banco, Docker nem backend no ar.

## O que é testado
| Arquivo | Cobre |
|---|---|
| `login.spec.js` | login inválido, abas por perfil (aluno, professor, diretoria), abas pelo teclado |
| `calendario.spec.js` | agenda de atividades: listar (um mês por vez), criar, editar, remover, permissões (aluno x professor), filtros, navegação por mês e virada de ano, erros, foco do teclado |
| `acessibilidade.spec.js` | auditoria automática axe-core (WCAG 2.1 A/AA): calendário, janela de atividade, login, esqueci minha senha e confirmação de exclusão |
| `fluxos.spec.js` | sessão (F5, Voltar do navegador, token vencido, sair), menu do usuário, Meu perfil e Configurações, confirmação de exclusão, editar/excluir animal e insumo, insumos excluídos e restaurar, apagar entrada/saída do histórico, editar integrante da equipe, integrante sem senha (convite e reenvio), esqueci minha senha e layout no celular (375 px) |
| `adminGeral.spec.js` | administrador geral: abas da Diretoria e Todas as Contas, Professor responsável e UEP, filtros, ativar, desativar, trocar perfil, mover de equipe e UEP, erros da API e acessibilidade |
| `pedidoAcesso.spec.js` | primeiro acesso de estudante pelo Google: escolher UEP e Professor e pedir acesso, desafio vencido, criar a senha depois de aprovado, aprovar e recusar pedidos na Minha Equipe e em Todas as Contas, aprovar Professor escolhendo as UEPs, erros e acessibilidade |
| `seguranca.spec.js` | saída escapada (XSS armazenado) e CSP: cabeçalho sem `unsafe-inline` nos scripts e nos estilos, handler inline, `<script>`, `style=` e `<style>` injetados não têm efeito, `data-click` só chama ações da lista; botão do Google isolado no iframe (CSP própria, credential por `postMessage` só do iframe) |

## Como rodar
```
cd frontend
npm install
npx playwright install chromium     # só na primeira vez
npm run test:e2e                    # testes, sem cobertura
npm run test:coverage               # testes + cobertura de js/script.js (relatório em coverage/index.html)
```
A cobertura mínima é 90% de statements, a mesma do backend, e muda pela variável
`COBERTURA_MINIMA` (ex.: `COBERTURA_MINIMA=60 npm run test:coverage`). Valor atual:
~92% de statements e ~97% de linhas. O mínimo confere statements porque o "lines"
do monocart conta também linhas como `}` e `} else {`.
A coleta é fechada e somada antes de cada `page.reload()` e `page.goto()`
(ver `apoio/fixtures.js`): sem isso, o que rodou antes do F5 não entrava na conta.

## Como escrever um teste novo
1. `const { test, expect } = require('./apoio/fixtures');` (coleta a cobertura sozinho)
2. `await mockarApi(page, { ... })` (calendário) ou `mockarApiCompleta(page, estado, usuario)` (animais, insumos, equipe, senha, documentos, acessos e relatórios; contas `PROF`, `ALUNO` e `DIRETORIA`) e `await entrar(page, 'aluno@ifpe.test')` (perfis: `prof@`, `aluno@`, `dir@`)
3. Se a tela chamar uma rota nova, adicione a resposta em `tests/apoio/api.js`.

## CSP nos testes
O servidor dos testes (`tests/apoio/servidor.js`) manda a mesma Content-Security-Policy do `Caddyfile`, e a
fixture reprova o teste se o navegador bloquear qualquer coisa. Por isso não use `onclick="..."`, `onchange`
etc. no HTML nem em strings do `script.js`: use `data-click="nomeDaFuncao"` (ou `data-change`, `data-submit`,
`data-enter`) com `data-args`, e inclua a função na lista `ACOES` (seção 16 do `script.js`). No HTML montado
pelo JS, gere os atributos com `acaoAttr('click', 'nomeDaFuncao', [args])`.

O mesmo vale para estilo: `style="..."` no HTML ou em strings do `script.js` é bloqueado. Crie uma classe no
`style.css` (a seção 17 tem as utilitárias `u-*`), ou, para valor calculado na hora, use `elemento.style.x = ...`,
que a CSP permite. O botão do Google é a exceção: roda em `google-login.html`, num iframe com CSP própria
(ver ADR 0011).

## Na esteira
O job `test` do `.github/workflows/ci.yml` roda `npm ci`, instala o Chromium do Playwright e executa
`npm run test:coverage`. Se a cobertura de linhas do `js/script.js` ficar abaixo do mínimo, a esteira falha.
O relatório (`frontend/coverage` e `frontend/playwright-report`) fica como artefato `cobertura-frontend`.
