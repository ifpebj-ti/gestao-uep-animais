// Pedido de acesso no primeiro login com Google (estudante sem conta), criação
// da senha depois de aprovado e aprovação na Minha Equipe e em Todas as Contas.
const { test, expect } = require('./apoio/fixtures');
const AxeBuilder = require('@axe-core/playwright').default;
const { mockarApiCompleta, novoEstado, PROF, ALUNO, ADMIN_GERAL } = require('./apoio/api-completa');

const REGRAS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'];
const PEDIDO = { status: 202, corpo: { pedido: true, desafio: 'desafio-pedido', message: 'Primeiro acesso: escolha a sua UEP e o Professor responsável para pedir acesso.' } };

async function googleCom(page, estado, resposta) {
  estado.googleResposta = resposta;
  await page.evaluate(function () { handleGoogleCredentialResponse({ credential: 'cred' }); });
}
async function abrir(page, usuario) {
  const estado = novoEstado();
  await mockarApiCompleta(page, estado, usuario || PROF);
  await page.goto('/');
  return estado;
}

test('estudante sem conta escolhe a UEP e o Professor e pede acesso', async function ({ page }) {
  const estado = await abrir(page);
  await googleCom(page, estado, PEDIDO);
  await expect(page.locator('#auth-pedido')).toBeVisible();
  await expect(page.locator('#pedidoSub')).toContainText('Primeiro acesso');
  await expect(page.locator('#pedidoUep option')).toHaveText(['Escolha a UEP', 'Bovinocultura', 'Cunicultura']);
  await expect(page.locator('#pedidoProfessor')).toContainText('Escolha a UEP primeiro');

  await page.click('#btnPedido');
  await expect(page.locator('#pedidoError')).toContainText('Escolha a UEP e o Professor');

  await page.selectOption('#pedidoUep', '2');
  await expect(page.locator('#pedidoProfessor option')).toHaveText(['Prof Beto', 'Prof Sem Acesso']);
  await page.selectOption('#pedidoProfessor', '99');
  await page.click('#btnPedido');
  await expect(page.locator('#pedidoError')).toContainText('tenha acesso à UEP');

  await page.selectOption('#pedidoProfessor', '8');
  await page.click('#btnPedido');
  await expect(page.locator('#pedidoOk')).toContainText('Você recebe um e-mail');
  await expect(page.locator('#pedidoForm')).toBeHidden();
  expect(estado.pedidos.pop()).toEqual({ desafio: 'desafio-pedido', uepId: 2, professorId: 8 });

  const axe = await new AxeBuilder({ page }).include('#auth-pedido').withTags(REGRAS).analyze();
  expect(axe.violations.map(function (v) { return v.id; })).toEqual([]);
  await page.locator('#auth-pedido .auth-back').click();
  await expect(page.locator('#auth-login')).toBeVisible();
});

test('desafio vencido e falta de UEPs aparecem na tela do pedido', async function ({ page }) {
  const estado = await abrir(page);
  estado.opcoesPedido = [];
  await googleCom(page, estado, PEDIDO);
  await expect(page.locator('#pedidoUep')).toContainText('Nenhuma UEP com Professor ainda');
  await googleCom(page, estado, { status: 202, corpo: { pedido: true, desafio: 'vencido' } });
  await expect(page.locator('#pedidoError')).toContainText('O tempo para pedir acesso acabou');
});

test('aprovado sem senha: cria a senha antes de entrar', async function ({ page }) {
  const estado = await abrir(page, ALUNO);
  await googleCom(page, estado, { status: 200, corpo: { user: ALUNO, criarSenha: true } });
  await expect(page.locator('#auth-criar-senha')).toBeVisible();
  await page.fill('#csSenha', 'Fazenda2026');
  await page.fill('#csSenha2', 'Outra2026');
  await page.click('#btnCriarSenha');
  await expect(page.locator('#criarSenhaError')).toContainText('não conferem');
  await page.fill('#csSenha', 'curta');
  await page.fill('#csSenha2', 'curta');
  await page.click('#btnCriarSenha');
  await expect(page.locator('#criarSenhaError')).toContainText('8 caracteres');
  const axe = await new AxeBuilder({ page }).include('#auth-criar-senha').withTags(REGRAS).analyze();
  expect(axe.violations.map(function (v) { return v.id; })).toEqual([]);
  await page.fill('#csSenha', 'Fazenda2026');
  await page.fill('#csSenha2', 'Fazenda2026');
  await page.click('#btnCriarSenha');
  await expect(page.locator('#auth-setor')).toBeVisible(); // segue para a escolha de setor
  expect(estado.chamadas.filter(function (c) { return c.p === '/users/me/senha-inicial'; }).pop().corpo).toEqual({ novaSenha: 'Fazenda2026' });
});

test('Professor aprova com o perfil escolhido ou recusa os pedidos da equipe', async function ({ page }) {
  const estado = novoEstado();
  estado.equipe.push(
    { id: 41, nome: 'Pedinte Um', email: 'p1@discente.ifpe.edu.br', role: 'ALUNO', ativo: false, pedido_status: 'PENDENTE', pedido_em: '2026-12-16T10:00:00Z', uep_id: 1, professor_id: 7 },
    { id: 42, nome: 'Pedinte Dois', email: 'p2@discente.ifpe.edu.br', role: 'ALUNO', ativo: false, pedido_status: 'PENDENTE', pedido_em: '2026-12-16T11:00:00Z', uep_id: 1, professor_id: 7 }
  );
  await mockarApiCompleta(page, estado, PROF);
  await page.goto('/');
  await page.fill('#loginEmail', PROF.email);
  await page.fill('#loginSenha', 'senha123');
  await page.click('#loginForm button[type=submit]');
  await page.locator('#setorGrid .setor-tile', { hasText: 'Bovinocultura' }).click();
  await page.locator('#tab-equipe').click();

  await expect(page.locator('#pedidosEquipe')).toBeVisible();
  const um = page.locator('#tabelaPedidos tr', { hasText: 'Pedinte Um' });
  await expect(um).toContainText('Bovinocultura');
  await expect(um).toContainText('16/12/2026');
  await expect(page.locator('#tabelaEquipe')).not.toContainText('Pedinte');

  await um.locator('select').selectOption('estagiario');
  await um.getByRole('button', { name: 'aprovar' }).click();
  await expect(page.locator('.toast-sucesso', { hasText: 'Pedinte Um aprovado(a). Enviamos por e-mail' })).toBeVisible();
  expect(estado.chamadas.filter(function (c) { return c.p === '/users/41/aprovar'; }).pop().corpo).toEqual({ role: 'ESTAGIARIO' });
  await expect(page.locator('#tabelaEquipe')).toContainText('Pedinte Um');

  await page.locator('#tabelaPedidos tr', { hasText: 'Pedinte Dois' }).getByRole('button', { name: 'recusar' }).click();
  await expect(page.locator('#confirmarTexto')).toContainText('pode pedir de novo');
  await page.click('#confirmarOk');
  await expect(page.locator('.toast-sucesso', { hasText: 'Pedido de Pedinte Dois recusado' })).toBeVisible();
  await expect(page.locator('#pedidosEquipe')).toBeHidden();
});

test('administrador geral vê o pedido com o Professor e a UEP pedidos, aprova e aprova Professor escolhendo UEPs', async function ({ page }) {
  const estado = novoEstado();
  estado.professores = [
    { id: 7, nome: 'Profa Ana', email: 'ana@ifpe.test', role: 'PROFESSOR', ativo: true, ueps: [{ id: 1, nome: 'Bovinocultura' }] },
    { id: 10, nome: 'Prof Novo', email: 'novo@ifpe.edu.br', role: 'PROFESSOR', ativo: false, ueps: [] }
  ];
  estado.equipe = [
    { id: 41, nome: 'Pedinte Um', email: 'p1@discente.ifpe.edu.br', role: 'ALUNO', ativo: false, pedido_status: 'PENDENTE', professor_id: 7, professor_nome: 'Profa Ana', uep_id: 1, uep_nome: 'Bovinocultura' },
    { id: 42, nome: 'Pedinte Dois', email: 'p2@discente.ifpe.edu.br', role: 'ALUNO', ativo: false, pedido_status: 'PENDENTE', professor_id: 7, professor_nome: 'Profa Ana', uep_id: 1, uep_nome: 'Bovinocultura' }
  ];
  await mockarApiCompleta(page, estado, ADMIN_GERAL);
  await page.goto('/');
  await page.fill('#loginEmail', ADMIN_GERAL.email);
  await page.fill('#loginSenha', 'senha123');
  await page.click('#loginForm button[type=submit]');
  await page.locator('#setorGrid .setor-tile').first().click();
  await page.locator('#tab-contas').click();

  await expect(page.locator('#contasResumo')).toContainText('2 pedido(s) de acesso');
  await page.selectOption('#contasFiltroStatus', 'pedidos');
  await expect(page.locator('#tabelaContas tr')).toHaveCount(2);
  const um = page.locator('#tabelaContas tr', { hasText: 'Pedinte Um' });
  await expect(um).toContainText('Profa Ana (pedido)');
  await expect(um).toContainText('Pedido de acesso');
  await um.getByRole('button', { name: 'aprovar' }).click();
  await expect(page.locator('.toast-sucesso', { hasText: 'Pedinte Um aprovado(a)' })).toBeVisible();
  expect(estado.chamadas.filter(function (c) { return c.p === '/users/41/aprovar'; }).pop().corpo).toEqual({});
  await page.locator('#tabelaContas tr', { hasText: 'Pedinte Dois' }).getByRole('button', { name: 'recusar' }).click();
  await page.click('#confirmarOk');
  await expect(page.locator('.toast-sucesso', { hasText: 'recusado' })).toBeVisible();

  // Professor inativo: aprovar escolhendo as UEPs
  await page.selectOption('#contasFiltroStatus', '');
  await page.locator('#tabelaContas tr', { hasText: 'Prof Novo' }).getByRole('button', { name: 'aprovar' }).click();
  await expect(page.locator('#modalAprovarProfessor')).toBeVisible();
  await expect(page.locator('#aprovarProfUeps label')).toHaveText([/Bovinocultura/, /Cunicultura/]);
  await page.click('#btnAprovarProf');
  await expect(page.locator('#aprovarProfError')).toContainText('pelo menos uma UEP');
  const axe = await new AxeBuilder({ page }).include('#modalAprovarProfessor').withTags(REGRAS).analyze();
  expect(axe.violations.map(function (v) { return v.id; })).toEqual([]);
  await page.locator('#aprovarProfUeps label', { hasText: 'Cunicultura' }).locator('input').check();
  await page.click('#btnAprovarProf');
  await expect(page.locator('#modalAprovarProfessor')).toBeHidden();
  expect(estado.chamadas.filter(function (c) { return c.p === '/users/10/aprovar'; }).pop().corpo).toEqual({ uepIds: [2] });
  await expect(page.locator('#tabelaContas tr', { hasText: 'Prof Novo' })).toContainText('Cunicultura');
});

test('erros ao aprovar, recusar e carregar UEPs aparecem para quem usa', async function ({ page }) {
  const estado = novoEstado();
  estado.professores = [{ id: 10, nome: 'Prof Novo', email: 'novo@ifpe.edu.br', role: 'PROFESSOR', ativo: false, ueps: [] }];
  estado.equipe = [{ id: 41, nome: 'Pedinte Um', email: 'p1@discente.ifpe.edu.br', role: 'ALUNO', ativo: false, pedido_status: 'PENDENTE', professor_id: 7, professor_nome: 'Profa Ana', uep_id: 1, uep_nome: 'Bovinocultura' }];
  await mockarApiCompleta(page, estado, ADMIN_GERAL);
  await page.goto('/');
  await page.fill('#loginEmail', ADMIN_GERAL.email);
  await page.fill('#loginSenha', 'senha123');
  await page.click('#loginForm button[type=submit]');
  await page.locator('#setorGrid .setor-tile').first().click();
  await page.locator('#tab-contas').click();
  const avisos = [];
  page.on('dialog', function (d) { avisos.push(d.message()); d.accept(); });
  const falha = function (r) { r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Falhou' }) }); };
  await page.route('http://api.teste/api/users/41/aprovar', falha);
  await page.route('http://api.teste/api/users/41/recusar', falha);
  await page.route('http://api.teste/api/users/10/aprovar', falha);
  await page.locator('#tabelaContas tr', { hasText: 'Pedinte Um' }).getByRole('button', { name: 'aprovar' }).click();
  await expect.poll(function () { return avisos.join(' | '); }).toContain('Erro ao aprovar: Falhou');
  await page.locator('#tabelaContas tr', { hasText: 'Pedinte Um' }).getByRole('button', { name: 'recusar' }).click();
  await page.click('#confirmarOk');
  await expect.poll(function () { return avisos.join(' | '); }).toContain('Erro ao recusar: Falhou');
  await page.locator('#tabelaContas tr', { hasText: 'Prof Novo' }).getByRole('button', { name: 'aprovar' }).click();
  await page.locator('#aprovarProfUeps input').first().check();
  await page.click('#btnAprovarProf');
  await expect(page.locator('#aprovarProfError')).toContainText('Falhou');
  await page.click('#modalAprovarProfessor .dlg-acoes .dlg-btn');
  await page.route('http://api.teste/api/ueps', falha);
  await page.locator('#tabelaContas tr', { hasText: 'Prof Novo' }).getByRole('button', { name: 'aprovar' }).click();
  await expect(page.locator('#aprovarProfError')).toContainText('Falhou');
});
