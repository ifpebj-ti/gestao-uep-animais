// Aba Calendário (agenda de atividades dos animais).
const { test, expect } = require('./apoio/fixtures');
const { mockarApi, entrar, ano } = require('./apoio/api');

const A = ano();
const MES = ('0' + (new Date().getMonth() + 1)).slice(-2); // o calendário abre no mês atual
// Aba Calendário: a tela mostra um mês por vez, então os dados de exemplo ficam no mês atual
const ATIVIDADES = [
  { id: 1, tipo: 'VACINA', data: A + '-' + MES + '-10', hora: null, animal_id: 11, animal_brinco: 'B-011', observacao: 'Aftosa', criado_por: 5, criado_por_nome: 'Profa Ana' },
  { id: 2, tipo: 'AULA_MANEJO', data: A + '-' + MES + '-10', hora: '14:00', animal_id: 12, animal_brinco: 'B-012', observacao: null, criado_por: 7, criado_por_nome: 'Aluno Caio' },
  { id: 3, tipo: 'GESTACAO', data: A + '-' + MES + '-20', hora: null, animal_id: 12, animal_brinco: 'B-012', observacao: '<img src=x onerror=alert(1)>', criado_por: 5, criado_por_nome: 'Profa Ana' }
];

async function abrirCalendario(page, email, opcoes) {
  const api = await mockarApi(page, opcoes || { atividades: ATIVIDADES });
  await entrar(page, email);
  await page.locator('#tab-calendario').click();
  return api;
}

test('mostra só o mês atual e só os dias que têm atividade', async function ({ page }) {
  await abrirCalendario(page, 'prof@ifpe.test');
  await expect(page.locator('.ag-evento')).toHaveCount(3);
  await expect(page.locator('.ag-dia')).toHaveCount(2); // dias 10 e 20; os outros dias nem aparecem
  await expect(page.locator('.ag-mes')).toHaveCount(1);
  await expect(page.locator('#calStatus')).toContainText('3 atividades');
});

test('texto vindo do servidor é escapado (sem injeção de HTML)', async function ({ page }) {
  await abrirCalendario(page, 'prof@ifpe.test');
  await expect(page.locator('#calAgenda img')).toHaveCount(0);
  await expect(page.locator('.ag-evento', { hasText: 'Gestação' })).toContainText('<img src=x');
});

test('estado vazio explica como começar', async function ({ page }) {
  await abrirCalendario(page, 'prof@ifpe.test', { atividades: [] });
  await expect(page.locator('.ag-vazio')).toContainText('Nenhuma atividade em ');
});

test('erro ao carregar mostra o aviso', async function ({ page }) {
  await abrirCalendario(page, 'prof@ifpe.test', { atividades: ATIVIDADES, falhar: 500 });
  await expect(page.locator('#calErro')).toBeVisible();
  await expect(page.locator('#calErro')).toContainText('Falha no servidor');
});

test('criar vacina exige o animal e envia o corpo certo', async function ({ page }) {
  const api = await abrirCalendario(page, 'prof@ifpe.test');
  await page.locator('.agenda-fab').click();
  await page.selectOption('#atvTipo', 'VACINA');
  await page.fill('#atvData', A + '-09-15');
  await page.click('#btnSalvarAtividade');
  await expect(page.locator('#modalAtividade')).toBeVisible(); // bloqueado: falta o animal
  await page.selectOption('#atvAnimal', '12');
  await page.fill('#atvObs', '2ª dose');
  await page.click('#btnSalvarAtividade');
  await expect(page.locator('#modalAtividade')).toBeHidden();
  expect(api.ultimoCorpo).toEqual({ tipo: 'VACINA', data: A + '-09-15', hora: null, animalId: 12, observacao: '2ª dose' });
  await expect(page.locator('.ag-evento[data-data="' + A + '-09-15"]')).toContainText('Vacina — B-012');
});

test('aula de manejo: horário só aparece com "o dia todo" desligado', async function ({ page }) {
  const api = await abrirCalendario(page, 'prof@ifpe.test');
  await page.locator('.agenda-fab').click();
  await page.selectOption('#atvTipo', 'AULA_MANEJO');
  await expect(page.locator('#atvHora')).toBeHidden();
  await page.locator('#atvDiaTodo').evaluate(function (el) { el.click(); });
  await expect(page.locator('#atvHora')).toBeVisible();
  await page.fill('#atvData', A + '-10-20');
  await page.fill('#atvHora', '09:30');
  await page.selectOption('#atvAnimal', '11');
  await page.click('#btnSalvarAtividade');
  await expect(page.locator('#modalAtividade')).toBeHidden();
  expect(api.ultimoCorpo.hora).toBe('09:30');
  expect(api.ultimoCorpo.animalId).toBe(11);
});

test('professor edita uma atividade de outra pessoa', async function ({ page }) {
  const api = await abrirCalendario(page, 'prof@ifpe.test');
  await page.locator('.ag-evento', { hasText: 'Aula de manejo' }).click();
  await expect(page.locator('#btnRemoverAtividade')).toBeVisible();
  await page.fill('#atvObs', 'editada');
  await page.click('#btnSalvarAtividade');
  await expect(page.locator('#modalAtividade')).toBeHidden();
  expect(api.ultimoCorpo.observacao).toBe('editada');
});

test('professor remove uma atividade (com confirmação)', async function ({ page }) {
  await abrirCalendario(page, 'prof@ifpe.test');
  await page.locator('.ag-evento', { hasText: 'Gestação' }).click();
  await page.click('#btnRemoverAtividade');
  // confirmação própria do sistema (não é a janela do navegador): Cancelar mantém, Remover apaga
  await expect(page.locator('#modalConfirmar')).toBeVisible();
  await page.click('#confirmarCancelar');
  await expect(page.locator('.ag-evento')).toHaveCount(3);
  await page.click('#btnRemoverAtividade');
  await page.click('#confirmarOk');
  await expect(page.locator('.ag-evento')).toHaveCount(2);
});

test('aluno só consegue editar o que ele mesmo criou', async function ({ page }) {
  await abrirCalendario(page, 'aluno@ifpe.test');
  // atividade da professora: só leitura
  await page.locator('.ag-evento', { hasText: 'Vacina' }).click();
  await expect(page.locator('#btnSalvarAtividade')).toBeHidden();
  await expect(page.locator('#btnRemoverAtividade')).toBeHidden();
  await expect(page.locator('#atvTipo')).toBeDisabled();
  await expect(page.locator('#atvMeta')).toContainText('Profa Ana');
  await page.keyboard.press('Escape');
  // atividade dele: editável
  await page.locator('.ag-evento', { hasText: 'Aula de manejo' }).click();
  await expect(page.locator('#btnSalvarAtividade')).toBeVisible();
  await expect(page.locator('#btnRemoverAtividade')).toBeVisible();
});

test('erro do servidor ao salvar aparece dentro da janela, sem fechá-la', async function ({ page }) {
  await abrirCalendario(page, 'prof@ifpe.test', { atividades: ATIVIDADES });
  await page.route('http://api.teste/api/ueps/1/atividades', function (rota) {
    if (rota.request().method() === 'POST') return rota.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'Animal não pertence à UEP' }) });
    return rota.fallback();
  });
  await page.locator('.agenda-fab').click();
  await page.selectOption('#atvTipo', 'OUTRO');
  await page.click('#btnSalvarAtividade');
  await expect(page.locator('#atividadeError')).toContainText('Animal não pertence à UEP');
  await expect(page.locator('#modalAtividade')).toBeVisible();
});

test('filtros por tipo e por animal', async function ({ page }) {
  await abrirCalendario(page, 'prof@ifpe.test');
  await page.selectOption('#calFiltroTipo', 'VACINA');
  await expect(page.locator('.ag-evento')).toHaveCount(1);
  await page.selectOption('#calFiltroTipo', '');
  await page.selectOption('#calFiltroAnimal', '12');
  await expect(page.locator('.ag-evento')).toHaveCount(2);
  await page.selectOption('#calFiltroTipo', 'OUTRO');
  await expect(page.locator('.ag-vazio')).toContainText('Nenhuma atividade com esses filtros');
});

function nomeDoMes(ano, mes) { // "Novembro de 2026", como o título do calendário
  const t = new Date(ano, mes, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  return t.charAt(0).toUpperCase() + t.slice(1);
}

test('navegar por mês e voltar para hoje', async function ({ page }) {
  const hoje = new Date();
  await abrirCalendario(page, 'prof@ifpe.test');
  await expect(page.locator('#calMesTitulo')).toHaveText(nomeDoMes(hoje.getFullYear(), hoje.getMonth()));
  await page.getByLabel('Próximo mês').click();
  await expect(page.locator('#calMesTitulo')).toHaveText(nomeDoMes(hoje.getFullYear(), hoje.getMonth() + 1));
  await expect(page.locator('.ag-vazio')).toBeVisible();
  await page.getByLabel('Mês anterior').click();
  await expect(page.locator('.ag-evento')).toHaveCount(3);
  await page.getByLabel('Próximo mês').click();
  await page.getByRole('button', { name: 'Hoje' }).click();
  await expect(page.locator('#calMesTitulo')).toHaveText(nomeDoMes(hoje.getFullYear(), hoje.getMonth()));
  await expect(page.locator('.ag-evento')).toHaveCount(3);
});

test('virar o ano pelos meses busca as atividades do ano novo', async function ({ page }) {
  const hoje = new Date();
  await abrirCalendario(page, 'prof@ifpe.test');
  for (let i = 0; i < 12; i++) await page.getByLabel('Próximo mês').click();
  await expect(page.locator('#calMesTitulo')).toHaveText(nomeDoMes(hoje.getFullYear() + 1, hoje.getMonth()));
  await expect(page.locator('.ag-vazio')).toBeVisible();
});

test('janela: Esc fecha e devolve o foco; Tab fica preso dentro', async function ({ page }) {
  await abrirCalendario(page, 'prof@ifpe.test');
  const fab = page.locator('.agenda-fab');
  await fab.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#modalAtividade')).toBeVisible();
  await page.keyboard.press('Shift+Tab'); // do primeiro campo volta para o último botão
  await expect(page.locator('#btnSalvarAtividade')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#modalAtividade')).toBeHidden();
  await expect(fab).toBeFocused();
});
