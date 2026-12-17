// API falsa mais completa (animais, insumos, equipe, recuperação de senha) para os testes de fluxo.
// Cada teste cria a sua (estado isolado). Rotas que o servidor real ainda não tem respondem 404
// "Rota não encontrada", igual ao backend de verdade.
const UEPS = [{ id: 1, nome: 'Bovinocultura', tipo: 'BOVINOCULTURA' }, { id: 2, nome: 'Cunicultura', tipo: 'CUNICULTURA' }];
const PROF = { id: 7, nome: 'Profa Ana', email: 'prof@ifpe.test', role: 'PROFESSOR' };
const ALUNO = { id: 9, nome: 'Aluno Teste', email: 'aluno@ifpe.test', role: 'ALUNO' };
const DIRETORIA = { id: 1, nome: 'Diretora Bia', email: 'diretoria@ifpe.test', role: 'ADMIN' };
const ADMIN_GERAL = { id: 2, nome: 'Geral Gil', email: 'geral@ifpe.test', role: 'SUPERADMIN' };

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
    relatorioFalha: null,  // { status, error }: o próximo relatório responde com erro
    insumosExcluidos: [],      // exclusão lógica: DELETE move o insumo para cá
    recuperacao: false,        // nem as rotas de recuperação de senha
    tokenVencido: false,       // simula sessão vencida em /users/me
    unicaDiretoria: false,     // PATCH /users/me/desativar responde 409 (última conta ativa da Diretoria)
    logado: false,             // a API "gravou o cookie" no login
    googleResposta: null,      // { status, corpo } de POST /auth/google (sem ele: 403)
    alertas: [],               // GET /ueps/:id/estoque/alertas
    totalPaginas: 1,           // paginação do rebanho
    documentosFalha: null,     // { status, error }: o próximo GET /documentos responde com erro
    arquivoFalha: false,       // GET /documentos/:id/arquivo responde 404
    unirFalha: null,           // { status, error }: POST /documentos/unir responde com erro
    meFalha: false,            // GET /users/me responde 500 (servidor fora do ar no F5)
    alertasFalha: false,       // GET /ueps/:id/estoque/alertas responde 500
    semUeps: false,            // GET /users/me devolve a conta sem nenhuma UEP
    movimentacoes: [],         // GET /ueps/:id/estoque/movimentacoes
    pedidos: [],               // corpo de cada POST /auth/pedido
    opcoesPedido: [            // POST /auth/pedido/opcoes
      { id: 1, nome: 'Bovinocultura', professores: [{ id: 7, nome: 'Profa Ana' }] },
      { id: 2, nome: 'Cunicultura', professores: [{ id: 8, nome: 'Prof Beto' }, { id: 99, nome: 'Prof Sem Acesso' }] }
    ]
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
    // pedido de acesso de estudante (o login com Google devolveu o desafio 'desafio-pedido')
    if (p === '/auth/pedido/opcoes') {
      if (corpo.desafio !== 'desafio-pedido') return json(401, { error: 'O tempo para pedir acesso acabou. Entre de novo com o Google.' });
      return json(200, { ueps: estado.opcoesPedido });
    }
    if (p === '/auth/pedido') {
      estado.pedidos.push(corpo);
      if (corpo.professorId === 99) return json(400, { error: 'Escolha um Professor que tenha acesso à UEP escolhida.' });
      return json(202, { pendente: true, message: 'Seu pedido de acesso está com o Professor escolhido. Você recebe um e-mail quando ele for aprovado.' });
    }
    if (p === '/auth/google') {
      const g = estado.googleResposta || { status: 403, corpo: { error: 'O login com Google é exclusivo para e-mails institucionais do IFPE (@ifpe.edu.br).' } };
      if (g.status === 200) estado.logado = true;
      return json(g.status, g.corpo);
    }
    if (p === '/auth/login') {
      if (corpo.email !== usuario.email) return json(401, { error: 'E-mail ou senha incorretos.' });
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
    // contas não são apagadas, só desativadas (ADR 0021): não há DELETE de conta
    if (p === '/users/me/desativar' && m === 'PATCH') {
      if (corpo.senhaAtual !== 'senha123') return json(403, { error: 'Senha atual incorreta.' });
      if (estado.unicaDiretoria) return json(409, { error: 'Você é a única conta ativa da Diretoria. Crie ou reative outra antes de desativar esta.' });
      estado.logado = false;
      return json(204);
    }
    if (p === '/users/me' && estado.meFalha) return json(500, { error: 'Erro interno' });
    if (p === '/users/me') return estado.tokenVencido ? json(401, { error: 'Token expirado' }) : json(200, Object.assign({}, usuario, { ueps: estado.semUeps ? [] : UEPS }));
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
    if (/^\/ueps\/\d+\/animais$/.test(p)) {
      const pagina = Number(u.searchParams.get('page')) || 1;
      return json(200, { data: estado.animais, page: pagina, totalPages: estado.totalPaginas, total: estado.animais.length, offset: 0 });
    }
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
    if (/estoque\/alertas$/.test(p)) return estado.alertasFalha ? json(500, { error: 'Falha ao calcular os alertas.' }) : json(200, { alertas: estado.alertas });
    if (/estoque\/movimentacoes$/.test(p)) return json(200, estado.movimentacoes);
    if (/^\/ueps\/\d+\/atividades$/.test(p)) return json(200, []);
    // administrador geral: sem ?role=, Professores e as equipes de todos eles
    if (p === '/users' && m === 'GET' && usuario.role === 'SUPERADMIN' && !u.searchParams.get('role')) {
      return json(200, estado.professores.concat(estado.equipe));
    }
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
    if (p === '/users/me/senha-inicial') {
      return corpo.novaSenha.length < 8 ? json(400, { error: 'A senha deve ter ao menos 8 caracteres.' }) : json(204);
    }
    if ((r = p.match(/^\/users\/(\d+)\/(aprovar|recusar)$/))) {
      const alvo = estado.equipe.concat(estado.professores).filter(function (x) { return x.id === Number(r[1]); })[0];
      if (r[2] === 'recusar') {
        Object.assign(alvo, { pedido_status: 'RECUSADO', ativo: false, professor_id: null, professor_nome: null });
        return json(200, alvo);
      }
      if (corpo && corpo.uepIds) alvo.ueps = [{ id: 1, nome: 'Bovinocultura' }, { id: 2, nome: 'Cunicultura' }].filter(function (x) { return corpo.uepIds.indexOf(x.id) !== -1; });
      Object.assign(alvo, { ativo: true, pedido_status: null }, corpo && corpo.role ? { role: corpo.role } : {});
      return json(200, Object.assign({ conviteEnviado: true }, alvo));
    }
    if ((r = p.match(/^\/users\/(\d+)$/))) {
      const id = Number(r[1]);
      const conta = estado.equipe.concat(estado.professores).filter(function (c) { return c.id === id; })[0];
      if (m === 'PATCH') {
        ['nome', 'role', 'ativo'].forEach(function (k) { if (corpo[k] !== undefined) conta[k] = corpo[k]; });
        if (corpo.uepIds) conta.ueps = UEPS.filter(function (x) { return corpo.uepIds.indexOf(x.id) !== -1; });
        if (corpo.professorId !== undefined) {
          const prof = estado.professores.filter(function (x) { return x.id === corpo.professorId; })[0];
          const uep = (prof.ueps || []).filter(function (x) { return x.id === corpo.uepId; })[0];
          if (!uep) return json(400, { error: 'A UEP escolhida não é uma das UEPs desse Professor.' });
          Object.assign(conta, { professor_id: prof.id, professor_nome: prof.nome, uep_id: uep.id, uep_nome: uep.nome });
        }
        return json(200, conta);
      }
    }
    if (p === '/documentos' && m === 'POST') {
      const doc = { id: 500 + estado.documentos.length, tipo: 'NOTA_FISCAL', descricao: 'NF enviada', nome_original: 'nota.pdf', tamanho_bytes: 2048,
        enviado_por: usuario.id, enviado_por_nome: usuario.nome, uep_id: 1, uep_nome: 'Bovinocultura', created_at: '2026-12-01T12:00:00Z' };
      estado.documentos.push(doc);
      return json(201, doc);
    }
    if (p === '/documentos/unir' && m === 'POST') {
      if (estado.unirFalha) { const f = estado.unirFalha; estado.unirFalha = null; return json(f.status, { error: f.error }); }
      return rota.fulfill({
        status: 200, contentType: 'application/pdf', body: '%PDF-1.4 unido',
        headers: { 'Content-Disposition': 'attachment; filename="uniao.pdf"', 'Access-Control-Expose-Headers': 'Content-Disposition' }
      });
    }
    if (/^\/documentos\/\d+\/arquivo$/.test(p)) {
      if (estado.arquivoFalha) return json(404, { error: 'Documento não encontrado.' });
      return rota.fulfill({ status: 200, contentType: 'application/pdf', body: '%PDF-1.4 documento' });
    }
    if ((r = p.match(/^\/documentos\/(\d+)$/)) && m === 'DELETE') {
      estado.documentos = estado.documentos.filter(function (d) { return String(d.id) !== r[1]; });
      return json(204);
    }
    if (p === '/documentos') {
      if (estado.documentosFalha) { const f = estado.documentosFalha; estado.documentosFalha = null; return json(f.status, { error: f.error }); }
      return json(200, estado.documentos);
    }
    return json(404, { error: 'Rota não encontrada' });
  });
}

module.exports = { mockarApiCompleta, novoEstado, PROF, ALUNO, DIRETORIA, ADMIN_GERAL };
