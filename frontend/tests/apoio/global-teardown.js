// Depois de todos os testes: junta a cobertura coletada e confere o mínimo exigido.
const MCR = require('monocart-coverage-reports');
const config = require('./cobertura');

// Mínimo de linhas cobertas (%). Suba aos poucos conforme novos testes forem entrando.
const MINIMO_LINHAS = Number(process.env.COBERTURA_MINIMA || 55);

// Erro lançado aqui reprova a execução do Playwright (código de saída 1).
// process.exitCode = 1 não basta: o Playwright define o próprio código de
// saída depois do teardown, e a checagem passava sem reprovar nada.
module.exports = async function () {
  if (process.env.COVERAGE === '0') return;
  const resultado = await new MCR.CoverageReport(config).generate();
  const linhas = resultado && resultado.summary && resultado.summary.lines;
  // 0 linhas medidas = o filtro de cobertura.js não achou o script.js (ex.: a URL
  // mudou); o percentual viraria NaN e a comparação abaixo passaria sem medir nada
  if (!linhas || !linhas.total) {
    throw new Error('Cobertura do frontend: nenhuma linha medida. Confira o entryFilter em tests/apoio/cobertura.js.');
  }
  if (linhas.pct < MINIMO_LINHAS) {
    throw new Error('Cobertura de linhas do frontend: ' + linhas.pct + '% (mínimo ' + MINIMO_LINHAS + '%)');
  }
};
