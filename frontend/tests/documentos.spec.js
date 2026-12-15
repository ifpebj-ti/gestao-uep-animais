// Documentos e união de PDFs: abrir, remover, erros de carga e a fila da junção
// na aba Relatórios da Diretoria. API simulada (apoio/api-completa.js).
const { test, expect } = require('./apoio/fixtures');
const { mockarApiCompleta, novoEstado, PROF, DIRETORIA } = require('./apoio/api-completa');

const PDF = { name: 'extra.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 extra') };
const PNG = { name: 'foto.png', mimeType: 'image/png', buffer: Buffer.from('png') };

function documentos() {
  return [
    { id: 41, tipo: 'NOTA_FISCAL', descricao: 'NF ração', nome_original: 'nf.pdf', tamanho_bytes: 3 * 1048576,
      enviado_por: PROF.id, enviado_por_nome: PROF.nome, uep_id: 1, uep_nome: 'Bovinocultura', created_at: '2026-12-01T12:00:00Z' },
    { id: 42, tipo: 'OUTRO', descricao: '', nome_original: 'laudo.pdf', tamanho_bytes: 4096,
      enviado_por: DIRETORIA.id, enviado_por_nome: DIRETORIA.nome, uep_id: null, uep_nome: null, created_at: '2026-12-02T12:00:00Z' }
  ];
}

async function entrarNoSetor(page, usuario, mudarEstado) {
  const estado = novoEstado();
  estado.documentos = documentos();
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
function chamadas(estado, metodo, caminho) {
  return estado.chamadas.filter(function (c) { return c.m === metodo && c.p === caminho; });
}

test.describe('documentos do professor', function () {
  test('abre o PDF numa aba nova e remove o próprio envio com confirmação', async function ({ page }) {
    const estado = await entrarNoSetor(page, PROF);
    await page.locator('#tab-notas').click();
    const linha = page.locator('#listaDocumentos .nf-row', { hasText: 'NF ração' });
    await expect(linha).toContainText('3 MB');

    const aba = page.waitForEvent('popup');
    await linha.getByText('Abrir').click();
    await (await aba).close();
    expect(chamadas(estado, 'GET', '/documentos/41/arquivo')).toHaveLength(1);

    // só remove o que a própria pessoa enviou
    await expect(page.locator('#listaDocumentos .nf-row', { hasText: 'laudo.pdf' }).getByText('Remover')).toHaveCount(0);
    await linha.getByText('Remover').click();
    await expect(page.locator('#modalConfirmar')).toBeVisible();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await page.click('#confirmarOk');
    await expect(page.locator('#listaDocumentos')).not.toContainText('NF ração');
    expect(chamadas(estado, 'DELETE', '/documentos/41')).toHaveLength(1);
  });

  test('arquivo que não abre e lista que não carrega mostram o aviso', async function ({ page }) {
    const estado = await entrarNoSetor(page, PROF, function (e) { e.arquivoFalha = true; });
    await page.locator('#tab-notas').click();
    const aba = page.waitForEvent('popup');
    await page.locator('#listaDocumentos .nf-row', { hasText: 'NF ração' }).getByText('Abrir').click();
    await aba;
    await expect(page.locator('#documentosErroTitulo')).toHaveText('Não foi possível abrir o documento');
    await expect(page.locator('#documentosErroTexto')).toContainText('Documento não encontrado');

    estado.documentosFalha = { status: 500, error: 'Banco fora do ar.' };
    await page.locator('#tab-rebanho').click();
    await page.locator('#tab-notas').click();
    await expect(page.locator('#listaDocumentos')).toContainText('Erro ao carregar documentos: Banco fora do ar.');
  });
});

test.describe('união de PDFs (Diretoria)', function () {
  test('monta a fila com documentos e relatórios, reordena e baixa o PDF unido', async function ({ page }) {
    const estado = await entrarNoSetor(page, DIRETORIA);
    await page.locator('#tab-relatorios').click();
    const tabela = page.locator('#tabelaUniao');
    await expect(tabela.locator('tr')).toHaveCount(2);
    await expect(tabela).toContainText('Você');

    await page.selectOption('#uniaoFiltroTipo', 'NOTA_FISCAL');
    await expect(tabela.locator('tr')).toHaveCount(1);
    await page.selectOption('#uniaoFiltroTipo', '');

    await tabela.locator('tr', { hasText: 'NF ração' }).locator('.uniao-check').check();
    await expect(page.locator('#btnUnirPdfs')).toBeDisabled();
    await tabela.locator('tr', { hasText: 'laudo.pdf' }).locator('.uniao-check').check();
    await expect(page.locator('#btnUnirPdfs')).toHaveText('Unir e baixar PDF (2 arquivos)');

    // relatório com período inválido não entra na fila
    await page.selectOption('#relPeriodo', 'personalizado');
    await page.fill('#relDataInicio', '2026-12-10');
    await page.fill('#relDataFim', '2026-12-01');
    await page.locator('.btn-relatorio-uniao', { hasText: 'Movimentação de estoque' }).click();
    await expect(page.locator('#uniaoErroTexto')).toContainText('data inicial não pode ser depois');
    await page.fill('#relDataInicio', '2026-11-01');
    await page.selectOption('#relSetor', '1');
    await page.locator('.btn-relatorio-uniao', { hasText: 'Movimentação de estoque' }).click();
    await page.locator('.btn-relatorio-uniao', { hasText: 'Censo geral' }).click();

    const ordem = page.locator('#uniaoOrdem .nf-row');
    await expect(ordem).toHaveCount(4);
    await expect(ordem.nth(2)).toContainText('Relatório: Movimentação de estoque');
    await expect(ordem.nth(2)).toContainText('Bovinocultura');

    // a seta de cima do primeiro e a de baixo do último ficam desligadas (sem clique
    // pelo mouse); disparado direto, o clique não muda a ordem
    await ordem.nth(0).locator('[title="Subir"]').dispatchEvent('click');
    await ordem.nth(3).locator('[title="Descer"]').dispatchEvent('click');
    await expect(ordem.nth(0)).toContainText('NF ração');
    await ordem.nth(0).locator('[title="Descer"]').click();
    await expect(ordem.nth(0)).toContainText('laudo.pdf');
    await ordem.nth(3).locator('[title="Subir"]').click();
    await expect(ordem.nth(2)).toContainText('Censo geral');
    await ordem.nth(3).locator('[title="Tirar da junção"]').click();
    await expect(ordem).toHaveCount(3);

    // desmarcar na tabela tira da fila
    await tabela.locator('tr', { hasText: 'NF ração' }).locator('.uniao-check').uncheck();
    await expect(ordem).toHaveCount(2);

    estado.unirFalha = { status: 413, error: 'Os PDFs passam do limite de 20 MB.' };
    await page.click('#btnUnirPdfs');
    await expect(page.locator('#uniaoErroTexto')).toContainText('limite de 20 MB');

    const download = page.waitForEvent('download');
    await page.click('#btnUnirPdfs');
    expect((await download).suggestedFilename()).toBe('uniao.pdf');
    const corpo = chamadas(estado, 'POST', '/documentos/unir').pop().corpo;
    expect(corpo.itens).toEqual([
      { origem: 'documento', id: 42 },
      { origem: 'relatorio', relatorio: 'censo-geral', uepId: 1 }
    ]);
  });

  test('PDF do computador sobe e entra na fila; outro tipo é recusado; Abrir com erro avisa na união', async function ({ page }) {
    const estado = await entrarNoSetor(page, DIRETORIA, function (e) { e.arquivoFalha = true; });
    await page.locator('#tab-relatorios').click();
    await expect(page.locator('#tabelaUniao tr')).toHaveCount(2);

    await page.setInputFiles('#uniaoArquivosLocais', [PDF, PNG]);
    await expect(page.locator('#uniaoErroTexto')).toContainText('foto.png (não é PDF)');
    await expect(page.locator('#uniaoOrdem .nf-row')).toHaveCount(1);
    await expect(page.locator('#uniaoOrdem')).toContainText('extra.pdf');
    await expect(page.locator('#btnAddPdfLocal')).toBeEnabled();
    expect(chamadas(estado, 'POST', '/documentos')).toHaveLength(1);

    const aba = page.waitForEvent('popup');
    await page.locator('#tabelaUniao tr', { hasText: 'laudo.pdf' }).getByText('Abrir').click();
    await aba;
    await expect(page.locator('#uniaoErroTexto')).toContainText('Documento não encontrado');
  });
});
