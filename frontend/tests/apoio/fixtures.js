// "test" do Playwright com coleta automática de cobertura de JS em cada teste.
const base = require('@playwright/test');
const MCR = require('monocart-coverage-reports');
const config = require('./cobertura');

const test = base.test.extend({
  page: async function ({ page }, use) {
    const coletar = process.env.COVERAGE !== '0';
    if (coletar) await page.coverage.startJSCoverage({ resetOnNavigation: false });
    await use(page);
    if (coletar) {
      const dados = await page.coverage.stopJSCoverage();
      await new MCR.CoverageReport(config).add(dados);
    }
  }
});

module.exports = { test: test, expect: base.expect };
