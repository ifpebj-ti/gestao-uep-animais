// Fluxos principais do app: sessão, histórico do navegador, confirmações, CRUD de animais/insumos/equipe,
// recuperação de senha e layout no celular. API simulada (apoio/api-completa.js).
const { test, expect } = require('./apoio/fixtures');
const { mockarApiCompleta, novoEstado, PROF, ALUNO } = require('./apoio/api-completa');

async function preparar(page, usuario) {
  const estado = novoEstado();
  await mockarApiCompleta(page, estado, usuario || PROF);
  return estado;
}
async function logar(page, email) {
  await page.goto('/');
  await page.fill('#loginEmail', email);
  await page.fill('#loginSenha', 'senha123');
  await page.click('#loginForm button[type=submit]');
}
async function entrarNoSetor(page, nome) {
  await page.locator('#setorGrid .setor-tile', { hasText: nome }).click();
  await expect(page.locator('#app')).toBeVisible();
}
async function comoProfessor(page) {
  const estado = await preparar(page, PROF);
  await logar(page, PROF.email);
  await entrarNoSetor(page, 'Bovinocultura');
  return estado;
}

test.describe('sessão e navegação', function () {
  test('setores mostram a sigla CN para a Cunicultura e o setor escolhido abre o painel', async function ({ page }) {
    await preparar(page);
    await logar(page, PROF.email);
    await expect(page.locator('#setorGrid .setor-badge')).toHaveText(['BO', 'CN']);
    await expect(page).toHaveURL(/#\/setores$/);
    await entrarNoSetor(page, 'Bovinocultura');
    await expect(page).toHaveURL(/#\/painel$/);
    await expect(page.locator('.btn-trocar')).toHaveText('Trocar');
  });

  test('botão Voltar/Avançar do navegador percorre as abas e a seleção de setor', async function ({ page }) {
    await comoProfessor(page);
    await page.locator('#tab-rebanho').click();
    await page.locator('#tab-estoque').click();
    await page.locator('#tab-calendario').click();
    await page.goBack();
    await expect(page.locator('#estoque')).toHaveClass(/active/);
    await expect(page.locator('#tab-estoque')).toHaveClass(/active/);
    await page.goBack();
    await expect(page.locator('#rebanho')).toHaveClass(/active/);
    await page.goForward();
    await expect(page.locator('#estoque')).toHaveClass(/active/);
    await page.locator('.btn-trocar').click();
    await expect(page.locator('#auth-setor')).toHaveClass(/active/);
    await page.goBack();
    await expect(page.locator('#estoque')).toHaveClass(/active/);
  });

  test('F5 não desloga: volta ao mesmo setor e à mesma aba', async function ({ page }) {
    await comoProfessor(page);
    await page.locator('#tab-estoque').click();
    await page.reload();
    await expect(page.locator('#app')).toBeVisible();
    await expect(page.locator('#estoque')).toHaveClass(/active/);
    await expect(page.locator('#setorAtual')).toHaveText('Bovinocultura');
    await expect(page).toHaveURL(/#\/estoque$/);
  });

  test('sair da conta: Voltar do navegador não reabre o app e o F5 continua no login', async function ({ page }) {
    const estado = await comoProfessor(page);
    await page.locator('.icon-btn').click();
    await page.locator('.user-menu-item.danger').click();
    await expect(page.locator('#auth-login')).toHaveClass(/active/);
    // o cookie é HttpOnly: quem apaga é a API, no POST /auth/logout
    await expect.poll(function () { return estado.logado; }).toBe(false);
    expect(estado.chamadas.filter(function (c) { return c.p === '/auth/logout'; })).toHaveLength(1);
    await expect(page).toHaveURL(/#\/entrar$/);
    await page.goBack();
    await expect(page.locator('#app')).toBeHidden();
    await expect(page.locator('#auth-login')).toHaveClass(/active/);
    await page.reload();
    await expect(page.locator('#auth-login')).toHaveClass(/active/);
  });

  test('menu do usuário abre e fecha pelo botão e fecha ao clicar fora', async function ({ page }) {
    await comoProfessor(page);
    const menu = page.locator('#userMenu');
    await page.locator('.icon-btn').click();
    await expect(menu).toHaveClass(/show/);
    await page.locator('.icon-btn').click();
    await expect(menu).not.toHaveClass(/show/);
    await page.locator('.icon-btn').click();
    await expect(menu).toHaveClass(/show/);
    await page.locator('#setorAtual').click();
    await expect(menu).not.toHaveClass(/show/);
  });

  test('token vencido: o F5 leva ao login com aviso', async function ({ page }) {
    const estado = await comoProfessor(page);
    estado.tokenVencido = true;
    await page.reload();
    await expect(page.locator('#auth-login')).toHaveClass(/active/);
    await expect(page.locator('#loginError')).toContainText('sessão expirou');
    expect(await page.evaluate(function () { return localStorage.getItem('sisgep_user'); })).toBeNull();
  });

  test('Meu perfil mostra os dados e Configurações são salvas e sobrevivem ao F5', async function ({ page }) {
    await comoProfessor(page);
    await page.locator('.icon-btn').click();
    await page.locator('.user-menu-item', { hasText: 'Meu perfil' }).click();
    await expect(page.locator('#perfilNome')).toHaveText('Profa Ana');
    await expect(page.locator('#perfilEmail')).toHaveText('prof@ifpe.test');
    await expect(page.locator('#perfilUeps')).toContainText('Cunicultura');
    await page.keyboard.press('Escape');
    await expect(page.locator('#modalPerfil')).toBeHidden();

    await page.locator('.icon-btn').click();
    await page.locator('.user-menu-item', { hasText: 'Configurações' }).click();
    await page.check('#cfgTextoGrande');
    await page.click('#formConfig button[type=submit]');
    await expect(page.locator('body')).toHaveClass(/texto-grande/);
    await page.reload();
    await expect(page.locator('body')).toHaveClass(/texto-grande/);
  });
});

test.describe('animais, insumos e equipe', function () {
  test('excluir animal: confirmação própria; Cancelar e Esc mantêm, Excluir remove', async function ({ page }) {
    const estado = await comoProfessor(page);
    let dialogos = 0;
    page.on('dialog', function (d) { dialogos++; d.accept(); });
    await page.locator('#tab-rebanho').click();
    const linha = page.locator('#tabelaAnimais tr', { hasText: 'B-101' });
    await linha.getByRole('button', { name: 'excluir' }).click();
    await expect(page.locator('#modalConfirmar')).toBeVisible();
    await expect(page.locator('#confirmarTexto')).toContainText('B-101');
    await expect(page.locator('#confirmarCancelar')).toBeFocused();
    await page.click('#confirmarCancelar');
    await expect(linha).toBeVisible();
    await linha.getByRole('button', { name: 'excluir' }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('#modalConfirmar')).toBeHidden();
    await expect(linha).toBeVisible();
    await linha.getByRole('button', { name: 'excluir' }).click();
    await page.click('#confirmarOk');
    await expect(linha).toHaveCount(0);
    expect(estado.chamadas.some(function (c) { return c.m === 'DELETE' && c.p === '/ueps/1/animais/101'; })).toBe(true);
    expect(dialogos).toBe(0); // nenhuma janela do navegador
  });

  test('editar animal abre o formulário preenchido; Esc na confirmação não fecha o formulário', async function ({ page }) {
    await comoProfessor(page);
    await page.locator('#tab-rebanho').click();
    await page.locator('#tabelaAnimais tr', { hasText: 'B-102' }).getByRole('button', { name: 'editar' }).click();
    await expect(page.locator('#modalAnimal')).toBeVisible();
    await expect(page.locator('#anBrinco')).toHaveValue('B-102');
    await page.click('#btnRemoverAnimal');
    await expect(page.locator('#modalConfirmar')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#modalConfirmar')).toBeHidden();
    await expect(page.locator('#modalAnimal')).toBeVisible();
  });

  test('editar insumo envia PATCH sem saldo; excluir é lógico e o insumo volta em "Excluídos"', async function ({ page }) {
    const estado = await comoProfessor(page);
    await page.locator('#tab-estoque').click();
    const linha = page.locator('#tabelaInsumos tr', { hasText: 'Ração bovina' });
    await linha.getByRole('button', { name: 'editar' }).click();
    await expect(page.locator('#modalInsumoTitulo')).toHaveText('Editar insumo');
    await expect(page.locator('#insSaldoWrap')).toBeHidden();
    await page.fill('#insNome', 'Ração bovina premium');
    await page.fill('#insMinimo', '150');
    await page.click('#btnSalvarInsumo');
    await expect(page.locator('#modalInsumo')).toBeHidden();
    const patch = estado.chamadas.filter(function (c) { return c.m === 'PATCH' && c.p === '/ueps/1/insumos/1'; })[0];
    expect(patch.corpo.nome).toBe('Ração bovina premium');
    expect(patch.corpo.estoqueMinimo).toBe(150);
    expect('saldoInicial' in patch.corpo).toBe(false);

    const editada = page.locator('#tabelaInsumos tr', { hasText: 'premium' });
    await editada.getByRole('button', { name: 'excluir' }).click();
    await expect(page.locator('#confirmarTexto')).toContainText('continuam no histórico');
    await page.click('#confirmarOk');
    await expect(editada).toHaveCount(0);
    await expect(page.locator('.toast-sucesso', { hasText: 'histórico dele foi mantido' })).toBeVisible();

    await page.click('#btnInsumosExcluidos');
    await expect(page.locator('#modalInsumosExcluidos')).toBeVisible();
    const excluida = page.locator('#tabelaInsumosExcluidos tr', { hasText: 'premium' });
    await expect(excluida).toContainText('01/12/2026');
    await excluida.getByRole('button', { name: 'restaurar' }).click();
    await expect(page.locator('#tabelaInsumosExcluidos')).toContainText('Nenhum insumo excluído');
    await expect(page.locator('#tabelaInsumos tr', { hasText: 'premium' })).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.locator('#modalInsumosExcluidos')).toBeHidden();
  });

  test('apagar entrada ou saída lançada por engano corrige o saldo; entrada que deixaria o saldo negativo mostra o aviso', async function ({ page }) {
    const estado = novoEstado();
    estado.movimentacoes = [
      { id: 71, insumo_id: 1, insumo_nome: 'Ração bovina', tipo: 'SAIDA', quantidade: 30, unidade: 'kg', data: '2026-12-08', responsavel: 'Profa Ana', observacao: null, insumo_excluido: false },
      { id: 72, insumo_id: 1, insumo_nome: 'Ração bovina', tipo: 'ENTRADA', quantidade: 900, unidade: 'kg', data: '2026-12-07', responsavel: 'Profa Ana', observacao: 'digitado errado', insumo_excluido: false },
      { id: 73, insumo_id: 9, insumo_nome: 'Sal antigo', tipo: 'ENTRADA', quantidade: 5, unidade: 'kg', data: '2026-11-01', responsavel: 'Profa Ana', observacao: null, insumo_excluido: true }
    ];
    await mockarApiCompleta(page, estado, PROF);
    await logar(page, PROF.email);
    await entrarNoSetor(page, 'Bovinocultura');
    const avisos = [];
    page.on('dialog', function (d) { avisos.push(d.message()); d.accept(); });
    await page.locator('#tab-estoque').click();

    // insumo excluído: sem "apagar"
    await expect(page.locator('#tabelaEstoque tr', { hasText: 'Sal antigo' }).getByRole('button')).toHaveCount(0);

    await page.locator('#tabelaEstoque tr', { hasText: '30 kg' }).getByRole('button', { name: 'apagar' }).click();
    await expect(page.locator('#confirmarTitulo')).toHaveText('Apagar saída');
    await expect(page.locator('#confirmarTexto')).toContainText('O saldo aumenta 30 kg');
    await page.click('#confirmarOk');
    await expect(page.locator('.toast-sucesso', { hasText: 'Saldo de "Ração bovina": 530 kg' })).toBeVisible();
    await expect(page.locator('#tabelaEstoque tr', { hasText: '30 kg' })).toHaveCount(0);
    await expect(page.locator('#tabelaInsumos tr', { hasText: 'Ração bovina' })).toContainText('530 kg');

    await page.locator('#tabelaEstoque tr', { hasText: '900 kg' }).getByRole('button', { name: 'apagar' }).click();
    await expect(page.locator('#confirmarTitulo')).toHaveText('Apagar entrada');
    await page.click('#confirmarOk');
    await expect.poll(function () { return avisos.join(' '); }).toContain('ficaria negativo');
    await expect(page.locator('#tabelaEstoque tr', { hasText: '900 kg' })).toHaveCount(1);
    expect(estado.chamadas.filter(function (c) { return c.m === 'DELETE' && /movimentacoes/.test(c.p); }).map(function (c) { return c.p; }))
      .toEqual(['/ueps/1/estoque/movimentacoes/71', '/ueps/1/estoque/movimentacoes/72']);
  });

  test('restaurar com nome já em uso mostra o erro do servidor na janela', async function ({ page }) {
    const estado = await comoProfessor(page);
    estado.insumosExcluidos.push({ id: 9, uep_id: 1, nome: 'Ração bovina', unidade: 'kg', saldo_atual: 10, excluido_em: '2026-11-30T10:00:00Z' });
    await page.locator('#tab-estoque').click();
    await page.click('#btnInsumosExcluidos');
    await page.locator('#tabelaInsumosExcluidos tr', { hasText: 'Ração bovina' }).getByRole('button', { name: 'restaurar' }).click();
    await expect(page.locator('#insumosExcluidosError')).toContainText('Já existe um insumo ativo');
    await page.click('#modalInsumosExcluidos .dlg-acoes .dlg-btn');
    await expect(page.locator('#modalInsumosExcluidos')).toBeHidden();
  });

  test('Minha Equipe: editar integrante (nome, perfil, senha), desativar com confirmação e reativar', async function ({ page }) {
    const estado = await comoProfessor(page);
    await page.locator('#tab-equipe').click();
    const linha = page.locator('#tabelaEquipe tr', { hasText: 'Aluno Um' });
    await linha.getByRole('button', { name: 'editar' }).click();
    await expect(page.locator('#eqeEmail')).toHaveText('aluno1@ifpe.test');
    await page.fill('#eqeNome', 'Aluno Um Silva');
    await page.selectOption('#eqeRole', 'tecnico');
    await page.fill('#eqeSenha', '12');
    await page.click('#btnSalvarMembro');
    await expect(page.locator('#equipeEditError')).toContainText('6 caracteres');
    await page.fill('#eqeSenha', 'nova1234');
    await page.click('#btnSalvarMembro');
    await expect(page.locator('#modalEquipe')).toBeHidden();
    const patch = estado.chamadas.filter(function (c) { return c.m === 'PATCH' && c.p === '/users/21'; })[0];
    expect(patch.corpo).toEqual({ nome: 'Aluno Um Silva', role: 'TECNICO', ativo: true });
    const senha = estado.chamadas.filter(function (c) { return c.p === '/users/21/senha'; })[0];
    expect(senha.corpo.novaSenha).toBe('nova1234');
    const editada = page.locator('#tabelaEquipe tr', { hasText: 'Aluno Um Silva' });
    await editada.getByRole('button', { name: 'desativar' }).click();
    await expect(page.locator('#confirmarTexto')).toContainText('continuam guardados');
    await page.click('#confirmarOk');
    // a conta não some: fica inativa, sem o botão desativar, e pode ser reativada
    await expect(editada).toContainText('Inativo');
    await expect(editada.getByRole('button', { name: 'desativar' })).toHaveCount(0);
    await editada.getByText('ativar', { exact: true }).click();
    await expect(editada).toContainText('Ativo');
    const ativo = estado.chamadas.filter(function (c) { return c.m === 'PATCH' && c.p === '/users/21'; }).map(function (c) { return c.corpo.ativo; });
    expect(ativo.slice(-2)).toEqual([false, true]);
    expect(estado.chamadas.filter(function (c) { return c.m === 'DELETE'; })).toEqual([]);
  });

  test('Minha Equipe: integrante sem senha temporária recebe convite e aparece aguardando o 1º acesso', async function ({ page }) {
    const estado = await comoProfessor(page);
    await page.locator('#tab-equipe').click();
    await expect(page.locator('#eqSenha')).not.toHaveAttribute('required', /.*/);
    await page.fill('#eqNome', 'Convidada Nova');
    await page.fill('#eqEmail', 'convidada@gmail.com');
    await page.click('#novaEquipeForm button[type=submit]');
    await expect(page.locator('.toast-sucesso', { hasText: 'convite para criar a senha' })).toBeVisible();
    const corpo = estado.usuariosCriados[estado.usuariosCriados.length - 1];
    expect('senha' in corpo).toBe(false);

    const linha = page.locator('#tabelaEquipe tr', { hasText: 'Convidada Nova' });
    await expect(linha).toContainText('Aguardando 1º acesso');
    await linha.getByText('reenviar convite').click();
    await expect(page.locator('.toast-sucesso', { hasText: 'Convite reenviado' })).toBeVisible();
    expect(estado.chamadas.some(function (c) { return c.m === 'POST' && /^\/users\/\d+\/convite$/.test(c.p); })).toBe(true);

    await page.fill('#eqNome', 'Aluna IFPE');
    await page.fill('#eqEmail', 'aluna@ifpe.edu.br');
    await page.click('#novaEquipeForm button[type=submit]');
    await expect(page.locator('.toast-sucesso', { hasText: 'entra com o Google' })).toBeVisible();
  });

  test('sem senha e sem envio de e-mail no servidor, o erro pede a senha temporária', async function ({ page }) {
    const estado = await comoProfessor(page);
    estado.smtp = false;
    const avisos = [];
    page.on('dialog', function (d) { avisos.push(d.message()); d.accept(); });
    await page.locator('#tab-equipe').click();
    await page.fill('#eqNome', 'Sem Caminho');
    await page.fill('#eqEmail', 'semcaminho@gmail.com');
    await page.click('#novaEquipeForm button[type=submit]');
    await expect(page.locator('#equipeError')).toContainText('informe uma senha temporária');
    estado.equipe[0].sem_senha = true; // a lista recarrega depois do cadastro
    await page.fill('#eqSenha', 'temp1234');
    await page.click('#novaEquipeForm button[type=submit]');
    await expect(page.locator('.toast-sucesso', { hasText: 'adicionado(a) à equipe' })).toBeVisible();
    expect(estado.usuariosCriados[estado.usuariosCriados.length - 1].senha).toBe('temp1234');

    await page.locator('#tabelaEquipe tr', { hasText: 'Aluno Um' }).getByText('reenviar convite').click();
    await expect.poll(function () { return avisos.join(' '); }).toContain('não está configurado');
  });

  test('aluno só vê "ver" e "movimentar" e não tem a aba Equipe', async function ({ page }) {
    await preparar(page, ALUNO);
    await logar(page, ALUNO.email);
    await entrarNoSetor(page, 'Bovinocultura');
    await page.locator('#tab-rebanho').click();
    await expect(page.locator('#tabelaAnimais tr', { hasText: 'B-101' }).getByRole('button')).toHaveText(['ver']);
    await page.locator('#tab-estoque').click();
    await expect(page.locator('#tabelaInsumos tr', { hasText: 'Ração' }).getByRole('button')).toHaveText(['movimentar']);
    await page.click('#btnInsumosExcluidos');
    await expect(page.locator('#tabelaInsumosExcluidos')).toContainText('Nenhum insumo excluído');
    await page.keyboard.press('Escape');
    await expect(page.locator('#tabelaEstoque button', { hasText: 'apagar' })).toHaveCount(0);
    await expect(page.locator('#tab-equipe')).toBeHidden();
  });
});

test.describe('esqueci minha senha', function () {
  test('leva o e-mail digitado, avisa se o servidor não tem a rota e confirma quando tem', async function ({ page }) {
    const estado = await preparar(page);
    await page.goto('/');
    await page.fill('#loginEmail', 'fulano@ifpe.test');
    await page.click('.auth-forgot button');
    await expect(page.locator('#auth-esqueci')).toHaveClass(/active/);
    await expect(page).toHaveURL(/#\/esqueci-senha$/);
    await expect(page.locator('#esqueciEmail')).toHaveValue('fulano@ifpe.test');
    await page.click('#btnEsqueci');
    await expect(page.locator('#esqueciError')).toContainText('professor');
    await page.reload();
    await expect(page.locator('#auth-esqueci')).toHaveClass(/active/); // o F5 não perde a tela

    estado.recuperacao = true;
    await page.fill('#esqueciEmail', 'fulano@ifpe.test');
    await page.click('#btnEsqueci');
    await expect(page.locator('#esqueciOk')).toContainText('Se existir uma conta');
    await expect(page.locator('#esqueciForm')).toBeHidden();
  });

  test('link do e-mail: valida a senha, rejeita token ruim e aceita o certo', async function ({ page }) {
    const estado = await preparar(page);
    await page.goto('/#/redefinir-senha?token=ruim');
    await expect(page.locator('#auth-redefinir')).toHaveClass(/active/);
    await page.fill('#redSenha', '123');
    await page.fill('#redSenha2', '123');
    await page.click('#btnRedefinir');
    await expect(page.locator('#redefinirError')).toContainText('6 caracteres');
    await page.fill('#redSenha', 'abcdef');
    await page.fill('#redSenha2', 'abcdeX');
    await page.click('#btnRedefinir');
    await expect(page.locator('#redefinirError')).toContainText('não conferem');
    await page.fill('#redSenha2', 'abcdef');
    await page.click('#btnRedefinir');
    await expect(page.locator('#redefinirError')).toContainText('expirado');

    await page.goto('/#/redefinir-senha?token=tok123');
    await page.reload();
    await page.fill('#redSenha', 'abcdef');
    await page.fill('#redSenha2', 'abcdef');
    await page.click('#btnRedefinir');
    await expect(page.locator('#auth-login')).toHaveClass(/active/);
    await expect(page).toHaveURL(/#\/entrar$/);
    const envio = estado.chamadas.filter(function (c) { return c.p === '/auth/redefinir-senha'; }).pop();
    expect(envio.corpo).toEqual({ token: 'tok123', novaSenha: 'abcdef' });
  });

  test('sem token, #/redefinir-senha cai no login', async function ({ page }) {
    await preparar(page);
    await page.goto('/#/redefinir-senha');
    await expect(page.locator('#auth-login')).toHaveClass(/active/);
  });
});

test.describe('celular (375 px)', function () {
  test.use({ viewport: { width: 375, height: 760 } });

  test('nenhuma aba estoura a largura da tela', async function ({ page }) {
    await comoProfessor(page);
    for (const aba of ['painel', 'rebanho', 'estoque', 'calendario', 'equipe']) {
      await page.locator('#tab-' + aba).click();
      await expect(page.locator('#' + aba)).toHaveClass(/active/);
      const estouro = await page.evaluate(function () { return document.documentElement.scrollWidth - document.documentElement.clientWidth; });
      expect(estouro, 'estouro horizontal na aba ' + aba).toBe(0);
    }
  });

  test('tabela vira cartão com rótulos e botões fáceis de tocar', async function ({ page }) {
    await comoProfessor(page);
    await page.locator('#tab-rebanho').click();
    const linha = page.locator('#tabelaAnimais tr', { hasText: 'B-101' });
    await expect(linha).toBeVisible();
    expect(await linha.evaluate(function (tr) { return getComputedStyle(tr).display; })).toBe('block');
    expect(await linha.locator('td').evaluateAll(function (tds) { return tds.map(function (td) { return td.getAttribute('data-label'); }); }))
      .toEqual(['ID', 'Raça', 'Categoria', 'Fase', 'Status', 'Ações']);
    const caixa = await linha.getByRole('button', { name: 'editar' }).boundingBox();
    expect(caixa.height).toBeGreaterThanOrEqual(38);
  });

  test('aba ativa fica visível na faixa de abas e o menu do usuário cabe na tela', async function ({ page }) {
    await comoProfessor(page);
    await page.locator('#tab-equipe').click();
    await expect.poll(function () {
      return page.evaluate(function () { const r = document.getElementById('tab-equipe').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; });
    }).toBe(true);
    await page.locator('.icon-btn').click();
    const cabe = await page.evaluate(function () { const r = document.getElementById('userMenu').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; });
    expect(cabe).toBe(true);
  });
});
