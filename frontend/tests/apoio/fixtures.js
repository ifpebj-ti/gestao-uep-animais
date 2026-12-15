// "test" do Playwright com coleta automática de cobertura de JS em cada teste
// e conferência da CSP: qualquer bloqueio da Content-Security-Policy durante o
// teste (um onclick="..." ou <script> inline esquecido, por exemplo) o reprova.
const base = require('@playwright/test');
const MCR = require('monocart-coverage-reports');
const config = require('./cobertura');

const test = base.test.extend({
  page: async function ({ page }, use) {
    const coletar = process.env.COVERAGE !== '0';
    // O Chromium só devolve a cobertura do script.js carregado no momento: o que
    // rodou antes de um F5 (page.reload) ou de um novo page.goto se perdia, e
    // a cobertura saía menor do que a real. Por isso a coleta é fechada e somada
    // antes de cada recarga, e reaberta logo depois.
    async function guardarCobertura() {
      const dados = await page.coverage.stopJSCoverage();
      // teste que só usa page.request não abre o site e não tem o que somar;
      // a lista vazia faria o MCR avisar "coverage data must be Array"
      if (dados.length) await new MCR.CoverageReport(config).add(dados);
    }
    if (coletar) {
      await page.coverage.startJSCoverage({ resetOnNavigation: false });
      ['reload', 'goto'].forEach(function (metodo) {
        const original = page[metodo].bind(page);
        page[metodo] = async function () {
          await guardarCobertura();
          await page.coverage.startJSCoverage({ resetOnNavigation: false });
          return original.apply(null, arguments);
        };
      });
    }

    // O Chromium avisa cada bloqueio da CSP no console. Um teste que provoca
    // um bloqueio de propósito lê e esvazia esta lista.
    page.cspViolacoes = [];
    page.on('console', function (msg) {
      const texto = msg.text();
      if (msg.type() !== 'error' || !/Content Security Policy/i.test(texto)) return;
      page.cspViolacoes.push(texto);
    });

    await use(page);

    if (coletar) await guardarCobertura();
    base.expect(page.cspViolacoes, 'bloqueios da Content-Security-Policy durante o teste').toEqual([]);
  }
});

module.exports = { test: test, expect: base.expect };
