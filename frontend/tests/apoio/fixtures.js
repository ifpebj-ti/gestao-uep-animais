// "test" do Playwright com coleta automática de cobertura de JS em cada teste
// e conferência da CSP: qualquer bloqueio da Content-Security-Policy durante o
// teste (um onclick="..." ou <script> inline esquecido, por exemplo) o reprova.
const base = require('@playwright/test');
const MCR = require('monocart-coverage-reports');
const config = require('./cobertura');

// O axe-core (acessibilidade.spec.js) baixa por fetch() as folhas de estilo
// externas da página para conferir contraste, e o connect-src barra. O app
// nunca faz isso: só esses pedidos, das duas folhas do index.html, são ignorados.
const BUSCA_DO_AXE = /^Connecting to 'https:\/\/(cdngovbr-ds\.estaleiro\.serpro\.gov\.br\/design-system\/fonts\/rawline\/css\/rawline\.css|fonts\.googleapis\.com\/css2\?[^']*)' violates the following Content Security Policy directive: "connect-src/;

const test = base.test.extend({
  page: async function ({ page }, use) {
    const coletar = process.env.COVERAGE !== '0';
    if (coletar) await page.coverage.startJSCoverage({ resetOnNavigation: false });

    // O Chromium avisa cada bloqueio da CSP no console. Um teste que provoca
    // um bloqueio de propósito lê e esvazia esta lista.
    page.cspViolacoes = [];
    page.on('console', function (msg) {
      const texto = msg.text();
      if (msg.type() !== 'error' || !/Content Security Policy/i.test(texto)) return;
      if (BUSCA_DO_AXE.test(texto)) return;
      page.cspViolacoes.push(texto);
    });

    await use(page);

    if (coletar) {
      const dados = await page.coverage.stopJSCoverage();
      await new MCR.CoverageReport(config).add(dados);
    }
    base.expect(page.cspViolacoes, 'bloqueios da Content-Security-Policy durante o teste').toEqual([]);
  }
});

module.exports = { test: test, expect: base.expect };
