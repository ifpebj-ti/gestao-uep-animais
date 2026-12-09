// API falsa mais completa (animais, insumos, equipe, recuperação de senha) para os testes de fluxo.
// Cada teste cria a sua (estado isolado). Rotas que o servidor real ainda não tem respondem 404
// "Rota não encontrada", igual ao backend de verdade.
const UEPS = [{ id: 1, nome: 'Bovinocultura', tipo: 'BOVINOCULTURA' }, { id: 2, nome: 'Cunicultura', tipo: 'CUNICULTURA' }];
const PROF = { id: 7, nome: 'Profa Ana', email: 'prof@ifpe.test', role: 'PROFESSOR' };
const ALUNO = { id: 9, nome: 'Aluno Teste', email: 'aluno@ifpe.test', role: 'ALUNO' };
const DIRETORIA = { id: 1, nome: 'Diretora Bia', email: 'diretoria@ifpe.test', role: 'ADMIN' };

// PNG de 1x1 no lugar do QR code de verdade
const QR_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function novoEstado() {
  return {
    chamadas: [],
    animais: [
      { id: 101, brinco: 'B-101', raca: 'Nelore', categoria: 'VACA', sexo: 'FEMEA', status_reprodutivo: 'NAO_APLICAVEL' },
      { id: 102, brinco: 'B-102', raca: 'Gir', categoria: 'TOURO', sexo: 'MACHO', status_reprodutivo: 'NAO_APLICAVEL' }
    ],
    insumos: [{ id: 1, uep_id: 1, nome: 'Ração bovina', unidade: 'kg', saldo_atual: 500, estoque_minimo: 100, consumo_medio_diario: 20 }],
    equipe: [{ id: 21, nome: 'Aluno Um', email: 'aluno1@ifpe.test', role: 'ALUNO', ativo: true }],
    professores: [{ id: 7, nome: 'Profa Ana', email: 'prof@ifpe.test', role: 'PROFESSOR', ativo: true, ueps: [{ id: 1, nome: 'Bovinocultura' }] }],
    documentos: [],
    usuariosCriados: [],   // corpo de cada POST /users
    smtp: true,            // servidor com envio de e-mail (convite de quem entra sem senha)
    mfa: null,             // 'ativar' | 'verificar': o login da Diretoria pede o segundo fator
    recuperacoes: ['ABCD-EFGH', 'JKLM-NPQR'],
    relatorioFalha: null,  // { status, error }: o próximo relatório responde com erro
    insumosExcluidos: [],      // exclusão lógica: DELETE move o insumo para cá
    movimentacoes: [],         // histórico do estoque (GET /estoque/movimentacoes)
    recuperacao: false,        // nem as rotas de recuperação de senha
    tokenVencido: false,       // simula sessão vencida em /users/me
    unicaDiretoria: false,     // DELETE /users/me responde 409 (última conta ativa da Diretoria)
    logado: false              // a API "gravou o cookie" no login
  };
}

async function mockarApiCompleta(page, estado, usuario) {
  await page.route('**/js/config.js', function (r) {
    r.fulfill({ contentType: 'text/javascript', body: 'window.__APP_CONFIG__ = { API_BASE: "http://api.teste/api", GOOGLE_CLIENT_ID: "" };' });
  });
  await page.route('https://accounts.google.com/**', function (r) { r.abort(); });
  await page.route('http://api.teste/api/**', async function (rota) {
    const req = rota.request();
    const u = new URL(req.url());
    const p = u.pathname.replace('/api', '');
    const m = req.method();
    const json = function (status, corpo) {
      return rota.fulfill({ status: status, contentType: 'application/json', body: corpo === undefined ? '' : JSON.stringify(corpo) });
    };
    // multipart (envio de documento) não é JSON: guarda só o texto
    let corpo = null;
    try { corpo = req.postData() ? JSON.parse(req.postData()) : null; } catch (e) { corpo = req.postData(); }
    estado.chamadas.push({ m: m, p: p, corpo: corpo });

    if (p === '/auth/esqueci-senha') return estado.recuperacao ? json(200, { ok: true }) : json(404, { error: 'Rota não encontrada' });
    if (p === '/auth/redefinir-senha') return corpo.token === 'tok123' ? json(204) : json(400, { error: 'Link expirado ou inválido.' });
    // segundo fator: o código certo do aplicativo é 123456 (ativar) e 654321 (verificar)
    if (p === '/auth/mfa/ativacao') {
      if (corpo.desafio !== 'desafio-ativar') return json(401, { error: 'O tempo para a verificação acabou. Entre de novo com e-mail e senha.' });
      return json(200, { otpauthUrl: 'otpauth://totp/SISGEP', segredo: 'JBSWY3DPEHPK3PXPJBSWY3DP', qrCode: QR_PNG });
    }
    if (p === '/auth/mfa/ativacao/confirmar') {
      if (corpo.codigo !== '123456') return json(401, { error: 'Código incorreto. Confira o relógio do celular e tente o código atual.' });
      estado.logado = true; estado.mfa = 'verificar';
      return json(200, { user: usuario, codigosRecuperacao: ['AAAA-BBBB', 'CCCC-DDDD', 'EEEE-FFFF', 'GGGG-HHHH'] });
    }
    if (p === '/auth/mfa/verificar') {
      if (corpo.codigoRecuperacao) {
        const i = estado.recuperacoes.indexOf(corpo.codigoRecuperacao.toUpperCase());
        if (i < 0) return json(401, { error: 'Código de recuperação inválido ou já usado.' });
        estado.recuperacoes.splice(i, 1);
        estado.logado = true;
        return json(200, { user: usuario, usouRecuperacao: true, recuperacoesRestantes: estado.recuperacoes.length });
      }
      if (corpo.codigo !== '654321') return json(401, { error: 'Código incorreto ou já usado. Aguarde o próximo código do aplicativo.' });
      estado.logado = true;
      return json(200, { user: usuario, usouRecuperacao: false });
    }
    if (p === '/auth/login') {
      if (corpo.email !== usuario.email) return json(401, { error: 'E-mail ou senha incorretos.' });
      if (estado.mfa) {
        return json(401, { error: estado.mfa === 'ativar' ? 'Ative a verificação em duas etapas para entrar.' : 'Digite o código do aplicativo autenticador.',
          details: { mfa: { etapa: estado.mfa, desafio: 'desafio-' + estado.mfa } } });
      }
      estado.logado = true;
      return json(200, { user: usuario });
    }
    if (!estado.logado) return json(401, { error: 'Token de acesso ausente' });
    if (p === '/auth/logout' && m === 'POST') { estado.logado = false; return json(204); }
    // a senha de todos os usuários simulados é "senha123"
    if (p === '/users/me/senha' && m === 'PATCH') {
      if (corpo.senhaAtual !== 'senha123') return json(403, { error: 'Senha atual incorreta.' });
      if (corpo.novaSenha === corpo.senhaAtual) return json(400, { error: 'A nova senha precisa ser diferente da atual.' });
      return json(204);
    }
    if (p === '/users/me' && m === 'DELETE') {
      if (corpo.senhaAtual !== 'senha123') return json(403, { error: 'Senha atual incorreta.' });
      if (estado.unicaDiretoria) return json(409, { error: 'Você é a única conta ativa da Diretoria. Crie ou reative outra antes de apagar esta.' });
      estado.logado = false;
      return json(204);
    }
    if (p === '/users/me') return estado.tokenVencido ? json(401, { error: 'Token expirado' }) : json(200, Object.assign({}, usuario, { ueps: UEPS }));
    if (p === '/ueps') return json(200, UEPS);

    let r;
    if (/^\/ueps\/\d+\/animais\/censo$/.test(p)) return json(200, { total: estado.animais.length, porCategoria: [{ categoria: 'VACA', total: 1 }], porRaca: [{ raca: 'Nelore', total: 1 }] });
    if ((r = p.match(/^\/ueps\/\d+\/animais\/(\d+)$/))) {
      if (m === 'DELETE') { estado.animais = estado.animais.filter(function (a) { return String(a.id) !== r[1]; }); return json(204); }
      return json(200, estado.animais.filter(function (a) { return String(a.id) === r[1]; })[0]);
    }
    if (/^\/ueps\/\d+\/animais$/.test(p) && m === 'POST') {
      const novo = Object.assign({ id: 200 + estado.animais.length, status_reprodutivo: corpo.statusReprodutivo }, corpo);
      estado.animais.unshift(novo);
      return json(201, novo);
    }
    if (/^\/ueps\/\d+\/animais$/.test(p)) return json(200, { data: estado.animais, page: 1, totalPages: 1, total: estado.animais.length, offset: 0 });
    if (/^\/ueps\/\d+\/insumos\/excluidos$/.test(p)) return json(200, estado.insumosExcluidos);
    if ((r = p.match(/^\/ueps\/\d+\/insumos\/(\d+)\/restaurar$/))) {
      const alvo = estado.insumosExcluidos.filter(function (i) { return String(i.id) === r[1]; })[0];
      if (estado.insumos.some(function (i) { return i.nome === alvo.nome; })) return json(409, { error: 'Já existe um insumo ativo com o nome "' + alvo.nome + '" nesta UEP.' });
      estado.insumosExcluidos = estado.insumosExcluidos.filter(function (i) { return i !== alvo; });
      delete alvo.excluido_em;
      estado.insumos.push(alvo);
      return json(200, alvo);
    }
    if (/^\/ueps\/\d+\/insumos\/\d+$/.test(p)) {
      if (m === 'PATCH') {
        Object.assign(estado.insumos[0], { nome: corpo.nome, unidade: corpo.unidade, estoque_minimo: corpo.estoqueMinimo, consumo_medio_diario: corpo.consumoMedioDiario });
        return json(200, estado.insumos[0]);
      }
      if (m === 'DELETE') {
        estado.insumos.forEach(function (i) { i.excluido_em = '2026-12-01T12:00:00Z'; estado.insumosExcluidos.push(i); });
        estado.insumos = [];
        return json(204);
      }
    }
    if (/^\/ueps\/\d+\/insumos$/.test(p) && m === 'POST') {
      const novo = { id: 50 + estado.insumos.length, uep_id: 1, nome: corpo.nome, unidade: corpo.unidade, saldo_atual: corpo.saldoInicial || 0, estoque_minimo: corpo.estoqueMinimo, consumo_medio_diario: corpo.consumoMedioDiario };
      estado.insumos.push(novo);
      return json(201, novo);
    }
    if (/^\/ueps\/\d+\/insumos$/.test(p)) return json(200, estado.insumos);
    if ((r = p.match(/^\/ueps\/\d+\/estoque\/movimentacoes\/(\d+)$/)) && m === 'DELETE') {
      const mov = estado.movimentacoes.filter(function (x) { return String(x.id) === r[1]; })[0];
      if (!mov) return json(404, { error: 'Movimentação não encontrada nesta UEP.' });
      const ins = estado.insumos.filter(function (i) { return i.id === mov.insumo_id; })[0];
      const novo = ins.saldo_atual + (mov.tipo === 'ENTRADA' ? -mov.quantidade : mov.quantidade);
      if (novo < 0) return json(400, { error: 'Não dá para apagar esta entrada: o saldo atual (' + ins.saldo_atual + ' kg) ficaria negativo. Apague antes as saídas que usaram esse estoque.' });
      ins.saldo_atual = novo;
      estado.movimentacoes = estado.movimentacoes.filter(function (x) { return x !== mov; });
      return json(200, { id: mov.id, insumoId: ins.id, saldoAtual: novo });
    }
    if (/estoque\/movimentacoes$/.test(p) && m === 'GET') return json(200, estado.movimentacoes);
    if (/estoque\/(movimentacoes|alertas)$/.test(p)) return json(200, []);
    if (/^\/ueps\/\d+\/atividades$/.test(p)) return json(200, []);
    if (p === '/users' && m === 'GET') return json(200, u.searchParams.get('role') === 'PROFESSOR' ? estado.professores : estado.equipe);
    if (p === '/users' && m === 'POST') {
      estado.usuariosCriados.push(corpo);
      if (corpo.email === 'repetido@ifpe.test') return json(409, { error: 'Já existe uma conta com este e-mail.' });
      const lista = corpo.role === 'PROFESSOR' ? estado.professores : estado.equipe;
      const semSenha = !corpo.senha;
      const google = /@ifpe\.edu\.br$/.test(corpo.email);
      if (semSenha && !google && !estado.smtp) return json(400, { error: 'Sem e-mail institucional e sem envio de e-mail configurado: informe uma senha temporária.' });
      lista.push({ id: 300 + lista.length, nome: corpo.nome, email: corpo.email, role: corpo.role, ativo: true, ueps: [], sem_senha: semSenha });
      const criado = Object.assign({}, lista[lista.length - 1]);
      if (semSenha) criado.acesso = { semSenha: true, google: google, conviteEnviado: estado.smtp };
      return json(201, criado);
    }
    if ((r = p.match(/^\/users\/(\d+)\/convite$/))) {
      if (!estado.smtp) return json(503, { error: 'O envio de e-mail não está configurado neste servidor.' });
      return json(202, { conviteEnviado: true });
    }
    if ((r = p.match(/^\/relatorios\/([\w-]+)\/gerar$/))) {
      if (estado.relatorioFalha) { const f = estado.relatorioFalha; estado.relatorioFalha = null; return json(f.status, f.error ? { error: f.error } : undefined); }
      return rota.fulfill({
        status: 200, contentType: 'application/pdf', body: '%PDF-1.4 teste',
        // como no backend (app.js): sem expor, o navegador esconde o header do front
        headers: { 'Content-Disposition': 'attachment; filename="' + r[1] + '.pdf"', 'Access-Control-Expose-Headers': 'Content-Disposition' }
      });
    }
    if (/^\/users\/\d+\/senha$/.test(p)) return json(204);
    if (/^\/users\/\d+$/.test(p)) {
      if (m === 'PATCH') { Object.assign(estado.equipe[0], { nome: corpo.nome, role: corpo.role, ativo: corpo.ativo }); return json(200, estado.equipe[0]); }
      if (m === 'DELETE') { estado.equipe = []; return json(204); }
    }
    if (p === '/documentos' && m === 'POST') {
      const doc = { id: 500 + estado.documentos.length, tipo: 'NOTA_FISCAL', descricao: 'NF enviada', nome_original: 'nota.pdf', tamanho_bytes: 2048,
        enviado_por: usuario.id, enviado_por_nome: usuario.nome, uep_id: 1, uep_nome: 'Bovinocultura', created_at: '2026-12-01T12:00:00Z' };
      estado.documentos.push(doc);
      return json(201, doc);
    }
    if (p === '/documentos') return json(200, estado.documentos);
    return json(404, { error: 'Rota não encontrada' });
  });
}

module.exports = { mockarApiCompleta, novoEstado, PROF, ALUNO, DIRETORIA };
