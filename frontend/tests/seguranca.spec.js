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
  test('a página vem com a CSP sem unsafe-inline nos scripts nem nos estilos', async function ({ page }) {
    const resposta = await page.goto('/');
    const csp = resposta.headers()['content-security-policy'];
    expect(csp).toContain("script-src 'self';");
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(csp).not.toMatch(/style-src[^;]*unsafe-inline/);
    expect(csp).toContain("frame-src 'self';");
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

// Terceira etapa (#283): sem 'unsafe-inline' nos estilos, um HTML injetado não
// consegue cobrir a tela nem esconder um aviso com style="...".
test.describe('CSP bloqueando estilos inline', function () {
  test('style= e <style> injetados não são aplicados', async function ({ page }) {
    await abrirRebanhoCom(page, function () {});
    await page.evaluate(function () {
      var alvo = document.createElement('div');
      alvo.innerHTML = '<div id="xss-capa" style="position:fixed;inset:0;z-index:99999;background:red">capa</div>' +
        '<style>#app{display:none}</style>';
      document.body.appendChild(alvo);
    });
    await expect.poll(function () { return page.cspViolacoes.length; }).toBeGreaterThanOrEqual(2);
    expect(await page.locator('#xss-capa').evaluate(function (el) { return getComputedStyle(el).position; })).toBe('static');
    await expect(page.locator('#app')).toBeVisible();
    page.cspViolacoes.length = 0; // bloqueios provocados de propósito
  });
});

// O SDK do Google injeta estilo inline, então o botão roda isolado em
// google-login.html, num iframe com CSP própria.
test.describe('botão do Google isolado no iframe', function () {
  const GSI_FALSO = 'window.google = { accounts: { id: {' +
    ' initialize: function (o) { window.__gsiCallback = o.callback; },' +
    ' renderButton: function (el) { el.textContent = "botão do Google"; } } } };';

  async function abrirLoginComGoogle(page) {
    const estado = novoEstado();
    await mockarApiCompleta(page, estado, PROF);
    await page.route('**/js/config.js', function (r) {
      r.fulfill({ contentType: 'text/javascript', body: 'window.__APP_CONFIG__ = { API_BASE: "http://api.teste/api", GOOGLE_CLIENT_ID: "cliente-teste" };' });
    });
    await page.route('https://accounts.google.com/gsi/client', function (r) { r.fulfill({ contentType: 'text/javascript', body: GSI_FALSO }); });
    await page.goto('/');
    await expect(page.frameLocator('#googleLoginFrame').locator('#botaoGoogle')).toHaveText('botão do Google');
    return estado;
  }

  test('a página do botão tem CSP própria e só abre dentro do site', async function ({ page }) {
    const resposta = await page.goto('/google-login.html');
    const csp = resposta.headers()['content-security-policy'];
    expect(csp).toContain("frame-ancestors 'self'");
    expect(csp).toContain("script-src 'self' https://accounts.google.com/gsi/client");
    expect(csp).not.toContain('api.teste'); // o iframe não fala com a API
  });

  test('o credential do Google vai do iframe para POST /auth/google', async function ({ page }) {
    const estado = await abrirLoginComGoogle(page);
    const quadro = page.frame({ url: /google-login.html/ });
    await quadro.evaluate(function () { window.__gsiCallback({ credential: 'cred-teste' }); });
    await expect.poll(function () {
      return estado.chamadas.filter(function (c) { return c.p === '/auth/google'; }).map(function (c) { return c.corpo.credential; });
    }).toEqual(['cred-teste']);
  });

  test('conta nova pelo Google fica pendente; conta liberada entra na escolha de setor', async function ({ page }) {
    const estado = await abrirLoginComGoogle(page);
    const quadro = page.frame({ url: /google-login.html/ });
    estado.googleResposta = { status: 202, corpo: { pendente: true, message: 'Conta criada, aguardando aprovação da Diretoria.' } };
    await quadro.evaluate(function () { window.__gsiCallback({ credential: 'cred-nova' }); });
    await expect(page.locator('#loginError')).toContainText('aguardando aprovação da Diretoria');

    estado.googleResposta = { status: 200, corpo: { user: PROF } };
    await quadro.evaluate(function () { window.__gsiCallback({ credential: 'cred-liberada' }); });
    await expect(page.locator('#setorGrid .setor-tile', { hasText: 'Bovinocultura' })).toBeVisible();
  });

  test('e-mail de fora do IFPE: o aviso da API aparece no login', async function ({ page }) {
    await abrirLoginComGoogle(page);
    await page.frame({ url: /google-login.html/ }).evaluate(function () { window.__gsiCallback({ credential: 'cred-gmail' }); });
    await expect(page.locator('#loginError')).toContainText('exclusivo para e-mails institucionais');
  });

  test('mensagem que não vem do iframe é ignorada', async function ({ page }) {
    const estado = await abrirLoginComGoogle(page);
    await page.evaluate(function () {
      window.postMessage({ origem: 'sisgep-google', tipo: 'credencial', credential: 'forjado' }, window.location.origin);
    });
    await page.waitForTimeout(300);
    expect(estado.chamadas.filter(function (c) { return c.p === '/auth/google'; })).toEqual([]);
  });

  test('sem GOOGLE_CLIENT_ID o iframe avisa e o botão vira o aviso de indisponível', async function ({ page }) {
    await mockarApiCompleta(page, novoEstado(), PROF);
    await page.goto('/');
    await expect(page.locator('#googleButtonContainer')).toContainText('Login com Google indisponível');
    await expect(page.locator('#googleLoginFrame')).toHaveCount(0);
    // sem o Google, a dica some e o formulário de e-mail e senha já vem aberto
    await expect(page.locator('#googleDica')).toBeHidden();
    await expect(page.locator('#loginPorEmail')).toHaveAttribute('open', '');
    await expect(page.locator('#loginEmail')).toBeVisible();
  });

  test('com o Google disponível, ele vem em destaque e e-mail e senha ficam recolhidos', async function ({ page }) {
    await abrirLoginComGoogle(page);
    await expect(page.locator('#googleLoginFrame')).toBeVisible();
    await expect(page.locator('#googleDica')).toBeVisible();
    await expect(page.locator('#loginPorEmail')).not.toHaveAttribute('open', '');
    await expect(page.locator('#loginEmail')).toBeHidden();
    await page.getByText('Entrar com e-mail e senha').click();
    await expect(page.locator('#loginEmail')).toBeVisible();
    await expect(page.locator('#loginEmail')).toBeFocused();
    await expect(page.locator('#loginPorEmail .auth-forgot button')).toBeVisible();
  });

  test('quem entrou por e-mail da última vez encontra o formulário aberto ao sair', async function ({ page }) {
    await abrirLoginComGoogle(page);
    await page.getByText('Entrar com e-mail e senha').click();
    await page.fill('#loginEmail', PROF.email);
    await page.fill('#loginSenha', 'senha123');
    await page.click('#loginForm button[type=submit]');
    await expect(page.locator('#setorGrid .setor-tile').first()).toBeVisible();
    await page.locator('#setorGrid .setor-tile', { hasText: 'Bovinocultura' }).click();
    await page.locator('.icon-btn').click();
    await page.locator('.user-menu-item.danger').click();
    await expect(page.locator('#auth-login')).toBeVisible();
    await expect(page.locator('#loginPorEmail')).toHaveAttribute('open', '');
    await expect(page.locator('#loginEmail')).toBeVisible();
  });
});

// Estilos e fontes saem do próprio site (issue #284): nada de CSS de CDN,
// que mudaria a página sem passar por esta CSP nem por revisão.
test.describe('fontes do próprio site', function () {
  test('a CSP aceita estilos e fontes só do próprio site', async function ({ page }) {
    const csp = (await page.goto('/')).headers()['content-security-policy'];
    expect(csp).toContain("style-src 'self';");
    expect(csp).toContain("font-src 'self';");
  });

  test('a tela de login não pede nada a outro domínio e as fontes carregam', async function ({ page, baseURL }) {
    const origem = new URL(baseURL).origin;
    const externos = [];
    page.on('request', function (req) {
      const url = req.url();
      if (/^https?:/.test(url) && new URL(url).origin !== origem) externos.push(url);
    });
    await page.goto('/');
    await page.evaluate(function () { return document.fonts.ready; });

    const fontes = await page.evaluate(async function () {
      const pedidos = ['400 16px Rawline', 'italic 400 16px Rawline', '600 16px Rawline', '700 16px Rawline', '800 16px Rawline', '800 16px "Open Sans"'];
      const resultado = {};
      for (const pedido of pedidos) {
        const faces = await document.fonts.load(pedido, 'SISGEP ção');
        resultado[pedido] = faces.length > 0 && faces.every(function (f) { return f.status === 'loaded'; });
      }
      return resultado;
    });

    expect(externos).toEqual([]);
    expect(Object.values(fontes).every(Boolean), JSON.stringify(fontes)).toBe(true);
  });
});

// Comentário HTML vai junto para o navegador: não pode contar quem vê o quê
// nem listar as rotas da API (issue #174, alerta do ZAP).
test.describe('comentários do HTML publicado', function () {
  const SENSIVEL = /backend|\/api\/|diretoria|professor|perfil|\brole|admin|aluno|t[eé]cnico|estagi/i;

  for (const caminho of ['/', '/google-login.html']) {
    test('nenhum comentário de ' + caminho + ' descreve perfis ou rotas da API', async function ({ page }) {
      const html = await (await page.request.get(caminho)).text();
      const comentarios = html.match(/<!--[\s\S]*?-->/g) || [];
      expect(comentarios.filter(function (c) { return SENSIVEL.test(c); })).toEqual([]);
    });
  }
});
