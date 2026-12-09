import pg from "pg";
import "dotenv/config";
import { AsyncLocalStorage } from "node:async_hooks";

const { Pool, types } = pg;

// Colunas DATE (ex.: data_nascimento, data de movimentação) voltam como texto
// "AAAA-MM-DD". Sem isso o pg cria um Date na meia-noite do fuso do processo,
// e num servidor com fuso diferente do de Brasília a data "voltava" um dia.
types.setTypeParser(1082, (valor) => valor);

export const SENHA_DB_PADRAO = "changeme";

/*
 * Em produção a senha do banco é obrigatória e não pode ser o valor de
 * exemplo do .env.example ("changeme"): antes, sem DB_PASSWORD, a API subia
 * silenciosamente com essa senha. Fora de produção o padrão continua valendo
 * (é o mesmo do docker-compose.yml de desenvolvimento).
 */
export function resolverSenhaDb(env = process.env) {
  const senha = env.DB_PASSWORD;
  if (env.NODE_ENV === "production" && (!senha || senha === SENHA_DB_PADRAO)) {
    throw new Error(
      "DB_PASSWORD ausente ou com o valor de exemplo em produção. " +
        "Defina uma senha forte para o Postgres no .env (a mesma de POSTGRES_PASSWORD)."
    );
  }
  return senha || SENHA_DB_PADRAO;
}

/* Conexão com o Postgres. Os padrões são os do docker-compose.yml de desenvolvimento. */
export function opcoesDoPool(env = process.env) {
  return {
    host: env.DB_HOST || "db",
    port: Number(env.DB_PORT) || 5432,
    database: env.DB_NAME || "gestao_uep",
    user: env.DB_USER || "postgres",
    password: resolverSenhaDb(env),
    max: 10,
    idleTimeoutMillis: 30000,
  };
}

/* Conexão ociosa que cai (ex.: o Postgres reiniciou): sem este aviso, o erro derrubaria o processo. */
export function avisarErroDoPool(err) {
  console.error("Erro inesperado no pool do Postgres:", err);
}

export const pool = new Pool(opcoesDoPool());
pool.on("error", avisarErroDoPool);

/**
 * O que vai para o log quando uma query falha. Os VALORES dos parâmetros
 * ficam de fora: eles incluem hash de senha (users), e-mails e o conteúdo
 * inteiro dos PDFs enviados (documentos, BYTEA de até 10 MB). Basta saber a
 * query, o código do Postgres e quantos parâmetros havia.
 */
export function resumoErroSql(text, params, err) {
  return {
    text,
    params: Array.isArray(params) ? params.length : 0,
    code: err?.code,
    message: err?.message,
  };
}

/*
 * Transação em curso. Dentro de withTransaction, toda query() feita pelo
 * mesmo fluxo (inclusive nos repositories, sem receber o client) usa a
 * conexão da transação. É o que deixa a ação e o registro na auditoria
 * entrarem juntos ou não entrarem (ver executarComAuditoria).
 */
const transacaoAtual = new AsyncLocalStorage();

function executorAtual() {
  const t = transacaoAtual.getStore();
  // depois do COMMIT a conexão volta ao pool: algo disparado de dentro da
  // transação e que termine depois dela usa o pool, não essa conexão
  return t?.ativa ? t.client : pool;
}

/**
 * Helper padrão de query. Mantém o código dos repositories limpo
 * e centraliza log de erros de SQL.
 */
export async function query(text, params) {
  const start = Date.now();
  try {
    const result = await executorAtual().query(text, params);
    if (process.env.NODE_ENV === "development") {
      console.log("SQL", { text, duration: Date.now() - start, rows: result.rowCount });
    }
    return result;
  } catch (err) {
    console.error("Erro SQL:", resumoErroSql(text, params, err));
    throw err;
  }
}

/**
 * Executa um bloco de queries dentro de uma transação.
 * Uso: await withTransaction(async (client) => { ... });
 * Chamada de dentro de outra transação, usa a mesma (não abre outra).
 */
export async function withTransaction(callback) {
  const atual = transacaoAtual.getStore();
  if (atual?.ativa) return callback(atual.client);

  const client = await pool.connect();
  const transacao = { client, ativa: true };
  try {
    await client.query("BEGIN");
    const result = await transacaoAtual.run(transacao, () => callback(client));
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    transacao.ativa = false;
    client.release();
  }
}
