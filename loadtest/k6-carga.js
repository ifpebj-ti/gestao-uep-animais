/*
 * Teste de carga com cenários de carga baixa, média e alta (#52).
 * Como rodar e a análise dos resultados: loadtest/README.md.
 *
 *   k6 run -e CENARIO=baixa loadtest/k6-carga.js
 *
 * O resumo sai no terminal e o resultado completo em loadtest/resultado-*.json
 * (fora do Git). O e-mail e a senha vêm das variáveis K6_EMAIL e K6_SENHA do terminal, para
 * não ficarem no histórico do shell. Use uma conta de leitura (Aluno): o teste
 * só faz GET, sem criar nem alterar dados.
 *
 * Cada iteração faz uma requisição, alternando entre as telas mais usadas
 * (perfil, setores, animais, censo, estoque e alertas). O login acontece uma
 * vez só, no setup: o bcrypt é caro de propósito, e o limite de tentativas
 * bloquearia logins repetidos.
 */
import http from "k6/http";
import exec from "k6/execution";
import { check } from "k6";
import { Counter } from "k6/metrics";

const BASE = __ENV.BASE_URL || "https://api.uepanimais.me";

const CENARIOS = {
  baixa: { requisicoes: 100, usuarios: 5 },
  media: { requisicoes: 1000, usuarios: 20 },
  alta: { requisicoes: 10000, usuarios: 100 },
};
const NOME = __ENV.CENARIO || "baixa";
const CENARIO = CENARIOS[NOME];
if (!CENARIO) throw new Error(`CENARIO deve ser ${Object.keys(CENARIOS).join(", ")}`);

// só as requisições da carga entram nos números, sem o login do setup
const CARGA = { fase: "carga" };

const limitadas = new Counter("respostas_429");
const errosServidor = new Counter("respostas_5xx");

const ROTAS = [
  () => "/api/users/me",
  () => "/api/ueps",
  (uep) => `/api/ueps/${uep}/animais?limit=20`,
  (uep) => `/api/animais/censo?uepId=${uep}`,
  (uep) => `/api/ueps/${uep}/insumos`,
  (uep) => `/api/ueps/${uep}/estoque/alertas`,
];
const nomeDaRota = (rota) => rota.replace(/\/\d+/g, "/:id").split("?")[0];
const NOMES = ROTAS.map((r) => nomeDaRota(r(1)));

// um limite que sempre passa, só para o k6 separar o tempo de cada rota no resumo
const porRota = {};
for (const nome of NOMES) porRota[`http_req_duration{fase:carga,rota:${nome}}`] = ["max>=0"];

export const options = {
  scenarios: {
    carga: {
      // número fixo de requisições, dividido entre os usuários simultâneos
      executor: "shared-iterations",
      vus: CENARIO.usuarios,
      iterations: CENARIO.requisicoes,
      maxDuration: "15m",
    },
  },
  thresholds: {
    "http_req_failed{fase:carga}": ["rate<0.01"],
    "http_req_duration{fase:carga}": ["p(95)<800"],
    "http_reqs{fase:carga}": ["count>=0"],
    ...porRota,
  },
  summaryTrendStats: ["avg", "min", "med", "p(90)", "p(95)", "p(99)", "max"],
};

export function setup() {
  const email = __ENV.K6_EMAIL;
  const senha = __ENV.K6_SENHA;
  if (!email || !senha) throw new Error("defina K6_EMAIL e K6_SENHA no terminal");

  const login = http.post(`${BASE}/api/auth/login`, JSON.stringify({ email, senha }), {
    headers: { "Content-Type": "application/json" },
  });
  if (login.status !== 200) throw new Error(`login falhou com status ${login.status}`);
  // o token vem no cookie de sessão (HttpOnly); aqui ele segue como Bearer
  const cookie = login.cookies["__Host-sisgep_sessao"] || login.cookies["sisgep_sessao"] || [];
  if (!cookie.length) throw new Error("o login não devolveu o cookie de sessão");
  const token = cookie[0].value;

  const ueps = http.get(`${BASE}/api/ueps`, { headers: { Authorization: `Bearer ${token}` } });
  const lista = ueps.status === 200 ? ueps.json() : [];
  const primeira = Array.isArray(lista) ? lista[0] : (lista.dados || lista.items || [])[0];
  if (!primeira) throw new Error("a conta não tem acesso a nenhuma UEP");

  return { token, uep: primeira.id };
}

export default function (dados) {
  const rota = ROTAS[exec.scenario.iterationInTest % ROTAS.length](dados.uep);
  const res = http.get(`${BASE}${rota}`, {
    headers: { Authorization: `Bearer ${dados.token}` },
    tags: { ...CARGA, rota: nomeDaRota(rota) },
  });
  check(res, { "status 200": (r) => r.status === 200 });
  if (res.status === 429) limitadas.add(1);
  if (res.status >= 500) errosServidor.add(1);
}

/** Resumo curto no terminal e o completo em loadtest/resultado-*.json, sem o token. */
export function handleSummary(data) {
  delete data.setup_data;
  const m = data.metrics;
  const valor = (nome, campo) => (m[nome] && m[nome].values[campo] !== undefined ? m[nome].values[campo] : 0);
  const ms = (v) => `${Math.round(v)} ms`;
  const quando = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");

  const linhas = [
    `Cenário ${NOME}: ${CENARIO.requisicoes} requisições, ${CENARIO.usuarios} usuários simultâneos, ${BASE}`,
    `Duração: ${(data.state.testRunDurationMs / 1000).toFixed(1)} s`,
    `Requisições feitas: ${valor("http_reqs{fase:carga}", "count")} (${valor("http_reqs{fase:carga}", "rate").toFixed(1)} por segundo)`,
    `Falhas: ${(valor("http_req_failed{fase:carga}", "rate") * 100).toFixed(2)}%` +
      ` (429: ${valor("respostas_429", "count")}, 5xx: ${valor("respostas_5xx", "count")})`,
    `Tempo de resposta: média ${ms(valor("http_req_duration{fase:carga}", "avg"))},` +
      ` mediana ${ms(valor("http_req_duration{fase:carga}", "med"))},` +
      ` p90 ${ms(valor("http_req_duration{fase:carga}", "p(90)"))},` +
      ` p95 ${ms(valor("http_req_duration{fase:carga}", "p(95)"))},` +
      ` p99 ${ms(valor("http_req_duration{fase:carga}", "p(99)"))},` +
      ` máximo ${ms(valor("http_req_duration{fase:carga}", "max"))}`,
    `Metas (falhas < 1%, p95 < 800 ms): ${Object.values(m).some((x) => x.thresholds && Object.values(x.thresholds).some((t) => !t.ok)) ? "NÃO atingidas" : "atingidas"}`,
    "Por rota (mediana / p95 / máximo):",
    ...NOMES.map((nome) => {
      const chave = `http_req_duration{fase:carga,rota:${nome}}`;
      return `  ${nome.padEnd(30)} ${ms(valor(chave, "med"))} / ${ms(valor(chave, "p(95)"))} / ${ms(valor(chave, "max"))}`;
    }),
    "",
  ];
  return {
    stdout: linhas.join("\n"),
    [`loadtest/resultado-${NOME}-${quando}.json`]: JSON.stringify(data, null, 2),
  };
}
