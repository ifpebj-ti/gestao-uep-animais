// Configuração do relatório de cobertura do JavaScript do frontend (js/script.js).
// Usa a cobertura V8 do Chromium; cada teste soma a sua parte e o relatório é gerado no final.
module.exports = {
  name: 'Cobertura do frontend (js/script.js)',
  outputDir: './coverage',
  reports: ['text-summary', 'lcov', 'html'],
  entryFilter: { '**/js/script.js': true },
  sourceFilter: { '**/js/script.js': true }
};
