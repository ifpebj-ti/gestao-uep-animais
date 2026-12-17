/* =====================================================================
   0. API — configuração e helpers de comunicação com o backend
   ===================================================================== */
// API_BASE vem de js/config.js (gerado no container a partir de API_URL,
// ver frontend/.env.example). Sem config.js, cai no /api do próprio site:
// um endereço fixo aqui iria para o navegador de todo mundo (CONS-25).
var API_BASE = (window.__APP_CONFIG__ && window.__APP_CONFIG__.API_BASE) || '/api';

/* Mapa frontend-role → backend-role e vice-versa */
var ROLE_MAP = {
  aluno:      'ALUNO',
  tecnico:    'TECNICO',
  estagiario: 'ESTAGIARIO',
  professor:  'PROFESSOR',
  diretoria:  'ADMIN',
  admingeral: 'SUPERADMIN'
};
var ROLE_MAP_REVERSE = {
  ALUNO:      'aluno',
  TECNICO:    'tecnico',
  ESTAGIARIO: 'estagiario',
  PROFESSOR:  'professor',
  ADMIN:      'diretoria',
  SUPERADMIN: 'admingeral'
};

/* Cores por tipo de UEP (fallback para UEPs sem cor cadastrada) */
var TIPO_CORES = {
  BOVINOCULTURA: '#2f9e41',
  SUINOCULTURA:  '#1f7a6c',
  AVICULTURA:    '#6b8f2f',
  CUNICULTURA:   '#2f7a9e',
  CAPRINOCULTURA:'#7a5c2f',
  OVINOCULTURA:  '#5c2f7a',
  LATICINIOS:    '#9e5c2f',
  OUTRO:         '#555'
};

/* Sigla (2 letras) do selo de cada UEP na tela de seleção de setor.
   Cunicultura usa "CN" (as duas primeiras letras do nome não servem). */
var SIGLAS_POR_TIPO = {
  BOVINOCULTURA: 'BO', SUINOCULTURA: 'SU', AVICULTURA: 'AV', CUNICULTURA: 'CN',
  CAPRINOCULTURA: 'CA', OVINOCULTURA: 'OV', LATICINIOS: 'LA'
};
function siglaDaUep(u) {
  var sigla = SIGLAS_POR_TIPO[u.tipo] || (u.nome ? u.nome.slice(0, 2).toUpperCase() : '??');
  return sigla === 'CU' ? 'CN' : sigla;
}

/* LocalStorage helpers. O token de sessão NÃO fica aqui: a API o grava num
   cookie HttpOnly, que o JavaScript da página não lê (um script injetado não
   consegue roubar a sessão). Aqui fica só o usuário, para redesenhar a tela no F5. */
function getUser()   { try { return JSON.parse(localStorage.getItem('sisgep_user')); } catch(e) { return null; } }
function setUser(u)  { localStorage.setItem('sisgep_user', JSON.stringify(u)); }
function clearUser() { localStorage.removeItem('sisgep_user'); }

/* A CSP não aceita style="..." no HTML montado aqui. Cor que vem de tabela
   do código (tipo de UEP, tipo de atividade) vai em data-cor e é aplicada pelo
   DOM, que a CSP permite. */
function pintarPorDataCor(raiz) {
  var els = raiz.querySelectorAll('[data-cor]');
  for (var i = 0; i < els.length; i++) els[i].style.background = els[i].getAttribute('data-cor');
}

/* Wrapper fetch com o cookie de sessão e tratamento de erros */
function apiFetch(endpoint, options) {
  options = options || {};
  options.headers = options.headers || {};
  options.credentials = 'include'; // a API está em outro host (api.): sem isso o cookie não vai
  options.headers['Content-Type'] = options.headers['Content-Type'] || 'application/json';
  return fetch(API_BASE + endpoint, options).then(function(res) {
    if (!res.ok) {
      // res.json() só pode falhar quando o corpo não é um JSON válido (timeout,
      // proxy no meio do caminho, etc.) — esse .catch() cobre só esse caso,
      // devolvendo null. Antes ele vinha encadeado DEPOIS do .then() de baixo,
      // então também capturava o "throw new Error(msg)" do caminho normal (com
      // a mensagem de verdade do backend) e substituía tudo pela genérica —
      // por isso toda mensagem de erro específica (ex.: "Quantidade maior que
      // o saldo disponível") nunca chegava a aparecer pro usuário.
      return res.json().catch(function() { return null; }).then(function(body) {
        // o backend manda o erro em { error: "..." } (ver errorHandler.js) —
        // "message" nunca existiu nessa resposta, por isso caía sempre no
        // fallback genérico "Erro 401" em vez de mostrar o motivo de verdade
        var msg = (body && body.error) ? body.error : mensagemGenericaPorStatus(res.status);
        // 401 fora do login com alguém logado = sessão vencida ou encerrada: volta para o login
        if (res.status === 401 && currentUser && endpoint.indexOf('/auth/') !== 0) sessaoExpirada();
        var erro = new Error(msg);
        erro.status = res.status;
        throw erro;
      });
    }
    if (res.status === 204) return null;
    return res.json();
  });
}

// usado só quando a resposta de erro não veio com corpo JSON (raro — timeout,
// proxy no meio do caminho, etc). Pros erros normais da API, a mensagem real
// do backend (body.error) sempre tem prioridade sobre isso.
function mensagemGenericaPorStatus(status) {
  if (status === 401) return 'E-mail ou senha incorretos.';
  if (status === 403) return 'Você não tem permissão para fazer isso.';
  if (status === 404) return 'Não encontrado.';
  if (status >= 500) return 'Erro no servidor. Tenta de novo em instantes.';
  return 'Não foi possível completar a solicitação.';
}

/* =====================================================================
   SISGEP — script.js
   Frontend estático (protótipo). Sem chamadas reais de API ainda —
   os pontos onde o backend deve entrar estão marcados com "BACKEND:".
   ===================================================================== */


/* =====================================================================
   1. CONFIGURAÇÃO — PERFIS DE USUÁRIO (ROLES)
   Cada perfil define o rótulo exibido e uma descrição curta. Não há
   cadastro público: as contas são criadas por quem gere cada perfil
   (ADR 0009). O perfil NÃO é mais escolhido na
   tela de login — a tela de login é única, e o perfil vem da conta
   correspondente ao e-mail digitado (ver USERS, mais abaixo).
   ===================================================================== */
var ROLES = {
  aluno: {
    label: 'Aluno',
    desc: 'Consulta de dados e atividades do setor'
  },
  tecnico: {
    label: 'Técnico',
    desc: 'Apoio técnico e operacional ao rebanho'
  },
  estagiario: {
    label: 'Estagiário',
    desc: 'Atividades de campo e apoio ao setor'
  },
  professor: {
    label: 'Professor',
    desc: 'Orientação acadêmica e acompanhamento de projetos'
  },
  diretoria: {
    label: 'Diretoria',
    desc: 'Gestão de notas fiscais, relatórios e controle de acesso'
  },
  admingeral: {
    label: 'Administrador geral',
    desc: 'Tudo da Diretoria e as equipes de todos os Professores'
  }
};

/* Diretoria e administrador geral veem as mesmas telas da Diretoria; o
   administrador geral tem, além delas, a aba Todas as Contas (.geral-only). */
function ehPerfilDiretoria() {
  return currentRole === 'diretoria' || currentRole === 'admingeral';
}

/* Regras de visibilidade das abas por perfil (ver SEÇÃO 10 — toggleTabsByRole):
   - .op-only         → abas "operacionais" (Painel, Gestão do Rebanho, Estoque de Ração).
                        Visíveis para todos os perfis, EXCETO Diretoria.
   - .admin-only      → abas "Relatórios" e "Controle de Acesso". Visíveis SOMENTE para Diretoria.
   - .professor-only  → aba "Minha Equipe". Visível SOMENTE para Professor.
   - Notas Fiscais não tem classe: fica visível para todo mundo, sempre.
   Resultado prático: a Diretoria só enxerga Notas Fiscais + Relatórios + Controle de Acesso
   (e lá só mexe em contas de Professor); o Professor ganha a aba extra "Minha Equipe",
   de onde ele cadastra e gerencia os próprios Alunos/Técnicos/Estagiários. */


/* =====================================================================
   2. CACHE LOCAL DE USUÁRIOS
   USERS guarda a última listagem de GET /users?role=PROFESSOR (tela
   Controle de Acesso, só Diretoria). EQUIPE guarda a última listagem de
   GET /users?professorId=... (tela Minha Equipe, só Professor). Os dois
   servem só pra achar o nome/e-mail de alguém na hora de montar a
   confirmação de "remover" — não são fonte de verdade de nada.
   ===================================================================== */
var USERS = [];
var EQUIPE = [];
var MINHA_UEPS = []; // UEPs que o Professor logado tem acesso (Minha Equipe)


/* =====================================================================
   3. CONFIGURAÇÃO — SETORES / UEPs
   Cada setor tem: rótulo, sigla (2 letras, vira o "monograma" colorido
   na tela de seleção), cor do monograma, descrição curta, dados de
   censo (categorias e raças), insumo de ração e uma lista de animais
   de exemplo. Trocar de setor não recarrega a página: renderSetor()
   repinta a tela com os dados do setor escolhido.
   ===================================================================== */
// SETORES agora vem da API (GET /ueps) — ver buildSetorGrid()

/* Mapa de status reprodutivo (enum do backend) → [classe css, texto exibido] */
var STATUS_TAGS = {
  NAO_APLICAVEL:  ['status-nao-aplicavel', 'Disponível'],
  PRENHE:         ['status-prenhe',        'Prenhe'],
  VAZIA:          ['status-vazia',         'Vazia'],
  LACTANTE:       ['status-lactante',      'Lactante'],
  EM_CRESCIMENTO: ['status-crescimento',   'Em crescimento'],
  DESCARTE:       ['status-descarte',      'Descarte']
};

/* Estado da sessão atual */
var currentUser = null;      // objeto { id, nome, email, role } retornado pela API
var currentRole = '';        // role em minusculo (chave de ROLES), traduzida via ROLE_MAP_REVERSE
var currentSetor = '';       // id numerico da UEP selecionada
var currentSetorNome = '';
var currentPage = 1;
var PAGE_SIZE = 20;
// Guarda o id do animal em edição quando o modal é aberto via "ver" (clique
// na tabela). null = modal está no modo "Novo Animal" (cadastro).
var animalEditandoId = null;


/* =====================================================================
   4. HELPERS DE INTERFACE
   ===================================================================== */

/* Troca qual .auth-screen está visível (login / recuperação de senha / seleção de setor) */
function showAuth(id) {
  document.querySelectorAll('.auth-screen').forEach(function (s) { s.classList.remove('active'); });
  document.getElementById(id).classList.add('active');
  registrarRota(AUTH_ROTAS[id]);
}

/* Troca qual .screen (aba do app) está visível, e marca a aba clicada como ativa */
function go(id, e) {
  document.querySelectorAll('.screen').forEach(function (s) { s.classList.remove('active'); });
  document.querySelectorAll('.tab').forEach(function (t) { t.classList.remove('active'); t.removeAttribute('aria-current'); });
  document.getElementById(id).classList.add('active');
  registrarRota(id);
  if (e && e.currentTarget) {
    e.currentTarget.classList.add('active'); e.currentTarget.setAttribute('aria-current', 'page');
    centralizarAbaAtiva(e.currentTarget);
  }
}

/* No celular as abas rolam na horizontal: mantém a aba ativa à vista */
function centralizarAbaAtiva(aba) {
  var faixa = aba.parentNode;
  if (!faixa || faixa.scrollWidth <= faixa.clientWidth) return;
  var alvo = aba.offsetLeft - (faixa.clientWidth - aba.offsetWidth) / 2;
  try { faixa.scrollTo({ left: alvo, behavior: 'smooth' }); } catch (e) { faixa.scrollLeft = alvo; }
}

/* Mostra um elemento (removendo .hidden) reiniciando a animação de entrada (.fade-in)
   mesmo que ele já tenha sido exibido antes na mesma sessão — usado ao alternar
   entre a tela de autenticação e o app (login, logout, trocar de setor). */
function reveal(el) {
  el.classList.remove('hidden');
  el.classList.remove('fade-in');
  void el.offsetWidth; // força o navegador a "esquecer" o estado anterior antes de reanimar
  el.classList.add('fade-in');
}

/* Mostra/esconde a caixinha de erro de um formulário (login, senha, controle de acesso) */
function showFormError(id, mensagem) {
  var el = document.getElementById(id);
  if (mensagem) el.textContent = mensagem;
  el.classList.remove('hidden');
}
function hideFormError(id) {
  document.getElementById(id).classList.add('hidden');
}

// pra erro a gente já usa alert() mesmo; isso aqui é só pra confirmar que
// uma ação deu certo (salvar, conceder acesso...), sem travar a tela com alert
function mostrarToast(mensagem) {
  // um aviso por vez: o novo substitui o anterior, em vez de os dois se sobreporem
  document.querySelectorAll('.toast-sucesso').forEach(function(t) { t.remove(); });
  var toast = document.createElement('div');
  toast.className = 'toast-sucesso';
  toast.textContent = mensagem;
  document.body.appendChild(toast);

  setTimeout(function() {
    toast.classList.add('toast-saindo');
    setTimeout(function() { toast.remove(); }, 300);
  }, Math.max(2500, mensagem.length * 55)); // mensagens longas ficam o tempo de serem lidas
}


/* =====================================================================
   5. TELA DE SELEÇÃO DE SETOR
   Os tiles são gerados a partir das UEPs retornadas por GET /ueps.
   ===================================================================== */
/* uepsPreCarregadas (opcional): quando quem chamou já sabe quais UEPs
   mostrar (ver entrarNaSelecaoDeSetor), a grade é pintada direto com essa
   lista, sem bater em GET /ueps de novo — é assim que a tela só mostra as
   UEPs que o usuário logado (Professor) realmente tem acesso, em vez de
   todas as UEPs do sistema. Sem esse argumento, busca todas (uso da
   Diretoria, que enxerga tudo mesmo). */
function buildSetorGrid(uepsPreCarregadas) {
  var grid = document.getElementById('setorGrid');

  if (uepsPreCarregadas) {
    pintarGradeDeSetores(uepsPreCarregadas);
    return;
  }

  grid.innerHTML = '<p class="setor-aviso">Carregando UEPs…</p>';
  apiFetch('/ueps').then(function(ueps) {
    pintarGradeDeSetores(ueps);
  }).catch(function(err) {
    grid.innerHTML = '<p class="setor-aviso u-texto-erro">Erro ao carregar UEPs: ' + escaparHtml(err.message) + '</p>';
  });
}

function pintarGradeDeSetores(ueps) {
  var grid = document.getElementById('setorGrid');
  if (!ueps || ueps.length === 0) {
    grid.innerHTML = '<p class="setor-aviso">Nenhuma UEP disponível pra você ainda. Fale com seu professor ou com a Diretoria.</p>';
    return;
  }
  var html = '';
  ueps.forEach(function(u) {
    var sigla = siglaDaUep(u);
    var cor   = TIPO_CORES[u.tipo] || '#555';
    var desc  = u.descricao || u.tipo || '';
    html += '<div class="setor-tile"' + acaoAttr('click', 'selectSetor', [u.id, u.nome]) + '>' +
              '<div class="setor-badge" data-cor="' + cor + '">' + escaparHtml(sigla) + '</div>' +
              '<h3>' + escaparHtml(u.nome) + '</h3><p>' + escaparHtml(desc) + '</p>' +
              '<svg class="icon s-arrow" viewBox="0 0 24 24"><path d="M9 18l6-6-6-6"/></svg>' +
            '</div>';
  });
  grid.innerHTML = html;
  pintarPorDataCor(grid);
}

/* Chamada logo depois de autenticar (login por senha, Google ou cadastro),
   em vez de "showAuth('auth-setor'); buildSetorGrid();" direto. Decide se
   pula a tela de seleção de setor:
   - Diretoria (ADMIN) sempre vê a tela cheia, com todas as UEPs — ela
     supervisiona tudo, então não faz sentido restringir.
   - Professor/equipe: busca em GET /users/me só as UEPs que essa pessoa
     tem acesso. Se for exatamente uma, entra direto nela sem mostrar
     seleção nenhuma. Se for mais de uma, mostra a tela só com essas.
     Se for zero, mostra a tela vazia (com aviso) — ainda não tem UEP. */
function entrarNaSelecaoDeSetor() {
  if (ehPerfilDiretoria()) {
    showAuth('auth-setor');
    buildSetorGrid();
    return;
  }

  apiFetch('/users/me').then(function(me) {
    var ueps = me.ueps || [];
    if (ueps.length === 1) {
      selectSetor(ueps[0].id, ueps[0].nome);
      return;
    }
    showAuth('auth-setor');
    buildSetorGrid(ueps);
  }).catch(function() {
    // se /users/me falhar por algum motivo, cai no comportamento antigo
    // (mostra a tela de seleção com todas as UEPs) em vez de travar o login
    showAuth('auth-setor');
    buildSetorGrid();
  });
}


/* =====================================================================
   6. FLUXO DE AUTENTICAÇÃO (login único, sem cadastro público)
   handleLogin chama POST /api/auth/login; a API grava o cookie de sessão e
   devolve o usuário. Não há autocadastro (ADR 0009): quem gere cada perfil
   cria as contas.
   ===================================================================== */

/* Procura em USERS uma conta cujo e-mail e senha batam com o informado.
   Retorna o objeto do usuário, ou undefined se não achar. */
/* onsubmit do #loginForm — POST /api/auth/login */
function handleLogin(e) {
  e.preventDefault();
  hideFormError('loginError');

  var email = document.getElementById('loginEmail').value.trim();
  var senha = document.getElementById('loginSenha').value;

  apiFetch('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: email, senha: senha })
  }).then(function(data) {
    lembrarFormaDeEntrar(true);
    setUser(data.user);
    currentUser = data.user;
    currentRole = ROLE_MAP_REVERSE[data.user.role] || 'aluno';
    entrarNaSelecaoDeSetor();
  }).catch(function(err) {
    showFormError('loginError', err.message);
  });
}

/* =====================================================================
   6.1 LOGIN COM GOOGLE (Google Identity Services)
   O botão nativo do Google roda isolado em google-login.html, num iframe
   dentro de #googleButtonContainer. O SDK do Google injeta <style> e
   atributos style próprios, e a CSP desta página não aceita estilo inline;
   o iframe tem uma CSP só dele (Caddyfile).

   O iframe manda por postMessage:
   - { tipo: 'credencial', credential } quando a pessoa escolhe a conta;
   - { tipo: 'indisponivel' } sem GOOGLE_CLIENT_ID ou com o SDK bloqueado.
   Só valem mensagens da mesma origem e vindas do próprio iframe.
   ===================================================================== */
function carregarBotaoGoogle() {
  var container = document.getElementById('googleButtonContainer');
  if (!container) return;
  var quadro = document.createElement('iframe');
  quadro.id = 'googleLoginFrame';
  quadro.className = 'google-btn-frame';
  quadro.title = 'Entrar com o Google';
  quadro.src = 'google-login.html';
  quadro.setAttribute('allow', 'identity-credentials-get');
  container.appendChild(quadro);
}

function mostrarGoogleIndisponivel() {
  var container = document.getElementById('googleButtonContainer');
  if (container) container.innerHTML = '<p class="google-btn-indisponivel">Login com Google indisponível no momento. Use e-mail e senha.</p>';
  var dica = document.getElementById('googleDica');
  if (dica) dica.classList.add('hidden');
  abrirLoginPorEmail();
}

/* E-mail e senha ficam num <details> recolhido abaixo do botão do Google.
   Abre sozinho quando o Google está indisponível e quando a pessoa entrou
   por e-mail da última vez neste navegador (a Diretoria, por exemplo, só
   tem e-mail e senha). Guarda só uma marca, nunca o e-mail. */
var LOGIN_POR_EMAIL = 'sisgep_login_email';
function abrirLoginPorEmail() {
  var bloco = document.getElementById('loginPorEmail');
  if (bloco) bloco.open = true;
}
function ajustarLoginPorEmail() {
  var bloco = document.getElementById('loginPorEmail');
  if (!bloco) return;
  var preferido = false;
  try { preferido = localStorage.getItem(LOGIN_POR_EMAIL) === '1'; } catch (e) {}
  var googleIndisponivel = !!document.querySelector('#googleButtonContainer .google-btn-indisponivel');
  bloco.open = preferido || googleIndisponivel;
}
function lembrarFormaDeEntrar(porEmail) {
  try {
    if (porEmail) localStorage.setItem(LOGIN_POR_EMAIL, '1');
    else localStorage.removeItem(LOGIN_POR_EMAIL);
  } catch (e) {}
}

window.addEventListener('message', function(e) {
  var quadro = document.getElementById('googleLoginFrame');
  if (e.origin !== window.location.origin || !quadro || e.source !== quadro.contentWindow) return;
  var m = e.data;
  if (!m || m.origem !== 'sisgep-google') return;
  if (m.tipo === 'credencial' && typeof m.credential === 'string') handleGoogleCredentialResponse({ credential: m.credential });
  else if (m.tipo === 'indisponivel') mostrarGoogleIndisponivel();
});

/* Recebe o ID token do Google (vindo do iframe) e troca por um token da
   nossa API (POST /auth/google). Só e-mails do IFPE (@ifpe.edu.br e
   subdomínios) são aceitos; outro domínio recebe 403. Conta nova criada
   pelo Google fica pendente até a Diretoria liberar — daí o "pendente". */
function handleGoogleCredentialResponse(response) {
  apiFetch('/auth/google', {
    method: 'POST',
    body: JSON.stringify({ credential: response.credential })
  }).then(function(data) {
    if (data && data.pedido) { abrirPedidoAcesso(data); return; }
    if (data && data.pendente) {
      showFormError('loginError', data.message || 'Conta criada, aguardando aprovação da Diretoria.');
      return;
    }
    lembrarFormaDeEntrar(false);
    setUser(data.user);
    currentUser = data.user;
    currentRole = ROLE_MAP_REVERSE[data.user.role] || 'aluno';
    // aprovado e ainda sem senha própria: cria a senha antes de entrar
    if (data.criarSenha) { abrirCriarSenha(); return; }
    entrarNaSelecaoDeSetor();
  }).catch(function(err) {
    showFormError('loginError', err.message);
  });
}

/* ---------- 6.2 Primeiro acesso de estudante: pedido de acesso ----------
   O login com Google de um @discente sem conta devolve { pedido, desafio }.
   A pessoa escolhe a UEP e o Professor (POST /auth/pedido/opcoes) e pede
   acesso (POST /auth/pedido); a conta fica pendente até o Professor (ou o
   administrador geral) aprovar. */
var pedidoEstado = null;

function abrirPedidoAcesso(data) {
  pedidoEstado = { desafio: data.desafio, ueps: [] };
  hideFormError('pedidoError');
  document.getElementById('pedidoOk').classList.add('hidden');
  document.getElementById('pedidoForm').classList.remove('hidden');
  document.getElementById('pedidoSub').textContent = data.message || 'Primeiro acesso: escolha a sua UEP e quem vai aprovar a sua entrada.';
  document.getElementById('pedidoUep').innerHTML = '<option value="">Carregando…</option>';
  document.getElementById('pedidoProfessor').innerHTML = '';
  showAuth('auth-pedido');
  apiFetch('/auth/pedido/opcoes', { method: 'POST', body: JSON.stringify({ desafio: data.desafio }) }).then(function(r) {
    pedidoEstado.ueps = (r && r.ueps) || [];
    document.getElementById('pedidoUep').innerHTML = pedidoEstado.ueps.length
      ? '<option value="">Escolha a UEP</option>' + pedidoEstado.ueps.map(function(u) {
          return '<option value="' + u.id + '">' + escaparHtml(u.nome) + '</option>';
        }).join('')
      : '<option value="">Nenhuma UEP com Professor ainda</option>';
    atualizarProfessoresPedido();
  }).catch(function(err) {
    showFormError('pedidoError', err.message);
  });
}

function atualizarProfessoresPedido() {
  var uepId = document.getElementById('pedidoUep').value;
  var uep = (pedidoEstado ? pedidoEstado.ueps : []).filter(function(u) { return String(u.id) === uepId; })[0];
  document.getElementById('pedidoProfessor').innerHTML = uep
    ? uep.professores.map(function(p) { return '<option value="' + p.id + '">' + escaparHtml(p.nome) + '</option>'; }).join('')
    : '<option value="">Escolha a UEP primeiro</option>';
}

function enviarPedidoAcesso() {
  hideFormError('pedidoError');
  var uepId = document.getElementById('pedidoUep').value;
  var professorId = document.getElementById('pedidoProfessor').value;
  if (!pedidoEstado || !uepId || !professorId) {
    showFormError('pedidoError', 'Escolha a UEP e o Professor.');
    return;
  }
  var botao = document.getElementById('btnPedido');
  botao.disabled = true;
  apiFetch('/auth/pedido', {
    method: 'POST',
    body: JSON.stringify({ desafio: pedidoEstado.desafio, uepId: Number(uepId), professorId: Number(professorId) })
  }).then(function(r) {
    pedidoEstado = null;
    document.getElementById('pedidoForm').classList.add('hidden');
    var ok = document.getElementById('pedidoOk');
    ok.textContent = (r && r.message) || 'Pedido enviado. Você recebe um e-mail quando ele for aprovado.';
    ok.classList.remove('hidden');
  }).catch(function(err) {
    showFormError('pedidoError', err.message);
  }).finally(function() {
    botao.disabled = false;
  });
}

/* Aprovado e ainda sem senha própria (login com Google devolveu criarSenha):
   cria a senha (POST /users/me/senha-inicial) e então entra. */
function abrirCriarSenha() {
  hideFormError('criarSenhaError');
  document.getElementById('criarSenhaForm').reset();
  showAuth('auth-criar-senha');
}

function salvarSenhaInicial() {
  hideFormError('criarSenhaError');
  var senha = document.getElementById('csSenha').value;
  if (senha !== document.getElementById('csSenha2').value) {
    showFormError('criarSenhaError', 'As senhas digitadas não conferem.');
    return;
  }
  var botao = document.getElementById('btnCriarSenha');
  botao.disabled = true;
  apiFetch('/users/me/senha-inicial', { method: 'POST', body: JSON.stringify({ novaSenha: senha }) }).then(function() {
    mostrarToast('Senha criada. Da próxima vez, dá para entrar com o Google ou com e-mail e senha.');
    entrarNaSelecaoDeSetor();
  }).catch(function(err) {
    showFormError('criarSenhaError', err.message);
  }).finally(function() {
    botao.disabled = false;
  });
}

/* Chamada pelos onchange/Enter da barra de filtros — volta pra página 1
   e busca de novo com os filtros atuais. */
function aplicarFiltros() {
  currentPage = 1;
  renderSetor();
}

/* Botão "Limpar" da barra de filtros */
function limparFiltros() {
  document.getElementById('filtroBusca').value = '';
  document.getElementById('filtroCategoria').value = '';
  document.getElementById('filtroRaca').value = '';
  document.getElementById('filtroFase').value = '';
  document.getElementById('filtroDisponivel').value = '';
  aplicarFiltros();
}

/* Chamado ao clicar num tile de setor/UEP — encerra o fluxo de autenticação e entra no app */
function selectSetor(setorId, setorNome) {
  currentSetor = setorId;
  currentSetorNome = setorNome;
  currentPage = 1;
  guardarSetorEscolhido(); // para o F5 não tirar a pessoa do setor
  enterApp();
}

/* Botão "trocar" no cabeçalho do app — volta pra tela de seleção de setor
   sem deslogar. Diferente do login, aqui é uma ação explícita da pessoa
   ("quero ver outra UEP"), então sempre mostra a tela — só restringe a
   lista às UEPs que ela realmente tem acesso (Diretoria continua vendo
   todas). */
function trocarSetor() {
  document.getElementById('userMenu').classList.remove('show');
  document.getElementById('app').classList.add('hidden');
  reveal(document.getElementById('authFlow'));
  showAuth('auth-setor');
  if (ehPerfilDiretoria()) {
    buildSetorGrid();
  } else {
    apiFetch('/users/me').then(function(me) {
      buildSetorGrid(me.ueps || []);
    }).catch(function() {
      buildSetorGrid();
    });
  }
}


/* =====================================================================
   7. MENU DO USUÁRIO (cabeçalho do app)
   ===================================================================== */

function toggleUserMenu() {
  document.getElementById('userMenu').classList.toggle('show');
}

// Fecha o menu do usuário ao clicar em qualquer outro lugar da página
// (o clique no próprio botão é ignorado aqui, senão ele fecharia o menu que
// acabou de abrir: as ações por data-click também escutam no documento)
document.addEventListener('click', function (e) {
  if (e.target.closest && e.target.closest('[data-click="toggleUserMenu"]')) return;
  document.getElementById('userMenu').classList.remove('show');
});


/* =====================================================================
   8. RENDERIZAÇÃO DOS DADOS DO SETOR ATUAL
   Preenche Painel e Gestão do Rebanho com dados vindos da API
   (GET /ueps/:id/animais e /ueps/:id/animais/censo). Chamada sempre
   que o setor muda ou a página da tabela é trocada.
   A aba Estoque de Insumos tem sua própria função (renderEstoque, seção
   8B) porque ela não depende de paginação/filtro de animal — repintá-la
   a cada mudança de página da tabela de animais seria refetch à toa.
   ===================================================================== */
function renderSetor() {
  var uepId = currentSetor;
  var uepNome = currentSetorNome || 'UEP';

  document.getElementById('setorAtual').textContent = uepNome;
  document.getElementById('heroSetor').textContent = uepNome;
  document.getElementById('rebanhoTitulo').textContent = 'Gestão do Rebanho — ' + uepNome;

  // Filtros: a maioria vai direto pra query string da API. RAÇA é a
  // exceção — o backend (animais.repository.js -> buildFilters) ainda não
  // aceita filtro por raça, então aplicamos esse filtro aqui no cliente,
  // em cima da página já recebida. BACKEND: adicionar `raca` em buildFilters
  // pra isso funcionar de verdade em todas as páginas, não só na atual.
  var fBusca      = (document.getElementById('filtroBusca').value || '').trim();
  var fCategoria  = document.getElementById('filtroCategoria').value;
  var fRaca       = document.getElementById('filtroRaca').value;
  var fFase       = document.getElementById('filtroFase').value;
  var fDisponivel = document.getElementById('filtroDisponivel').value;

  var qs = '?page=' + currentPage + '&limit=' + PAGE_SIZE;
  if (fBusca)      qs += '&busca=' + encodeURIComponent(fBusca);
  if (fCategoria)  qs += '&categoria=' + encodeURIComponent(fCategoria);
  if (fFase)       qs += '&statusReprodutivo=' + encodeURIComponent(fFase);
  if (fDisponivel) qs += '&disponivel=' + fDisponivel;

  document.getElementById('tabelaAnimais').innerHTML = '<tr><td colspan="6">Carregando…</td></tr>';

  Promise.all([
    apiFetch('/ueps/' + uepId + '/animais' + qs),
    apiFetch('/ueps/' + uepId + '/animais/censo')
  ]).then(function(results) {
    var resp    = results[0] || {};
    var animais = Array.isArray(resp) ? resp : (resp.data || []);
    var pagina  = Array.isArray(resp)
      ? { page: 1, totalPages: 1, total: animais.length, offset: 0 }
      : resp;
    var censo   = results[1] || {};

    // Filtro de raça (client-side, só na página atual — ver nota acima)
    var filtradoPorRaca = false;
    if (fRaca) {
      animais = animais.filter(function(a) { return (a.raca || '') === fRaca; });
      filtradoPorRaca = true;
    }

    var total = censo.total || pagina.total || animais.length;
    var emQuarentena = animais.filter(function(a) { return a.status_reprodutivo === 'DESCARTE'; }).length;

    document.getElementById('kpiTotal').textContent = total;
    document.getElementById('kpiQuarentena').textContent = emQuarentena;

    if (animais.length > 0) {
      document.getElementById('feed1').innerHTML = '<b>' + escaparHtml(animais[0].brinco || animais[0].id) + '</b> está cadastrado(a)';
    }
    document.getElementById('feed2').textContent = 'Dados carregados da API';

    // censo.porCategoria e censo.porRaca vem como array [{categoria|raca, total}]
    var censoPorCat = {};
    var censoPorRaca = {};
    (censo.porCategoria || []).forEach(function(row) {
      var cat = row.categoria || '?';
      censoPorCat[cat] = (censoPorCat[cat] || 0) + (row.total || 0);
    });
    (censo.porRaca || []).forEach(function(row) {
      var r = row.raca || 'Não informada';
      censoPorRaca[r] = (censoPorRaca[r] || 0) + (row.total || 0);
    });

    var censoCategoriaHtml = '<div class="counter"><div class="n">' + total + '</div><div class="l">Total</div></div>';
    Object.keys(censoPorCat).forEach(function(cat) {
      censoCategoriaHtml += '<div class="counter sub"><div class="n">' + censoPorCat[cat] + '</div><div class="l">' + escaparHtml(cat) + '</div></div>';
    });
    document.getElementById('censoCategoria').innerHTML = censoCategoriaHtml;

    var censoRacaHtml = '';
    Object.keys(censoPorRaca).forEach(function(raca) {
      censoRacaHtml += '<div class="counter sub"><div class="n">' + censoPorRaca[raca] + '</div><div class="l">' + escaparHtml(raca) + '</div></div>';
    });
    document.getElementById('censoRaca').innerHTML = censoRacaHtml || '<div class="counter sub"><div class="l">—</div></div>';

    var opcoesCategoria = '<option value="">Categoria</option>';
    Object.keys(censoPorCat).forEach(function(c) { opcoesCategoria += '<option>' + c + '</option>'; });
    document.getElementById('filtroCategoria').innerHTML = opcoesCategoria;

    var opcoesRaca = '<option value="">Raça</option>';
    Object.keys(censoPorRaca).forEach(function(r) { opcoesRaca += '<option>' + r + '</option>'; });
    document.getElementById('filtroRaca').innerHTML = opcoesRaca;

    var linhasTabela = '';
    animais.forEach(function(animal) {
      var statusKey = animal.status_reprodutivo || 'NAO_APLICAVEL';
      var tag = STATUS_TAGS[statusKey] || ['disp', statusKey];
      linhasTabela +=
        '<tr>' +
          '<td class="brinco">' + escaparHtml(animal.brinco || animal.id) + '</td>' +
          '<td>' + escaparHtml(animal.raca || '—') + '</td>' +
          '<td>' + escaparHtml(animal.categoria || '—') + '</td>' +
          '<td>' + escaparHtml(animal.sexo || '—') + '</td>' +
          '<td><span class="tag ' + tag[0] + '">' + escaparHtml(tag[1]) + '</span></td>' +
          '<td>' + (podeEscrever()
            ? acoesDaLinha([
                { rotulo: 'editar',  acao: 'verAnimal', args: [String(animal.id)] },
                { rotulo: 'excluir', acao: 'excluirAnimal', args: [String(animal.id), String(animal.brinco || animal.id)], perigo: true }
              ])
            : acoesDaLinha([{ rotulo: 'ver', acao: 'verAnimal', args: [String(animal.id)] }])) + '</td>' +
        '</tr>';
    });
    document.getElementById('tabelaAnimais').innerHTML = linhasTabela || '<tr><td colspan="6">Nenhum animal cadastrado.</td></tr>';

    var de = animais.length ? (pagina.offset || 0) + 1 : 0;
    var ate = (pagina.offset || 0) + animais.length;
    document.getElementById('paginacaoInfo').textContent = filtradoPorRaca
      ? 'Mostrando ' + animais.length + ' animais da raça "' + fRaca + '" nesta página'
      : 'Mostrando ' + de + '–' + ate + ' de ' + (pagina.total || total) + ' animais';
    renderPaginacao(pagina.page || 1, pagina.totalPages || 1);

  }).catch(function(err) {
    document.getElementById('tabelaAnimais').innerHTML =
      '<tr><td colspan="6" class="u-texto-erro">Erro ao carregar dados: ' + escaparHtml(err.message) + '</td></tr>';
  });
}


/* =====================================================================
   8B. ESTOQUE DE INSUMOS E RAÇÃO (Sprint 10)
   Contrato esperado do backend (ver também o comentário acima da tela
   #estoque no index.html):

     GET    /ueps/:uepId/insumos
       -> [{ id, uep_id, nome, unidade, saldo_atual, estoque_minimo,
              consumo_medio_diario, created_at, updated_at }]

     POST   /ueps/:uepId/insumos
       body: { nome, unidade, saldoInicial, estoqueMinimo, consumoMedioDiario }
       -> 201 com o insumo criado (mesmo shape do GET). 400 se já existir
          insumo com esse nome nessa UEP. Se saldoInicial > 0, o backend
          também deve criar a movimentação ENTRADA correspondente (ver
          POST .../movimentacoes), pra não ter saldo sem histórico.

     GET    /ueps/:uepId/estoque/movimentacoes?tipo=ENTRADA|SAIDA&insumoId=#
       -> [{ id, insumo_id, insumo_nome, tipo, quantidade, unidade, data,
              responsavel, observacao, created_at }], mais recente primeiro.
          "responsavel" é o nome de quem registrou (join com users pelo
          created_by), nunca um texto livre vindo do cliente.

     POST   /ueps/:uepId/estoque/movimentacoes
       body: { insumoId, tipo (ENTRADA|SAIDA), quantidade (>0), data,
               observacao }
       -> 201 com a movimentação criada. O backend (numa transação) soma
          ou subtrai "quantidade" de insumos.saldo_atual, e rejeita com 400
          uma SAIDA maior que o saldo disponível. "responsavel" vem de
          req.user (igual created_by em animais), nunca do body.

   Todas as rotas exigem autenticação (authenticate) e a leitura é liberada
   a qualquer perfil com acesso à UEP; a escrita (POST) segue a mesma regra
   de permissão já usada em animais (allowWriteOrReadOnly — Aluno só lê).
   ===================================================================== */

/* Cache da última lista de insumos carregada pro setor atual — usada pra
   popular o <select> do modal de movimentação sem precisar buscar nada de
   novo ao abrir o modal (e pra achar o insumo clicado em "movimentar"). */
var INSUMOS_CACHE = [];

/* Um insumo está em alerta quando o saldo já está no mínimo cadastrado ou abaixo */
function insumoEmAlerta(insumo) {
  return Number(insumo.saldo_atual) <= Number(insumo.estoque_minimo);
}

/* Indicador "Comprar?" (Sprint 12): precisa comprar quando o saldo já está no
   mínimo ou abaixo, ou quando dura menos de 7 dias no ritmo de consumo atual.
   Calculado aqui mesmo, a partir dos dados que o estoque já carrega. */
var DIAS_ALERTA_COMPRA = 7;
function insumoPrecisaComprar(insumo) {
  if (insumoEmAlerta(insumo)) return true;
  var consumo = Number(insumo.consumo_medio_diario);
  return consumo > 0 && Number(insumo.saldo_atual) / consumo < DIAS_ALERTA_COMPRA;
}

/* Escapa texto vindo da API antes de colocar em innerHTML */
function escaparHtml(texto) {
  return String(texto == null ? '' : texto)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/* Previsão de duração do saldo atual, em dias inteiros, dado o consumo médio diário */
function previsaoDias(insumo) {
  var consumo = Number(insumo.consumo_medio_diario);
  if (!consumo || consumo <= 0) return '—';
  return Math.floor(Number(insumo.saldo_atual) / consumo) + ' dias';
}

/* dd/mm/aaaa a partir de uma data em formato ISO (yyyy-mm-dd ou timestamp) */
function formatarDataBR(data) {
  if (!data) return '—';
  var soData = String(data).slice(0, 10); // corta o resto do timestamp, se vier
  var partes = soData.split('-');
  if (partes.length !== 3) return soData;
  return partes[2] + '/' + partes[1] + '/' + partes[0];
}

/* yyyy-mm-dd de hoje, usado como valor padrão do campo de data do modal */
function hojeISO() {
  var d = new Date();
  var mes = String(d.getMonth() + 1).padStart(2, '0');
  var dia = String(d.getDate()).padStart(2, '0');
  return d.getFullYear() + '-' + mes + '-' + dia;
}

/* Repinta KPIs, banner de alerta e a tabela "Saldo por insumo" da UEP
   atual — chamada por enterApp() (uma vez por troca de setor) e sempre
   que uma movimentação ou um novo insumo é confirmado. Também dispara
   renderMovimentacoes() ao final, pra manter as duas tabelas em sincronia. */
/* Card "Alertas" e KPI "Alertas de estoque" do Painel. Antes eram texto fixo
   no HTML ("1" e "Estoque abaixo do nível crítico"), por isso o Painel
   acusava ração crítica mesmo com o estoque normal. Agora usam a mesma regra
   do backend (estoque.alertas.js): CRITICO = saldo no mínimo ou abaixo;
   ATENCAO = acaba em menos de 7 dias no consumo atual.
   GET /ueps/:uepId/estoque/alertas -> { criticos, atencao, alertas: [{ nome, nivel, mensagem }] } */
var PAINEL_MAX_ALERTAS = 4;
function renderAlertasPainel() {
  var uepId = currentSetor;
  var kpi = document.getElementById('kpiAlertasEstoque');
  var icone = document.getElementById('kpiAlertasEstoqueIcon');
  var caixa = document.getElementById('painelAlertas');
  if (!kpi || !caixa || !uepId) return;

  function item(classeDot, html) {
    return '<div class="feed-item"><div class="feed-dot' + (classeDot ? ' ' + classeDot : '') + '"></div><div>' + html + '</div></div>';
  }

  apiFetch('/ueps/' + uepId + '/estoque/alertas').then(function(resp) {
    if (uepId !== currentSetor) return; // trocou de UEP enquanto carregava
    var alertas = (resp && resp.alertas) || [];
    kpi.textContent = alertas.length;
    icone.classList.toggle('warn', alertas.length > 0);

    if (!alertas.length) {
      caixa.innerHTML = item('', '<div><b>Estoque em dia</b></div><div class="feed-time">nenhum insumo no nível mínimo ou perto de acabar</div>');
      return;
    }
    var html = alertas.slice(0, PAINEL_MAX_ALERTAS).map(function(a) {
      var critico = a.nivel === 'CRITICO';
      return item(critico ? 'danger' : 'warn',
        '<div><b>' + escaparHtml(a.nome) + '</b> — ' + (critico ? 'nível crítico' : 'atenção') + '</div>' +
        '<div class="feed-time">' + escaparHtml(a.mensagem || '') + '</div>');
    }).join('');
    if (alertas.length > PAINEL_MAX_ALERTAS) {
      html += item('', '<div class="feed-time">e mais ' + (alertas.length - PAINEL_MAX_ALERTAS) + ' — veja a aba Estoque</div>');
    }
    caixa.innerHTML = html;
  }).catch(function(err) {
    if (uepId !== currentSetor) return;
    kpi.textContent = '—';
    icone.classList.remove('warn');
    caixa.innerHTML = item('', '<div>Não foi possível carregar os alertas de estoque.</div><div class="feed-time">' + escaparHtml(err.message) + '</div>');
  });
}

function renderEstoque() {
  var uepId = currentSetor;
  renderAlertasPainel();
  var tbody = document.getElementById('tabelaInsumos');
  tbody.innerHTML = '<tr><td colspan="8">Carregando…</td></tr>';

  apiFetch('/ueps/' + uepId + '/insumos').then(function(insumos) {
    INSUMOS_CACHE = insumos || [];
    var emAlerta = INSUMOS_CACHE.filter(insumoEmAlerta);

    document.getElementById('kpiInsumosTotal').textContent = INSUMOS_CACHE.length;
    document.getElementById('kpiInsumosAlerta').textContent = emAlerta.length;
    document.getElementById('kpiStatusGeral').textContent = emAlerta.length > 0 ? 'Alerta' : 'Normal';
    document.getElementById('kpiStatusIcon').classList.toggle('warn', emAlerta.length > 0);

    var banner = document.getElementById('estoqueAlertBanner');
    if (emAlerta.length > 0) {
      var nomes = emAlerta.map(function(i) { return i.nome; }).join(', ');
      document.getElementById('estoqueAlertTexto').textContent =
        ' ' + nomes + (emAlerta.length > 1 ? ' estão' : ' está') + ' no nível mínimo ou abaixo. Recomenda-se registrar entrada.';
      banner.classList.remove('hidden');
    } else {
      banner.classList.add('hidden');
    }

    var linhas = INSUMOS_CACHE.map(function(insumo) {
      var alerta = insumoEmAlerta(insumo);
      return '<tr>' +
          '<td class="brinco">' + escaparHtml(insumo.nome) + '</td>' +
          '<td>' + insumo.saldo_atual + ' ' + escaparHtml(insumo.unidade) + '</td>' +
          '<td>' + insumo.estoque_minimo + ' ' + escaparHtml(insumo.unidade) + '</td>' +
          '<td>' + insumo.consumo_medio_diario + ' ' + escaparHtml(insumo.unidade) + '/dia</td>' +
          '<td>' + previsaoDias(insumo) + '</td>' +
          '<td><span class="tag ' + (alerta ? 'critico' : 'ok') + '">' + (alerta ? 'Crítico' : 'Normal') + '</span></td>' +
          '<td>' + (insumoPrecisaComprar(insumo)
            ? '<span class="tag critico">Comprar</span>'
            : '<span class="tag ok">Não precisa</span>') + '</td>' +
          '<td>' + acoesDaLinha([{ rotulo: 'movimentar', acao: 'abrirModalMovimentacao', args: [insumo.id] }].concat(podeEscrever() ? [
              { rotulo: 'editar',  acao: 'abrirModalInsumo', args: [insumo.id] },
              { rotulo: 'excluir', acao: 'excluirInsumo', args: [insumo.id], perigo: true }
            ] : [])) + '</td>' +
        '</tr>';
    }).join('');
    tbody.innerHTML = linhas || '<tr><td colspan="8">Nenhum insumo cadastrado nesta UEP ainda.</td></tr>';

    var filtroAtual = document.getElementById('filtroInsumoMov').value;
    var opcoesInsumo = '<option value="">Insumo</option>';
    INSUMOS_CACHE.forEach(function(insumo) {
      opcoesInsumo += '<option value="' + insumo.id + '"' + (String(insumo.id) === filtroAtual ? ' selected' : '') + '>' + escaparHtml(insumo.nome) + '</option>';
    });
    document.getElementById('filtroInsumoMov').innerHTML = opcoesInsumo;

    renderMovimentacoes();
  }).catch(function(err) {
    tbody.innerHTML = '<tr><td colspan="8" class="u-texto-erro">Erro ao carregar insumos: ' + escaparHtml(err.message) + '</td></tr>';
  });
}

/* Repinta só a tabela de histórico, com os filtros de tipo/insumo
   aplicados via query string — GET /ueps/:uepId/estoque/movimentacoes */
function renderMovimentacoes() {
  var uepId = currentSetor;
  var tbody = document.getElementById('tabelaEstoque');
  var filtroTipo = document.getElementById('filtroTipoMov').value;
  var filtroInsumo = document.getElementById('filtroInsumoMov').value;

  var filtros = [];
  if (filtroTipo)   filtros.push('tipo=' + encodeURIComponent(filtroTipo));
  if (filtroInsumo) filtros.push('insumoId=' + encodeURIComponent(filtroInsumo));
  var qs = filtros.length ? '?' + filtros.join('&') : '';

  tbody.innerHTML = '<tr><td colspan="7">Carregando…</td></tr>';

  apiFetch('/ueps/' + uepId + '/estoque/movimentacoes' + qs).then(function(movimentacoes) {
    MOVIMENTACOES_CACHE = movimentacoes || [];
    document.getElementById('kpiMovimentacoes').textContent = MOVIMENTACOES_CACHE.length;

    var linhas = MOVIMENTACOES_CACHE.map(function(m) {
      var tipoClasse = m.tipo === 'ENTRADA' ? 'entrada' : 'saida';
      var tipoLabel  = m.tipo === 'ENTRADA' ? 'Entrada' : 'Saída';
      return '<tr>' +
          '<td>' + formatarDataBR(m.data) + '</td>' +
          '<td><span class="tag ' + tipoClasse + '">' + tipoLabel + '</span></td>' +
          '<td>' + escaparHtml(m.insumo_nome || '—') + (m.insumo_excluido ? '<span class="tag excluido">excluído</span>' : '') + '</td>' +
          '<td>' + m.quantidade + ' ' + escaparHtml(m.unidade || '') + '</td>' +
          '<td>' + escaparHtml(m.responsavel || '—') + '</td>' +
          '<td>' + escaparHtml(m.observacao || '—') + '</td>' +
          '<td>' + (podeEscrever() && !m.insumo_excluido
            ? acoesDaLinha([{ rotulo: 'apagar', acao: 'apagarMovimentacao', args: [m.id], perigo: true }])
            : '—') + '</td>' +
        '</tr>';
    }).join('');
    tbody.innerHTML = linhas || '<tr><td colspan="7">Nenhuma movimentação encontrada.</td></tr>';
  }).catch(function(err) {
    tbody.innerHTML = '<tr><td colspan="7" class="u-texto-erro">Erro ao carregar histórico: ' + escaparHtml(err.message) + '</td></tr>';
  });
}

/* "apagar" no histórico — DELETE /ueps/:uepId/estoque/movimentacoes/:id.
   Para lançamento feito por engano: o backend apaga e corrige o saldo
   (recusa apagar uma entrada se o saldo ficaria negativo). */
var MOVIMENTACOES_CACHE = [];

function apagarMovimentacao(id) {
  var m = MOVIMENTACOES_CACHE.filter(function(x) { return Number(x.id) === Number(id); })[0];
  if (!m) return;
  var entrada = m.tipo === 'ENTRADA';
  var qtd = m.quantidade + ' ' + (m.unidade || '');
  confirmarAcao({
    titulo: entrada ? 'Apagar entrada' : 'Apagar saída',
    mensagem: 'Apagar a ' + (entrada ? 'entrada' : 'saída') + ' de ' + qtd + ' de "' + (m.insumo_nome || 'insumo') +
      '" (' + formatarDataBR(m.data) + ')? O saldo ' + (entrada ? 'diminui' : 'aumenta') + ' ' + qtd +
      ' e o lançamento some do histórico.',
    confirmar: 'Apagar'
  }).then(function(ok) {
    if (!ok) return;
    apiFetch('/ueps/' + currentSetor + '/estoque/movimentacoes/' + Number(id), { method: 'DELETE' }).then(function(r) {
      renderEstoque();
      mostrarToast('Lançamento apagado. Saldo de "' + (m.insumo_nome || 'insumo') + '": ' + r.saldoAtual + ' ' + (m.unidade || '') + '.');
    }).catch(function(err) {
      alert(err.message);
    });
  });
}

/* ---------- Modal: Registrar Entrada/Saída ---------- */

/* Guarda o que estava com foco antes de abrir um dos dois modais desta
   seção, pra devolver o foco pra lá quando fechar (mesmo padrão do
   elementoAntesDoModal usado pelo modalAnimal, seção 12). */
var elementoAntesDoModalEstoque = null;

/* Abre o modal de movimentação. Se insumoId for informado (clique em
   "movimentar" na tabela de saldo), esse insumo já vem pré-selecionado. */
function abrirModalMovimentacao(insumoId) {
  if (!INSUMOS_CACHE.length) {
    alert('Cadastre um insumo antes de registrar uma movimentação.');
    return;
  }

  elementoAntesDoModalEstoque = document.activeElement;
  hideFormError('movError');
  document.getElementById('formMovimentacao').reset();

  var opcoes = INSUMOS_CACHE.map(function(insumo) {
    return '<option value="' + insumo.id + '">' + escaparHtml(insumo.nome) + '</option>';
  }).join('');
  document.getElementById('movInsumo').innerHTML = opcoes;
  if (insumoId != null) document.getElementById('movInsumo').value = insumoId;

  document.getElementById('movData').value = hojeISO();
  atualizarUnidadeMovimentacao();

  document.getElementById('modalMovimentacao').style.display = 'flex';
  document.getElementById('movTipo').focus();
}

/* Atualiza o rótulo "QUANTIDADE (kg)" / "(L)" / etc. conforme o insumo
   selecionado — chamado pelo onchange do próprio <select> de insumo. */
function atualizarUnidadeMovimentacao() {
  var insumo = INSUMOS_CACHE.find(function(i) { return String(i.id) === document.getElementById('movInsumo').value; });
  document.getElementById('movUnidadeLabel').textContent = insumo ? '(' + insumo.unidade + ')' : '';
}

function fecharModalMovimentacao() {
  document.getElementById('modalMovimentacao').style.display = 'none';
  if (elementoAntesDoModalEstoque && typeof elementoAntesDoModalEstoque.focus === 'function') {
    elementoAntesDoModalEstoque.focus();
  }
  elementoAntesDoModalEstoque = null;
}

/* onsubmit do #formMovimentacao — POST /ueps/:uepId/estoque/movimentacoes.
   "responsavel" não é enviado: quem registrou vem do token no backend,
   igual createdBy em animais (ver comentário da seção 8B). */
function confirmarMovimentacao() {
  var btn = document.getElementById('btnSalvarMovimentacao');
  btn.disabled = true;
  btn.textContent = 'Salvando…';

  var payload = {
    insumoId: Number(document.getElementById('movInsumo').value),
    tipo: document.getElementById('movTipo').value,
    quantidade: parseFloat(document.getElementById('movQuantidade').value),
    data: document.getElementById('movData').value,
    observacao: document.getElementById('movObs').value.trim() || null
  };

  apiFetch('/ueps/' + currentSetor + '/estoque/movimentacoes', {
    method: 'POST',
    body: JSON.stringify(payload)
  }).then(function() {
    fecharModalMovimentacao();
    renderEstoque();
    mostrarToast('Movimentação registrada com sucesso.');
  }).catch(function(err) {
    showFormError('movError', err.message);
  }).finally(function() {
    btn.disabled = false;
    btn.textContent = 'Confirmar movimentação';
  });
}

/* ---------- Modal: Cadastrar novo insumo ---------- */

/* Sem argumento = cadastrar; com o id de um insumo da tabela = editar (o saldo não se edita:
   ele só muda por movimentação) */
var insumoEditandoId = null;

function abrirModalInsumo(id) {
  elementoAntesDoModalEstoque = document.activeElement;
  hideFormError('insumoError');
  document.getElementById('formInsumo').reset();

  var insumo = id != null ? INSUMOS_CACHE.filter(function(i) { return Number(i.id) === Number(id); })[0] : null;
  var editando = !!insumo;
  insumoEditandoId = editando ? insumo.id : null;

  document.getElementById('modalInsumoTitulo').textContent = editando ? 'Editar insumo' : 'Cadastrar insumo';
  document.getElementById('btnSalvarInsumo').textContent = editando ? 'Salvar alterações' : 'Cadastrar insumo';
  document.getElementById('insSaldoWrap').classList.toggle('hidden', editando);
  document.getElementById('insSaldoInicial').required = !editando;

  if (editando) {
    var unidade = document.getElementById('insUnidade');
    document.getElementById('insNome').value = insumo.nome || '';
    unidade.value = insumo.unidade;
    if (unidade.value !== insumo.unidade) { // unidade fora da lista padrão: mantém a que já existe
      var op = document.createElement('option');
      op.value = insumo.unidade;
      op.textContent = insumo.unidade;
      unidade.appendChild(op);
      unidade.value = insumo.unidade;
    }
    document.getElementById('insMinimo').value = insumo.estoque_minimo;
    document.getElementById('insConsumo').value = insumo.consumo_medio_diario;
  }
  document.getElementById('modalInsumo').style.display = 'flex';
  document.getElementById('insNome').focus();
}

function fecharModalInsumo() {
  document.getElementById('modalInsumo').style.display = 'none';
  if (elementoAntesDoModalEstoque && typeof elementoAntesDoModalEstoque.focus === 'function') {
    elementoAntesDoModalEstoque.focus();
  }
  elementoAntesDoModalEstoque = null;
}

/* onsubmit do #formInsumo — POST /ueps/:uepId/insumos (novo) ou
   PATCH /ueps/:uepId/insumos/:id (editar: só nome, unidade, mínimo e consumo) */
function confirmarInsumo() {
  var btn = document.getElementById('btnSalvarInsumo');
  var editando = insumoEditandoId != null;
  var rotulo = editando ? 'Salvar alterações' : 'Cadastrar insumo';
  btn.disabled = true;
  btn.textContent = 'Salvando…';

  var payload = {
    nome: document.getElementById('insNome').value.trim(),
    unidade: document.getElementById('insUnidade').value,
    estoqueMinimo: parseFloat(document.getElementById('insMinimo').value) || 0,
    consumoMedioDiario: parseFloat(document.getElementById('insConsumo').value) || 0
  };
  if (!editando) payload.saldoInicial = parseFloat(document.getElementById('insSaldoInicial').value) || 0;

  apiFetch('/ueps/' + currentSetor + '/insumos' + (editando ? '/' + insumoEditandoId : ''), {
    method: editando ? 'PATCH' : 'POST',
    body: JSON.stringify(payload)
  }).then(function() {
    fecharModalInsumo();
    renderEstoque();
    mostrarToast(editando ? 'Insumo atualizado com sucesso.' : 'Insumo cadastrado com sucesso.');
  }).catch(function(err) {
    showFormError('insumoError', err.message);
  }).finally(function() {
    btn.disabled = false;
    btn.textContent = rotulo;
  });
}

/* "excluir" na tabela — DELETE /ueps/:uepId/insumos/:id (pede confirmação antes).
   A exclusão é lógica: o insumo sai da lista, mas as movimentações dele
   continuam no histórico e nos relatórios, e ele pode ser restaurado. */
function excluirInsumo(id) {
  var insumo = INSUMOS_CACHE.filter(function(i) { return Number(i.id) === Number(id); })[0];
  if (!insumo) return;
  confirmarAcao({
    titulo: 'Excluir insumo',
    mensagem: 'Excluir "' + insumo.nome + '"? Ele sai da lista, mas as movimentações continuam no histórico. Dá para restaurar em "Excluídos".',
    confirmar: 'Excluir'
  }).then(function(ok) {
    if (!ok) return;
    apiFetch('/ueps/' + currentSetor + '/insumos/' + Number(id), { method: 'DELETE' }).then(function() {
      renderEstoque();
      mostrarToast('Insumo excluído. O histórico dele foi mantido.');
    }).catch(function(err) {
      alert('Erro ao excluir: ' + err.message);
    });
  });
}

/* ---------- Insumos excluídos (GET /ueps/:uepId/insumos/excluidos) ----------
   Quem só lê (Aluno/Estagiário) vê a lista; restaurar é de quem escreve. */
function abrirInsumosExcluidos() {
  hideFormError('insumosExcluidosError');
  abrirDlg('modalInsumosExcluidos');
  renderInsumosExcluidos();
}
function fecharInsumosExcluidos() { fecharDlg('modalInsumosExcluidos'); }

function renderInsumosExcluidos() {
  var uepId = currentSetor;
  var tbody = document.getElementById('tabelaInsumosExcluidos');
  tbody.innerHTML = '<tr><td colspan="4">Carregando…</td></tr>';
  apiFetch('/ueps/' + uepId + '/insumos/excluidos').then(function(insumos) {
    var linhas = (insumos || []).map(function(insumo) {
      return '<tr>' +
          '<td class="brinco">' + escaparHtml(insumo.nome) + '</td>' +
          '<td>' + insumo.saldo_atual + ' ' + escaparHtml(insumo.unidade) + '</td>' +
          '<td>' + formatarDataBR(insumo.excluido_em) + '</td>' +
          '<td>' + (podeEscrever()
            ? acoesDaLinha([{ rotulo: 'restaurar', acao: 'restaurarInsumo', args: [insumo.id] }])
            : '—') + '</td>' +
        '</tr>';
    }).join('');
    tbody.innerHTML = linhas || '<tr><td colspan="4">Nenhum insumo excluído nesta UEP.</td></tr>';
  }).catch(function(err) {
    tbody.innerHTML = '<tr><td colspan="4" class="u-texto-erro">Erro ao carregar: ' + escaparHtml(err.message) + '</td></tr>';
  });
}

/* POST /ueps/:uepId/insumos/:id/restaurar — 409 se já existe um ativo com o mesmo nome */
function restaurarInsumo(id) {
  hideFormError('insumosExcluidosError');
  apiFetch('/ueps/' + currentSetor + '/insumos/' + Number(id) + '/restaurar', { method: 'POST' }).then(function(insumo) {
    renderInsumosExcluidos();
    renderEstoque();
    mostrarToast('"' + ((insumo && insumo.nome) || 'Insumo') + '" restaurado.');
  }).catch(function(err) {
    showFormError('insumosExcluidosError', err.message);
  });
}

/* Fecha ao clicar fora (no overlay escuro) e com Esc — mesmo padrão do
   modalAnimal (seção 12), só que cobrindo os dois modais desta seção. */
document.addEventListener('click', function(e) {
  if (e.target === document.getElementById('modalMovimentacao')) fecharModalMovimentacao();
  if (e.target === document.getElementById('modalInsumo')) fecharModalInsumo();
});

document.addEventListener('keydown', function(e) {
  if (e.key !== 'Escape') return;
  if (document.getElementById('modalMovimentacao').style.display === 'flex') fecharModalMovimentacao();
  if (document.getElementById('modalInsumo').style.display === 'flex') fecharModalInsumo();
});


/* =====================================================================
   8D. RELATÓRIOS DO GESTOR (Sprint 13) — aba exclusiva da Diretoria
   Painel com um cartão por relatório e um botão de exportação em PDF. O
   frontend só pede o arquivo e entrega o download; quem monta o PDF é o
   backend. Contrato esperado:

     POST /relatorios/:tipo/gerar          (JWT; somente perfil ADMIN)
       :tipo  = 'censo-geral' | 'status-reprodutivo' | 'movimentacao-estoque'
       corpo  = {
                  formato:    'pdf',                   // sempre enviado (hoje só existe PDF)
                  uepId:      number,                  // opcional: sem ele = todas as UEPs
                  dataInicio: 'yyyy-mm-dd',            // só em relatórios que usam período
                  dataFim:    'yyyy-mm-dd'             //   (movimentacao-estoque)
                }
       200    = o ARQUIVO PDF (corpo binário), com
                  Content-Type: application/pdf
                  Content-Disposition: attachment; filename="relatorio-censo-geral-2026-10-20.pdf"
                (como o front roda em outra origem, o backend precisa expor esse header:
                 Access-Control-Expose-Headers: Content-Disposition. Sem ele o front
                 ainda funciona e usa um nome de arquivo padrão.)
       erros  = JSON { error: "mensagem" } com 400 (tipo/formato/datas inválidos),
                401/403 (sem permissão) ou 404 (UEP não encontrada).

   Para criar um relatório novo, basta incluir um item em RELATORIOS_TIPOS.
   (Para voltar a oferecer Excel: acrescente 'xlsx' em RELATORIO_FORMATOS.)
   ===================================================================== */

/* tipo (vai na URL) · usaPeriodo: se o backend deve receber dataInicio/dataFim */
var RELATORIOS_TIPOS = [
  { tipo: 'censo-geral',          titulo: 'Censo geral',             usaPeriodo: false, icone: 'doc',
    descricao: 'Distribuição por categoria, raça e disponibilidade.' },
  { tipo: 'status-reprodutivo',   titulo: 'Status reprodutivo',      usaPeriodo: false, icone: 'doc',
    descricao: 'Fase reprodutiva de cada animal, agrupado por categoria.' },
  { tipo: 'movimentacao-estoque', titulo: 'Movimentação de estoque', usaPeriodo: true,  icone: 'estoque',
    descricao: 'Entradas e saídas de ração e insumos no período.' }
];

var RELATORIO_FORMATOS = {
  pdf: { rotulo: 'PDF', ext: 'pdf' }
};

/* ícone de "baixar" que vai dentro dos botões PDF / Excel */
var RELATORIO_ICONE_DOWNLOAD = '<svg class="icon" viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5"/><path d="M12 15V3"/></svg>';

var RELATORIO_ICONES = {
  doc:     '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',
  estoque: '<path d="M21 8V21H3V8"/><path d="M1 3h22v5H1z"/>'
};

/* Desenha os cartões e preenche o filtro de setor. Chamada em enterApp() (Diretoria). */
function renderRelatorios() {
  document.getElementById('relatoriosGrid').innerHTML = RELATORIOS_TIPOS.map(function(r) {
    var botoes = Object.keys(RELATORIO_FORMATOS).map(function(formato, i) {
      return '<button type="button" class="btn' + (i === 0 ? '' : ' outline') + '"' +
             acaoAttr('click', 'baixarRelatorio', [r.tipo, formato, EL]) + '>' +
             RELATORIO_ICONE_DOWNLOAD + 'Baixar ' + RELATORIO_FORMATOS[formato].rotulo + '</button>';
    }).join('');
    return '<div class="report-card">' +
        '<div class="r-icon"><svg class="icon" viewBox="0 0 24 24">' + RELATORIO_ICONES[r.icone] + '</svg></div>' +
        '<h3>' + r.titulo + '</h3>' +
        '<p>' + r.descricao + '</p>' +
        '<p class="r-nota">' + (r.usaPeriodo ? 'Respeita o período selecionado.' : 'Retrato atual (não depende do período).') + '</p>' +
        '<div class="report-actions">' + botoes + '</div>' +
      '</div>';
  }).join('');

  // botões "+ relatório" da seção Unir PDFs (mesma lista de relatórios dos cartões)
  document.getElementById('uniaoRelatorios').innerHTML = RELATORIOS_TIPOS.map(function(r) {
    return '<button type="button" class="btn outline btn-relatorio-uniao"' + acaoAttr('click', 'adicionarRelatorioNaUniao', [r.tipo]) + '>+ ' + r.titulo + '</button>';
  }).join('');

  apiFetch('/ueps').then(function(ueps) {
    var select = document.getElementById('relSetor');
    var atual = select.value;
    select.innerHTML = '<option value="">Todos os setores</option>' + (ueps || []).map(function(u) {
      return '<option value="' + u.id + '"' + (String(u.id) === atual ? ' selected' : '') + '>' + escaparHtml(u.nome) + '</option>';
    }).join('');
  }).catch(function() { /* sem a lista, o filtro fica só em "Todos os setores" */ });
}

/* yyyy-mm-dd no horário local (toISOString usaria UTC e podia "virar o dia") */
function dataLocalISO(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

/* Mostra os dois campos de data só no período "Personalizado" (já preenchidos com os últimos 30 dias) */
function atualizarPeriodoPersonalizado() {
  var personalizado = document.getElementById('relPeriodo').value === 'personalizado';
  document.getElementById('relPeriodoPersonalizado').style.display = personalizado ? 'inline-flex' : 'none';
  if (personalizado && !document.getElementById('relDataFim').value) {
    var hoje = new Date();
    var inicio = new Date(); inicio.setDate(inicio.getDate() - 30);
    document.getElementById('relDataInicio').value = dataLocalISO(inicio);
    document.getElementById('relDataFim').value = dataLocalISO(hoje);
  }
}

/* { dataInicio, dataFim } do filtro de período, ou { erro } se estiver inválido */
function periodoSelecionado() {
  var valor = document.getElementById('relPeriodo').value;
  if (valor === 'personalizado') {
    var ini = document.getElementById('relDataInicio').value;
    var fim = document.getElementById('relDataFim').value;
    if (!ini || !fim) return { erro: 'Informe a data inicial e a data final do período.' };
    if (ini > fim) return { erro: 'A data inicial não pode ser depois da data final.' };
    return { dataInicio: ini, dataFim: fim };
  }
  var hoje = new Date();
  var inicio = new Date(); inicio.setDate(inicio.getDate() - Number(valor));
  return { dataInicio: dataLocalISO(inicio), dataFim: dataLocalISO(hoje) };
}

function mostrarErroRelatorio(mensagem) {
  document.getElementById('relatoriosErroTexto').textContent = ' ' + mensagem;
  document.getElementById('relatoriosErro').classList.remove('hidden');
}
function esconderErroRelatorio() {
  document.getElementById('relatoriosErro').classList.add('hidden');
}

/* Extrai o nome do arquivo do header Content-Disposition (ou null) */
function nomeArquivoDoHeader(header) {
  if (!header) return null;
  var m = /filename\*=UTF-8''([^;]+)/i.exec(header) || /filename="?([^";]+)"?/i.exec(header);
  if (!m) return null;
  var nome = m[1];
  try { nome = decodeURIComponent(nome); } catch (e) { /* mantém como veio */ }
  return nome.replace(/[\\\/:*?"<>|]/g, '_'); // nunca deixa o servidor escolher uma pasta
}

/* Dispara o download de um Blob no navegador */
function salvarArquivo(blob, nome) {
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(function() { URL.revokeObjectURL(url); }, 1000);
}

/* Botões PDF / Excel de cada cartão — pede o arquivo ao backend e baixa */
function baixarRelatorio(tipo, formato, botao) {
  var def = RELATORIOS_TIPOS.filter(function(r) { return r.tipo === tipo; })[0];
  var fmt = RELATORIO_FORMATOS[formato];
  if (!def || !fmt) return;

  esconderErroRelatorio();
  var corpo = { formato: formato };
  var uepId = document.getElementById('relSetor').value;
  if (uepId) corpo.uepId = Number(uepId);
  if (def.usaPeriodo) {
    var periodo = periodoSelecionado();
    if (periodo.erro) { mostrarErroRelatorio(periodo.erro); return; }
    corpo.dataInicio = periodo.dataInicio;
    corpo.dataFim = periodo.dataFim;
  }

  var rotulo = botao.innerHTML; // innerHTML: preserva o ícone do botão
  botao.disabled = true;
  botao.textContent = 'Gerando…';

  // fetch direto (e não apiFetch): a resposta aqui é um arquivo, não JSON
  fetch(API_BASE + '/relatorios/' + tipo + '/gerar', {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo)
  })
    .then(function(res) {
      if (!res.ok) {
        return res.json().catch(function() { return null; }).then(function(body) {
          throw new Error((body && body.error) ? body.error : mensagemGenericaPorStatus(res.status));
        });
      }
      return res.blob().then(function(blob) {
        if (!blob.size) throw new Error('O servidor devolveu um arquivo vazio.');
        var nome = nomeArquivoDoHeader(res.headers.get('Content-Disposition')) ||
                   ('relatorio-' + tipo + '-' + dataLocalISO(new Date()) + '.' + fmt.ext);
        salvarArquivo(blob, nome);
        mostrarToast('Relatório gerado: ' + nome);
      });
    })
    .catch(function(err) {
      // TypeError = o fetch nem chegou no servidor (API fora do ar, sem rede, CORS)
      mostrarErroRelatorio(err instanceof TypeError ? 'Não foi possível falar com o servidor. Tente de novo em instantes.' : err.message);
    })
    .then(function() {
      botao.disabled = false;
      botao.innerHTML = rotulo;
    });
}


/* =====================================================================
   8E. DOCUMENTOS DOS PROFESSORES + UNIÃO DE PDFs (Sprint 13)
   - Professor e Diretoria (aba Notas Fiscais): enviam PDFs (notas fiscais e
     outros) e veem / removem os próprios envios. Os PDFs que a Diretoria
     adiciona ficam no mesmo repositório dos enviados pelos professores.
   - Diretoria: vê tudo o que foi enviado (aba Notas Fiscais) e, na aba
     Relatórios, escolhe quais PDFs juntar, define a ordem e baixa o PDF
     unido. Entram na junção: documentos já enviados, PDFs que a Diretoria
     adiciona do computador (sobem como documentos) e relatórios gerados na
     hora. A junção é feita pelo BACKEND: o front só manda a lista de itens
     na ordem escolhida e baixa o PDF unido.

   Contrato esperado do backend (todas as rotas com JWT):

     POST   /documentos            multipart/form-data  (PROFESSOR e ADMIN)
              arquivo   = o PDF (campo de arquivo; só application/pdf, até 10 MB)
              tipo      = 'NOTA_FISCAL' | 'OUTRO'
              descricao = texto opcional (até 120 caracteres)
              uepId     = opcional: UEP em que o professor estava ao enviar
            201 -> o documento criado (formato abaixo)

     GET    /documentos            ADMIN: todos | PROFESSOR: só os próprios
            200 -> [ documento, ... ]   (mais recentes primeiro; também aceito { data: [...] })
              documento = { id, nome_original, tipo, descricao, tamanho_bytes,
                            uep_id, uep_nome, enviado_por, enviado_por_nome, created_at }

     GET    /documentos/:id/arquivo   ADMIN: qualquer um | PROFESSOR: só o próprio
            200 -> o PDF (binário, Content-Type: application/pdf)

     DELETE /documentos/:id        PROFESSOR: só o próprio | ADMIN: qualquer um
            204 sem corpo

     POST   /documentos/unir       somente ADMIN — junta vários PDFs em um
            corpo = { itens: [                       // a ORDEM do array é a ordem das páginas; mínimo 2
                      { origem: 'documento', id: 3 },                    // PDF já guardado no sistema
                      { origem: 'relatorio', relatorio: 'censo-geral',   // relatório gerado na hora, com os
                        uepId: 1, dataInicio: 'yyyy-mm-dd', dataFim: 'yyyy-mm-dd' }  // mesmos parâmetros de POST /relatorios/:tipo/gerar
                    ] }                              // (uepId/dataInicio/dataFim são opcionais, como lá)
            200 -> o PDF unido (binário, Content-Type: application/pdf,
                   Content-Disposition: attachment; filename="uniao-documentos-2026-10-20.pdf";
                   precisa de Access-Control-Expose-Headers: Content-Disposition)
            400 -> menos de 2 itens / item inválido / algum arquivo não é um PDF legível
            404 -> algum documento (id) não existe

     Erros: JSON { error: "mensagem" } — 400 (arquivo ausente / não é PDF / grande demais),
            401/403 (sem permissão), 404 (documento não encontrado).
   ===================================================================== */

var DOCUMENTOS_CACHE = [];
var DOCUMENTO_MAX_MB = 10;
var DOCUMENTO_TIPOS = { NOTA_FISCAL: 'Nota fiscal', OUTRO: 'Outro PDF' };
var documentosRequisicaoAtual = 0;

/* PDFs escolhidos para a junção, NA ORDEM em que vão aparecer no arquivo final.
   item = { origem: 'documento', id, nome }
        | { origem: 'relatorio', relatorio, nome, detalhe, uepId?, dataInicio?, dataFim? } */
var UNIR_SELECAO = [];

/* ---------- helpers ---------- */

/* Para respostas de erro de rotas que não passam pelo apiFetch (upload e download de arquivo) */
function rejeitarComErroDaResposta(res) {
  return res.json().catch(function() { return null; }).then(function(body) {
    throw new Error((body && body.error) ? body.error : mensagemGenericaPorStatus(res.status));
  });
}

/* TypeError = o fetch nem chegou no servidor (API fora do ar, sem rede, CORS) */
function mensagemDeErro(err) {
  return err instanceof TypeError ? 'Não foi possível falar com o servidor. Tente de novo em instantes.' : err.message;
}

function ehArquivoPdf(arquivo) {
  return arquivo.type === 'application/pdf' || /\.pdf$/i.test(arquivo.name);
}

function formatarTamanho(bytes) {
  var n = Number(bytes);
  if (!n) return '';
  if (n < 1024 * 1024) return Math.max(1, Math.round(n / 1024)) + ' KB';
  return (n / 1048576).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' MB';
}

/* Cada pessoa só remove o que ela mesma enviou (o backend também confere isso) */
function souDonoDoDocumento(d) {
  return !!(currentUser && d.enviado_por != null && Number(d.enviado_por) === Number(currentUser.id));
}

function tituloDocumento(d) {
  return d.descricao || d.nome_original || ('Documento ' + d.id);
}

function mostrarErroDocumentos(titulo, mensagem) {
  document.getElementById('documentosErroTitulo').textContent = titulo;
  document.getElementById('documentosErroTexto').textContent = ' ' + mensagem;
  document.getElementById('documentosErro').classList.remove('hidden');
}
function esconderErroDocumentos() { document.getElementById('documentosErro').classList.add('hidden'); }

function mostrarErroUniao(mensagem) {
  document.getElementById('uniaoErroTexto').textContent = ' ' + mensagem;
  document.getElementById('uniaoErro').classList.remove('hidden');
}
function esconderErroUniao() { document.getElementById('uniaoErro').classList.add('hidden'); }

/* ---------- lista de documentos (aba Notas Fiscais) ---------- */

/* Busca os documentos e repinta tudo que depende deles. Chamada ao entrar no app,
   ao abrir as abas Notas Fiscais / Relatórios e depois de enviar ou remover. */
function renderDocumentos() {
  var ehDiretoria = ehPerfilDiretoria();
  var ehProfessor = currentRole === 'professor';
  var lista = document.getElementById('listaDocumentos');

  document.getElementById('notasSubtitulo').textContent = ehDiretoria
    ? 'Notas fiscais e PDFs enviados pelos professores e por você'
    : (ehProfessor ? 'Envie notas fiscais e outros PDFs para a Diretoria' : 'Documentos enviados à Diretoria');
  document.getElementById('documentosTitulo').textContent = ehDiretoria ? 'Todos os documentos' : 'Meus envios';
  document.getElementById('envioTitulo').textContent = ehDiretoria ? 'Adicionar nota fiscal ou PDF' : 'Enviar para a Diretoria';
  document.getElementById('blocoEnvioDoc').classList.toggle('hidden', !ehDiretoria && !ehProfessor);

  if (!ehDiretoria && !ehProfessor) {
    lista.innerHTML = '<div class="nf-row"><span class="u-texto-cinza">Somente professores enviam documentos à Diretoria.</span></div>';
    return;
  }

  var requisicao = ++documentosRequisicaoAtual;
  apiFetch('/documentos').then(function(resp) {
    if (requisicao !== documentosRequisicaoAtual) return; // resposta atrasada, já tem uma mais nova
    DOCUMENTOS_CACHE = Array.isArray(resp) ? resp : ((resp && resp.data) || []);
    // se um professor removeu um documento que estava marcado, tira da seleção
    UNIR_SELECAO = UNIR_SELECAO.filter(function(item) {
      return item.origem === 'relatorio' || DOCUMENTOS_CACHE.some(function(d) { return Number(d.id) === item.id; });
    });
    renderListaDocumentos();
    if (ehDiretoria) { renderTabelaUniao(); renderOrdemUniao(); }
  }).catch(function(err) {
    if (requisicao !== documentosRequisicaoAtual) return;
    var linha = '<div class="nf-row"><span class="u-texto-erro">Erro ao carregar documentos: ' + escaparHtml(err.message) + '</span></div>';
    lista.innerHTML = linha;
    if (ehDiretoria) document.getElementById('tabelaUniao').innerHTML =
      '<tr><td colspan="6" class="u-texto-erro">Erro ao carregar documentos: ' + escaparHtml(err.message) + '</td></tr>';
  });
}

function renderListaDocumentos() {
  var ehDiretoria = ehPerfilDiretoria();
  var lista = document.getElementById('listaDocumentos');
  if (!DOCUMENTOS_CACHE.length) {
    lista.innerHTML = '<div class="nf-row"><span class="u-texto-cinza">' +
      (ehDiretoria ? 'Nenhum documento por aqui ainda.' : 'Você ainda não enviou nenhum documento.') + '</span></div>';
    return;
  }
  lista.innerHTML = DOCUMENTOS_CACHE.map(function(d) {
    var id = Number(d.id);
    var partes = [DOCUMENTO_TIPOS[d.tipo] || 'PDF'];
    if (ehDiretoria && d.enviado_por_nome) partes.push(souDonoDoDocumento(d) ? 'enviado por você' : 'enviado por ' + d.enviado_por_nome);
    if (d.uep_nome) partes.push(d.uep_nome);
    partes.push(formatarDataBR(d.created_at));
    if (d.tamanho_bytes) partes.push(formatarTamanho(d.tamanho_bytes));
    return '<div class="nf-row">' +
        '<span><b>' + escaparHtml(tituloDocumento(d)) + '</b><br><span class="meta">' + escaparHtml(partes.join(' · ')) + '</span></span>' +
        '<span class="nf-acoes">' +
          '<span class="link-ver"' + acaoAttr('click', 'abrirDocumento', [id]) + '>Abrir</span>' +
          (souDonoDoDocumento(d) ? '<span class="link-ver link-perigo"' + acaoAttr('click', 'removerDocumento', [id]) + '>Remover</span>' : '') +
        '</span>' +
      '</div>';
  }).join('');
}

/* ---------- envio (Professor) ---------- */

/* onsubmit do formulário "Enviar à Diretoria" — POST /documentos (multipart) */
function enviarDocumento(e) {
  e.preventDefault();
  esconderErroDocumentos();
  var arquivo = document.getElementById('docArquivo').files[0];
  if (!arquivo) { mostrarErroDocumentos('Escolha um arquivo', 'Selecione o PDF que você quer enviar.'); return; }
  if (!ehArquivoPdf(arquivo)) { mostrarErroDocumentos('Arquivo inválido', 'Só é possível enviar arquivos PDF.'); return; }
  if (arquivo.size > DOCUMENTO_MAX_MB * 1048576) {
    mostrarErroDocumentos('Arquivo grande demais', 'O limite é de ' + DOCUMENTO_MAX_MB + ' MB por arquivo.');
    return;
  }

  var dados = new FormData();
  dados.append('arquivo', arquivo);
  dados.append('tipo', document.getElementById('docTipo').value);
  var descricao = document.getElementById('docDescricao').value.trim();
  if (descricao) dados.append('descricao', descricao);
  if (currentSetor) dados.append('uepId', currentSetor);

  var botao = document.getElementById('btnEnviarDoc');
  var rotulo = botao.textContent;
  botao.disabled = true;
  botao.textContent = 'Enviando…';

  // fetch direto (e não apiFetch): o corpo é multipart, e o navegador precisa
  // definir o Content-Type sozinho (com o "boundary") — não podemos forçar JSON
  fetch(API_BASE + '/documentos', { method: 'POST', credentials: 'include', body: dados })
    .then(function(res) {
      if (!res.ok) return rejeitarComErroDaResposta(res);
      document.getElementById('docArquivo').value = '';
      document.getElementById('docDescricao').value = '';
      mostrarToast(ehPerfilDiretoria() ? 'Documento adicionado' : 'Documento enviado à Diretoria');
      renderDocumentos();
    })
    .catch(function(err) { mostrarErroDocumentos('Não foi possível enviar', mensagemDeErro(err)); })
    .then(function() { botao.disabled = false; botao.textContent = rotulo; });
}

/* "Remover" na lista do Professor — DELETE /documentos/:id */
function removerDocumento(id) {
  var doc = DOCUMENTOS_CACHE.filter(function(d) { return Number(d.id) === id; })[0];
  if (!doc) return;
  confirmarAcao({
    titulo: 'Remover documento',
    mensagem: 'Remover "' + tituloDocumento(doc) + '"? A Diretoria não verá mais este documento.',
    confirmar: 'Remover'
  }).then(function(ok) {
    if (!ok) return;
    esconderErroDocumentos();
    apiFetch('/documentos/' + id, { method: 'DELETE' }).then(function() {
      mostrarToast('Documento removido');
      renderDocumentos();
    }).catch(function(err) { mostrarErroDocumentos('Não foi possível remover', mensagemDeErro(err)); });
  });
}

/* "Abrir": baixa o PDF (com o cookie de sessão) e abre numa aba nova; pelo fetch dá para mostrar o erro */
function abrirDocumento(id) {
  var doc = DOCUMENTOS_CACHE.filter(function(d) { return Number(d.id) === id; })[0];
  var aba = window.open('', '_blank'); // abre já, no clique, para o bloqueador de pop-up não barrar
  fetch(API_BASE + '/documentos/' + id + '/arquivo', { credentials: 'include' })
    .then(function(res) { return res.ok ? res.blob() : rejeitarComErroDaResposta(res); })
    .then(function(blob) {
      var pdf = new Blob([blob], { type: 'application/pdf' });
      var url = URL.createObjectURL(pdf);
      if (aba) aba.location = url; else salvarArquivo(pdf, (doc && doc.nome_original) || ('documento-' + id + '.pdf'));
      setTimeout(function() { URL.revokeObjectURL(url); }, 60000);
    })
    .catch(function(err) {
      if (aba) aba.close();
      var msg = mensagemDeErro(err);
      if (ehPerfilDiretoria() && document.getElementById('relatorios').classList.contains('active')) mostrarErroUniao(msg);
      else mostrarErroDocumentos('Não foi possível abrir o documento', msg);
    });
}

/* ---------- união de PDFs (Diretoria, aba Relatórios) ---------- */

function renderTabelaUniao() {
  var tipo = document.getElementById('uniaoFiltroTipo').value;
  var docs = DOCUMENTOS_CACHE.filter(function(d) { return !tipo || d.tipo === tipo; });
  var tbody = document.getElementById('tabelaUniao');
  if (!docs.length) {
    tbody.innerHTML = '<tr><td colspan="6">' + (DOCUMENTOS_CACHE.length ? 'Nenhum documento deste tipo.' : 'Nenhum documento por aqui ainda.') + '</td></tr>';
    return;
  }
  tbody.innerHTML = docs.map(function(d) {
    var id = Number(d.id);
    var marcado = UNIR_SELECAO.some(function(i) { return i.origem === 'documento' && i.id === id; });
    var detalhe = [DOCUMENTO_TIPOS[d.tipo] || 'PDF'];
    if (d.tamanho_bytes) detalhe.push(formatarTamanho(d.tamanho_bytes));
    return '<tr>' +
        '<td><input type="checkbox" ' + (marcado ? 'checked ' : '') + acaoAttr('change', 'alternarSelecaoUniao', [id, MARCADO]) + ' aria-label="Selecionar para unir" class="uniao-check"></td>' +
        '<td class="brinco">' + escaparHtml(tituloDocumento(d)) + '<br><span class="doc-detalhe">' + escaparHtml(detalhe.join(' · ')) + '</span></td>' +
        '<td>' + escaparHtml(souDonoDoDocumento(d) ? 'Você' : (d.enviado_por_nome || '—')) + '</td>' +
        '<td>' + escaparHtml(d.uep_nome || '—') + '</td>' +
        '<td>' + formatarDataBR(d.created_at) + '</td>' +
        '<td><span class="link-ver"' + acaoAttr('click', 'abrirDocumento', [id]) + '>Abrir</span></td>' +
      '</tr>';
  }).join('');
}

/* Marcar / desmarcar um documento recebido: entra no fim da fila (ou sai dela) */
function alternarSelecaoUniao(id, marcado) {
  esconderErroUniao();
  UNIR_SELECAO = UNIR_SELECAO.filter(function(i) { return !(i.origem === 'documento' && i.id === id); });
  if (marcado) {
    var doc = DOCUMENTOS_CACHE.filter(function(d) { return Number(d.id) === id; })[0];
    if (doc) UNIR_SELECAO.push({ origem: 'documento', id: id, nome: tituloDocumento(doc) });
  }
  renderOrdemUniao();
}

/* Botões "+ Censo geral", "+ Status reprodutivo"...: entram na fila como um relatório que o
   backend gera na hora (com o setor e o período escolhidos nos filtros do topo da tela) */
function adicionarRelatorioNaUniao(tipo) {
  esconderErroUniao();
  var def = RELATORIOS_TIPOS.filter(function(r) { return r.tipo === tipo; })[0];
  if (!def) return;
  var select = document.getElementById('relSetor');
  var item = { origem: 'relatorio', relatorio: tipo, nome: 'Relatório: ' + def.titulo };
  var detalhe = [select.value ? select.options[select.selectedIndex].text : 'todos os setores'];
  if (select.value) item.uepId = Number(select.value);
  if (def.usaPeriodo) {
    var periodo = periodoSelecionado();
    if (periodo.erro) { mostrarErroUniao(periodo.erro); return; }
    item.dataInicio = periodo.dataInicio;
    item.dataFim = periodo.dataFim;
    detalhe.push(formatarDataBR(periodo.dataInicio) + ' a ' + formatarDataBR(periodo.dataFim));
  }
  item.detalhe = detalhe.join(' · ');
  UNIR_SELECAO.push(item);
  renderOrdemUniao();
}

/* "+ Adicionar PDF do computador": cada PDF sobe para o sistema (POST /documentos, como "Outro PDF")
   e já entra na fila da junção — assim o backend consegue juntá-lo e ele fica guardado para depois */
function adicionarPdfsLocais(input) {
  esconderErroUniao();
  var arquivos = Array.prototype.slice.call(input.files);
  input.value = ''; // permite escolher o mesmo arquivo de novo depois
  if (!arquivos.length) return;

  var problemas = [];
  var validos = arquivos.filter(function(a) {
    if (!ehArquivoPdf(a)) { problemas.push(a.name + ' (não é PDF)'); return false; }
    if (a.size > DOCUMENTO_MAX_MB * 1048576) { problemas.push(a.name + ' (maior que ' + DOCUMENTO_MAX_MB + ' MB)'); return false; }
    return true;
  });

  var botao = document.getElementById('btnAddPdfLocal');
  var rotulo = botao.textContent;
  botao.disabled = true;
  botao.textContent = 'Enviando…';

  // um por vez, em fila
  validos.reduce(function(fila, arquivo) {
    return fila.then(function() {
      var dados = new FormData();
      dados.append('arquivo', arquivo);
      dados.append('tipo', 'OUTRO');
      if (currentSetor) dados.append('uepId', currentSetor);
      return fetch(API_BASE + '/documentos', { method: 'POST', credentials: 'include', body: dados })
        .then(function(res) { return res.ok ? res.json() : rejeitarComErroDaResposta(res); })
        .then(function(doc) { UNIR_SELECAO.push({ origem: 'documento', id: Number(doc.id), nome: arquivo.name }); })
        .catch(function(err) { problemas.push(arquivo.name + ' (' + mensagemDeErro(err) + ')'); });
    });
  }, Promise.resolve()).then(function() {
    if (problemas.length) mostrarErroUniao('Não consegui adicionar: ' + problemas.join('; '));
    renderOrdemUniao();
    renderDocumentos(); // atualiza a lista (e marca os novos documentos na tabela)
  }).then(function() {
    botao.disabled = false;
    botao.textContent = rotulo;
  });
}

function renderOrdemUniao() {
  var lista = document.getElementById('uniaoOrdem');
  var botao = document.getElementById('btnUnirPdfs');
  if (!UNIR_SELECAO.length) {
    lista.innerHTML = '<div class="nf-row"><span class="u-texto-cinza">Nenhum documento selecionado.</span></div>';
  } else {
    lista.innerHTML = UNIR_SELECAO.map(function(item, i) {
      var ultimo = i === UNIR_SELECAO.length - 1;
      return '<div class="nf-row">' +
          '<span><b>' + (i + 1) + '.</b> ' + escaparHtml(item.nome) + (item.detalhe ? ' <span class="meta">(' + escaparHtml(item.detalhe) + ')</span>' : '') + '</span>' +
          '<span class="nf-acoes">' +
            '<span class="link-ver' + (i === 0 ? ' seta-desligada' : '') + '"' + acaoAttr('click', 'moverNaUniao', [i, -1]) + ' title="Subir">↑</span>' +
            '<span class="link-ver' + (ultimo ? ' seta-desligada' : '') + '"' + acaoAttr('click', 'moverNaUniao', [i, 1]) + ' title="Descer">↓</span>' +
            '<span class="link-ver link-perigo"' + acaoAttr('click', 'removerDaUniao', [i]) + ' title="Tirar da junção">✕</span>' +
          '</span>' +
        '</div>';
    }).join('');
  }
  botao.disabled = UNIR_SELECAO.length < 2;
  botao.textContent = UNIR_SELECAO.length >= 2 ? 'Unir e baixar PDF (' + UNIR_SELECAO.length + ' arquivos)' : 'Unir e baixar PDF';
}

function moverNaUniao(i, delta) {
  var j = i + delta;
  if (j < 0 || j >= UNIR_SELECAO.length) return;
  var tmp = UNIR_SELECAO[i]; UNIR_SELECAO[i] = UNIR_SELECAO[j]; UNIR_SELECAO[j] = tmp;
  renderOrdemUniao();
}

function removerDaUniao(i) {
  UNIR_SELECAO.splice(i, 1);
  renderOrdemUniao();
  renderTabelaUniao(); // desmarca o checkbox correspondente
}

/* Botão "Unir e baixar PDF": manda os ids na ordem escolhida e baixa o PDF unido pelo backend */
function unirPdfsSelecionados() {
  esconderErroUniao();
  if (UNIR_SELECAO.length < 2) { mostrarErroUniao('Selecione pelo menos 2 PDFs para unir.'); return; }

  var botao = document.getElementById('btnUnirPdfs');
  botao.disabled = true;
  botao.textContent = 'Unindo…';

  var itens = UNIR_SELECAO.map(function(item) {
    if (item.origem === 'documento') return { origem: 'documento', id: item.id };
    var r = { origem: 'relatorio', relatorio: item.relatorio };
    if (item.uepId) r.uepId = item.uepId;
    if (item.dataInicio) { r.dataInicio = item.dataInicio; r.dataFim = item.dataFim; }
    return r;
  });

  // fetch direto (e não apiFetch): a resposta é um arquivo, não JSON
  fetch(API_BASE + '/documentos/unir', {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ itens: itens })
  })
    .then(function(res) {
      if (!res.ok) return rejeitarComErroDaResposta(res);
      return res.blob().then(function(blob) {
        if (!blob.size) throw new Error('O servidor devolveu um arquivo vazio.');
        var nome = nomeArquivoDoHeader(res.headers.get('Content-Disposition')) ||
                   ('uniao-documentos-' + dataLocalISO(new Date()) + '.pdf');
        salvarArquivo(blob, nome);
        mostrarToast('PDF unido gerado: ' + nome);
      });
    })
    .catch(function(err) { mostrarErroUniao(mensagemDeErro(err)); })
    .then(function() { renderOrdemUniao(); }); // restaura o texto e o estado do botão
}


/* =====================================================================
   8F. CALENDÁRIO DE ATIVIDADES (Sprint 14) — aba para todos os perfis operacionais
   Estilo "agenda" do Google Agenda: a tela lista SÓ os dias que têm atividade
   (dias vazios não aparecem), agrupados por mês, com um botão "+" para criar.
   Tocar numa atividade abre a janela de detalhes (editar / remover; só leitura
   para quem não pode editar). Professores, alunos, técnicos e estagiários registram
   atividades ligadas aos animais da UEP atual: gestação, vermífugo, vacina,
   aula de manejo (com o animal escolhido) e outras. Datas passadas servem de
   registro ("engravidou em..."), datas futuras viram agendamento.

   Contrato esperado do backend (JWT; sempre dentro de uma UEP):

     GET    /ueps/:uepId/atividades?ano=2026
              200 -> [ atividade, ... ]   (também aceito { data: [...] })
                atividade = { id, tipo, data: 'yyyy-mm-dd', hora: 'HH:MM' | null,
                              animal_id | null, animal_brinco | null, observacao | null,
                              criado_por, criado_por_nome, created_at }
                tipo = 'GESTACAO' | 'VERMIFUGO' | 'VACINA' | 'AULA_MANEJO' | 'OUTRO'
     POST   /ueps/:uepId/atividades
              corpo = { tipo, data, hora?, animalId?, observacao? }      (camelCase)
              201 -> a atividade criada
     PATCH  /ueps/:uepId/atividades/:id      mesmo corpo do POST -> 200 com a atividade
     DELETE /ueps/:uepId/atividades/:id      204 sem corpo

   O front mostra "Editar/Remover" para o PROFESSOR e para quem criou a atividade
   (o backend deve conferir isso também). Erros: JSON { error: "mensagem" }.
   ===================================================================== */

/* "solido" é a cor do bloco na agenda (texto branco por cima, contraste >= 4,5:1) */
var CAL_TIPOS = {
  GESTACAO:    { rotulo: 'Gestação',       solido: '#b8336a', exigeAnimal: true,
                 dica: 'Registre o dia em que o animal ficou (ou foi confirmado) gestante.' },
  VERMIFUGO:   { rotulo: 'Vermífugo',      solido: '#8f5e0a', exigeAnimal: true,
                 dica: 'Registre o dia em que o vermífugo foi (ou será) aplicado no animal.' },
  VACINA:      { rotulo: 'Vacina',         solido: '#2b6cb0', exigeAnimal: true,
                 dica: 'Registre o dia em que a vacina foi (ou será) aplicada no animal.' },
  AULA_MANEJO: { rotulo: 'Aula de manejo', solido: '#1f7a30', exigeAnimal: false,
                 dica: 'Marque o dia da aula e escolha o animal que será usado no manejo.' },
  OUTRO:       { rotulo: 'Outro',          solido: '#5a6472', exigeAnimal: false,
                 dica: '' }
};

var CAL_ANO = new Date().getFullYear();
var CAL_MES = new Date().getMonth();   // mês mostrado, 0 = janeiro (os dados vêm do ano inteiro, a tela mostra um mês)
var CAL_ATIVIDADES = [];        // atividades do ano mostrado
var CAL_ANIMAIS = [];           // animais da UEP (para o seletor e o filtro)
var CAL_ANIMAIS_UEP = null;     // de qual UEP é a lista acima
var CAL_FOCAR_DATA = null;      // depois de salvar: dia cuja atividade deve receber o foco
var calRequisicaoAtual = 0;
var calEditandoId = null;
var elementoAntesDoModalCal = null;

/* ---------- datas (tudo em "yyyy-mm-dd", no horário local) ---------- */

function calDataDeISO(iso) {
  var p = iso.split('-');
  return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
}
function calCapitalizar(t) { return t.charAt(0).toUpperCase() + t.slice(1); }
function calDataLonga(iso) { // "terça-feira, 3 de novembro de 2026"
  return calDataDeISO(iso).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}
function calDiaDaAtividade(a) { return String(a.data).slice(0, 10); } // aceita "2026-11-03" e "2026-11-03T00:00:00Z"

function mostrarErroCal(mensagem) {
  document.getElementById('calErroTexto').textContent = ' ' + mensagem;
  document.getElementById('calErro').classList.remove('hidden');
}
function esconderErroCal() { document.getElementById('calErro').classList.add('hidden'); }

function calPodeEditar(a) {
  return currentRole === 'professor' || (!!currentUser && a.criado_por != null && Number(a.criado_por) === Number(currentUser.id));
}

/* ---------- carregar ---------- */

/* Busca as atividades do ano (e os animais da UEP, uma vez por UEP) e desenha a agenda.
   rolarParaHoje: ao abrir a aba / trocar de ano, leva a tela até a linha "Hoje". */
function renderCalendario(rolarParaHoje) {
  if (!currentSetor) return;
  var uepId = currentSetor;
  var requisicao = ++calRequisicaoAtual;
  esconderErroCal();
  atualizarTituloMes();
  document.getElementById('calStatus').textContent = 'Carregando atividades…';

  var pedidos = [apiFetch('/ueps/' + uepId + '/atividades?ano=' + CAL_ANO)];
  if (CAL_ANIMAIS_UEP !== uepId) {
    // se a lista de animais falhar, a agenda ainda funciona (só o seletor de animal fica vazio)
    pedidos.push(apiFetch('/ueps/' + uepId + '/animais').catch(function() { return null; }));
  }

  Promise.all(pedidos).then(function(r) {
    if (requisicao !== calRequisicaoAtual) return; // resposta atrasada
    CAL_ATIVIDADES = Array.isArray(r[0]) ? r[0] : ((r[0] && r[0].data) || []);
    if (r.length > 1 && r[1]) {
      CAL_ANIMAIS = Array.isArray(r[1]) ? r[1] : (r[1].data || []);
      CAL_ANIMAIS_UEP = uepId;
      popularFiltroAnimalCal();
    }
  }).catch(function(err) {
    if (requisicao !== calRequisicaoAtual) return;
    CAL_ATIVIDADES = [];
    mostrarErroCal('Não foi possível carregar as atividades: ' + (err instanceof TypeError ? 'servidor indisponível.' : err.message));
  }).then(function() {
    if (requisicao !== calRequisicaoAtual) return;
    pintarCalendario();
    if (CAL_FOCAR_DATA) { // acabou de salvar: foca a atividade do dia salvo
      var bloco = document.querySelector('#calAgenda .ag-evento[data-data="' + CAL_FOCAR_DATA + '"]');
      CAL_FOCAR_DATA = null;
      if (bloco) { bloco.focus(); bloco.scrollIntoView({ block: 'nearest' }); }
    } else if (rolarParaHoje === true) {
      var marca = document.querySelector('#calAgenda .ag-hoje');
      if (marca) marca.scrollIntoView({ block: 'center' });
    }
  });
}

function nomeDoAnimalCal(a) {
  return (a.brinco || ('Animal ' + a.id)) + (a.categoria ? ' — ' + a.categoria : '');
}

function popularFiltroAnimalCal() {
  var select = document.getElementById('calFiltroAnimal');
  var atual = select.value;
  select.innerHTML = '<option value="">Todos os animais</option>' + CAL_ANIMAIS.map(function(a) {
    return '<option value="' + Number(a.id) + '"' + (String(a.id) === atual ? ' selected' : '') + '>' + escaparHtml(nomeDoAnimalCal(a)) + '</option>';
  }).join('');
}

/* Atividades que passam pelos filtros de tipo e animal */
function calAtividadesFiltradas() {
  var tipo = document.getElementById('calFiltroTipo').value;
  var animal = document.getElementById('calFiltroAnimal').value;
  return CAL_ATIVIDADES.filter(function(a) {
    return (!tipo || a.tipo === tipo) && (!animal || String(a.animal_id) === animal);
  });
}

function calAplicarFiltros() { pintarCalendario(); }

/* ---------- desenhar a agenda (só dias com atividade) ---------- */

function pintarCalendario() {
  var mesChave = CAL_ANO + '-' + ('0' + (CAL_MES + 1)).slice(-2);
  var lista = calAtividadesFiltradas().filter(function(a) { return calDiaDaAtividade(a).slice(0, 7) === mesChave; });
  var alvo = document.getElementById('calAgenda');
  var status = document.getElementById('calStatus');
  var filtrando = !!(document.getElementById('calFiltroTipo').value || document.getElementById('calFiltroAnimal').value);

  if (!lista.length) {
    status.textContent = '';
    alvo.innerHTML = '<div class="ag-vazio"><strong>' +
      (filtrando ? 'Nenhuma atividade com esses filtros' : 'Nenhuma atividade em ' + calNomeDoMes()) + '</strong>' +
      (filtrando ? 'Mude os filtros para ver as outras atividades.' : 'Toque no botão + para registrar uma gestação, vermífugo, vacina ou aula de manejo.') + '</div>';
    return;
  }
  status.textContent = lista.length + (lista.length === 1 ? ' atividade' : ' atividades') + ' em ' + calNomeDoMes() + '.';

  // agrupa por dia e ordena (dia, depois horário; "o dia todo" vem primeiro)
  var porDia = {};
  lista.forEach(function(a) { (porDia[calDiaDaAtividade(a)] = porDia[calDiaDaAtividade(a)] || []).push(a); });
  var dias = Object.keys(porDia).sort();

  var hoje = dataLocalISO(new Date());
  var marcaHojeFeita = (hoje.slice(0, 7) !== mesChave); // fora do mês atual não há linha "Hoje"
  var mesAtual = '';
  var html = '';

  function marcaHoje() {
    marcaHojeFeita = true;
    return '<div class="ag-hoje" role="separator" aria-label="Hoje"><i></i><span>Hoje · ' +
      calDataDeISO(hoje).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' }) + '</span><b></b></div>';
  }

  dias.forEach(function(iso) {
    if (!marcaHojeFeita && iso >= hoje) html += marcaHoje();
    var mes = iso.slice(0, 7);
    if (mes !== mesAtual) {
      mesAtual = mes;
      html += '<h3 class="ag-mes">' + calCapitalizar(calDataDeISO(iso).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })) + '</h3>';
    }
    var d = calDataDeISO(iso);
    var semana = d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
    var atividades = porDia[iso].slice().sort(function(a, b) { return String(a.hora || '').localeCompare(String(b.hora || '')); });
    html += '<div class="ag-dia' + (iso === hoje ? ' hoje' : '') + '">' +
      '<div class="ag-data" aria-hidden="true"><span class="ag-sem">' + escaparHtml(semana) + '</span><span class="ag-num">' + d.getDate() + '</span></div>' +
      '<div class="ag-eventos">' + atividades.map(function(a) { return blocoDaAtividadeCal(a, iso); }).join('') + '</div></div>';
  });
  if (!marcaHojeFeita) html += marcaHoje(); // hoje é depois de todas as atividades do mês
  alvo.innerHTML = html;
  pintarPorDataCor(alvo);
}

/* Um bloco colorido da agenda: "Vacina — B-011" + horário / observação */
function blocoDaAtividadeCal(a, iso) {
  var tipo = CAL_TIPOS[a.tipo] || CAL_TIPOS.OUTRO;
  var brinco = a.animal_brinco || (a.animal_id ? '#' + a.animal_id : '');
  var titulo = tipo.rotulo + (brinco ? ' — ' + brinco : '');
  var sub = [a.hora ? String(a.hora).slice(0, 5) : 'O dia todo'];
  if (a.observacao) sub.push(a.observacao);
  return '<button type="button" class="ag-evento" data-data="' + iso + '" data-cor="' + tipo.solido + '"' + acaoAttr('click', 'abrirModalAtividade', [Number(a.id)]) + '>' +
    '<span class="sr-only">' + escaparHtml(calDataLonga(iso)) + ': </span>' +
    '<span class="tit">' + escaparHtml(titulo) + '</span>' +
    '<span class="sub">' + escaparHtml(sub.join(' · ')) + '</span></button>';
}

/* ---------- navegação ---------- */

function calNomeDoMes() { // "novembro de 2026"
  return new Date(CAL_ANO, CAL_MES, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
}
function atualizarTituloMes() {
  document.getElementById('calMesTitulo').textContent = calCapitalizar(calNomeDoMes());
}

/* ‹ e › andam um mês; passando de dezembro/janeiro o ano muda e as atividades do novo ano são buscadas */
function calMudarMes(delta) {
  var anoAntes = CAL_ANO;
  CAL_MES += delta;
  if (CAL_MES < 0)  { CAL_MES = 11; CAL_ANO--; }
  if (CAL_MES > 11) { CAL_MES = 0;  CAL_ANO++; }
  if (CAL_ANO !== anoAntes) {
    renderCalendario(false);
  } else {
    atualizarTituloMes();
    pintarCalendario();
  }
}

function calIrParaHoje() {
  var hoje = new Date();
  CAL_ANO = hoje.getFullYear();
  CAL_MES = hoje.getMonth();
  renderCalendario(true);
}

/* ---------- janela: criar / editar / ver ---------- */

/* Campos que dependem do tipo: horário só na aula de manejo (e só se "o dia todo" estiver desligado);
   animal obrigatório em gestação, vermífugo e vacina. */
function atualizarCamposAtividade() {
  var valor = document.getElementById('atvTipo').value;
  var tipo = CAL_TIPOS[valor];
  var exige = !!(tipo && tipo.exigeAnimal);
  var ehAula = valor === 'AULA_MANEJO';
  var diaTodo = document.getElementById('atvDiaTodo').checked;

  document.getElementById('atvDiaTodoWrap').classList.toggle('hidden', !ehAula);
  document.getElementById('atvHoraWrap').classList.toggle('hidden', !(ehAula && !diaTodo));
  document.getElementById('atvHora').required = ehAula && !diaTodo;
  document.getElementById('atvDica').textContent = tipo ? tipo.dica : '';
  document.getElementById('atvTipo').style.borderBottomColor = tipo ? tipo.solido : '#c8ead0';

  var select = document.getElementById('atvAnimal');
  select.required = exige;
  select.options[0].textContent = exige ? 'Selecione o animal' : 'Nenhum animal específico';
  document.getElementById('atvAnimalRotulo').textContent = exige ? 'Animal (obrigatório)' : 'Animal (opcional)';
}

/* "+" (sem id) ou toque numa atividade (com id). dataPadrao: data já preenchida na nova atividade. */
function abrirModalAtividade(id, dataPadrao) {
  elementoAntesDoModalCal = document.activeElement;
  calEditandoId = id ? Number(id) : null;
  var atividade = calEditandoId ? CAL_ATIVIDADES.filter(function(a) { return Number(a.id) === calEditandoId; })[0] : null;
  var somenteLeitura = !!atividade && !calPodeEditar(atividade); // aluno olhando atividade de outra pessoa

  hideFormError('atividadeError');
  document.getElementById('formAtividade').reset();
  document.getElementById('atvAnimal').innerHTML = '<option value="">Nenhum animal específico</option>' + CAL_ANIMAIS.map(function(a) {
    return '<option value="' + Number(a.id) + '">' + escaparHtml(nomeDoAnimalCal(a)) + '</option>';
  }).join('');

  document.getElementById('modalAtividadeTitulo').textContent = !atividade ? 'Nova atividade' : (somenteLeitura ? 'Detalhes da atividade' : 'Editar atividade');
  document.getElementById('btnSalvarAtividade').textContent = 'Salvar';
  document.getElementById('btnSalvarAtividade').style.display = somenteLeitura ? 'none' : '';
  document.getElementById('btnRemoverAtividade').style.display = (atividade && !somenteLeitura) ? 'inline-block' : 'none';
  document.getElementById('atvMeta').textContent = (atividade && atividade.criado_por_nome) ? 'Registrada por ' + atividade.criado_por_nome : '';

  if (atividade) {
    document.getElementById('atvTipo').value = atividade.tipo;
    document.getElementById('atvData').value = calDiaDaAtividade(atividade);
    document.getElementById('atvDiaTodo').checked = !atividade.hora;
    document.getElementById('atvHora').value = atividade.hora ? String(atividade.hora).slice(0, 5) : '';
    document.getElementById('atvAnimal').value = atividade.animal_id != null ? String(atividade.animal_id) : '';
    document.getElementById('atvObs').value = atividade.observacao || '';
  } else {
    document.getElementById('atvData').value = dataPadrao || dataLocalISO(new Date());
  }
  atualizarCamposAtividade();
  ['atvTipo', 'atvData', 'atvDiaTodo', 'atvHora', 'atvAnimal', 'atvObs'].forEach(function(campo) {
    document.getElementById(campo).disabled = somenteLeitura;
  });
  document.getElementById('modalAtividade').style.display = 'flex';
  (somenteLeitura ? document.querySelector('#modalAtividade .atv-fechar') : document.getElementById('atvTipo')).focus();
}

/* restaurarFoco: devolve o foco a quem abriu a janela (não faz sentido se a tela vai ser redesenhada) */
function fecharModalAtividade(restaurarFoco) {
  document.getElementById('modalAtividade').style.display = 'none';
  if (restaurarFoco && elementoAntesDoModalCal && typeof elementoAntesDoModalCal.focus === 'function') elementoAntesDoModalCal.focus();
  elementoAntesDoModalCal = null;
}

/* Esc fecha; Tab / Shift+Tab ficam presos dentro da janela */
document.addEventListener('keydown', function(e) {
  var modal = document.getElementById('modalAtividade');
  if (!modal || modal.style.display !== 'flex') return;
  if (e.key === 'Escape') { fecharModalAtividade(true); return; }
  if (e.key !== 'Tab') return;
  var focaveis = Array.prototype.filter.call(modal.querySelectorAll('input, select, textarea, button'), function(el) {
    return !el.disabled && el.offsetParent !== null;
  });
  if (!focaveis.length) return;
  var primeiro = focaveis[0], ultimo = focaveis[focaveis.length - 1];
  if (e.shiftKey && document.activeElement === primeiro) { e.preventDefault(); ultimo.focus(); }
  else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primeiro.focus(); }
});

/* Clicar fora da folha (no fundo escuro) também fecha */
document.getElementById('modalAtividade').addEventListener('mousedown', function(e) {
  if (e.target === this) fecharModalAtividade(true);
});

/* onsubmit do #formAtividade — POST (nova) ou PATCH (edição) em /ueps/:uepId/atividades */
function salvarAtividade() {
  var botao = document.getElementById('btnSalvarAtividade');
  var rotulo = botao.textContent;
  var tipo = document.getElementById('atvTipo').value;
  var comHorario = tipo === 'AULA_MANEJO' && !document.getElementById('atvDiaTodo').checked;
  var payload = {
    tipo: tipo,
    data: document.getElementById('atvData').value,
    hora: comHorario ? (document.getElementById('atvHora').value || null) : null,
    animalId: document.getElementById('atvAnimal').value ? Number(document.getElementById('atvAnimal').value) : null,
    observacao: document.getElementById('atvObs').value.trim() || null
  };
  var url = '/ueps/' + currentSetor + '/atividades' + (calEditandoId ? '/' + calEditandoId : '');

  hideFormError('atividadeError');
  botao.disabled = true;
  botao.textContent = 'Salvando…';
  apiFetch(url, { method: calEditandoId ? 'PATCH' : 'POST', body: JSON.stringify(payload) }).then(function() {
    mostrarToast(calEditandoId ? 'Atividade atualizada' : 'Atividade registrada');
    fecharModalAtividade(false);
    CAL_ANO = Number(payload.data.slice(0, 4));
    CAL_MES = Number(payload.data.slice(5, 7)) - 1; // mostra o mês da atividade salva
    CAL_FOCAR_DATA = payload.data;
    renderCalendario(false);
  }).catch(function(err) {
    showFormError('atividadeError', err instanceof TypeError ? 'Não foi possível falar com o servidor. Tente de novo em instantes.' : err.message);
  }).then(function() {
    botao.disabled = false;
    botao.textContent = rotulo;
  });
}

/* "Remover atividade" (dentro da janela de edição) — DELETE */
function removerAtividade(id) {
  var a = CAL_ATIVIDADES.filter(function(x) { return Number(x.id) === Number(id); })[0];
  if (!a) return;
  var rotulo = (CAL_TIPOS[a.tipo] || CAL_TIPOS.OUTRO).rotulo;
  confirmarAcao({
    titulo: 'Remover atividade',
    mensagem: 'Remover "' + rotulo + '" do dia ' + formatarDataBR(calDiaDaAtividade(a)) + '?',
    confirmar: 'Remover'
  }).then(function(ok) {
    if (!ok) return;
    esconderErroCal();
    apiFetch('/ueps/' + currentSetor + '/atividades/' + Number(id), { method: 'DELETE' }).then(function() {
      mostrarToast('Atividade removida');
      if (document.getElementById('modalAtividade').style.display === 'flex') fecharModalAtividade(false);
      renderCalendario(false);
    }).catch(function(err) {
      var msg = err instanceof TypeError ? 'Não foi possível falar com o servidor. Tente de novo em instantes.' : err.message;
      if (document.getElementById('modalAtividade').style.display === 'flex') showFormError('atividadeError', msg);
      else mostrarErroCal('Não foi possível remover: ' + msg);
    });
  });
}

/* ---------- ligações que rodam uma vez, quando a página carrega ---------- */

(function iniciarAcessibilidadeDasAbas() {
  // As abas são <div>: sem isto não dá para chegar nelas (nem acioná-las) pelo teclado.
  document.querySelectorAll('.tab').forEach(function(aba) {
    aba.setAttribute('role', 'button');
    aba.tabIndex = 0;
    aba.addEventListener('keydown', function(e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); aba.click(); }
    });
  });
})();


/* =====================================================================
   9. CONTROLE DE ACESSO (aba exclusiva da Diretoria)
   Gerencia o array USERS: lista quem tem conta, permite trocar o perfil
   de cada um, desativar e reativar o acesso, e conceder acesso novo (inclusive o
   perfil Diretoria).
   BACKEND: troque USERS por dados de GET /api/usuarios, e cada ação
   abaixo (alterar/remover/conceder) por PATCH/DELETE/POST correspondentes.
   ===================================================================== */

/* Monta a etiqueta colorida de perfil usada na tabela (ver .tag.role-* no CSS) */
function roleBadge(role) {
  var r = ROLES[role];
  return '<span class="tag role-' + escaparHtml(role) + '">' + escaparHtml(r ? r.label : role) + '</span>';
}

/* Monta as <option> de um <select multiple> de UEPs a partir da lista já
   carregada, marcando como "selected" as UEPs que o usuário já tem (um
   Professor pode ter acesso a mais de uma UEP ao mesmo tempo — ver
   professor_ueps no backend). */
/* Monta as <option> de um <select> comum (uma UEP só) — usado no
   formulário "Adicionar integrante" da aba Minha Equipe, pro Professor
   escolher em qual das SUAS UEPs a pessoa entra. */
function montarOpcoesSetor(ueps, uepIdAtual) {
  var html = '';
  ueps.forEach(function(u) {
    var sel = (uepIdAtual != null && String(uepIdAtual) === String(u.id)) ? ' selected' : '';
    html += '<option value="' + u.id + '"' + sel + '>' + escaparHtml(u.nome) + '</option>';
  });
  return html;
}

/* Cache local da última lista de UEPs carregada em Controle de Acesso —
   usada pelos chips (linha de cada professor e formulário "Conceder novo
   acesso") pra saber quais UEPs ainda faltam adicionar. */
var UEPS_CACHE = [];

/* UEPs escolhidas no formulário "Conceder novo acesso" — esse professor
   ainda nem existe, então não tem como PATCHar nada: fica só em memória
   até o submit (concederAcesso), que manda tudo junto em uepIds. */
var novoAcessoUepIds = [];

/* Monta o "chips" de UEPs: uma pilulazinha por UEP já concedida (com um
   "x" pra tirar) + um <select> pequeno, só com as UEPs que AINDA faltam,
   pra adicionar uma nova — é a interação que a Diretoria pediu ("abrir uma
   opção com as UEPs que o professor ainda não tem, e as que ele já tem
   aparecem com um x pra poder tirar").
   removeAttr/addAttr são o texto pronto dos atributos data-click/data-change
   (acaoAttr; ver os dois usos abaixo: linha de um professor já salvo
   chama removerUepDoUsuario/adicionarUepAoUsuario com o id dele; o
   formulário "Conceder novo acesso" — sem id nenhum ainda — chama
   removerUepNovoAcesso/adicionarUepNovoAcesso). */
function montarChipsUeps(uepsAtuais, todasUeps, montarRemoveAttr, montarAddAttr) {
  var idsAtuais = uepsAtuais.map(function(u) { return u.id; });

  var chips = uepsAtuais.map(function(u) {
    return '<span class="uep-chip">' + escaparHtml(u.nome) +
      '<span class="chip-remove" title="Remover ' + escaparHtml(u.nome) + '"' + montarRemoveAttr(u.id) + '>&times;</span></span>';
  }).join('');

  var disponiveis = todasUeps.filter(function(u) { return idsAtuais.indexOf(u.id) === -1; });
  var selectHtml = disponiveis.length
    ? '<select class="uep-add-select"' + montarAddAttr() + '>' +
        '<option value="">+ adicionar UEP</option>' +
        disponiveis.map(function(u) { return '<option value="' + u.id + '">' + escaparHtml(u.nome) + '</option>'; }).join('') +
      '</select>'
    : '';

  return (chips + selectHtml) || '<span class="uep-empty-hint">Nenhuma UEP disponível</span>';
}

/* Repinta a tabela de professores com acesso — GET /users?role=PROFESSOR + GET /ueps
   (somente Diretoria). Essa tela não mexe mais em perfil nenhum além de Professor:
   quem administra Aluno/Técnico/Estagiário é o próprio Professor, na aba "Minha Equipe".
   A coluna UEP é o "chips" acima: cada Professor pode ter acesso a mais de
   uma UEP, e a Diretoria adiciona/remove uma de cada vez. */
function renderControleAcesso() {
  var tbody = document.getElementById('tabelaAcessos');
  tbody.innerHTML = '<tr><td colspan="5">Carregando…</td></tr>';

  Promise.all([
    apiFetch('/users?role=PROFESSOR'),
    apiFetch('/ueps')
  ]).then(function(results) {
    var usuarios = results[0] || [];
    var ueps = results[1] || [];
    USERS = usuarios; // cache local pro handler de remover
    UEPS_CACHE = ueps;

    renderizarChipsNovoAcesso();

    var linhas = '';
    usuarios.forEach(function (u) {
      var chipsHtml = montarChipsUeps(
        u.ueps || [],
        ueps,
        function(uepId) { return acaoAttr('click', 'removerUepDoUsuario', [u.id, uepId]); },
        function() { return acaoAttr('change', 'adicionarUepAoUsuario', [u.id, EL]); }
      );

      linhas +=
        '<tr>' +
          '<td>' + escaparHtml(u.nome) + '</td>' +
          '<td>' + escaparHtml(u.email) + '</td>' +
          '<td><div class="uep-chips">' + chipsHtml + '</div></td>' +
          '<td>' + statusAcessoBadge(u, 'aprovarAcesso') + '</td>' +
          '<td>' + (u.ativo === false ? '—' : '<span class="link-ver link-perigo"' + acaoAttr('click', 'desativarAcesso', [u.id]) + '>desativar</span>') + '</td>' +
        '</tr>';
    });
    tbody.innerHTML = linhas || '<tr><td colspan="5">Nenhum professor cadastrado.</td></tr>';
  }).catch(function(err) {
    tbody.innerHTML = '<tr><td colspan="5" class="u-texto-erro">Erro ao carregar dados: ' + escaparHtml(err.message) + '</td></tr>';
  });
}

/* Coluna "Status" da tabela de acessos. A maioria dos usuários (cadastro
   manual / concedido pela Diretoria) já nasce com ativo=true. Contas
   criadas via login com Google com e-mail não-institucional nascem com
   ativo=false ("pendente") — ver auth.service.js -> loginWithGoogle — e
   só passam a existir de fato, pro resto do sistema, quando alguém aqui
   clica em "aprovar" (PATCH /users/:id { ativo: true }). */
/* Conta inativa (ativo=false) é a que ainda aguarda aprovação (criada pelo
   Google) ou a que foi desativada: contas não são apagadas (ADR 0021). O
   link "ativar" chama a ação passada (uma para cada tela). */
function statusAcessoBadge(u, acaoAtivar) {
  if (u.ativo === false) {
    return '<span class="tag tag-pendente">Inativo</span> ' +
           '<span class="link-ver"' + acaoAttr('click', acaoAtivar, [u.id]) + '>ativar</span>';
  }
  if (u.sem_senha) {
    return '<span class="tag tag-sem-senha" title="Ainda não criou senha nem entrou com o Google">Aguardando 1º acesso</span> ' +
           '<span class="link-ver"' + acaoAttr('click', 'reenviarConvite', [u.id]) + '>reenviar convite</span>';
  }
  return '<span class="tag tag-ativo">Ativo</span>';
}

/* Conta sem senha: manda de novo o link de criar senha (POST /users/:id/convite).
   409 = a pessoa já criou a senha; 503 = servidor sem e-mail configurado. */
function reenviarConvite(userId) {
  apiFetch('/users/' + Number(userId) + '/convite', { method: 'POST' }).then(function() {
    mostrarToast('Convite reenviado. O link vale 3 dias.');
  }).catch(function(err) {
    alert(err.message);
  });
}

/* Depois de criar a conta: explica como a pessoa vai entrar (resposta "acesso" do POST /users) */
function mensagemDeAcessoCriado(nome, email, criado, padrao) {
  var acesso = criado && criado.acesso;
  if (!acesso || !acesso.semSenha) return padrao;
  if (acesso.google && acesso.conviteEnviado) {
    return padrao + ' ' + nome + ' entra com o Google (e-mail do IFPE) ou pelo convite para criar a senha enviado para ' + email + '.';
  }
  if (acesso.conviteEnviado) return padrao + ' Enviamos para ' + email + ' um convite para criar a senha (vale 3 dias).';
  if (acesso.google) return padrao + ' ' + nome + ' entra com o Google, usando o e-mail do IFPE.';
  return padrao;
}

/* Senha vazia não vai no corpo: o backend cria a conta sem senha */
function corpoComSenhaOpcional(corpo, senha) {
  if (senha) corpo.senha = senha;
  return corpo;
}

/* "ativar" no Controle de Acesso: aprova a conta pendente ou reativa a desativada. */
function aprovarAcesso(userId) {
  apiFetch('/users/' + userId, {
    method: 'PATCH',
    body: JSON.stringify({ ativo: true })
  }).then(function() {
    renderControleAcesso();
    mostrarToast('Acesso ativado.');
  }).catch(function(err) {
    alert('Erro ao ativar acesso: ' + err.message);
  });
}

/* Clique no "x" de um chip de UEP na linha de um professor — tira aquela
   UEP e manda o conjunto resultante inteiro (PATCH /users/:id { uepIds }),
   já que a API sempre substitui a lista completa, nunca um item de cada vez. */
function removerUepDoUsuario(userId, uepId) {
  var usuario = USERS.find(function(u) { return u.id === userId; });
  var atuais = (usuario && usuario.ueps) ? usuario.ueps.map(function(u) { return u.id; }) : [];
  var novasUeps = atuais.filter(function(id) { return id !== uepId; });
  salvarUepsDoUsuario(userId, novasUeps);
}

/* Escolha no <select> "+ adicionar UEP" de uma linha — acrescenta essa UEP
   ao conjunto que o professor já tinha. */
function adicionarUepAoUsuario(userId, selectEl) {
  var novoId = Number(selectEl.value);
  if (!novoId) return;
  var usuario = USERS.find(function(u) { return u.id === userId; });
  var atuais = (usuario && usuario.ueps) ? usuario.ueps.map(function(u) { return u.id; }) : [];
  if (atuais.indexOf(novoId) === -1) atuais.push(novoId);
  salvarUepsDoUsuario(userId, atuais);
}

function salvarUepsDoUsuario(userId, uepIds) {
  apiFetch('/users/' + userId, {
    method: 'PATCH',
    body: JSON.stringify({ uepIds: uepIds })
  }).then(function() {
    renderControleAcesso();
    mostrarToast('UEPs do usuário atualizadas.');
  }).catch(function(err) {
    alert('Erro ao alterar UEPs: ' + err.message);
    renderControleAcesso(); // desfaz visualmente a troca nos chips
  });
}

/* Chips de UEPs do formulário "Conceder novo acesso" — esse professor
   ainda não existe (sem id), então só mantém a escolha em novoAcessoUepIds
   até o submit; adicionar/remover aqui só repinta esse pedacinho, não a
   tabela inteira. */
function renderizarChipsNovoAcesso() {
  var container = document.getElementById('naSetorChips');
  if (!container) return;
  var uepsEscolhidas = UEPS_CACHE.filter(function(u) { return novoAcessoUepIds.indexOf(u.id) !== -1; });
  container.innerHTML = montarChipsUeps(
    uepsEscolhidas,
    UEPS_CACHE,
    function(uepId) { return acaoAttr('click', 'removerUepNovoAcesso', [uepId]); },
    function() { return acaoAttr('change', 'adicionarUepNovoAcesso', [EL]); }
  );
}

function removerUepNovoAcesso(uepId) {
  novoAcessoUepIds = novoAcessoUepIds.filter(function(id) { return id !== uepId; });
  renderizarChipsNovoAcesso();
}

function adicionarUepNovoAcesso(selectEl) {
  var novoId = Number(selectEl.value);
  if (!novoId) return;
  if (novoAcessoUepIds.indexOf(novoId) === -1) novoAcessoUepIds.push(novoId);
  renderizarChipsNovoAcesso();
}

/* Chamado ao trocar o <select> de perfil de um integrante da equipe —
   PATCH /users/:id. Só existe aqui dentro (tela "Minha Equipe"), então o
   <select> já vem restrito a Aluno/Técnico/Estagiário (ver
   buildEquipeRoleOptions) — não dá pra promover ninguém a Professor ou
   Diretoria por essa tela. */
function alterarPerfilEquipe(userId, novoRoleFrontend) {
  var backendRole = ROLE_MAP[novoRoleFrontend] || 'ALUNO';
  apiFetch('/users/' + userId, {
    method: 'PATCH',
    // ativo:true junto com o role: mesmo raciocínio do Controle de Acesso —
    // trocar o perfil de alguém aqui já é o Professor decidindo dar acesso
    // com aquele perfil, então libera na mesma tacada (ver histórico dessa
    // decisão no Controle de Acesso, seção 9).
    body: JSON.stringify({ role: backendRole, ativo: true })
  }).then(function() {
    renderMinhaEquipe();
    mostrarToast('Perfil atualizado.');
  }).catch(function(err) {
    alert('Erro ao alterar perfil: ' + err.message);
    renderMinhaEquipe(); // desfaz visualmente a troca no <select>
  });
}

/* "desativar" no Controle de Acesso: contas não são apagadas (ADR 0021).
   A pessoa perde o acesso na hora (as sessões caem), e a conta, com o que ela
   registrou, fica no sistema para ser reativada pelo link "ativar". */
function desativarAcesso(userId) {
  var usuario = USERS.find(function(u) { return u.id === userId; });
  var quem = usuario ? (usuario.nome + ' (' + usuario.email + ')') : 'este usuário';

  confirmarAcao({
    titulo: 'Desativar acesso',
    mensagem: 'Desativar o acesso de ' + quem + '? A pessoa sai do sistema na hora. A conta e o que ela registrou continuam guardados, e você pode reativá-la depois.',
    confirmar: 'Desativar'
  }).then(function(ok) {
    if (!ok) return;
    apiFetch('/users/' + userId, { method: 'PATCH', body: JSON.stringify({ ativo: false }) }).then(function() {
      renderControleAcesso();
      mostrarToast('Acesso desativado.');
    }).catch(function(err) {
      alert('Erro ao desativar acesso: ' + err.message);
    });
  });
}

/* onsubmit do formulário "Conceder novo acesso" (Diretoria) — POST /users.
   Perfil é sempre PROFESSOR aqui: a Diretoria não cadastra Aluno/Técnico/
   Estagiário diretamente, quem faz isso é o próprio Professor na aba
   "Minha Equipe" (ver concederAcessoEquipe, seção 13). uepIds é opcional:
   dá pra conceder o acesso sem marcar nenhuma UEP ainda e fazer isso
   depois, direto na tabela (ver removerUepDoUsuario/adicionarUepAoUsuario). */
function concederAcesso() {
  hideFormError('acessoError');

  var nome = document.getElementById('naNome').value.trim();
  var email = document.getElementById('naEmail').value.trim().toLowerCase();
  var senha = document.getElementById('naSenha').value;

  apiFetch('/users', {
    method: 'POST',
    body: JSON.stringify(corpoComSenhaOpcional({
      nome: nome,
      email: email,
      role: 'PROFESSOR',
      uepIds: novoAcessoUepIds
    }, senha))
  }).then(function(criado) {
    document.getElementById('novoAcessoForm').reset();
    novoAcessoUepIds = [];
    renderControleAcesso();
    mostrarToast(mensagemDeAcessoCriado(nome, email, criado, 'Acesso de Professor concedido a ' + nome + '.'));
  }).catch(function(err) {
    showFormError('acessoError', err.message);
  });
}


/* =====================================================================
   13. MINHA EQUIPE (aba exclusiva do Professor)
   O Professor cadastra e gerencia só os próprios Aluno/Técnico/Estagiário.
   professor_id é sempre implícito (vem do token, nunca do corpo). uep_id
   também não é livre: o Professor escolhe, no formulário, em QUAL das
   SUAS UEPs (professor_ueps) a pessoa entra — o backend valida que essa
   UEP está mesmo no conjunto dele antes de aceitar (users.policy.js +
   users.service.js -> escolherUepDaEquipe). Ver também users.routes.js
   (GET/POST/PATCH /users liberado pra PROFESSOR, escopado à
   própria equipe) e migrations 006/007.
   ===================================================================== */

/* Perfis que um Professor pode atribuir a alguém da própria equipe —
   só esses três, nunca Professor nem Diretoria. */
var PAPEIS_EQUIPE = ['aluno', 'tecnico', 'estagiario'];

function buildEquipeRoleOptions(selecionado) {
  var html = '';
  PAPEIS_EQUIPE.forEach(function(key) {
    html += '<option value="' + key + '"' + (key === selecionado ? ' selected' : '') + '>' + ROLES[key].label + '</option>';
  });
  return html;
}

/* =====================================================================
   13B. TODAS AS CONTAS (aba exclusiva do administrador geral)
   GET /users devolve, para o administrador geral, os Professores e as
   equipes de todos eles, com professor_nome e uep_nome. Daqui ele ativa
   (aprova) e desativa contas, troca o perfil de quem é de equipe e move a
   pessoa para a equipe e a UEP de outro Professor (PATCH /users/:id).
   ===================================================================== */
var CONTAS = [];
var contaMovendoId = null;

function renderContas() {
  var tbody = document.getElementById('tabelaContas');
  tbody.innerHTML = '<tr><td colspan="7">Carregando…</td></tr>';
  apiFetch('/users').then(function(lista) {
    CONTAS = lista || [];
    preencherFiltroProfessores();
    filtrarContas();
  }).catch(function(err) {
    tbody.innerHTML = '<tr><td colspan="7" class="u-texto-erro">Erro ao carregar as contas: ' + escaparHtml(err.message) + '</td></tr>';
  });
}

function professoresDasContas() {
  return CONTAS.filter(function(u) { return u.role === 'PROFESSOR'; });
}

function preencherFiltroProfessores() {
  var sel = document.getElementById('contasFiltroProfessor');
  var atual = sel.value;
  sel.innerHTML = '<option value="">Todos os Professores</option><option value="sem">Sem Professor</option>' +
    professoresDasContas().map(function(p) {
      return '<option value="' + p.id + '"' + (String(p.id) === atual ? ' selected' : '') + '>' + escaparHtml(p.nome) + '</option>';
    }).join('');
  if (atual === 'sem') sel.value = 'sem';
}

function contaPassaNoFiltro(u, filtros) {
  if (filtros.perfil && u.role !== filtros.perfil) return false;
  if (filtros.status === 'pedidos' && u.pedido_status !== 'PENDENTE') return false;
  if (filtros.status === 'pendentes' && u.ativo !== false) return false;
  if (filtros.status === 'ativos' && u.ativo === false) return false;
  if (filtros.status === 'primeiro' && !(u.ativo !== false && u.sem_senha)) return false;
  if (filtros.professor === 'sem' && (u.role === 'PROFESSOR' || u.professor_id != null)) return false;
  if (filtros.professor && filtros.professor !== 'sem' && String(u.professor_id) !== filtros.professor) return false;
  if (filtros.busca && (u.nome + ' ' + u.email).toLowerCase().indexOf(filtros.busca) < 0) return false;
  return true;
}

function filtrarContas() {
  var filtros = {
    busca: document.getElementById('contasBusca').value.trim().toLowerCase(),
    perfil: document.getElementById('contasFiltroPerfil').value,
    status: document.getElementById('contasFiltroStatus').value,
    professor: document.getElementById('contasFiltroProfessor').value
  };
  var inativas = CONTAS.filter(function(u) { return u.ativo === false; }).length;
  var pedidos = CONTAS.filter(function(u) { return u.pedido_status === 'PENDENTE'; }).length;
  document.getElementById('contasResumo').innerHTML =
    '<b>' + CONTAS.length + '</b> conta(s) · <b>' + professoresDasContas().length + '</b> Professor(es) · ' +
    '<b>' + pedidos + '</b> pedido(s) de acesso · <b>' + inativas + '</b> inativa(s) (aguardando aprovação ou desativadas)';

  var linhas = CONTAS.filter(function(u) { return contaPassaNoFiltro(u, filtros); }).map(linhaDaConta).join('');
  document.getElementById('tabelaContas').innerHTML = linhas || '<tr><td colspan="7">Nenhuma conta com esses filtros.</td></tr>';
}

function linhaDaConta(u) {
  var deEquipe = u.role !== 'PROFESSOR';
  var perfilFront = ROLE_MAP_REVERSE[u.role] || 'aluno';
  var perfil = deEquipe
    ? '<select class="fake-select select-perfil" aria-label="Perfil de ' + escaparHtml(u.nome) + '"' +
        acaoAttr('change', 'alterarPerfilConta', [u.id, VALOR]) + '>' + buildEquipeRoleOptions(perfilFront) + '</select>'
    : roleBadge(perfilFront);
  var uep = deEquipe
    ? escaparHtml(u.uep_nome || '—')
    : '<span class="contas-uep-lista">' + escaparHtml((u.ueps || []).map(function(x) { return x.nome; }).join(', ') || 'Nenhuma UEP') + '</span>';
  var pedido = u.pedido_status === 'PENDENTE';
  var status = pedido
    ? '<span class="tag tag-pedido">Pedido de acesso</span>'
    : u.ativo === false
      ? '<span class="tag tag-pendente">Inativo</span>'
      : (u.sem_senha ? '<span class="tag tag-sem-senha">Aguardando 1º acesso</span>' : '<span class="tag tag-ativo">Ativo</span>');
  var acoes = [];
  if (pedido) {
    acoes.push({ rotulo: 'aprovar', acao: 'aprovarPedido', args: [u.id] });
    acoes.push({ rotulo: 'recusar', acao: 'recusarPedido', args: [u.id], perigo: true });
  } else if (u.ativo === false && !deEquipe) {
    acoes.push({ rotulo: 'aprovar', acao: 'abrirAprovarProfessor', args: [u.id] });
  } else if (u.ativo === false) {
    acoes.push({ rotulo: 'ativar', acao: 'ativarConta', args: [u.id] });
  }
  if (deEquipe) acoes.push({ rotulo: 'mover', acao: 'abrirMoverConta', args: [u.id] });
  if (u.ativo !== false && u.sem_senha) acoes.push({ rotulo: 'reenviar convite', acao: 'reenviarConvite', args: [u.id] });
  if (u.ativo !== false) acoes.push({ rotulo: 'desativar', acao: 'desativarConta', args: [u.id], perigo: true });
  return '<tr>' +
      '<td>' + escaparHtml(u.nome) + '</td>' +
      '<td>' + escaparHtml(u.email) + '</td>' +
      '<td>' + perfil + '</td>' +
      '<td>' + (deEquipe ? escaparHtml(u.professor_nome || 'Sem Professor') + (pedido ? ' <small>(pedido)</small>' : '') : '—') + '</td>' +
      '<td>' + uep + '</td>' +
      '<td>' + status + '</td>' +
      '<td>' + acoesDaLinha(acoes) + '</td>' +
    '</tr>';
}

function contaPorId(id) {
  return CONTAS.filter(function(u) { return Number(u.id) === Number(id); })[0];
}

function alterarPerfilConta(id, novoPerfilFront) {
  apiFetch('/users/' + Number(id), { method: 'PATCH', body: JSON.stringify({ role: ROLE_MAP[novoPerfilFront] }) }).then(function() {
    mostrarToast('Perfil alterado para ' + ROLES[novoPerfilFront].label + '.');
    renderContas();
  }).catch(function(err) {
    alert('Erro ao alterar o perfil: ' + err.message);
    renderContas(); // desfaz a troca no <select>
  });
}

/* "ativar": aprova a conta que aguarda aprovação ou reativa a desativada */
function ativarConta(id) {
  var u = contaPorId(id);
  apiFetch('/users/' + Number(id), { method: 'PATCH', body: JSON.stringify({ ativo: true }) }).then(function() {
    mostrarToast((u ? u.nome : 'Conta') + ' ativada.');
    renderContas();
  }).catch(function(err) {
    alert('Erro ao ativar: ' + err.message);
  });
}

function desativarConta(id) {
  var u = contaPorId(id);
  if (!u) return;
  confirmarAcao({
    titulo: 'Desativar conta',
    mensagem: 'Desativar ' + u.nome + ' (' + u.email + ')? A pessoa sai do sistema na hora. A conta e o que ela registrou continuam guardados, e dá para ativá-la depois.',
    confirmar: 'Desativar'
  }).then(function(ok) {
    if (!ok) return;
    apiFetch('/users/' + Number(id), { method: 'PATCH', body: JSON.stringify({ ativo: false }) }).then(function() {
      mostrarToast(u.nome + ' desativado(a).');
      renderContas();
    }).catch(function(err) {
      alert('Erro ao desativar: ' + err.message);
    });
  });
}

/* "aprovar" um Professor inativo (entrou pelo Google ou foi desativado):
   escolhe as UEPs dele (GET /ueps) e POST /users/:id/aprovar { uepIds }. */
var contaAprovandoId = null;

function abrirAprovarProfessor(id) {
  var u = contaPorId(id);
  if (!u) return;
  contaAprovandoId = u.id;
  hideFormError('aprovarProfError');
  document.getElementById('aprovarProfQuem').textContent = u.nome + ' (' + u.email + ') entra como Professor nas UEPs marcadas.';
  var caixa = document.getElementById('aprovarProfUeps');
  caixa.innerHTML = 'Carregando…';
  abrirDlg('modalAprovarProfessor');
  var atuais = (u.ueps || []).map(function(x) { return Number(x.id); });
  apiFetch('/ueps').then(function(ueps) {
    caixa.innerHTML = (ueps || []).map(function(x) {
      return '<label><input type="checkbox" value="' + x.id + '"' + (atuais.indexOf(Number(x.id)) >= 0 ? ' checked' : '') + '> ' + escaparHtml(x.nome) + '</label>';
    }).join('') || 'Nenhuma UEP cadastrada.';
  }).catch(function(err) {
    caixa.innerHTML = '';
    showFormError('aprovarProfError', err.message);
  });
}

function fecharAprovarProfessor() { fecharDlg('modalAprovarProfessor'); }

function salvarAprovarProfessor() {
  hideFormError('aprovarProfError');
  var marcadas = Array.prototype.map.call(
    document.querySelectorAll('#aprovarProfUeps input:checked'), function(el) { return Number(el.value); });
  if (!marcadas.length) {
    showFormError('aprovarProfError', 'Marque pelo menos uma UEP.');
    return;
  }
  var botao = document.getElementById('btnAprovarProf');
  botao.disabled = true;
  apiFetch('/users/' + Number(contaAprovandoId) + '/aprovar', { method: 'POST', body: JSON.stringify({ uepIds: marcadas }) }).then(function(r) {
    fecharAprovarProfessor();
    mostrarToast((r && r.nome ? r.nome : 'Professor') + ' aprovado(a).' + (r && r.conviteEnviado ? ' Enviamos por e-mail o link para criar a senha.' : ''));
    renderContas();
  }).catch(function(err) {
    showFormError('aprovarProfError', err.message);
  }).finally(function() {
    botao.disabled = false;
  });
}

function abrirMoverConta(id) {
  var u = contaPorId(id);
  if (!u) return;
  contaMovendoId = u.id;
  hideFormError('moverContaError');
  document.getElementById('moverContaQuem').textContent = u.nome + ' (' + u.email + ') está ' +
    (u.professor_nome ? 'na equipe de ' + u.professor_nome + (u.uep_nome ? ', UEP ' + u.uep_nome : '') : 'sem Professor') + '.';
  var ativos = professoresDasContas().filter(function(p) { return p.ativo !== false; });
  document.getElementById('moverProfessor').innerHTML = ativos.map(function(p) {
    return '<option value="' + p.id + '"' + (Number(p.id) === Number(u.professor_id) ? ' selected' : '') + '>' + escaparHtml(p.nome) + '</option>';
  }).join('') || '<option value="">Nenhum Professor ativo</option>';
  atualizarUepsMover();
  abrirDlg('modalMoverConta');
}

function fecharMoverConta() { fecharDlg('modalMoverConta'); }

/* UEPs do Professor escolhido: a pessoa só pode ficar numa delas */
function atualizarUepsMover() {
  var u = contaPorId(contaMovendoId);
  var prof = contaPorId(document.getElementById('moverProfessor').value);
  var ueps = prof ? (prof.ueps || []) : [];
  document.getElementById('moverUep').innerHTML = ueps.map(function(x) {
    return '<option value="' + x.id + '"' + (u && Number(x.id) === Number(u.uep_id) ? ' selected' : '') + '>' + escaparHtml(x.nome) + '</option>';
  }).join('') || '<option value="">Esse Professor não tem UEP</option>';
}

function salvarMoverConta() {
  hideFormError('moverContaError');
  var professorId = document.getElementById('moverProfessor').value;
  var uepId = document.getElementById('moverUep').value;
  if (!professorId || !uepId) {
    showFormError('moverContaError', 'Escolha um Professor com pelo menos uma UEP.');
    return;
  }
  var botao = document.getElementById('btnSalvarMover');
  botao.disabled = true;
  apiFetch('/users/' + Number(contaMovendoId), {
    method: 'PATCH',
    body: JSON.stringify({ professorId: Number(professorId), uepId: Number(uepId) })
  }).then(function(atualizada) {
    var prof = contaPorId(professorId);
    fecharMoverConta();
    mostrarToast((atualizada && atualizada.nome ? atualizada.nome : 'A pessoa') + ' agora está na equipe de ' + (prof ? prof.nome : 'outro Professor') + '.');
    renderContas();
  }).catch(function(err) {
    showFormError('moverContaError', err.message);
  }).finally(function() {
    botao.disabled = false;
  });
}

/* Repinta a tabela "Minha Equipe" — GET /users?professorId=<eu mesmo> —
   e, junto, recarrega as UEPs do próprio Professor (GET /users/me) pra
   popular o <select> de UEP do formulário "Adicionar integrante": um
   Professor com mais de uma UEP escolhe em qual delas a pessoa entra; com
   só uma, o <select> já fica com essa única opção. */
function renderMinhaEquipe() {
  var tbody = document.getElementById('tabelaEquipe');
  tbody.innerHTML = '<tr><td colspan="6">Carregando…</td></tr>';

  Promise.all([
    apiFetch('/users?professorId=' + currentUser.id),
    apiFetch('/users/me')
  ]).then(function(results) {
    var usuarios = results[0] || [];
    var me = results[1] || {};
    EQUIPE = usuarios || [];
    MINHA_UEPS = me.ueps || [];

    var eqSetorEl = document.getElementById('eqSetor');
    if (eqSetorEl) {
      eqSetorEl.innerHTML = MINHA_UEPS.length
        ? montarOpcoesSetor(MINHA_UEPS, MINHA_UEPS.length === 1 ? MINHA_UEPS[0].id : null)
        : '<option value="">Nenhuma UEP liberada ainda</option>';
    }

    renderPedidosEquipe(EQUIPE.filter(function(u) { return u.pedido_status === 'PENDENTE'; }));

    var linhas = '';
    EQUIPE.filter(function(u) { return u.pedido_status !== 'PENDENTE'; }).forEach(function (u) {
      var roleFrontend = ROLE_MAP_REVERSE[u.role] || 'aluno';
      linhas +=
        '<tr>' +
          '<td>' + escaparHtml(u.nome) + '</td>' +
          '<td>' + escaparHtml(u.email) + '</td>' +
          '<td>' + roleBadge(roleFrontend) + '</td>' +
          '<td><select class="fake-select select-perfil"' + acaoAttr('change', 'alterarPerfilEquipe', [u.id, VALOR]) + '>' +
                buildEquipeRoleOptions(roleFrontend) +
              '</select></td>' +
          '<td>' + statusAcessoBadge(u, 'reativarMembroEquipe') + '</td>' +
          '<td>' + acoesDaLinha([{ rotulo: 'editar', acao: 'abrirModalEquipe', args: [u.id] }].concat(u.ativo === false ? [] : [
              { rotulo: 'desativar', acao: 'desativarMembroEquipe', args: [u.id], perigo: true }
            ])) + '</td>' +
        '</tr>';
    });
    tbody.innerHTML = linhas || '<tr><td colspan="6">Nenhum integrante na equipe ainda.</td></tr>';
  }).catch(function(err) {
    tbody.innerHTML = '<tr><td colspan="6" class="u-texto-erro">Erro ao carregar equipe: ' + escaparHtml(err.message) + '</td></tr>';
  });
}

/* Pedidos de acesso (estudante que entrou pelo Google e escolheu este
   Professor): aprovar com o perfil escolhido ou recusar. */
function renderPedidosEquipe(pedidos) {
  document.getElementById('pedidosEquipe').classList.toggle('hidden', pedidos.length === 0);
  document.getElementById('tabelaPedidos').innerHTML = pedidos.map(function(u) {
    return '<tr>' +
        '<td>' + escaparHtml(u.nome) + '</td>' +
        '<td>' + escaparHtml(u.email) + '</td>' +
        '<td>' + escaparHtml(nomeDaUepDoPedido(u)) + '</td>' +
        '<td>' + formatarDataBR(u.pedido_em) + '</td>' +
        '<td><select class="fake-select select-perfil" id="pedidoPerfil-' + Number(u.id) + '" aria-label="Perfil de ' + escaparHtml(u.nome) + '">' +
          buildEquipeRoleOptions('aluno') + '</select></td>' +
        '<td>' + acoesDaLinha([
            { rotulo: 'aprovar', acao: 'aprovarPedido', args: [u.id] },
            { rotulo: 'recusar', acao: 'recusarPedido', args: [u.id], perigo: true }
          ]) + '</td>' +
      '</tr>';
  }).join('');
}

function nomeDaUepDoPedido(u) {
  if (u.uep_nome) return u.uep_nome;
  var uep = (MINHA_UEPS || []).filter(function(x) { return Number(x.id) === Number(u.uep_id); })[0];
  return uep ? uep.nome : '—';
}

function contaDaTela(id) {
  var lista = currentRole === 'professor' ? EQUIPE : CONTAS;
  return lista.filter(function(u) { return Number(u.id) === Number(id); })[0];
}

function recarregarTelaDeContas() {
  if (currentRole === 'professor') renderMinhaEquipe();
  else renderContas();
}

/* "aprovar": POST /users/:id/aprovar. Na Minha Equipe vai o perfil escolhido
   na linha; em Todas as Contas, o perfil atual da conta. */
function aprovarPedido(id) {
  var u = contaDaTela(id);
  var sel = document.getElementById('pedidoPerfil-' + Number(id));
  var corpo = sel ? { role: ROLE_MAP[sel.value] } : {};
  apiFetch('/users/' + Number(id) + '/aprovar', { method: 'POST', body: JSON.stringify(corpo) }).then(function(r) {
    var nome = u ? u.nome : 'A pessoa';
    mostrarToast(nome + ' aprovado(a).' + (r && r.conviteEnviado ? ' Enviamos por e-mail o link para criar a senha.' : ''));
    recarregarTelaDeContas();
  }).catch(function(err) {
    alert('Erro ao aprovar: ' + err.message);
  });
}

function recusarPedido(id) {
  var u = contaDaTela(id);
  if (!u) return;
  confirmarAcao({
    titulo: 'Recusar pedido',
    mensagem: 'Recusar o pedido de ' + u.nome + ' (' + u.email + ')? A pessoa recebe um aviso e pode pedir de novo ao Professor certo.',
    confirmar: 'Recusar'
  }).then(function(ok) {
    if (!ok) return;
    apiFetch('/users/' + Number(id) + '/recusar', { method: 'POST' }).then(function() {
      mostrarToast('Pedido de ' + u.nome + ' recusado.');
      recarregarTelaDeContas();
    }).catch(function(err) {
      alert('Erro ao recusar: ' + err.message);
    });
  });
}

/* "desativar" numa linha da equipe: contas não são apagadas (ADR 0021).
   Pede confirmação, como no Controle de Acesso; a conta pode ser reativada. */
function desativarMembroEquipe(userId) {
  var usuario = EQUIPE.find(function(u) { return u.id === userId; });
  var quem = usuario ? (usuario.nome + ' (' + usuario.email + ')') : 'este integrante';

  confirmarAcao({
    titulo: 'Desativar integrante',
    mensagem: 'Desativar ' + quem + '? A pessoa sai do sistema na hora. A conta e o que ela registrou continuam guardados, e você pode reativá-la depois.',
    confirmar: 'Desativar'
  }).then(function(ok) {
    if (!ok) return;
    apiFetch('/users/' + userId, { method: 'PATCH', body: JSON.stringify({ ativo: false }) }).then(function() {
      renderMinhaEquipe();
      mostrarToast('Integrante desativado.');
    }).catch(function(err) {
      alert('Erro ao desativar integrante: ' + err.message);
    });
  });
}

/* "ativar" na Minha Equipe: a conta desativada volta a entrar. */
function reativarMembroEquipe(userId) {
  apiFetch('/users/' + userId, { method: 'PATCH', body: JSON.stringify({ ativo: true }) }).then(function() {
    renderMinhaEquipe();
    mostrarToast('Integrante reativado.');
  }).catch(function(err) {
    alert('Erro ao reativar integrante: ' + err.message);
  });
}

/* onsubmit do formulário "Adicionar integrante" — POST /users.
   Não manda professorId no corpo de propósito: é sempre decidido pelo
   backend a partir de quem está logado (o token), nunca do que o cliente
   manda. uepId aqui é só "em qual UEP MINHA (do professor logado) essa
   pessoa entra" — o backend valida que é mesmo uma UEP que este professor
   tem acesso antes de aceitar (ver users.service.js -> escolherUepDaEquipe). */
function concederAcessoEquipe() {
  hideFormError('equipeError');

  var nome = document.getElementById('eqNome').value.trim();
  var email = document.getElementById('eqEmail').value.trim().toLowerCase();
  var roleFrontend = document.getElementById('eqRole').value;
  var senha = document.getElementById('eqSenha').value;
  var uepId = document.getElementById('eqSetor').value;
  var backendRole = ROLE_MAP[roleFrontend] || 'ALUNO';

  if (!uepId) {
    showFormError('equipeError', 'Selecione em qual das suas UEPs essa pessoa vai entrar.');
    return;
  }

  apiFetch('/users', {
    method: 'POST',
    body: JSON.stringify(corpoComSenhaOpcional({ nome: nome, email: email, role: backendRole, uepId: Number(uepId) }, senha))
  }).then(function(criado) {
    document.getElementById('novaEquipeForm').reset();
    renderMinhaEquipe();
    mostrarToast(mensagemDeAcessoCriado(nome, email, criado, nome + ' adicionado(a) à equipe.'));
  }).catch(function(err) {
    showFormError('equipeError', err.message);
  });
}


/* =====================================================================
   10. SESSÃO — entrar no app / sair
   ===================================================================== */

/* Aplica as regras de visibilidade de aba descritas lá na SEÇÃO 1 (junto de ROLES.diretoria):
   - Diretoria: esconde .op-only (Painel / Rebanho / Estoque), mostra .admin-only
     (Relatórios + Controle de Acesso)
   - Demais perfis: mostra .op-only, esconde .admin-only
   - Notas Fiscais nunca é escondida (não tem nenhuma dessas duas classes) */
function toggleTabsByRole() {
  var isDiretoria = ehPerfilDiretoria();
  var isProfessor = currentRole === 'professor';
  document.querySelectorAll('.op-only').forEach(function (el) {
    el.classList.toggle('hidden', isDiretoria);
  });
  document.querySelectorAll('.admin-only').forEach(function (el) {
    el.classList.toggle('hidden', !isDiretoria);
  });
  document.querySelectorAll('.professor-only').forEach(function (el) {
    el.classList.toggle('hidden', !isProfessor);
  });
  document.querySelectorAll('.geral-only').forEach(function (el) {
    el.classList.toggle('hidden', currentRole !== 'admingeral');
  });
}

/* Chamada ao final do login + seleção de setor. O nome e o perfil exibidos
   vêm de currentUser, preenchido com o usuário devolvido pela API. */
function enterApp() {
  sessaoJaExpirada = false; // entrou de novo: a próxima expiração volta a ser tratada
  currentUser = currentUser || getUser();
  var displayName = currentUser && currentUser.nome ? currentUser.nome.split(' ')[0] : 'Usuário';
  displayName = displayName.charAt(0).toUpperCase() + displayName.slice(1);

  document.getElementById('headerUserName').textContent = displayName;
  document.getElementById('menuUserName').textContent = displayName;
  document.getElementById('menuUserRole').textContent = ROLES[currentRole] ? ROLES[currentRole].label : currentRole;
  document.getElementById('heroGreeting').textContent = 'Bem-vindo(a) de volta, ' + displayName;

  toggleTabsByRole();
  renderSetor();
  if (!ehPerfilDiretoria()) renderEstoque();
  if (ehPerfilDiretoria()) { renderControleAcesso(); renderRelatorios(); }
  if (ehPerfilDiretoria() || currentRole === 'professor') renderDocumentos();
  if (currentRole === 'professor') renderMinhaEquipe();
  if (currentRole === 'admingeral') renderContas();

  document.getElementById('authFlow').classList.add('hidden');
  reveal(document.getElementById('app'));

  // Diretoria não tem aba "Painel" — abre direto em Notas Fiscais.
  // Os demais perfis abrem normalmente no Painel.
  var telaInicial = (ehPerfilDiretoria()) ? 'notas' : 'painel';
  go(telaInicial, { currentTarget: document.getElementById('tab-' + telaInicial) });
}

/* Botão "Sair da conta" no menu do usuário */
function logout() {
  // o cookie é HttpOnly: só a API consegue apagá-lo (e encerrar a sessão lá)
  apiFetch('/auth/logout', { method: 'POST' }).catch(function() {});
  limparSessaoNaTela();
}

/* Esquece a conta que saiu e volta para o login (Sair ou sessão vencida) */
function limparSessaoNaTela() {
  clearUser();
  esquecerSetorGuardado();

  document.getElementById('userMenu').classList.remove('show');
  document.getElementById('app').classList.add('hidden');
  reveal(document.getElementById('authFlow'));

  // calendário e documentos são da conta que saiu — não podem aparecer para a próxima
  CAL_ATIVIDADES = []; CAL_ANIMAIS = []; CAL_ANIMAIS_UEP = null;
  DOCUMENTOS_CACHE = [];
  UNIR_SELECAO = [];
  currentUser = null;
  currentRole = '';
  currentSetor = '';
  currentSetorNome = '';
  currentPage = 1;

  showAuth('auth-login');
  document.getElementById('loginForm').reset();
  hideFormError('loginError');
  ajustarLoginPorEmail();
}


/* =====================================================================
   11. INICIALIZAÇÃO
   ===================================================================== */
// buildSetorGrid() NAO e chamado aqui: ele bate em GET /ueps, que exige token.
// E chamado dentro de handleLogin, apos a autenticacao.
// eqRole (formulário "Adicionar integrante" da aba Minha Equipe) é populado
// aqui porque é estático — sempre as mesmas 3 opções, não depende de fetch
// nenhum. Os chips de UEP (naSetorChips), por outro lado, só são montados
// dentro de renderControleAcesso(), porque a lista de UEPs vem de GET
// /ueps (precisa de token).
document.getElementById('eqRole').innerHTML = buildEquipeRoleOptions(null);

/* =====================================================================
   12. MODAL DE ANIMAL (cadastro, visualização e edição)
   O mesmo modal serve para os dois fluxos:
   - abrirModalAnimal(): modo "Novo Animal" (formulário vazio, POST ao salvar)
   - verAnimal(id): modo "Detalhes do Animal" (busca na API, PATCH ao salvar)
   ===================================================================== */

// guarda o que estava com foco antes de abrir o modal, pra devolver o foco
// pra lá quando fechar (importante pra quem navega só com teclado)
var elementoAntesDoModal = null;

function focarPrimeiroCampoModal() {
  var campo = document.getElementById('anBrinco');
  if (campo) campo.focus();
}

function abrirModalAnimal() {
  animalEditandoId = null;
  elementoAntesDoModal = document.activeElement;
  document.getElementById('formAnimal').reset();
  document.getElementById('modalAnimalTitulo').textContent = 'Novo Animal';
  document.getElementById('btnSalvarAnimal').textContent = 'Salvar';
  document.getElementById('btnRemoverAnimal').style.display = 'none';
  document.getElementById('modalAnimal').style.display = 'flex';
  focarPrimeiroCampoModal();
}

/* Chamada ao clicar em "ver" numa linha da tabela — GET /ueps/:uep/animais/:id
   e preenche o mesmo formulário do cadastro, só que em modo edição. */
function verAnimal(id) {
  elementoAntesDoModal = document.activeElement;

  apiFetch('/ueps/' + currentSetor + '/animais/' + id).then(function(animal) {
    animalEditandoId = animal.id;

    document.getElementById('anBrinco').value   = animal.brinco || '';
    document.getElementById('anCategoria').value = animal.categoria || '';
    document.getElementById('anSexo').value      = animal.sexo || '';
    document.getElementById('anRaca').value      = animal.raca || '';
    // input[type=date] só aceita "AAAA-MM-DD" — corta o restante do timestamp, se vier
    document.getElementById('anNasc').value      = animal.data_nascimento ? animal.data_nascimento.slice(0, 10) : '';
    document.getElementById('anStatus').value    = animal.status_reprodutivo || 'NAO_APLICAVEL';
    document.getElementById('anObs').value       = animal.observacoes || '';

    document.getElementById('modalAnimalTitulo').textContent = 'Detalhes do Animal — ' + (animal.brinco || animal.id);
    document.getElementById('btnSalvarAnimal').textContent = 'Salvar alterações';
    document.getElementById('btnRemoverAnimal').style.display = 'inline-block';
    document.getElementById('modalAnimal').style.display = 'flex';
    focarPrimeiroCampoModal();
  }).catch(function(err) {
    alert('Erro ao carregar animal: ' + err.message);
  });
}

function fecharModalAnimal() {
  document.getElementById('modalAnimal').style.display = 'none';
  animalEditandoId = null;

  // devolve o foco pra quem abriu o modal (botão "Novo Cadastro" ou "ver" da linha)
  if (elementoAntesDoModal && typeof elementoAntesDoModal.focus === 'function') {
    elementoAntesDoModal.focus();
  }
  elementoAntesDoModal = null;
}

document.addEventListener('click', function(e) {
  var modal = document.getElementById('modalAnimal');
  if (modal && e.target === modal) fecharModalAnimal();
});

// Esc fecha o modal, e Tab/Shift+Tab ficam presos dentro dele enquanto tiver
// aberto (senão o teclado continua navegando pro resto da página por trás)
document.addEventListener('keydown', function(e) {
  var modal = document.getElementById('modalAnimal');
  if (!modal || modal.style.display !== 'flex') return;

  if (e.key === 'Escape') {
    fecharModalAnimal();
    return;
  }

  if (e.key === 'Tab') {
    var focaveis = modal.querySelectorAll('input, select, textarea, button');
    if (!focaveis.length) return;
    var primeiro = focaveis[0];
    var ultimo = focaveis[focaveis.length - 1];

    if (e.shiftKey && document.activeElement === primeiro) {
      e.preventDefault();
      ultimo.focus();
    } else if (!e.shiftKey && document.activeElement === ultimo) {
      e.preventDefault();
      primeiro.focus();
    }
  }
});

function salvarAnimal() {
  var btn = document.getElementById('btnSalvarAnimal');
  var editando = !!animalEditandoId;
  btn.disabled = true;
  btn.textContent = 'Salvando…';

  var payload = {
    brinco:             document.getElementById('anBrinco').value.trim(),
    categoria:          document.getElementById('anCategoria').value,
    sexo:               document.getElementById('anSexo').value,
    raca:               document.getElementById('anRaca').value.trim() || null,
    dataNascimento:     document.getElementById('anNasc').value || null,
    statusReprodutivo:  document.getElementById('anStatus').value,
    observacoes:        document.getElementById('anObs').value.trim() || null
  };

  var url = editando
    ? '/ueps/' + currentSetor + '/animais/' + animalEditandoId
    : '/ueps/' + currentSetor + '/animais';

  apiFetch(url, {
    method: editando ? 'PATCH' : 'POST',
    body: JSON.stringify(payload)
  }).then(function() {
    fecharModalAnimal();
    if (!editando) currentPage = 1; // animal novo entra no topo (ordem: created_at DESC)
    renderSetor();
    mostrarToast(editando ? 'Animal atualizado com sucesso.' : 'Animal cadastrado com sucesso.');
  }).catch(function(err) {
    alert('Erro ao salvar: ' + err.message);
  }).finally(function() {
    btn.disabled = false;
    btn.textContent = editando ? 'Salvar alterações' : 'Salvar';
  });
}

/* Excluir animal — da tabela ("excluir") ou de dentro do modal ("Remover animal").
   Pede confirmação antes de mandar o DELETE, já que não pode ser desfeito. */
function excluirAnimal(id, brinco) {
  confirmarAcao({
    titulo: 'Excluir animal',
    mensagem: 'Tem certeza que deseja excluir o animal ' + brinco + '? Essa ação não pode ser desfeita.',
    confirmar: 'Excluir'
  }).then(function(ok) {
    if (!ok) return;
    apiFetch('/ueps/' + currentSetor + '/animais/' + id, { method: 'DELETE' }).then(function() {
      if (document.getElementById('modalAnimal').style.display === 'flex') fecharModalAnimal();
      // apagou o último animal da última página: volta uma página
      if (document.querySelectorAll('#tabelaAnimais tr').length <= 1 && currentPage > 1) currentPage--;
      renderSetor();
      mostrarToast('Animal excluído.');
    }).catch(function(err) {
      alert('Erro ao excluir: ' + err.message);
    });
  });
}

/* Botão "Remover animal" dentro do modal (só existe no modo de edição — ver verAnimal()) */
function confirmarRemoverAnimal() {
  if (!animalEditandoId) return;
  excluirAnimal(animalEditandoId, document.getElementById('anBrinco').value || animalEditandoId);
}


/* =====================================================================
   13. PAGINAÇÃO DA TABELA DE ANIMAIS
   ===================================================================== */
function renderPaginacao(page, totalPages) {
  var box = document.getElementById('paginacaoBotoes');
  if (!box) return;

  if (totalPages <= 1) { box.textContent = ''; return; }

  var html = '<button' + acaoAttr('click', 'irParaPagina', [page - 1]) +
             (page <= 1 ? ' disabled' : '') + '>\u2039</button>';

  var inicio = Math.max(1, page - 2);
  var fim    = Math.min(totalPages, inicio + 4);
  inicio     = Math.max(1, fim - 4);

  for (var i = inicio; i <= fim; i++) {
    html += '<button' + acaoAttr('click', 'irParaPagina', [i]) +
            (i === page ? ' class="current"' : '') + '>' + i + '</button>';
  }

  html += '<button' + acaoAttr('click', 'irParaPagina', [page + 1]) +
          (page >= totalPages ? ' disabled' : '') + '>\u203A</button>';

  box.innerHTML = html;
}

function irParaPagina(page) {
  if (page < 1) return;
  currentPage = page;
  renderSetor();
}


/* =====================================================================
   14. SPRINT 17 — melhorias de uso
   14.1 janela de confirmação · 14.2 botão Voltar do navegador · 14.3 sessão
   que sobrevive ao F5 · 14.4 Meu perfil e Configurações · 14.5 editar integrante
   ===================================================================== */

/* Quem pode criar/editar/excluir dados do setor. Espelha WRITE_ROLES do backend
   (Professor e Técnico; a Diretoria não opera setor, e Aluno/Estagiário só leem). */
function podeEscrever() { return currentRole === 'professor' || currentRole === 'tecnico'; }

/* Botões de ação de uma linha de tabela: [{ rotulo, acao, args, perigo }].
   "acao" é o nome de uma função da lista ACOES (ver acaoAttr). */
function acoesDaLinha(itens) {
  return '<div class="acoes-linha">' + itens.map(function(i) {
    return '<button type="button" class="link-ver' + (i.perigo ? ' perigo' : '') + '"' +
      acaoAttr('click', i.acao, i.args) + '>' + escaparHtml(i.rotulo) + '</button>';
  }).join('') + '</div>';
}


/* ---------- 14.1 Janela de confirmação (no lugar do window.confirm do navegador) ----------
   Uso: confirmarAcao({ titulo, mensagem, confirmar, perigo }).then(function(ok) { if (ok) ... })
   O foco começa em "Cancelar" (o caminho seguro); Esc e clique fora cancelam. */
var confirmarResolver = null;
var elementoAntesDaConfirmacao = null;

function confirmarAcao(opcoes) {
  opcoes = opcoes || {};
  return new Promise(function(resolve) {
    if (confirmarResolver) confirmarResolver(false); // já havia uma aberta: cancela
    confirmarResolver = resolve;
    elementoAntesDaConfirmacao = document.activeElement;
    var perigo = opcoes.perigo !== false;
    document.getElementById('confirmarTitulo').textContent = opcoes.titulo || 'Confirmar';
    document.getElementById('confirmarTexto').textContent = opcoes.mensagem || '';
    var ok = document.getElementById('confirmarOk');
    ok.textContent = opcoes.confirmar || 'Confirmar';
    ok.classList.toggle('perigo', perigo);
    ok.classList.toggle('principal', !perigo);
    document.getElementById('confirmarIcone').classList.toggle('hidden', !perigo);
    document.getElementById('modalConfirmar').style.display = 'flex';
    document.getElementById('confirmarCancelar').focus();
  });
}

function fecharConfirmacao(resposta) {
  document.getElementById('modalConfirmar').style.display = 'none';
  var resolver = confirmarResolver;
  var volta = elementoAntesDaConfirmacao;
  confirmarResolver = null;
  elementoAntesDaConfirmacao = null;
  if (volta && typeof volta.focus === 'function' && document.body.contains(volta)) volta.focus();
  if (resolver) resolver(resposta);
}

document.addEventListener('click', function(e) {
  if (e.target.id === 'confirmarOk') fecharConfirmacao(true);
  else if (e.target.id === 'confirmarCancelar' || e.target.id === 'modalConfirmar') fecharConfirmacao(false);
});

// fase de captura: Esc/Tab valem só para esta janela, mesmo quando ela abre por cima de outro modal
document.addEventListener('keydown', function(e) {
  var modal = document.getElementById('modalConfirmar');
  if (!modal || modal.style.display !== 'flex') return;
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopImmediatePropagation();
    fecharConfirmacao(false);
  } else if (e.key === 'Tab') {
    e.preventDefault();
    var botoes = [document.getElementById('confirmarCancelar'), document.getElementById('confirmarOk')];
    var i = botoes.indexOf(document.activeElement);
    botoes[e.shiftKey ? (i <= 0 ? 1 : i - 1) : (i === 1 ? 0 : i + 1)].focus();
  }
}, true);


/* ---------- janelas simples (Meu perfil, Configurações, Editar integrante) ---------- */
var DLGS = ['modalPerfil', 'modalConfig', 'modalEquipe', 'modalInsumosExcluidos', 'modalMoverConta', 'modalAprovarProfessor'];
var elementoAntesDoDlg = null;

function abrirDlg(id) {
  elementoAntesDoDlg = document.activeElement;
  var modal = document.getElementById(id);
  modal.style.display = 'flex';
  var alvo = modal.querySelector('input:not([type=checkbox]), select') || modal.querySelector('.dlg-btn');
  if (alvo) alvo.focus();
}

function fecharDlg(id) {
  document.getElementById(id).style.display = 'none';
  if (elementoAntesDoDlg && typeof elementoAntesDoDlg.focus === 'function' && document.body.contains(elementoAntesDoDlg)) {
    elementoAntesDoDlg.focus();
  }
  elementoAntesDoDlg = null;
}

document.addEventListener('click', function(e) {
  if (DLGS.indexOf(e.target.id) >= 0) fecharDlg(e.target.id);
});

document.addEventListener('keydown', function(e) {
  DLGS.forEach(function(id) {
    var modal = document.getElementById(id);
    if (!modal || modal.style.display !== 'flex') return;
    if (e.key === 'Escape') { fecharDlg(id); return; }
    if (e.key !== 'Tab') return;
    var focaveis = modal.querySelectorAll('input, select, textarea, button');
    if (!focaveis.length) return;
    var primeiro = focaveis[0];
    var ultimo = focaveis[focaveis.length - 1];
    if (e.shiftKey && document.activeElement === primeiro) { e.preventDefault(); ultimo.focus(); }
    else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primeiro.focus(); }
  });
});


/* ---------- 14.2 Botão Voltar do navegador ----------
   Cada tela do fluxo (login, cadastro, setores) e cada aba do app tem uma rota na URL
   (#/entrar, #/setores, #/painel, #/estoque...). Navegar empilha uma entrada no histórico;
   Voltar/Avançar disparam "popstate", que só mostra a tela certa (sem empilhar de novo).
   Sem sessão, qualquer rota do app cai no login. */
var AUTH_ROTAS = { 'auth-login': 'entrar', 'auth-esqueci': 'esqueci-senha', 'auth-redefinir': 'redefinir-senha', 'auth-setor': 'setores', 'auth-pedido': 'entrar', 'auth-criar-senha': 'entrar' };
var TELA_DA_ROTA = { 'entrar': 'auth-login', 'esqueci-senha': 'auth-esqueci' }; // #/cadastro antigo cai no login
var navegandoPeloHistorico = false;

function rotaAtual() { return (location.hash || '').replace(/^#\/?/, '').split('?')[0]; }

/* token do link de recuperação de senha (#/redefinir-senha?token=...) */
function tokenDaUrl() {
  var m = /[?&]token=([^&]+)/.exec(location.hash || '');
  return m ? decodeURIComponent(m[1]) : '';
}

/* tela de login/cadastro/recuperação que uma rota pede (qualquer outra cai no login) */
function telaAuthDaRota(rota) {
  if (rota === 'redefinir-senha' && tokenDaUrl()) return 'auth-redefinir';
  return TELA_DA_ROTA[rota] || 'auth-login';
}

function registrarRota(rota, substituir) {
  if (navegandoPeloHistorico || !rota) return;
  if (rotaAtual() === rota) return;
  try {
    if (substituir) history.replaceState(null, '', '#/' + rota);
    else history.pushState(null, '', '#/' + rota);
  } catch (e) { /* sem History API: o app funciona igual, só sem o Voltar */ }
}

/* a aba da rota, se ela existir e este perfil puder vê-la */
function abaDaRota(rota) {
  var aba = rota ? document.getElementById('tab-' + rota) : null;
  return (aba && !aba.classList.contains('hidden') && document.getElementById(rota)) ? aba : null;
}

/* A rota vem do endereço (#/...): ela só é comparada com nomes fixos, nunca
   usada para achar uma função e chamá-la. Num objeto, "constructor" acharia
   um método herdado; sem busca por nome, não há chamada dinâmica (CodeQL #8). */
function renderizarAba(rota) {
  switch (rota) {
    case 'calendario': renderCalendario(true); break;
    case 'notas':
    case 'relatorios': renderDocumentos(); break;
    case 'contas': renderContas(); break;
    default: break; // as outras abas não precisam redesenhar ao abrir
  }
}

function abrirAba(rota) {
  var aba = abaDaRota(rota);
  if (!aba) return false;
  if (document.getElementById('app').classList.contains('hidden')) {
    document.getElementById('authFlow').classList.add('hidden');
    reveal(document.getElementById('app'));
  }
  go(rota, { currentTarget: aba });
  renderizarAba(rota);
  return true;
}

window.addEventListener('popstate', function() {
  navegandoPeloHistorico = true;
  try {
    var rota = rotaAtual();
    if (!currentUser) { // sem sessão: só login e recuperação de senha
      document.getElementById('app').classList.add('hidden');
      reveal(document.getElementById('authFlow'));
      var tela = telaAuthDaRota(rota);
      showAuth(tela);
      if (tela !== 'auth-redefinir') { try { history.replaceState(null, '', '#/' + AUTH_ROTAS[tela]); } catch (e) {} }
    } else if (currentSetor && abaDaRota(rota)) {
      abrirAba(rota);
    } else {
      trocarSetor(); // rota "setores", "entrar" com sessão, ou aba que não existe
      try { history.replaceState(null, '', '#/setores'); } catch (e) {}
    }
  } finally {
    navegandoPeloHistorico = false;
  }
});

/* ---------- 14.3 Sessão que sobrevive ao F5 ---------- */
function guardarSetorEscolhido() {
  try {
    localStorage.setItem('sisgep_setor', JSON.stringify({
      id: currentSetor, nome: currentSetorNome, uid: currentUser ? currentUser.id : null
    }));
  } catch (e) {}
}
function lerSetorGuardado() { try { return JSON.parse(localStorage.getItem('sisgep_setor')); } catch (e) { return null; } }
function esquecerSetorGuardado() { try { localStorage.removeItem('sisgep_setor'); } catch (e) {} }

/* Qualquer chamada da API que volte 401 com alguém logado = sessão vencida (ver apiFetch) */
var sessaoJaExpirada = false;
function sessaoExpirada() {
  if (sessaoJaExpirada) return;
  sessaoJaExpirada = true;
  limparSessaoNaTela(); // a sessão já caiu no servidor: não há o que encerrar lá
  showFormError('loginError', 'Sua sessão expirou. Entre novamente.');
}

/* Roda uma vez, quando a página carrega: se há usuário guardado, confere a sessão (cookie) com o servidor e
   devolve a pessoa ao setor e à aba em que estava (a aba vem da URL, ex.: #/estoque). */
function restaurarSessao() {
  var user = getUser();
  if (!user) { // sem sessão: só marca a URL
    var telaInicial = telaAuthDaRota(rotaAtual());
    if (telaInicial === 'auth-redefinir') { // veio pelo link do e-mail: não mexe na URL (o token está nela)
      navegandoPeloHistorico = true;
      try { showAuth(telaInicial); } finally { navegandoPeloHistorico = false; }
    } else {
      if (telaInicial !== 'auth-login') { navegandoPeloHistorico = true; try { showAuth(telaInicial); } finally { navegandoPeloHistorico = false; } }
      registrarRota(AUTH_ROTAS[telaInicial], true);
    }
    return;
  }

  // esconde o login até saber o que mostrar (senão ele "pisca" a cada F5)
  document.getElementById('authFlow').classList.add('hidden');
  currentUser = user;
  currentRole = ROLE_MAP_REVERSE[user.role] || 'aluno';
  var rotaPedida = rotaAtual();

  apiFetch('/users/me').then(function(me) {
    currentUser = { id: me.id || user.id, nome: me.nome || user.nome, email: me.email || user.email, role: me.role || user.role };
    setUser(currentUser);
    currentRole = ROLE_MAP_REVERSE[currentUser.role] || 'aluno';

    var guardado = lerSetorGuardado();
    var minhasUeps = me.ueps || [];
    var setorValido = !!(guardado && guardado.id && Number(guardado.uid) === Number(currentUser.id) &&
      (ehPerfilDiretoria() || minhasUeps.some(function(u) { return Number(u.id) === Number(guardado.id); })));

    if (setorValido) {
      navegandoPeloHistorico = true; // entrada silenciosa: não empilha nada no histórico
      try {
        currentSetor = guardado.id;
        currentSetorNome = guardado.nome;
        currentPage = 1;
        enterApp();
        if (rotaPedida) abrirAba(rotaPedida);
      } finally {
        navegandoPeloHistorico = false;
      }
      var ativa = document.querySelector('.screen.active');
      registrarRota(ativa ? ativa.id : 'painel', true);
    } else {
      registrarRota('setores', true);
      reveal(document.getElementById('authFlow'));
      entrarNaSelecaoDeSetor();
    }
  }).catch(function(err) {
    if (err && err.status === 401) return; // apiFetch já mandou para o login ("sessão expirou")
    currentUser = null;
    currentRole = '';
    reveal(document.getElementById('authFlow'));
    showAuth('auth-login');
    showFormError('loginError', 'Não foi possível reconectar ao servidor. Entre novamente.');
  });
}


/* ---------- 14.4 Meu perfil e Configurações ---------- */
function abrirModalPerfil() {
  var u = currentUser || getUser() || {};
  document.getElementById('perfilNome').textContent = u.nome || '—';
  document.getElementById('perfilEmail').textContent = u.email || '—';
  document.getElementById('perfilPerfil').textContent = ROLES[currentRole] ? ROLES[currentRole].label : (currentRole || '—');
  document.getElementById('perfilSetor').textContent = ehPerfilDiretoria() ? 'Todas as UEPs' : (currentSetorNome || '—');

  var chips = document.getElementById('perfilUeps');
  if (ehPerfilDiretoria()) {
    chips.innerHTML = '<span>Todas as UEPs</span>';
  } else {
    chips.textContent = 'Carregando…';
    apiFetch('/users/me').then(function(me) {
      var ueps = me.ueps || [];
      chips.innerHTML = ueps.length
        ? ueps.map(function(x) { return '<span>' + escaparHtml(x.nome) + '</span>'; }).join('')
        : '—';
    }).catch(function() { chips.textContent = '—'; });
  }
  abrirDlg('modalPerfil');
}
function fecharModalPerfil() { fecharDlg('modalPerfil'); }

/* ---------- Trocar a própria senha (PATCH /users/me/senha) ----------
   A API confere a senha atual, encerra as outras sessões e devolve um cookie
   novo para esta. Conta só do Google recebe 400 com a orientação de usar a
   recuperação de senha; muitas senhas atuais erradas dão 429, como no login. */
function abrirModalMinhaSenha() {
  document.getElementById('formMinhaSenha').reset();
  hideFormError('minhaSenhaError');
  fecharDlg('modalPerfil');
  abrirDlg('modalMinhaSenha');
}
function fecharModalMinhaSenha() { fecharDlg('modalMinhaSenha'); }
function salvarMinhaSenha() {
  hideFormError('minhaSenhaError');
  var atual = document.getElementById('msAtual').value;
  var nova = document.getElementById('msNova').value;
  if (nova !== document.getElementById('msNova2').value) {
    showFormError('minhaSenhaError', 'As senhas novas digitadas não conferem.');
    return;
  }
  var botao = document.getElementById('btnSalvarMinhaSenha');
  botao.disabled = true;
  apiFetch('/users/me/senha', {
    method: 'PATCH',
    body: JSON.stringify({ senhaAtual: atual, novaSenha: nova })
  }).then(function() {
    fecharModalMinhaSenha();
    mostrarToast('Senha alterada. As suas outras sessões foram encerradas.');
  }).catch(function(err) {
    showFormError('minhaSenhaError', err.message);
  }).then(function() { botao.disabled = false; });
}

/* ---------- Desativar a própria conta (PATCH /users/me/desativar) ----------
   Contas não são apagadas, só desativadas (ADR 0021). Exige a senha atual. A
   última conta ativa da Diretoria não pode se desativar (409, com a orientação
   da API). Depois do 204 a sessão já não existe. */
function abrirModalDesativarConta() {
  document.getElementById('formDesativarConta').reset();
  hideFormError('desativarContaError');
  fecharDlg('modalPerfil');
  abrirDlg('modalDesativarConta');
}
function fecharModalDesativarConta() { fecharDlg('modalDesativarConta'); }
function confirmarDesativarConta() {
  hideFormError('desativarContaError');
  var botao = document.getElementById('btnDesativarConta');
  botao.disabled = true;
  // contas não são apagadas, só desativadas (ADR 0021)
  apiFetch('/users/me/desativar', {
    method: 'PATCH',
    body: JSON.stringify({ senhaAtual: document.getElementById('dcSenha').value })
  }).then(function() {
    fecharModalDesativarConta();
    limparSessaoNaTela();
    mostrarToast('Sua conta foi desativada.');
  }).catch(function(err) {
    showFormError('desativarContaError', err.message);
  }).then(function() { botao.disabled = false; });
}

function lerConfig() {
  try {
    var c = JSON.parse(localStorage.getItem('sisgep_config'));
    return {
      porPagina: [10, 20, 50].indexOf(Number(c.porPagina)) >= 0 ? Number(c.porPagina) : 20,
      textoGrande: !!c.textoGrande
    };
  } catch (e) { return { porPagina: 20, textoGrande: false }; }
}
function aplicarConfig(cfg) {
  PAGE_SIZE = cfg.porPagina;
  document.body.classList.toggle('texto-grande', cfg.textoGrande);
}
function abrirModalConfig() {
  var cfg = lerConfig();
  document.getElementById('cfgPorPagina').value = String(cfg.porPagina);
  document.getElementById('cfgTextoGrande').checked = cfg.textoGrande;
  abrirDlg('modalConfig');
}
function fecharModalConfig() { fecharDlg('modalConfig'); }
function salvarConfig() {
  var anterior = PAGE_SIZE;
  var cfg = {
    porPagina: Number(document.getElementById('cfgPorPagina').value) || 20,
    textoGrande: document.getElementById('cfgTextoGrande').checked
  };
  try { localStorage.setItem('sisgep_config', JSON.stringify(cfg)); } catch (e) {}
  aplicarConfig(cfg);
  fecharModalConfig();
  if (cfg.porPagina !== anterior && currentSetor) { currentPage = 1; renderSetor(); }
  mostrarToast('Configurações salvas.');
}


/* ---------- 14.5 Editar integrante da equipe (Professor) ----------
   PATCH /users/:id aceita nome, role e ativo; a senha vai em PATCH /users/:id/senha { novaSenha }.
   O e-mail não é editável: o backend não aceita alterá-lo. */
var membroEditandoId = null;

function abrirModalEquipe(userId) {
  var u = EQUIPE.filter(function(x) { return Number(x.id) === Number(userId); })[0];
  if (!u) return;
  membroEditandoId = u.id;
  hideFormError('equipeEditError');
  document.getElementById('eqeNome').value = u.nome || '';
  document.getElementById('eqeEmail').textContent = u.email || '—';
  document.getElementById('eqeRole').innerHTML = buildEquipeRoleOptions(ROLE_MAP_REVERSE[u.role] || 'aluno');
  document.getElementById('eqeSenha').value = '';
  document.getElementById('eqeAtivo').checked = u.ativo !== false;
  abrirDlg('modalEquipe');
}
function fecharModalEquipe() { fecharDlg('modalEquipe'); membroEditandoId = null; }

function salvarMembroEquipe() {
  var id = membroEditandoId;
  if (!id) return;
  hideFormError('equipeEditError');
  var nome = document.getElementById('eqeNome').value.trim();
  var senha = document.getElementById('eqeSenha').value;
  if (!nome) { showFormError('equipeEditError', 'Informe o nome.'); return; }
  if (senha && senha.length < 6) { showFormError('equipeEditError', 'A senha deve ter ao menos 6 caracteres.'); return; }

  var btn = document.getElementById('btnSalvarMembro');
  btn.disabled = true;
  btn.textContent = 'Salvando…';
  apiFetch('/users/' + id, {
    method: 'PATCH',
    body: JSON.stringify({
      nome: nome,
      role: ROLE_MAP[document.getElementById('eqeRole').value] || 'ALUNO',
      ativo: document.getElementById('eqeAtivo').checked
    })
  }).then(function() {
    if (senha) return apiFetch('/users/' + id + '/senha', { method: 'PATCH', body: JSON.stringify({ novaSenha: senha }) });
  }).then(function() {
    fecharModalEquipe();
    renderMinhaEquipe();
    mostrarToast('Dados do integrante atualizados.');
  }).catch(function(err) {
    showFormError('equipeEditError', err instanceof TypeError ? 'Não foi possível falar com o servidor. Tente de novo em instantes.' : err.message);
  }).finally(function() {
    btn.disabled = false;
    btn.textContent = 'Salvar';
  });
}




/* =====================================================================
   15. ESQUECI MINHA SENHA + AJUSTES PARA CELULAR
   ===================================================================== */

/* ---------- 15.1 Esqueci minha senha ----------
   POST /auth/esqueci-senha {email}        -> o backend manda o e-mail com o link
   POST /auth/redefinir-senha {token, novaSenha} -> o link abre #/redefinir-senha?token=...
   Se o servidor ainda não tem essas rotas (404 "Rota não encontrada"), a tela explica
   o caminho alternativo: um professor/administrador redefine a senha. */
var AVISO_SEM_RECUPERACAO = 'A recuperação por e-mail ainda não está disponível neste servidor. ' +
  'Peça ao seu professor ou ao administrador para redefinir sua senha.';

function abrirEsqueciSenha() {
  var digitado = document.getElementById('loginEmail').value.trim();
  hideFormError('esqueciError');
  document.getElementById('esqueciOk').classList.add('hidden');
  document.getElementById('esqueciForm').classList.remove('hidden');
  if (digitado) document.getElementById('esqueciEmail').value = digitado;
  showAuth('auth-esqueci');
  document.getElementById('esqueciEmail').focus();
}

function handleEsqueciSenha(e) {
  e.preventDefault();
  hideFormError('esqueciError');
  var email = document.getElementById('esqueciEmail').value.trim();
  if (!email) { showFormError('esqueciError', 'Informe o e-mail da sua conta.'); return; }

  var btn = document.getElementById('btnEsqueci');
  btn.disabled = true;
  btn.textContent = 'Enviando…';
  apiFetch('/auth/esqueci-senha', { method: 'POST', body: JSON.stringify({ email: email }) }).then(function() {
    // resposta sempre a mesma: não revela se o e-mail existe
    var ok = document.getElementById('esqueciOk');
    ok.textContent = 'Se existir uma conta com esse e-mail, enviamos um link para criar uma nova senha. Confira também a caixa de spam.';
    ok.classList.remove('hidden');
    document.getElementById('esqueciForm').classList.add('hidden');
  }).catch(function(err) {
    if (err.status === 404 && err.message === 'Rota não encontrada') showFormError('esqueciError', AVISO_SEM_RECUPERACAO);
    else if (err instanceof TypeError) showFormError('esqueciError', 'Não foi possível falar com o servidor. Tente de novo em instantes.');
    else showFormError('esqueciError', err.message);
  }).finally(function() {
    btn.disabled = false;
    btn.textContent = 'Enviar link de recuperação';
  });
}

function handleRedefinirSenha(e) {
  e.preventDefault();
  hideFormError('redefinirError');
  var senha = document.getElementById('redSenha').value;
  var senha2 = document.getElementById('redSenha2').value;
  if (senha.length < 6) { showFormError('redefinirError', 'A senha deve ter ao menos 6 caracteres.'); return; }
  if (senha !== senha2) { showFormError('redefinirError', 'As senhas não conferem.'); return; }
  var token = tokenDaUrl();
  if (!token) { showFormError('redefinirError', 'Link inválido. Peça um novo link de recuperação.'); return; }

  var btn = document.getElementById('btnRedefinir');
  btn.disabled = true;
  btn.textContent = 'Salvando…';
  apiFetch('/auth/redefinir-senha', { method: 'POST', body: JSON.stringify({ token: token, novaSenha: senha }) }).then(function() {
    document.getElementById('redefinirForm').reset();
    try { history.replaceState(null, '', '#/entrar'); } catch (x) {}
    showAuth('auth-login');
    mostrarToast('Senha alterada. Entre com a nova senha.');
  }).catch(function(err) {
    showFormError('redefinirError', err instanceof TypeError
      ? 'Não foi possível falar com o servidor. Tente de novo em instantes.'
      : err.message);
  }).finally(function() {
    btn.disabled = false;
    btn.textContent = 'Salvar nova senha';
  });
}

/* ---------- 15.2 Tabelas viram "cartões" no celular ----------
   O CSS (max-width:640px) mostra cada linha como um cartão e escreve o nome da coluna
   antes de cada valor, a partir do atributo data-label. As tabelas são montadas pelo JS
   em vários lugares, então um observador preenche o data-label sempre que o DOM muda. */
function rotularTabelas() {
  var tabelas = document.querySelectorAll('table');
  for (var t = 0; t < tabelas.length; t++) {
    var cabecalhos = tabelas[t].querySelectorAll('thead th');
    if (!cabecalhos.length) continue;
    var linhas = tabelas[t].querySelectorAll('tbody tr');
    for (var r = 0; r < linhas.length; r++) {
      var celulas = linhas[r].children;
      for (var c = 0; c < celulas.length; c++) {
        var td = celulas[c];
        if (td.hasAttribute('data-label') || td.colSpan > 1) continue;
        td.setAttribute('data-label', cabecalhos[c] ? cabecalhos[c].textContent.trim() : '');
      }
    }
  }
}

var rotuloAgendado = false;
if (window.MutationObserver) {
  new MutationObserver(function() {
    if (rotuloAgendado) return;
    rotuloAgendado = true;
    (window.requestAnimationFrame || setTimeout)(function() { rotuloAgendado = false; rotularTabelas(); });
  }).observe(document.body, { childList: true, subtree: true });
}
rotularTabelas();

/* =====================================================================
   16. AÇÕES POR data-* (CSP sem 'unsafe-inline', issue #170)
   O HTML não tem mais onclick="..."/onchange="...": com a CSP valendo, o
   navegador não executaria nenhum deles. Cada elemento diz o que fazer em
   atributos, e um único listener no documento chama a função:
     data-click / data-change / data-submit / data-enter = nome da ação
     data-args = argumentos, de dois jeitos:
       - no index.html, lista separada por vírgula: "rebanho,@event"
         (número vira número, true/false viram booleano; @el, @event, @value e @checked viram o
         elemento, o evento, o valor e o "checked" do campo);
       - no HTML montado pelo JS, JSON gerado por acaoAttr(), em que o
         elemento/valor são os marcadores EL, VALOR e MARCADO (objetos, que
         um texto vindo da API nunca consegue imitar).
   Só as funções da lista ACOES podem ser chamadas: um HTML injetado não
   consegue apontar para eval, setTimeout ou qualquer outra global.
   ===================================================================== */
var EL = { $: 'el' };
var VALOR = { $: 'value' };
var MARCADO = { $: 'checked' };

/* Atributos de ação para o HTML montado em string: ' data-click="nome" data-args="[...]"' */
function acaoAttr(evento, nome, args) {
  return ' data-' + evento + '="' + escaparHtml(nome) + '"' +
    (args && args.length ? ' data-args="' + escaparHtml(JSON.stringify(args)) + '"' : '');
}

/* Navegação pelas abas que também recarregam o conteúdo da tela */
function irParaCalendario(e) { go('calendario', e); renderCalendario(true); }
function irParaContas(e) { go('contas', e); renderContas(); }
function irParaAbaComDocumentos(id, e) { go(id, e); renderDocumentos(); }
/* Atalhos do painel: ativam a aba como se ela tivesse sido clicada */
function irParaAba(id) { go(id, { currentTarget: document.getElementById('tab-' + id) }); }
function escolherPdfsLocais() { document.getElementById('uniaoArquivosLocais').click(); }
function removerAtividadeAberta() { removerAtividade(calEditandoId); }

var ACOES = {
  // autenticação e conta
  handleLogin: handleLogin, abrirEsqueciSenha: abrirEsqueciSenha, showAuth: showAuth,
  handleEsqueciSenha: handleEsqueciSenha, handleRedefinirSenha: handleRedefinirSenha,
  selectSetor: selectSetor, trocarSetor: trocarSetor, toggleUserMenu: toggleUserMenu,
  abrirModalPerfil: abrirModalPerfil, fecharModalPerfil: fecharModalPerfil,
  abrirModalMinhaSenha: abrirModalMinhaSenha, fecharModalMinhaSenha: fecharModalMinhaSenha, salvarMinhaSenha: salvarMinhaSenha,
  abrirModalDesativarConta: abrirModalDesativarConta, fecharModalDesativarConta: fecharModalDesativarConta, confirmarDesativarConta: confirmarDesativarConta,
  abrirModalConfig: abrirModalConfig, fecharModalConfig: fecharModalConfig, salvarConfig: salvarConfig,
  logout: logout,
  // navegação
  go: go, irParaCalendario: irParaCalendario, irParaContas: irParaContas, irParaAbaComDocumentos: irParaAbaComDocumentos,
  irParaAba: irParaAba, irParaPagina: irParaPagina,
  // rebanho
  abrirModalAnimal: abrirModalAnimal, fecharModalAnimal: fecharModalAnimal, salvarAnimal: salvarAnimal,
  verAnimal: verAnimal, excluirAnimal: excluirAnimal, confirmarRemoverAnimal: confirmarRemoverAnimal,
  aplicarFiltros: aplicarFiltros, limparFiltros: limparFiltros,
  // estoque
  abrirModalInsumo: abrirModalInsumo, fecharModalInsumo: fecharModalInsumo, confirmarInsumo: confirmarInsumo,
  excluirInsumo: excluirInsumo, abrirModalMovimentacao: abrirModalMovimentacao,
  abrirInsumosExcluidos: abrirInsumosExcluidos, fecharInsumosExcluidos: fecharInsumosExcluidos,
  restaurarInsumo: restaurarInsumo, apagarMovimentacao: apagarMovimentacao,
  fecharModalMovimentacao: fecharModalMovimentacao, confirmarMovimentacao: confirmarMovimentacao,
  atualizarUnidadeMovimentacao: atualizarUnidadeMovimentacao, renderMovimentacoes: renderMovimentacoes,
  // calendário
  calMudarMes: calMudarMes, calIrParaHoje: calIrParaHoje, calAplicarFiltros: calAplicarFiltros,
  abrirModalAtividade: abrirModalAtividade, fecharModalAtividade: fecharModalAtividade,
  salvarAtividade: salvarAtividade, atualizarCamposAtividade: atualizarCamposAtividade,
  removerAtividadeAberta: removerAtividadeAberta,
  // documentos, relatórios e união de PDFs
  enviarDocumento: enviarDocumento, abrirDocumento: abrirDocumento, removerDocumento: removerDocumento,
  baixarRelatorio: baixarRelatorio, atualizarPeriodoPersonalizado: atualizarPeriodoPersonalizado,
  adicionarRelatorioNaUniao: adicionarRelatorioNaUniao, renderTabelaUniao: renderTabelaUniao,
  alternarSelecaoUniao: alternarSelecaoUniao, escolherPdfsLocais: escolherPdfsLocais,
  adicionarPdfsLocais: adicionarPdfsLocais, moverNaUniao: moverNaUniao, removerDaUniao: removerDaUniao,
  unirPdfsSelecionados: unirPdfsSelecionados,
  // controle de acesso (Diretoria) e equipe (Professor)
  concederAcesso: concederAcesso, desativarAcesso: desativarAcesso, aprovarAcesso: aprovarAcesso,
  removerUepDoUsuario: removerUepDoUsuario, adicionarUepAoUsuario: adicionarUepAoUsuario,
  removerUepNovoAcesso: removerUepNovoAcesso, adicionarUepNovoAcesso: adicionarUepNovoAcesso,
  concederAcessoEquipe: concederAcessoEquipe, abrirModalEquipe: abrirModalEquipe,
  fecharModalEquipe: fecharModalEquipe, salvarMembroEquipe: salvarMembroEquipe,
  desativarMembroEquipe: desativarMembroEquipe, reativarMembroEquipe: reativarMembroEquipe, alterarPerfilEquipe: alterarPerfilEquipe,
  reenviarConvite: reenviarConvite,
  // todas as contas (administrador geral)
  filtrarContas: filtrarContas, alterarPerfilConta: alterarPerfilConta, ativarConta: ativarConta,
  desativarConta: desativarConta, abrirMoverConta: abrirMoverConta, fecharMoverConta: fecharMoverConta,
  atualizarUepsMover: atualizarUepsMover, salvarMoverConta: salvarMoverConta,
  // pedido de acesso e aprovação
  enviarPedidoAcesso: enviarPedidoAcesso, atualizarProfessoresPedido: atualizarProfessoresPedido,
  salvarSenhaInicial: salvarSenhaInicial, aprovarPedido: aprovarPedido, recusarPedido: recusarPedido,
  abrirAprovarProfessor: abrirAprovarProfessor, fecharAprovarProfessor: fecharAprovarProfessor,
  salvarAprovarProfessor: salvarAprovarProfessor
};

/* O listener fica no documento, então e.currentTarget seria o document:
   as ações recebem um evento com currentTarget = o elemento da ação. */
function eventoDaAcao(e, el) {
  return {
    type: e.type, target: e.target, currentTarget: el, key: e.key,
    preventDefault: function() { e.preventDefault(); },
    stopPropagation: function() { e.stopPropagation(); }
  };
}

function lerArgumentosDaAcao(el, e) {
  var bruto = el.getAttribute('data-args');
  if (!bruto) return [];
  if (bruto.charAt(0) === '[') {
    var lista = JSON.parse(bruto);
    return lista.map(function(a) {
      if (a && typeof a === 'object' && a.$ === 'el') return el;
      if (a && typeof a === 'object' && a.$ === 'value') return el.value;
      if (a && typeof a === 'object' && a.$ === 'checked') return el.checked;
      return a;
    });
  }
  return bruto.split(',').map(function(t) {
    t = t.trim();
    if (t === '@el') return el;
    if (t === '@event') return eventoDaAcao(e, el);
    if (t === '@value') return el.value;
    if (t === '@checked') return el.checked;
    if (t === 'true' || t === 'false') return t === 'true';
    return /^-?\d+$/.test(t) ? Number(t) : t;
  });
}

function executarAcao(el, atributo, e) {
  var nome = el.getAttribute(atributo);
  if (!nome) return;
  if (!Object.prototype.hasOwnProperty.call(ACOES, nome)) {
    console.error('Ação desconhecida em ' + atributo + ': ' + nome);
    return;
  }
  var args;
  try { args = lerArgumentosDaAcao(el, e); } catch (erro) {
    console.error('Argumentos inválidos para a ação ' + nome, erro);
    return;
  }
  ACOES[nome].apply(el, args);
}

function elementoDaAcao(e, atributo) {
  var alvo = e.target;
  if (alvo && alvo.nodeType !== 1) alvo = alvo.parentElement;
  return alvo && alvo.closest ? alvo.closest('[' + atributo + ']') : null;
}

document.addEventListener('click', function(e) {
  var el = elementoDaAcao(e, 'data-click');
  if (el) executarAcao(el, 'data-click', e);
});
document.addEventListener('change', function(e) {
  var el = elementoDaAcao(e, 'data-change');
  if (el) executarAcao(el, 'data-change', e);
});
/* Todo formulário com data-submit não recarrega a página (antes: onsubmit="return false"
   ou event.preventDefault() no próprio atributo); a ação, se houver, roda em seguida. */
document.addEventListener('submit', function(e) {
  var form = elementoDaAcao(e, 'data-submit');
  if (!form) return;
  e.preventDefault();
  executarAcao(form, 'data-submit', e);
});
document.addEventListener('keyup', function(e) {
  if (e.key !== 'Enter') return;
  var el = elementoDaAcao(e, 'data-enter');
  if (el) executarAcao(el, 'data-enter', e);
});

/* ---------- ao carregar a página ---------- */
// versões antigas guardavam o JWT aqui; a sessão agora é o cookie HttpOnly
try { localStorage.removeItem('sisgep_token'); } catch (e) {}
carregarBotaoGoogle();
ajustarLoginPorEmail();
// ao abrir o bloco de e-mail e senha, o cursor já vai para o e-mail
document.getElementById('loginPorEmail').addEventListener('toggle', function(e) {
  if (e.target.open && !document.getElementById('loginEmail').value) document.getElementById('loginEmail').focus();
});
aplicarConfig(lerConfig());
restaurarSessao();
