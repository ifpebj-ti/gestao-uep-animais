// Auditoria automática de acessibilidade (axe-core, WCAG 2.1 A/AA) nas telas novas.
const { test, expect } = require('./apoio/fixtures');
const AxeBuilder = require('@axe-core/playwright').default;
const { mockarApi, entrar, ano } = require('./apoio/api');

// Espera as animações de entrada terminarem (contraste medido no meio do fade dá falso erro)
async function esperarAnimacoes(page) {
  await page.evaluate(function () { return Promise.all(document.getAnimations().map(function (a) { return a.finished; })); });
}

const REGRAS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'];

test('calendário e janela de atividade não têm violações de acessibilidade', async function ({ page }) {
  await mockarApi(page, { atividades: [{ id: 1, tipo: 'VACINA', data: ano() + '-' + ('0' + (new Date().getMonth() + 1)).slice(-2) + '-10', hora: null, animal_id: 11, animal_brinco: 'B-011', observacao: 'Aftosa', criado_por: 5, criado_por_nome: 'Profa Ana' }] });
  await entrar(page, 'prof@ifpe.test');
  await page.locator('#tab-calendario').click();
  await expect(page.locator('.ag-evento')).toHaveCount(1);

  await esperarAnimacoes(page);
  const tela = await new AxeBuilder({ page }).include('#calendario').withTags(REGRAS).analyze();
  expect(tela.violations.map(function (v) { return v.id; })).toEqual([]);

  await page.locator('.agenda-fab').click();
  await page.selectOption('#atvTipo', 'AULA_MANEJO');
  await esperarAnimacoes(page);
  const janela = await new AxeBuilder({ page }).include('#modalAtividade').withTags(REGRAS).analyze();
  expect(janela.violations.map(function (v) { return v.id; })).toEqual([]);
});

test('login, esqueci minha senha e confirmação de exclusão não têm violações', async function ({ page }) {
  await mockarApi(page, { atividades: [{ id: 1, tipo: 'VACINA', data: ano() + '-' + ('0' + (new Date().getMonth() + 1)).slice(-2) + '-10', hora: null, animal_id: 11, animal_brinco: 'B-011', observacao: '', criado_por: 5, criado_por_nome: 'Profa Ana' }] });
  await page.goto('/');
  await esperarAnimacoes(page);
  const login = await new AxeBuilder({ page }).include('#auth-login').withTags(REGRAS).analyze();
  expect(login.violations.map(function (v) { return v.id; })).toEqual([]);

  await page.click('.auth-forgot button');
  await esperarAnimacoes(page);
  const esqueci = await new AxeBuilder({ page }).include('#auth-esqueci').withTags(REGRAS).analyze();
  expect(esqueci.violations.map(function (v) { return v.id; })).toEqual([]);

  await page.click('#auth-esqueci .auth-switch a');
  await entrar(page, 'prof@ifpe.test');
  await page.locator('#tab-calendario').click();
  await page.locator('.ag-evento').click();
  await page.click('#btnRemoverAtividade');
  await expect(page.locator('#modalConfirmar')).toBeVisible();
  await esperarAnimacoes(page);
  const confirmar = await new AxeBuilder({ page }).include('#modalConfirmar').withTags(REGRAS).analyze();
  expect(confirmar.violations.map(function (v) { return v.id; })).toEqual([]);
});
