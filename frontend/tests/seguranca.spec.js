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

// Segunda barreira (issue #170): mesmo que um dado escape do escaparHtml, a
// CSP não deixa um handler inline nem um <script> injetado executar, e uma
// ação por data-* só chama funções da lista ACOES do script.js.
test.describe('CSP bloqueando scripts inline', function () {
  test('a página vem com a CSP sem unsafe-inline nos scripts', async function ({ page }) {
    const resposta = await page.goto('/');
    const csp = resposta.headers()['content-security-policy'];
    expect(csp).toContain("script-src 'self' https://accounts.google.com/gsi/client");
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
  });

  test('HTML injetado com handler inline e <script> não executa', async function ({ page }) {
    await abrirRebanhoCom(page, function () {});
    await page.evaluate(function () {
      var alvo = document.createElement('div');
      alvo.innerHTML = '<img id="xss-img" src="x" onerror="window.__xssCsp = 1">' +
        '<button id="xss-btn" onclick="window.__xssCsp = 2">x</button>';
      document.body.appendChild(alvo);
      var s = document.createElement('script');
      s.textContent = 'window.__xssCsp = 3';
      document.body.appendChild(s);
    });
    await page.locator('#xss-btn').click();
    await expect.poll(function () { return page.cspViolacoes.length; }).toBeGreaterThanOrEqual(3);
    expect(await page.evaluate(function () { return window.__xssCsp; })).toBeUndefined();
    page.cspViolacoes.length = 0; // bloqueios provocados de propósito
  });

  test('data-click só chama ações da lista, nunca uma global qualquer', async function ({ page }) {
    await abrirRebanhoCom(page, function () {});
    const erros = [];
    page.on('console', function (msg) { if (msg.type() === 'error') erros.push(msg.text()); });
    await page.evaluate(function () {
      var b = document.createElement('button');
      b.id = 'xss-acao';
      b.setAttribute('data-click', 'eval');
      b.setAttribute('data-args', '["window.__xssAcao = 1"]');
      document.body.appendChild(b);
    });
    await page.locator('#xss-acao').click();
    expect(await page.evaluate(function () { return window.__xssAcao; })).toBeUndefined();
    expect(erros.join('\n')).toContain('Ação desconhecida em data-click: eval');
  });
});

test.describe('sessão em cookie HttpOnly', function () {
  test('o token não fica no localStorage nem vai em cabeçalho Authorization', async function ({ page }) {
    const cabecalhos = [];
    page.on('request', function (req) {
      if (req.url().indexOf('http://api.teste/') === 0) cabecalhos.push(req.headers().authorization || null);
    });
    await page.addInitScript(function () {
      if (!sessionStorage.getItem('jaRodou')) { localStorage.setItem('sisgep_token', 'jwt.antigo.vazado'); sessionStorage.setItem('jaRodou', '1'); }
    });
    await abrirRebanhoCom(page, function () {});

    const guardado = await page.evaluate(function () { return JSON.stringify(localStorage); });
    expect(guardado).not.toContain('sisgep_token');
    expect(guardado).not.toContain('jwt.antigo.vazado');
    expect(cabecalhos.length).toBeGreaterThan(0);
    expect(cabecalhos.filter(Boolean)).toEqual([]);
  });
});
