// Depois de todos os testes: junta a cobertura coletada e confere o mínimo exigido.
const MCR = require('monocart-coverage-reports');
const config = require('./cobertura');

// Mínimo de linhas cobertas (%). Suba aos poucos conforme novos testes forem entrando.
const MINIMO_LINHAS = Number(process.env.COBERTURA_MINIMA || 55);

module.exports = async function () {
  if (process.env.COVERAGE === '0') return;
  const resultado = await new MCR.CoverageReport(config).generate();
  if (!resultado || !resultado.summary || !resultado.summary.lines) return;
  const pct = resultado.summary.lines.pct;
  if (pct < MINIMO_LINHAS) {
    console.error('\nCobertura de linhas do frontend: ' + pct + '% (mínimo ' + MINIMO_LINHAS + '%)');
    process.exitCode = 1;
  }
};
