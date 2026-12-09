// Segundo fator da Diretoria (ADR 0021): ativação com QR code e códigos de recuperação,
// verificação pelo código do aplicativo ou por um código de recuperação.
const { test, expect } = require('./apoio/fixtures');
const AxeBuilder = require('@axe-core/playwright').default;
const { mockarApiCompleta, novoEstado, DIRETORIA, PROF } = require('./apoio/api-completa');

async function preparar(page, etapa, usuario) {
  const estado = novoEstado();
  estado.mfa = etapa;
  await mockarApiCompleta(page, estado, usuario || DIRETORIA);
  return estado;
}
async function logar(page, email) {
  await page.goto('/');
  await page.fill('#loginEmail', email || DIRETORIA.email);
  await page.fill('#loginSenha', 'senha123');
  await page.click('#loginForm button[type=submit]');
}

test('primeira entrada: ativa com o QR code, mostra os códigos de recuperação e só segue depois de guardá-los', async function ({ page }) {
  const estado = await preparar(page, 'ativar');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await logar(page);
  await expect(page.locator('#auth-mfa')).toBeVisible();
  await expect(page.locator('#mfaTitulo')).toHaveText('Ative a verificação em duas etapas');
  await expect(page.locator('#mfaQr')).toBeVisible();
  await expect(page.locator('#mfaSegredo')).toHaveText('JBSW Y3DP EHPK 3PXP JBSW Y3DP');
  await expect(page.locator('#mfaAlternar')).toBeHidden();

  await page.fill('#mfaCodigo', '12');
  await page.click('#btnMfa');
  await expect(page.locator('#mfaError')).toContainText('6 dígitos');
  await page.fill('#mfaCodigo', '999999');
  await page.click('#btnMfa');
  await expect(page.locator('#mfaError')).toContainText('Código incorreto');
  await expect(page.locator('#mfaCodigo')).toHaveValue('');

  await page.fill('#mfaCodigo', '123456');
  await page.click('#btnMfa');
  await expect(page.locator('#mfaListaCodigos li')).toHaveText(['AAAA-BBBB', 'CCCC-DDDD', 'EEEE-FFFF', 'GGGG-HHHH']);
  await expect(page.locator('#mfaVoltar')).toBeHidden();
  await expect(page.locator('#btnMfaContinuar')).toBeDisabled();
  await page.click('.mfa-copiar');
  await expect(page.locator('.toast-sucesso', { hasText: 'Códigos copiados' })).toBeVisible();
  expect(await page.evaluate(function () { return navigator.clipboard.readText(); })).toContain('AAAA-BBBB\nCCCC-DDDD');
  await page.check('#mfaGuardei');
  await page.click('#btnMfaContinuar');
  await expect(page.locator('#auth-setor')).toBeVisible();
  const confirmar = estado.chamadas.filter(function (c) { return c.p === '/auth/mfa/ativacao/confirmar'; });
  expect(confirmar[confirmar.length - 1].corpo).toEqual({ desafio: 'desafio-ativar', codigo: '123456' });
});

test('com o segundo fator ativo: entra com o código do aplicativo', async function ({ page }) {
  const estado = await preparar(page, 'verificar');
  await logar(page);
  await expect(page.locator('#mfaTitulo')).toHaveText('Verificação em duas etapas');
  await expect(page.locator('#mfaAtivar')).toBeHidden();
  await page.fill('#mfaCodigo', '654 321');
  await page.click('#btnMfa');
  await expect(page.locator('#auth-setor')).toBeVisible();
  expect(estado.chamadas.filter(function (c) { return c.p === '/auth/mfa/verificar'; })[0].corpo).toEqual({ desafio: 'desafio-verificar', codigo: '654321' });
});

test('sem o celular: entra com um código de recuperação e é avisado de quantos restam', async function ({ page }) {
  await preparar(page, 'verificar');
  await logar(page);
  await page.click('#btnMfaAlternar');
  await expect(page.locator('#mfaCampoRecuperacao')).toBeVisible();
  await expect(page.locator('#mfaCampoCodigo')).toBeHidden();
  await page.click('#btnMfa');
  await expect(page.locator('#mfaError')).toContainText('Digite um dos códigos');
  await page.fill('#mfaRecuperacao', 'ZZZZ-ZZZZ');
  await page.click('#btnMfa');
  await expect(page.locator('#mfaError')).toContainText('inválido ou já usado');
  await page.fill('#mfaRecuperacao', 'abcd-efgh');
  await page.click('#btnMfa');
  await expect(page.locator('#auth-setor')).toBeVisible();
  await expect(page.locator('.toast-sucesso', { hasText: 'Restam 1' })).toBeVisible();
});

test('Voltar descarta o desafio e volta para o login com a senha apagada', async function ({ page }) {
  await preparar(page, 'verificar');
  await logar(page);
  await page.click('#btnMfaAlternar');
  await page.click('#mfaVoltar button');
  await expect(page.locator('#auth-login')).toBeVisible();
  await expect(page.locator('#loginSenha')).toHaveValue('');
  await logar(page);
  await expect(page.locator('#mfaCampoCodigo')).toBeVisible(); // reabre no código do aplicativo
});

test('desafio vencido na ativação mostra o erro do servidor', async function ({ page }) {
  const estado = await preparar(page, 'ativar');
  await page.route('http://api.teste/api/auth/mfa/ativacao', function (r) {
    r.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'O tempo para a verificação acabou. Entre de novo com e-mail e senha.' }) });
  });
  await logar(page);
  await expect(page.locator('#mfaError')).toContainText('O tempo para a verificação acabou');
  await expect(page.locator('#mfaQr')).toBeHidden();
  expect(estado.logado).toBe(false);
});

test('quem não é da Diretoria entra direto, sem segundo fator', async function ({ page }) {
  await preparar(page, null, PROF);
  await logar(page, PROF.email);
  await expect(page.locator('#auth-setor')).toBeVisible();
});

test('a tela do segundo fator não tem violações de acessibilidade', async function ({ page }) {
  await preparar(page, 'ativar');
  await logar(page);
  await expect(page.locator('#mfaQr')).toBeVisible();
  await page.evaluate(function () { return Promise.all(document.getAnimations().map(function (a) { return a.finished; })); });
  const r = await new AxeBuilder({ page }).include('#auth-mfa').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']).analyze();
  expect(r.violations.map(function (v) { return v.id; })).toEqual([]);
});
