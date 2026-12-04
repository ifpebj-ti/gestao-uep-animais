// API falsa mais completa (animais, insumos, equipe, recuperação de senha) para os testes de fluxo.
// Cada teste cria a sua (estado isolado). Rotas que o servidor real ainda não tem respondem 404
// "Rota não encontrada", igual ao backend de verdade.
const UEPS = [{ id: 1, nome: 'Bovinocultura', tipo: 'BOVINOCULTURA' }, { id: 2, nome: 'Cunicultura', tipo: 'CUNICULTURA' }];
const PROF = { id: 7, nome: 'Profa Ana', email: 'prof@ifpe.test', role: 'PROFESSOR' };
const ALUNO = { id: 9, nome: 'Aluno Teste', email: 'aluno@ifpe.test', role: 'ALUNO' };

function novoEstado() {
  return {
    chamadas: [],
    animais: [
      { id: 101, brinco: 'B-101', raca: 'Nelore', categoria: 'VACA', sexo: 'FEMEA', status_reprodutivo: 'NAO_APLICAVEL' },
      { id: 102, brinco: 'B-102', raca: 'Gir', categoria: 'TOURO', sexo: 'MACHO', status_reprodutivo: 'NAO_APLICAVEL' }
    ],
    insumos: [{ id: 1, uep_id: 1, nome: 'Ração bovina', unidade: 'kg', saldo_atual: 500, estoque_minimo: 100, consumo_medio_diario: 20 }],
    equipe: [{ id: 21, nome: 'Aluno Um', email: 'aluno1@ifpe.test', role: 'ALUNO', ativo: true }],
    deleteInsumoExiste: false, // o backend ainda não tem DELETE de insumo
    recuperacao: false,        // nem as rotas de recuperação de senha
    tokenVencido: false,       // simula sessão vencida em /users/me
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
    const corpo = req.postData() ? JSON.parse(req.postData()) : null;
    estado.chamadas.push({ m: m, p: p, corpo: corpo });

    if (p === '/auth/esqueci-senha') return estado.recuperacao ? json(200, { ok: true }) : json(404, { error: 'Rota não encontrada' });
    if (p === '/auth/redefinir-senha') return corpo.token === 'tok123' ? json(204) : json(400, { error: 'Link expirado ou inválido.' });
    if (p === '/auth/login') {
      if (corpo.email !== usuario.email) return json(401, { error: 'E-mail ou senha incorretos.' });
      estado.logado = true;
      return json(200, { user: usuario });
    }
    if (!estado.logado) return json(401, { error: 'Token de acesso ausente' });
    if (p === '/auth/logout' && m === 'POST') { estado.logado = false; return json(204); }
    if (p === '/users/me') return estado.tokenVencido ? json(401, { error: 'Token expirado' }) : json(200, Object.assign({}, usuario, { ueps: UEPS }));
    if (p === '/ueps') return json(200, UEPS);

    let r;
    if (/^\/ueps\/\d+\/animais\/censo$/.test(p)) return json(200, { total: estado.animais.length, porCategoria: [{ categoria: 'VACA', total: 1 }], porRaca: [{ raca: 'Nelore', total: 1 }] });
    if ((r = p.match(/^\/ueps\/\d+\/animais\/(\d+)$/))) {
      if (m === 'DELETE') { estado.animais = estado.animais.filter(function (a) { return String(a.id) !== r[1]; }); return json(204); }
      return json(200, estado.animais.filter(function (a) { return String(a.id) === r[1]; })[0]);
    }
    if (/^\/ueps\/\d+\/animais$/.test(p)) return json(200, { data: estado.animais, page: 1, totalPages: 1, total: estado.animais.length, offset: 0 });
    if (/^\/ueps\/\d+\/insumos\/\d+$/.test(p)) {
      if (m === 'PATCH') {
        Object.assign(estado.insumos[0], { nome: corpo.nome, unidade: corpo.unidade, estoque_minimo: corpo.estoqueMinimo, consumo_medio_diario: corpo.consumoMedioDiario });
        return json(200, estado.insumos[0]);
      }
      if (m === 'DELETE') { if (!estado.deleteInsumoExiste) return json(404, { error: 'Rota não encontrada' }); estado.insumos = []; return json(204); }
    }
    if (/^\/ueps\/\d+\/insumos$/.test(p)) return json(200, estado.insumos);
    if (/estoque\/(movimentacoes|alertas)$/.test(p)) return json(200, []);
    if (/^\/ueps\/\d+\/atividades$/.test(p)) return json(200, []);
    if (p === '/users' && m === 'GET') return json(200, estado.equipe);
    if (/^\/users\/\d+\/senha$/.test(p)) return json(204);
    if (/^\/users\/\d+$/.test(p)) {
      if (m === 'PATCH') { Object.assign(estado.equipe[0], { nome: corpo.nome, role: corpo.role, ativo: corpo.ativo }); return json(200, estado.equipe[0]); }
      if (m === 'DELETE') { estado.equipe = []; return json(204); }
    }
    if (p === '/documentos') return json(200, []);
    return json(404, { error: 'Rota não encontrada' });
  });
}

module.exports = { mockarApiCompleta, novoEstado, PROF, ALUNO };
