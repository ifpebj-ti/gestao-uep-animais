// API falsa do backend para os testes: responde às rotas que o frontend chama,
// sem precisar de banco nem de servidor. Cada teste cria a sua (estado isolado).
const USUARIOS = {
  'prof@ifpe.test':  { id: 5, nome: 'Profa Ana',   email: 'prof@ifpe.test',  role: 'PROFESSOR' },
  'aluno@ifpe.test': { id: 7, nome: 'Aluno Caio',  email: 'aluno@ifpe.test', role: 'ALUNO' },
  'dir@ifpe.test':   { id: 9, nome: 'Diretor Geral', email: 'dir@ifpe.test', role: 'ADMIN' }
};
const UEPS = [{ id: 1, nome: 'Bovino', tipo: 'BOVINOCULTURA' }];
const ANIMAIS = [
  { id: 11, brinco: 'B-011', categoria: 'Vaca' },
  { id: 12, brinco: 'B-012', categoria: 'Novilha' }
];

function ano() { return new Date().getFullYear(); }

// opcoes.atividades: lista inicial; opcoes.falhar: status para forçar erro nas rotas de atividades
async function mockarApi(page, opcoes) {
  opcoes = opcoes || {};
  // logado: quem entrou, como se a API tivesse gravado o cookie de sessão
  const estado = { atividades: (opcoes.atividades || []).slice(), ultimoCorpo: null, seq: 100, falhar: opcoes.falhar || null, logado: null };

  // config.js é gerado no container; nos testes apontamos para a API falsa
  await page.route('**/js/config.js', function (rota) {
    rota.fulfill({ contentType: 'text/javascript', body: 'window.__APP_CONFIG__ = { API_BASE: "http://api.teste/api", GOOGLE_CLIENT_ID: "" };' });
  });

  await page.route('http://api.teste/api/**', async function (rota) {
    const req = rota.request();
    const url = new URL(req.url());
    const caminho = url.pathname.replace('/api', '');
    const metodo = req.method();
    const json = function (status, corpo) { return rota.fulfill({ status: status, contentType: 'application/json', body: JSON.stringify(corpo) }); };
    const eu = estado.logado;

    if (caminho === '/auth/login' && metodo === 'POST') {
      const email = JSON.parse(req.postData()).email;
      const u = USUARIOS[email];
      if (!u) return json(401, { error: 'E-mail ou senha inválidos' });
      estado.logado = u;
      return json(200, { user: Object.assign({ ueps: UEPS }, u) });
    }
    if (!eu) return json(401, { error: 'Token de acesso ausente' });
    if (caminho === '/auth/logout' && metodo === 'POST') { estado.logado = null; return rota.fulfill({ status: 204 }); }
    if (caminho === '/users/me') return json(200, Object.assign({ ueps: UEPS }, eu));
    if (caminho === '/ueps') return json(200, UEPS);
    if (caminho === '/ueps/1/animais') return json(200, ANIMAIS);

    const m = caminho.match(/^\/ueps\/1\/atividades(?:\/(\d+))?$/);
    if (m) {
      if (estado.falhar) return json(estado.falhar, { error: 'Falha no servidor' });
      if (metodo === 'GET') {
        const a = url.searchParams.get('ano');
        return json(200, estado.atividades.filter(function (x) { return x.data.indexOf(a) === 0; }));
      }
      const corpo = req.postData() ? JSON.parse(req.postData()) : null;
      estado.ultimoCorpo = corpo;
      if (metodo === 'POST') {
        const nova = {
          id: ++estado.seq, tipo: corpo.tipo, data: corpo.data, hora: corpo.hora,
          animal_id: corpo.animalId, animal_brinco: (ANIMAIS.filter(function (x) { return x.id === corpo.animalId; })[0] || {}).brinco || null,
          observacao: corpo.observacao, criado_por: eu.id, criado_por_nome: eu.nome
        };
        estado.atividades.push(nova);
        return json(201, nova);
      }
      const atual = estado.atividades.filter(function (x) { return x.id === Number(m[1]); })[0];
      if (!atual) return json(404, { error: 'Atividade não encontrada' });
      if (eu.role !== 'PROFESSOR' && atual.criado_por !== eu.id) return json(403, { error: 'Sem permissão' });
      if (metodo === 'PATCH') {
        Object.assign(atual, { tipo: corpo.tipo, data: corpo.data, hora: corpo.hora, animal_id: corpo.animalId, observacao: corpo.observacao });
        return json(200, atual);
      }
      if (metodo === 'DELETE') {
        estado.atividades = estado.atividades.filter(function (x) { return x !== atual; });
        return rota.fulfill({ status: 204 });
      }
    }
    return json(200, []); // qualquer outra rota: lista vazia
  });
  return estado;
}

// Faz login pela tela, como o usuário. Diretoria cai na grade de setores.
async function entrar(page, email) {
  await page.goto('/');
  await page.fill('#loginEmail', email);
  await page.fill('#loginSenha', 'qualquer');
  await page.click('#loginForm button[type=submit]');
}

module.exports = { mockarApi, entrar, USUARIOS, ano };
