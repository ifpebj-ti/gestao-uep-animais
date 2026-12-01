// Configuração dos testes de interface do frontend (Playwright).
// Rodar: npm run test:e2e   |   Com relatório de cobertura: npm run test:coverage
const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.js',
  timeout: 30000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  globalTeardown: './tests/apoio/global-teardown.js',
  use: {
    baseURL: 'http://localhost:4173',
    viewport: { width: 1280, height: 900 },
    // CHROMIUM_PATH só é usado em ambientes sem o Chromium do Playwright instalado
    launchOptions: process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}
  },
  // Sobe um servidor estático simples servindo src/ (o mesmo que o Nginx faz em produção)
  webServer: {
    command: 'node tests/apoio/servidor.js',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI
  }
});
