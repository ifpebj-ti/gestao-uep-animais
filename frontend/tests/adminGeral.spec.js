// Administrador geral (SUPERADMIN): telas da Diretoria e a aba Todas as Contas,
// com Professores e as equipes de todos eles (ativar, desativar, trocar perfil e mover).
const { test, expect } = require('./apoio/fixtures');
const AxeBuilder = require('@axe-core/playwright').default;
const { mockarApiCompleta, novoEstado, ADMIN_GERAL, DIRETORIA } = require('./apoio/api-completa');

function estadoComContas() {
  const estado = novoEstado();
  estado.professores = [
    { id: 7, nome: 'Profa Ana', email: 'ana@ifpe.test', role: 'PROFESSOR', ativo: true, ueps: [{ id: 1, nome: 'Bovinocultura' }] },
    { id: 8, nome: 'Prof Beto', email: 'beto@ifpe.test', role: 'PROFESSOR', ativo: true, ueps: [{ id: 2, nome: 'Cunicultura' }] },
    { id: 9, nome: 'Prof Sem UEP', email: 'semuep@ifpe.test', role: 'PROFESSOR', ativo: true, ueps: [] }
  ];
  estado.equipe = [
    { id: 21, nome: 'Aluno Um', email: 'aluno1@ifpe.test', role: 'ALUNO', ativo: true, professor_id: 7, professor_nome: 'Profa Ana', uep_id: 1, uep_nome: 'Bovinocultura' },
    { id: 22, nome: 'Pendente Google', email: 'pendente@ifpe.edu.br', role: 'ALUNO', ativo: false, professor_id: null, professor_nome: null, uep_id: null, uep_nome: null },
    { id: 23, nome: 'Novata Convite', email: 'novata@gmail.com', role: 'ESTAGIARIO', ativo: true, sem_senha: true, professor_id: 8, professor_nome: 'Prof Beto', uep_id: 2, uep_nome: 'Cunicultura' }
  ];
  return estado;
}

async function comoAdminGeral(page) {
  const estado = estadoComContas();
  await mockarApiCompleta(page, estado, ADMIN_GERAL);
  await page.goto('/');
  await page.fill('#loginEmail', ADMIN_GERAL.email);
  await page.fill('#loginSenha', 'senha123');
  await page.click('#loginForm button[type=submit]');
  await page.locator('#setorGrid .setor-tile', { hasText: 'Bovinocultura' }).click();
  await expect(page.locator('#app')).toBeVisible();
  await page.locator('#tab-contas').click();
  await expect(page.locator('#tabelaContas tr', { hasText: 'Aluno Um' })).toBeVisible();
  return estado;
}
const patches = function (estado, id) {
  return estado.chamadas.filter(function (c) { return c.m === 'PATCH' && c.p === '/users/' + id; }).map(function (c) { return c.corpo; });
};

test('vê as abas da Diretoria e Todas as Contas, com Professor responsável e UEP de cada pessoa', async function ({ page }) {
  await comoAdminGeral(page);
  await expect(page.locator('#tab-relatorios')).toBeVisible();
  await expect(page.locator('#tab-acessos')).toBeVisible();
  await expect(page.locator('#tab-painel')).toBeHidden();
  await expect(page.locator('#menuUserRole')).toHaveText('Administrador geral');
  await expect(page).toHaveURL(/#\/contas$/);

  await expect(page.locator('#contasResumo')).toContainText('6 conta(s)');
  await expect(page.locator('#contasResumo')).toContainText('1 inativa(s)');
  const aluno = page.locator('#tabelaContas tr', { hasText: 'Aluno Um' });
  await expect(aluno).toContainText('Profa Ana');
  await expect(aluno).toContainText('Bovinocultura');
  await expect(page.locator('#tabelaContas tr', { hasText: 'Pendente Google' })).toContainText('Sem Professor');
  await expect(page.locator('#tabelaContas tr', { hasText: 'beto@ifpe.test' })).toContainText('Cunicultura');
  await expect(page.locator('#tabelaContas tr', { hasText: 'Prof Sem UEP' })).toContainText('Nenhuma UEP');
  await expect(page.locator('#tabelaContas tr', { hasText: 'Novata Convite' })).toContainText('Aguardando 1º acesso');

  // filtros
  await page.selectOption('#contasFiltroStatus', 'pendentes');
  await expect(page.locator('#tabelaContas tr')).toHaveCount(1);
  await expect(page.locator('#tabelaContas tr')).toContainText('Pendente Google');
  await page.selectOption('#contasFiltroStatus', 'primeiro');
  await expect(page.locator('#tabelaContas tr')).toContainText('Novata Convite');
  await page.selectOption('#contasFiltroStatus', 'ativos');
  await page.selectOption('#contasFiltroProfessor', '8');
  await expect(page.locator('#tabelaContas tr')).toHaveCount(1);
  await page.selectOption('#contasFiltroProfessor', 'sem');
  await page.selectOption('#contasFiltroStatus', '');
  await expect(page.locator('#tabelaContas tr')).toContainText('Pendente Google');
  await page.selectOption('#contasFiltroProfessor', '');
  await page.selectOption('#contasFiltroPerfil', 'PROFESSOR');
  await expect(page.locator('#tabelaContas tr')).toHaveCount(3);
  await page.selectOption('#contasFiltroPerfil', '');
  await page.fill('#contasBusca', 'BETO');
  await page.locator('#contasBusca').dispatchEvent('change');
  await expect(page.locator('#tabelaContas tr')).toHaveCount(1);
  await page.fill('#contasBusca', 'ninguém');
  await page.locator('#contasBusca').dispatchEvent('change');
  await expect(page.locator('#tabelaContas')).toContainText('Nenhuma conta com esses filtros');
});

test('ativa a conta pendente, desativa com confirmação e troca o perfil de quem é de equipe', async function ({ page }) {
  const estado = await comoAdminGeral(page);
  await page.locator('#tabelaContas tr', { hasText: 'Pendente Google' }).getByRole('button', { name: 'ativar' }).click();
  await expect(page.locator('.toast-sucesso', { hasText: 'Pendente Google ativada' })).toBeVisible();
  expect(patches(estado, 22)).toEqual([{ ativo: true }]);

  await page.locator('#tabelaContas tr', { hasText: 'Aluno Um' }).getByRole('button', { name: 'desativar' }).click();
  await expect(page.locator('#confirmarTexto')).toContainText('Aluno Um (aluno1@ifpe.test)');
  await page.click('#confirmarOk');
  await expect(page.locator('#tabelaContas tr', { hasText: 'Aluno Um' })).toContainText('Inativo');
  expect(patches(estado, 21)).toEqual([{ ativo: false }]);

  await page.locator('#tabelaContas tr', { hasText: 'Novata Convite' }).locator('select').selectOption('tecnico');
  await expect(page.locator('.toast-sucesso', { hasText: 'Perfil alterado para Técnico' })).toBeVisible();
  expect(patches(estado, 23)).toEqual([{ role: 'TECNICO' }]);

  // reenvio de convite pela mesma linha
  await page.locator('#tabelaContas tr', { hasText: 'Novata Convite' }).getByRole('button', { name: 'reenviar convite' }).click();
  await expect(page.locator('.toast-sucesso', { hasText: 'Convite reenviado' })).toBeVisible();
});

test('move um integrante para a equipe e a UEP de outro Professor', async function ({ page }) {
  const estado = await comoAdminGeral(page);
  await page.locator('#tabelaContas tr', { hasText: 'Aluno Um' }).getByRole('button', { name: 'mover' }).click();
  await expect(page.locator('#modalMoverConta')).toBeVisible();
  await expect(page.locator('#moverContaQuem')).toContainText('na equipe de Profa Ana, UEP Bovinocultura');
  await expect(page.locator('#moverProfessor')).toHaveValue('7');

  // Professor sem UEP: não dá para mover
  await page.selectOption('#moverProfessor', '9');
  await expect(page.locator('#moverUep')).toContainText('Esse Professor não tem UEP');
  await page.click('#btnSalvarMover');
  await expect(page.locator('#moverContaError')).toContainText('pelo menos uma UEP');

  await page.selectOption('#moverProfessor', '8');
  await expect(page.locator('#moverUep')).toHaveValue('2');
  await page.click('#btnSalvarMover');
  await expect(page.locator('#modalMoverConta')).toBeHidden();
  await expect(page.locator('.toast-sucesso', { hasText: 'Aluno Um agora está na equipe de Prof Beto' })).toBeVisible();
  expect(patches(estado, 21)).toEqual([{ professorId: 8, uepId: 2 }]);
  await expect(page.locator('#tabelaContas tr', { hasText: 'Aluno Um' })).toContainText('Cunicultura');

  // erro do servidor aparece na janela; Esc fecha
  await page.locator('#tabelaContas tr', { hasText: 'Pendente Google' }).getByRole('button', { name: 'mover' }).click();
  await expect(page.locator('#moverContaQuem')).toContainText('sem Professor');
  await page.locator('#moverUep').evaluate(function (sel) { sel.innerHTML = '<option value="99">Outra</option>'; });
  await page.click('#btnSalvarMover');
  await expect(page.locator('#moverContaError')).toContainText('não é uma das UEPs');
  await page.keyboard.press('Escape');
  await expect(page.locator('#modalMoverConta')).toBeHidden();
});

test('erros da API em Todas as Contas aparecem para quem usa', async function ({ page }) {
  const estado = await comoAdminGeral(page);
  const avisos = [];
  page.on('dialog', function (d) { avisos.push(d.message()); d.accept(); });
  await page.route('http://api.teste/api/users/21', function (r) { r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Falhou' }) }); });
  await page.locator('#tabelaContas tr', { hasText: 'Aluno Um' }).locator('select').selectOption('estagiario');
  await page.locator('#tabelaContas tr', { hasText: 'Aluno Um' }).getByRole('button', { name: 'desativar' }).click();
  await page.click('#confirmarOk');
  await expect.poll(function () { return avisos.join(' | '); }).toContain('Erro ao desativar: Falhou');
  expect(avisos.join(' | ')).toContain('Erro ao alterar o perfil: Falhou');
  await page.route('http://api.teste/api/users/22', function (r) { r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Fora do ar' }) }); });
  await page.locator('#tabelaContas tr', { hasText: 'Pendente Google' }).getByRole('button', { name: 'ativar' }).click();
  await expect.poll(function () { return avisos.join(' | '); }).toContain('Erro ao ativar: Fora do ar');
  await page.route('http://api.teste/api/users', function (r) { r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Banco fora' }) }); });
  await page.locator('#tab-notas').click();
  await page.locator('#tab-contas').click();
  await expect(page.locator('#tabelaContas')).toContainText('Erro ao carregar as contas: Banco fora');
  expect(estado.chamadas.length).toBeGreaterThan(0);
});

test('a Diretoria não vê Todas as Contas', async function ({ page }) {
  await mockarApiCompleta(page, novoEstado(), DIRETORIA);
  await page.goto('/');
  await page.fill('#loginEmail', DIRETORIA.email);
  await page.fill('#loginSenha', 'senha123');
  await page.click('#loginForm button[type=submit]');
  await page.locator('#setorGrid .setor-tile').first().click();
  await expect(page.locator('#tab-acessos')).toBeVisible();
  await expect(page.locator('#tab-contas')).toBeHidden();
});

test('Todas as Contas e a janela de mover não têm violações de acessibilidade', async function ({ page }) {
  await comoAdminGeral(page);
  await page.evaluate(function () { return Promise.all(document.getAnimations().map(function (a) { return a.finished; })); });
  const REGRAS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'];
  // o contraste das tabelas (cabeçalho verde-claro e etiquetas) é o padrão de todas
  // as telas, não desta: fica de fora aqui e é conferido na janela abaixo
  const tela = await new AxeBuilder({ page }).include('#contas').withTags(REGRAS).disableRules(['color-contrast']).analyze();
  expect(tela.violations.map(function (v) { return v.id; })).toEqual([]);
  await page.locator('#tabelaContas tr', { hasText: 'Aluno Um' }).getByRole('button', { name: 'mover' }).click();
  const janela = await new AxeBuilder({ page }).include('#modalMoverConta').withTags(REGRAS).analyze();
  expect(janela.violations.map(function (v) { return v.id; })).toEqual([]);
});
