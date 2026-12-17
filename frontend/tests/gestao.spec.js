// Controle de Acesso (Diretoria), perfil na Minha Equipe, filtros e paginação do
// rebanho, alertas do painel e reconexão no F5. API simulada (apoio/api-completa.js).
const { test, expect } = require('./apoio/fixtures');
const { mockarApiCompleta, novoEstado, PROF, DIRETORIA } = require('./apoio/api-completa');

async function entrarNoSetor(page, usuario, mudarEstado) {
  const estado = novoEstado();
  if (mudarEstado) mudarEstado(estado);
  await mockarApiCompleta(page, estado, usuario);
  await page.goto('/');
  await page.fill('#loginEmail', usuario.email);
  await page.fill('#loginSenha', 'senha123');
  await page.click('#loginForm button[type=submit]');
  await page.locator('#setorGrid .setor-tile', { hasText: 'Bovinocultura' }).click();
  await expect(page.locator('#app')).toBeVisible();
  return estado;
}
function patches(estado, caminho) {
  return estado.chamadas.filter(function (c) { return c.m === 'PATCH' && c.p === caminho; }).map(function (c) { return c.corpo; });
}

test.describe('Controle de Acesso', function () {
  test('ativa conta pendente, troca as UEPs pelos chips e desativa o acesso sem apagar a conta', async function ({ page }) {
    const estado = await entrarNoSetor(page, DIRETORIA, function (e) {
      e.professores.push({ id: 8, nome: 'Prof Pendente', email: 'pendente@ifpe.edu.br', role: 'PROFESSOR', ativo: false, ueps: [] });
    });
    await page.locator('#tab-acessos').click();
    const pendente = page.locator('#tabelaAcessos tr', { hasText: 'Prof Pendente' });
    await expect(pendente).toContainText('Inativo');
    await pendente.getByText('ativar', { exact: true }).click();
    await expect(pendente).toContainText('Ativo');
    expect(patches(estado, '/users/8')).toEqual([{ ativo: true }]);

    const ana = page.locator('#tabelaAcessos tr', { hasText: 'Profa Ana' });
    await ana.locator('.uep-add-select').selectOption('2');
    await expect(ana).toContainText('Cunicultura');
    await ana.locator('.chip-remove[title="Remover Bovinocultura"]').click();
    await expect(ana.locator('.uep-chip')).toHaveText(['Cunicultura×']);
    expect(patches(estado, '/users/7')).toEqual([{ uepIds: [1, 2] }, { uepIds: [2] }]);

    await pendente.getByText('desativar').click();
    await page.click('#confirmarCancelar');
    await expect(pendente).toContainText('Ativo');
    await pendente.getByText('desativar').click();
    await expect(page.locator('#confirmarTexto')).toContainText('pendente@ifpe.edu.br');
    await page.click('#confirmarOk');
    // a conta continua na lista, inativa, e pode ser ativada de novo
    await expect(pendente).toContainText('Inativo');
    expect(patches(estado, '/users/8')).toEqual([{ ativo: true }, { ativo: false }]);
    expect(estado.chamadas.filter(function (c) { return c.m === 'DELETE'; })).toEqual([]);
  });

  test('no formulário de novo acesso, o chip escolhido sai pelo x', async function ({ page }) {
    await entrarNoSetor(page, DIRETORIA);
    await page.locator('#tab-acessos').click();
    await page.locator('#naSetorChips select').selectOption('1');
    await page.locator('#naSetorChips select').selectOption('2');
    await expect(page.locator('#naSetorChips .uep-chip')).toHaveCount(2);
    await page.locator('#naSetorChips .chip-remove[title="Remover Bovinocultura"]').click();
    await expect(page.locator('#naSetorChips .uep-chip')).toHaveText(['Cunicultura×']);
  });
});

test.describe('Minha Equipe', function () {
  test('trocar o perfil na tabela envia o perfil novo já ativo', async function ({ page }) {
    const estado = await entrarNoSetor(page, PROF);
    await page.locator('#tab-equipe').click();
    const linha = page.locator('#tabelaEquipe tr', { hasText: 'Aluno Um' });
    await linha.locator('.select-perfil').selectOption('tecnico');
    await expect(page.locator('.toast-sucesso')).toContainText('Perfil atualizado');
    expect(patches(estado, '/users/21')).toEqual([{ role: 'TECNICO', ativo: true }]);
  });
});

test.describe('rebanho e painel', function () {
  test('filtros vão para a página 1, Limpar zera tudo e a paginação pede a página escolhida', async function ({ page }) {
    const estado = await entrarNoSetor(page, PROF, function (e) { e.totalPaginas = 3; });
    await page.locator('#tab-rebanho').click();
    const botoes = page.locator('#paginacaoBotoes button');
    await expect(botoes).toHaveText(['‹', '1', '2', '3', '›']);
    await expect(botoes.first()).toBeDisabled();
    await botoes.filter({ hasText: '3' }).click();
    await expect(page.locator('#paginacaoBotoes .current')).toHaveText('3');
    await expect(botoes.last()).toBeDisabled();

    await page.selectOption('#filtroDisponivel', { index: 1 });
    await expect(page.locator('#paginacaoBotoes .current')).toHaveText('1');
    await page.fill('#filtroBusca', 'B-101');
    await page.getByRole('button', { name: 'Limpar' }).click();
    await expect(page.locator('#filtroBusca')).toHaveValue('');
    await expect(page.locator('#filtroDisponivel')).toHaveValue('');
    const animais = estado.chamadas.filter(function (c) { return c.m === 'GET' && /\/animais$/.test(c.p); });
    expect(animais.length).toBeGreaterThanOrEqual(4);
  });

  test('o formulário de animal prende o Tab dentro da janela e fecha com Esc ou clique no fundo', async function ({ page }) {
    await entrarNoSetor(page, PROF);
    await page.locator('#tab-rebanho').click();
    await page.click('[data-click="abrirModalAnimal"]');
    const modal = page.locator('#modalAnimal');
    await expect(modal).toBeVisible();
    const focaveis = modal.locator('input, select, textarea, button');
    await focaveis.last().focus();
    await page.keyboard.press('Tab');
    await expect(focaveis.first()).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(focaveis.last()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(modal).toBeHidden();

    await page.click('[data-click="abrirModalAnimal"]');
    await expect(modal).toBeVisible();
    await modal.click({ position: { x: 5, y: 5 } });
    await expect(modal).toBeHidden();
  });

  test('alertas do painel: crítico e atenção, "e mais", banner do estoque e falha ao carregar', async function ({ page }) {
    const estado = await entrarNoSetor(page, PROF, function (e) {
      e.insumos[0].saldo_atual = 50; // abaixo do mínimo (100)
      e.alertas = [
        { nome: 'Ração bovina', nivel: 'CRITICO', mensagem: 'acaba em 2 dias' },
        { nome: 'Sal mineral', nivel: 'ATENCAO', mensagem: 'perto do mínimo' },
        { nome: 'Vacina', nivel: 'ATENCAO' },
        { nome: 'Feno', nivel: 'ATENCAO' },
        { nome: 'Milho', nivel: 'ATENCAO' }
      ];
    });
    const caixa = page.locator('#painelAlertas');
    await expect(caixa).toContainText('Ração bovina — nível crítico');
    await expect(caixa).toContainText('Sal mineral — atenção');
    await expect(caixa).toContainText('e mais 1');
    await expect(page.locator('#kpiAlertasEstoque')).toHaveText('5');

    await page.locator('#tab-estoque').click();
    await expect(page.locator('#estoqueAlertBanner')).toBeVisible();
    await expect(page.locator('#estoqueAlertTexto')).toContainText('Ração bovina está no nível mínimo');

    estado.alertasFalha = true;
    await page.locator('#tab-painel').click();
    await page.reload();
    await expect(caixa).toContainText('Não foi possível carregar os alertas de estoque.');
    await expect(page.locator('#kpiAlertasEstoque')).toHaveText('—');
  });

  test('servidor fora do ar no F5: volta ao login com aviso', async function ({ page }) {
    const estado = await entrarNoSetor(page, PROF);
    estado.meFalha = true;
    await page.reload();
    await expect(page.locator('#auth-login')).toBeVisible();
    await expect(page.locator('#loginError')).toContainText('Não foi possível reconectar');
  });
});

test.describe('entrada e troca de setor', function () {
  test('conta sem nenhuma UEP vê o aviso na escolha de setor', async function ({ page }) {
    const estado = novoEstado();
    estado.semUeps = true;
    await mockarApiCompleta(page, estado, PROF);
    await page.goto('/');
    await page.fill('#loginEmail', PROF.email);
    await page.fill('#loginSenha', 'senha123');
    await page.click('#loginForm button[type=submit]');
    await expect(page.locator('#setorGrid')).toContainText('Nenhuma UEP disponível pra você ainda');
  });

  test('se /users/me falha, a escolha de setor mostra todas as UEPs (no login e ao trocar de setor)', async function ({ page }) {
    const estado = novoEstado();
    await mockarApiCompleta(page, estado, PROF);
    await page.goto('/');
    await page.fill('#loginEmail', PROF.email);
    await page.fill('#loginSenha', 'senha123');
    estado.meFalha = true;
    await page.click('#loginForm button[type=submit]');
    await expect(page.locator('#setorGrid .setor-tile')).toHaveCount(2);

    estado.meFalha = false;
    await page.locator('#setorGrid .setor-tile', { hasText: 'Bovinocultura' }).click();
    await expect(page.locator('#app')).toBeVisible();
    estado.meFalha = true;
    await page.click('[data-click="trocarSetor"]');
    await expect(page.locator('#setorGrid .setor-tile')).toHaveCount(2);
  });
});

test.describe('telas com dados variados', function () {
  test('filtro de raça, histórico de movimentações e atalhos do painel', async function ({ page }) {
    await entrarNoSetor(page, PROF, function (e) {
      e.movimentacoes = [
        { id: 1, insumo_nome: 'Ração bovina', tipo: 'ENTRADA', quantidade: 100, unidade: 'kg', data: '2026-12-01' },
        { id: 2, insumo_nome: 'Ração bovina', tipo: 'SAIDA', quantidade: 20, unidade: 'kg', data: '2026-12-02' }
      ];
    });
    await page.click('[data-click="irParaAba"][data-args="estoque"]');
    await expect(page.locator('#kpiMovimentacoes')).toHaveText('2');
    await page.locator('#tab-painel').click();
    await page.click('[data-click="irParaAba"][data-args="rebanho"]');
    await expect(page.locator('#tab-rebanho')).toHaveClass(/active/);
    await page.selectOption('#filtroRaca', 'Nelore');
    await expect(page.locator('#tabelaAnimais')).toContainText('B-101');
    await expect(page.locator('#tabelaAnimais')).not.toContainText('B-102');
  });

  test('sem insumo cadastrado, registrar movimentação avisa antes de abrir', async function ({ page }) {
    await entrarNoSetor(page, PROF, function (e) { e.insumos = []; });
    await page.locator('#tab-estoque').click();
    let mensagem = '';
    page.once('dialog', function (d) { mensagem = d.message(); d.dismiss(); });
    await page.click('[data-click="abrirModalMovimentacao"]');
    await expect.poll(function () { return mensagem; }).toContain('Cadastre um insumo');
    await expect(page.locator('#modalMovimentacao')).toBeHidden();
  });

  test('documento grande demais é barrado na tela, sem chamar a API', async function ({ page }) {
    const estado = await entrarNoSetor(page, PROF);
    await page.locator('#tab-notas').click();
    await page.setInputFiles('#docArquivo', { name: 'grande.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(11 * 1048576) });
    await page.click('#btnEnviarDoc');
    await expect(page.locator('#documentosErroTitulo')).toHaveText('Arquivo grande demais');
    expect(estado.chamadas.filter(function (c) { return c.m === 'POST' && c.p === '/documentos'; })).toEqual([]);
  });

  test('relatório de movimentação usa o período pronto escolhido; o aviso de sucesso some sozinho', async function ({ page }) {
    const estado = await entrarNoSetor(page, DIRETORIA);
    await page.locator('#tab-relatorios').click();
    await page.selectOption('#relPeriodo', '90');
    const download = page.waitForEvent('download');
    await page.locator('#relatoriosGrid > *', { hasText: 'Movimentação de estoque' }).getByRole('button', { name: /PDF/ }).click();
    await download;
    const corpo = estado.chamadas.filter(function (c) { return c.p === '/relatorios/movimentacao-estoque/gerar'; }).pop().corpo;
    const dias = (new Date(corpo.dataFim) - new Date(corpo.dataInicio)) / 86400000;
    expect(dias).toBe(90);

    const escolher = page.waitForEvent('filechooser');
    await page.click('#btnAddPdfLocal');
    await escolher;

    await page.locator('.icon-btn').click();
    await page.locator('.user-menu-item', { hasText: 'Meu perfil' }).click();
    const janela = page.locator('#modalPerfil');
    await expect(janela).toBeVisible();
    const botoes = janela.locator('input, select, textarea, button');
    await botoes.last().focus();
    await page.keyboard.press('Tab');
    await expect(botoes.first()).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(botoes.last()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(janela).toBeHidden();
    await expect(page.locator('.toast-sucesso')).toHaveCount(0, { timeout: 5000 });
  });
});
