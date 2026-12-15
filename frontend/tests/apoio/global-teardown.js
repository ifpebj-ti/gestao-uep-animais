// Depois de todos os testes: junta a cobertura coletada e confere o mínimo exigido.
const MCR = require('monocart-coverage-reports');
const config = require('./cobertura');

// Mínimo de statements cobertos (%), o mesmo do backend e do serviço de dados.
// Conferimos statements, e não o "lines" do monocart: ele conta como linha
// qualquer linha com código, inclusive "}" e "} else {", e fica bem abaixo
// do "Lines" do resumo impresso (que conta só as linhas executáveis, como o c8).
const MINIMO = Number(process.env.COBERTURA_MINIMA || 90);

// Erro lançado aqui reprova a execução do Playwright (código de saída 1).
// process.exitCode = 1 não basta: o Playwright define o próprio código de
// saída depois do teardown, e a checagem passava sem reprovar nada.
module.exports = async function () {
  if (process.env.COVERAGE === '0') return;
  const resultado = await new MCR.CoverageReport(config).generate();
  const statements = resultado && resultado.summary && resultado.summary.statements;
  // 0 statements medidos = o filtro de cobertura.js não achou o script.js (ex.: a URL
  // mudou); o percentual viraria NaN e a comparação abaixo passaria sem medir nada
  if (!statements || !statements.total) {
    throw new Error('Cobertura do frontend: nada medido. Confira o entryFilter em tests/apoio/cobertura.js.');
  }
  if (statements.pct < MINIMO) {
    throw new Error('Cobertura de statements do frontend: ' + statements.pct + '% (mínimo ' + MINIMO + '%)');
  }
};
