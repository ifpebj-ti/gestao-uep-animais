// Telas que ainda não tinham teste: cadastro de animal, movimentação de estoque, envio de
// documento, novo integrante da equipe, novo acesso de Professor e relatórios (#246).
// API simulada (apoio/api-completa.js).
const { test, expect } = require('./apoio/fixtures');
const { mockarApiCompleta, novoEstado, PROF, DIRETORIA } = require('./apoio/api-completa');

const PDF = { name: 'nota.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 teste') };

async function entrar(page, usuario) {
  const estado = novoEstado();
  await mockarApiCompleta(page, estado, usuario);
  await page.goto('/');
  await page.fill('#loginEmail', usuario.email);
  await page.fill('#loginSenha', 'senha123');
  await page.click('#loginForm button[type=submit]');
  return estado;
}
async function noSetor(page, usuario) {
  const estado = await entrar(page, usuario);
  await page.locator('#setorGrid .setor-tile', { hasText: 'Bovinocultura' }).click();
  await expect(page.locator('#app')).toBeVisible();
  return estado;
}
function comoProfessor(page) { return noSetor(page, PROF); }
function comoDiretoria(page) { return noSetor(page, DIRETORIA); }
function chamada(estado, metodo, caminho) {
  return estado.chamadas.filter(function (c) { return c.m === metodo && c.p === caminho; }).pop();
}

test.describe('rebanho e estoque', function () {
  test('cadastrar animal envia os campos preenchidos e mostra o animal na lista', async function ({ page }) {
    const estado = await comoProfessor(page);
    await page.locator('#tab-rebanho').click();
    await page.getByRole('button', { name: /Novo Cadastro/ }).click();
    await expect(page.locator('#modalAnimal')).toBeVisible();
    await expect(page.locator('#btnRemoverAnimal')).toBeHidden();
    await page.fill('#anBrinco', 'B-300');
    await page.selectOption('#anCategoria', { index: 1 });
    await page.selectOption('#anSexo', { index: 1 });
    await page.fill('#anRaca', 'Girolando');
    await page.fill('#anNasc', '2025-03-10');
    await page.selectOption('#anStatus', 'EM_CRESCIMENTO');
    await page.fill('#anObs', 'Veio da feira');
    await page.click('#btnSalvarAnimal');
    await expect(page.locator('#modalAnimal')).toBeHidden();
    const post = chamada(estado, 'POST', '/ueps/1/animais');
    expect(post.corpo).toMatchObject({ brinco: 'B-300', raca: 'Girolando', dataNascimento: '2025-03-10', statusReprodutivo: 'EM_CRESCIMENTO', observacoes: 'Veio da feira' });
    await expect(page.locator('#tabelaAnimais tr', { hasText: 'B-300' })).toBeVisible();
  });

  test('registrar movimentação: insumo já escolhido, unidade no rótulo e POST com os valores', async function ({ page }) {
    const estado = await comoProfessor(page);
    await page.locator('#tab-estoque').click();
    await page.locator('#tabelaInsumos tr', { hasText: 'Ração bovina' }).getByRole('button', { name: 'movimentar' }).click();
    await expect(page.locator('#modalMovimentacao')).toBeVisible();
    await expect(page.locator('#movInsumo')).toHaveValue('1');
    await expect(page.locator('#movUnidadeLabel')).toHaveText('(kg)');
    await expect(page.locator('#movData')).not.toHaveValue('');
    await page.selectOption('#movTipo', 'SAIDA');
    await page.fill('#movQuantidade', '12.5');
    await page.fill('#movObs', 'trato da manhã');
    await page.click('#btnSalvarMovimentacao');
    await expect(page.locator('#modalMovimentacao')).toBeHidden();
    const post = chamada(estado, 'POST', '/ueps/1/estoque/movimentacoes');
    expect(post.corpo).toMatchObject({ insumoId: 1, tipo: 'SAIDA', quantidade: 12.5, observacao: 'trato da manhã' });
  });
});

test.describe('documentos', function () {
  test('professor envia um PDF, recusa outro tipo e vê o envio na lista', async function ({ page }) {
    const estado = await comoProfessor(page);
    await page.locator('#tab-notas').click();
    await expect(page.locator('#listaDocumentos')).toContainText('ainda não enviou');

    await page.setInputFiles('#docArquivo', { name: 'foto.png', mimeType: 'image/png', buffer: Buffer.from('png') });
    await page.click('#btnEnviarDoc');
    await expect(page.locator('#documentosErro')).toBeVisible();
    await expect(page.locator('#documentosErroTitulo')).toHaveText('Arquivo inválido');

    await page.setInputFiles('#docArquivo', PDF);
    await page.fill('#docDescricao', 'NF ração outubro');
    await page.click('#btnEnviarDoc');
    await expect(page.locator('#documentosErro')).toBeHidden();
    await expect(page.locator('#listaDocumentos')).toContainText('NF enviada');
    await expect(page.locator('#listaDocumentos')).toContainText('2 KB');
    expect(chamada(estado, 'POST', '/documentos').corpo).toContain('NF ração outubro');
  });
});

test.describe('pessoas', function () {
  test('professor adiciona integrante à equipe; e-mail repetido mostra o erro da API', async function ({ page }) {
    const estado = await comoProfessor(page);
    await page.locator('#tab-equipe').click();
    await page.fill('#eqNome', 'Técnica Nova');
    await page.fill('#eqEmail', 'Tecnica@IFPE.test');
    await page.selectOption('#eqRole', 'tecnico');
    await page.selectOption('#eqSetor', '1');
    await page.fill('#eqSenha', 'temp1234');
    await page.click('#novaEquipeForm button[type=submit]');
    await expect(page.locator('#tabelaEquipe tr', { hasText: 'Técnica Nova' })).toBeVisible();
    expect(estado.usuariosCriados[0]).toEqual({ nome: 'Técnica Nova', email: 'tecnica@ifpe.test', senha: 'temp1234', role: 'TECNICO', uepId: 1 });

    await page.fill('#eqNome', 'Outra Pessoa');
    await page.fill('#eqEmail', 'repetido@ifpe.test');
    await page.selectOption('#eqSetor', '1');
    await page.fill('#eqSenha', 'temp1234');
    await page.click('#novaEquipeForm button[type=submit]');
    await expect(page.locator('#equipeError')).toContainText('Já existe uma conta');
  });

  test('Diretoria concede acesso de Professor já com uma UEP', async function ({ page }) {
    const estado = await comoDiretoria(page);
    await page.locator('#tab-acessos').click();
    await expect(page.locator('#tabelaAcessos tr', { hasText: 'Profa Ana' })).toBeVisible();
    await page.fill('#naNome', 'Prof Novo');
    await page.fill('#naEmail', 'prof.novo@ifpe.test');
    await page.locator('#naSetorChips select').selectOption('2');
    await expect(page.locator('#naSetorChips')).toContainText('Cunicultura');
    await page.fill('#naSenha', 'temp1234');
    await page.click('#novoAcessoForm button[type=submit]');
    await expect(page.locator('#tabelaAcessos tr', { hasText: 'Prof Novo' })).toBeVisible();
    expect(estado.usuariosCriados[0]).toEqual({ nome: 'Prof Novo', email: 'prof.novo@ifpe.test', senha: 'temp1234', role: 'PROFESSOR', uepIds: [2] });
  });
});

test.describe('relatórios', function () {
  test('baixa o PDF com o nome dado pelo servidor e o período escolhido', async function ({ page }) {
    const estado = await comoDiretoria(page);
    await page.locator('#tab-relatorios').click();
    const cartao = page.locator('#relatoriosGrid > *', { hasText: 'Movimentação de estoque' });
    await expect(cartao).toBeVisible();

    await page.selectOption('#relPeriodo', 'personalizado');
    await expect(page.locator('#relPeriodoPersonalizado')).toBeVisible();
    await expect(page.locator('#relDataFim')).not.toHaveValue('');
    await page.fill('#relDataInicio', '2026-11-01');
    await page.fill('#relDataFim', '2026-11-30');
    await page.selectOption('#relSetor', '1');

    const download = page.waitForEvent('download');
    await cartao.getByRole('button', { name: /PDF/ }).click();
    expect((await download).suggestedFilename()).toBe('movimentacao-estoque.pdf');
    const post = chamada(estado, 'POST', '/relatorios/movimentacao-estoque/gerar');
    expect(post.corpo).toEqual({ formato: 'pdf', uepId: 1, dataInicio: '2026-11-01', dataFim: '2026-11-30' });
  });

  test('período invertido, erro da API e falha sem mensagem aparecem no aviso', async function ({ page }) {
    const estado = await comoDiretoria(page);
    await page.locator('#tab-relatorios').click();
    const movimentacao = page.locator('#relatoriosGrid > *', { hasText: 'Movimentação de estoque' });

    await page.selectOption('#relPeriodo', 'personalizado');
    await page.fill('#relDataInicio', '2026-12-10');
    await page.fill('#relDataFim', '2026-12-01');
    await movimentacao.getByRole('button', { name: /PDF/ }).click();
    await expect(page.locator('#relatoriosErroTexto')).toContainText('data inicial não pode ser depois');

    await page.fill('#relDataInicio', '');
    await movimentacao.getByRole('button', { name: /PDF/ }).click();
    await expect(page.locator('#relatoriosErroTexto')).toContainText('Informe a data inicial');

    estado.relatorioFalha = { status: 429, error: 'Muitos relatórios em pouco tempo.' };
    const censo = page.locator('#relatoriosGrid > *', { hasText: 'Censo geral' });
    await censo.getByRole('button', { name: /PDF/ }).click();
    await expect(page.locator('#relatoriosErroTexto')).toContainText('Muitos relatórios');

    estado.relatorioFalha = { status: 500 };
    await censo.getByRole('button', { name: /PDF/ }).click();
    await expect(page.locator('#relatoriosErroTexto')).not.toContainText('Muitos relatórios');
    await expect(censo.getByRole('button', { name: /PDF/ })).toBeEnabled();
  });
});

// A rota vem do endereço (#/...): um nome de método herdado de objeto não pode
// virar chamada de função (alerta do CodeQL #8, js/unvalidated-dynamic-method-call).
test.describe('rotas vindas do endereço', function () {
  async function irPara(page, rota) {
    await page.evaluate(function (r) {
      history.pushState(null, '', '#/' + r);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }, rota);
  }

  test('rota com nome de método herdado volta para os setores, sem erro na página', async function ({ page }) {
    const erros = [];
    page.on('pageerror', function (e) { erros.push(e.message); });
    await comoProfessor(page);
    for (const rota of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      await irPara(page, rota);
      await expect(page.locator('#setorGrid')).toBeVisible();
      await page.locator('#setorGrid .setor-tile', { hasText: 'Bovinocultura' }).click();
    }
    expect(erros).toEqual([]);
  });

  test('rota de aba cadastrada ainda abre e desenha a aba', async function ({ page }) {
    await comoProfessor(page);
    await page.locator('#tab-rebanho').click();
    await irPara(page, 'calendario');
    await expect(page.locator('#calendario')).toBeVisible();
    await expect(page).toHaveURL(/#\/calendario$/);
  });
});

test.describe('minha conta', function () {
  async function abrirPerfil(page) {
    await page.locator('.icon-btn').click();
    await page.locator('.user-menu-item', { hasText: 'Meu perfil' }).click();
    await expect(page.locator('#modalPerfil')).toBeVisible();
  }

  test('a tela de login não oferece cadastro, e o endereço antigo #/cadastro abre o login', async function ({ page }) {
    await mockarApiCompleta(page, novoEstado(), PROF);
    await page.goto('/#/cadastro');
    await expect(page.locator('#auth-login')).toBeVisible();
    await expect(page.locator('#auth-cadastro')).toHaveCount(0);
    await expect(page.getByText('Cadastre-se')).toHaveCount(0);
    await expect(page.locator('#semContaAviso')).toContainText('Peça ao seu professor');
    await expect(page).toHaveURL(/#\/entrar$/);
  });

  test('trocar senha: confere a confirmação, mostra o erro da API e envia a senha atual e a nova', async function ({ page }) {
    const estado = await comoProfessor(page);
    await abrirPerfil(page);
    await page.getByRole('button', { name: 'Trocar senha' }).click();
    await expect(page.locator('#modalPerfil')).toBeHidden();
    await expect(page.locator('#modalMinhaSenha')).toBeVisible();

    await page.fill('#msAtual', 'senha123');
    await page.fill('#msNova', 'novaSenha9');
    await page.fill('#msNova2', 'outraSenha9');
    await page.click('#btnSalvarMinhaSenha');
    await expect(page.locator('#minhaSenhaError')).toHaveText('As senhas novas digitadas não conferem.');
    expect(chamada(estado, 'PATCH', '/users/me/senha')).toBeUndefined();

    await page.fill('#msAtual', 'errada123');
    await page.fill('#msNova2', 'novaSenha9');
    await page.click('#btnSalvarMinhaSenha');
    await expect(page.locator('#minhaSenhaError')).toHaveText('Senha atual incorreta.');

    await page.fill('#msAtual', 'senha123');
    await page.click('#btnSalvarMinhaSenha');
    await expect(page.locator('#modalMinhaSenha')).toBeHidden();
    await expect(page.locator('.toast-sucesso')).toContainText('Senha alterada');
    expect(chamada(estado, 'PATCH', '/users/me/senha').corpo).toEqual({ senhaAtual: 'senha123', novaSenha: 'novaSenha9' });
    await expect(page.locator('#app')).toBeVisible(); // a sessão atual continua
  });

  test('desativar a conta: recusa senha errada e, com a senha certa, volta para o login', async function ({ page }) {
    const estado = await comoProfessor(page);
    await abrirPerfil(page);
    await page.getByRole('button', { name: 'Desativar minha conta' }).click();
    await expect(page.locator('#modalDesativarConta')).toContainText('desativada, e não apagada');
    await expect(page.locator('#modalDesativarConta')).toBeVisible();

    await page.fill('#dcSenha', 'errada123');
    await page.click('#btnDesativarConta');
    await expect(page.locator('#desativarContaError')).toHaveText('Senha atual incorreta.');
    await expect(page.locator('#app')).toBeVisible();

    await page.fill('#dcSenha', 'senha123');
    await page.click('#btnDesativarConta');
    await expect(page.locator('#auth-login')).toBeVisible();
    await expect(page.locator('#app')).toBeHidden();
    await expect(page.locator('.toast-sucesso')).toContainText('Sua conta foi desativada');
    expect(chamada(estado, 'PATCH', '/users/me/desativar').corpo).toEqual({ senhaAtual: 'senha123' });
    expect(estado.chamadas.filter(function (c) { return c.m === 'DELETE'; })).toEqual([]);
  });

  test('a última conta da Diretoria não se desativa: o aviso da API aparece e a sessão continua', async function ({ page }) {
    const estado = await comoDiretoria(page);
    estado.unicaDiretoria = true;
    await abrirPerfil(page);
    await page.getByRole('button', { name: 'Desativar minha conta' }).click();
    await page.fill('#dcSenha', 'senha123');
    await page.click('#btnDesativarConta');
    await expect(page.locator('#desativarContaError')).toContainText('única conta ativa da Diretoria');
    await expect(page.locator('#modalDesativarConta')).toBeVisible();
    await page.getByRole('button', { name: 'Cancelar' }).filter({ visible: true }).click();
    await expect(page.locator('#modalDesativarConta')).toBeHidden();
    await expect(page.locator('#app')).toBeVisible();
  });
});
