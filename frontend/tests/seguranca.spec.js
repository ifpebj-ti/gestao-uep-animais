// Saída escapada: dado vindo da API nunca pode virar marcação na tela (issue #169).
// Usa a mesma API simulada dos fluxos, trocando os campos por cargas com HTML.
const { test, expect } = require('./apoio/fixtures');
const { mockarApiCompleta, novoEstado, PROF } = require('./apoio/api-completa');

const BRINCO_HTML = '<b>XSS-169</b>';
const RACA_HTML = '<img src=x onerror="window.__xssExecutou = true">';

async function abrirRebanhoCom(page, mudarEstado) {
  const estado = novoEstado();
  mudarEstado(estado);
  await mockarApiCompleta(page, estado, PROF);

  await page.goto('/');
  await page.fill('#loginEmail', PROF.email);
  await page.fill('#loginSenha', 'senha123');
  await page.click('#loginForm button[type=submit]');
  await page.locator('#setorGrid .setor-tile', { hasText: 'Bovinocultura' }).click();
  await expect(page.locator('#app')).toBeVisible();
  return estado;
}

test.describe('escape da saída (XSS armazenado)', function () {
  test('brinco e raça com HTML aparecem como texto na tabela do rebanho', async function ({ page }) {
    await abrirRebanhoCom(page, function (estado) {
      estado.animais[0].brinco = BRINCO_HTML;
      estado.animais[0].raca = RACA_HTML;
    });
    await page.locator('#tab-rebanho').click();

    const linha = page.locator('#tabelaAnimais tr').first();
    // O texto aparece literal, com as tags à vista...
    await expect(linha.locator('td.brinco')).toHaveText(BRINCO_HTML);
    await expect(linha).toContainText(RACA_HTML);
    // ...e nenhum elemento foi criado a partir dele.
    await expect(linha.locator('b')).toHaveCount(0);
    await expect(linha.locator('img')).toHaveCount(0);
    expect(await page.evaluate(function () { return window.__xssExecutou; })).toBeUndefined();
  });

  test('brinco com HTML aparece como texto no painel inicial', async function ({ page }) {
    await abrirRebanhoCom(page, function (estado) {
      estado.animais[0].brinco = BRINCO_HTML;
    });

    const feed = page.locator('#feed1');
    await expect(feed).toContainText(BRINCO_HTML);
    // O <b> do próprio template continua lá; o do dado, não.
    await expect(feed.locator('b')).toHaveCount(1);
    await expect(feed.locator('b')).toHaveText(BRINCO_HTML);
  });

  test('nome de insumo com HTML aparece como texto no estoque', async function ({ page }) {
    await abrirRebanhoCom(page, function (estado) {
      estado.insumos[0].nome = '<b>Ração</b>';
      estado.insumos[0].unidade = '<i>kg</i>';
    });
    await page.locator('#tab-estoque').click();

    const tabela = page.locator('#tabelaInsumos');
    await expect(tabela).toContainText('<b>Ração</b>');
    await expect(tabela.locator('b')).toHaveCount(0);
    await expect(tabela.locator('i')).toHaveCount(0);
  });
});
