// "test" do Playwright com coleta automática de cobertura de JS em cada teste
// e conferência da CSP: qualquer bloqueio da Content-Security-Policy durante o
// teste (um onclick="..." ou <script> inline esquecido, por exemplo) o reprova.
const base = require('@playwright/test');
const MCR = require('monocart-coverage-reports');
const config = require('./cobertura');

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
      page.cspViolacoes.push(texto);
    });

    await use(page);

    if (coletar) {
      const dados = await page.coverage.stopJSCoverage();
      // teste que só usa page.request não abre o site e não tem o que somar;
      // a lista vazia faria o MCR avisar "coverage data must be Array"
      if (dados.length) await new MCR.CoverageReport(config).add(dados);
    }
    base.expect(page.cspViolacoes, 'bloqueios da Content-Security-Policy durante o teste').toEqual([]);
  }
});

module.exports = { test: test, expect: base.expect };
