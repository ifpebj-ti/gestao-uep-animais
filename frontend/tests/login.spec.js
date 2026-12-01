// Login e visibilidade das abas por perfil.
const { test, expect } = require('./apoio/fixtures');
const { mockarApi, entrar } = require('./apoio/api');

test('login com credenciais inválidas mostra o erro e não entra', async function ({ page }) {
  await mockarApi(page);
  await entrar(page, 'naoexiste@ifpe.test');
  await expect(page.locator('#loginError')).toBeVisible();
  await expect(page.locator('#tab-calendario')).toBeHidden();
});

test('aluno entra direto no setor e vê as abas operacionais (sem as de professor)', async function ({ page }) {
  await mockarApi(page);
  await entrar(page, 'aluno@ifpe.test');
  await expect(page.locator('#tab-calendario')).toBeVisible();
  await expect(page.locator('#tab-estoque')).toBeVisible();
  await expect(page.locator('#tab-equipe')).toBeHidden(); // "Minha Equipe" é só do professor
});

test('professor vê a aba Minha Equipe', async function ({ page }) {
  await mockarApi(page);
  await entrar(page, 'prof@ifpe.test');
  await expect(page.locator('#tab-equipe')).toBeVisible();
});

test('diretoria cai na grade de setores e não vê as abas operacionais', async function ({ page }) {
  await mockarApi(page);
  await entrar(page, 'dir@ifpe.test');
  await page.locator('.setor-tile').first().click();
  await expect(page.locator('#tab-calendario')).toBeHidden(); // aba .op-only
});

test('as abas funcionam pelo teclado (Tab até a aba + Enter)', async function ({ page }) {
  await mockarApi(page);
  await entrar(page, 'aluno@ifpe.test');
  await expect(page.locator('#tab-calendario')).toBeVisible();
  await page.locator('#tab-calendario').focus();
  await expect(page.locator('#tab-calendario')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#calendario')).toHaveClass(/active/);
  await expect(page.locator('#tab-calendario')).toHaveAttribute('aria-current', 'page');
});
