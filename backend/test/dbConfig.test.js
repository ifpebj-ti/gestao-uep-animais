import { test } from "node:test";
import assert from "node:assert/strict";
import { resolverSenhaDb, SENHA_DB_PADRAO, opcoesDoPool, avisarErroDoPool } from "../src/config/db.js";

test("resolverSenhaDb: em producao exige DB_PASSWORD e recusa o valor de exemplo", () => {
  assert.throws(() => resolverSenhaDb({ NODE_ENV: "production" }), /DB_PASSWORD/);
  assert.throws(() => resolverSenhaDb({ NODE_ENV: "production", DB_PASSWORD: "" }), /DB_PASSWORD/);
  assert.throws(() => resolverSenhaDb({ NODE_ENV: "production", DB_PASSWORD: SENHA_DB_PADRAO }), /DB_PASSWORD/);
  assert.equal(resolverSenhaDb({ NODE_ENV: "production", DB_PASSWORD: "s3nh4-f0rte" }), "s3nh4-f0rte");
});

test("resolverSenhaDb: fora de producao usa o padrao de desenvolvimento", () => {
  assert.equal(resolverSenhaDb({}), SENHA_DB_PADRAO);
  assert.equal(resolverSenhaDb({ NODE_ENV: "development", DB_PASSWORD: "postgres" }), "postgres");
});

test("opcoesDoPool: sem variáveis usa os padrões de desenvolvimento", () => {
  const o = opcoesDoPool({});
  assert.deepEqual(
    { host: o.host, port: o.port, database: o.database, user: o.user, password: o.password },
    { host: "db", port: 5432, database: "gestao_uep", user: "postgres", password: SENHA_DB_PADRAO }
  );
});

test("opcoesDoPool: lê host, porta, banco, usuário e senha do ambiente", () => {
  const o = opcoesDoPool({ DB_HOST: "banco", DB_PORT: "6543", DB_NAME: "uep", DB_USER: "app", DB_PASSWORD: "s3nh4" });
  assert.deepEqual(
    { host: o.host, port: o.port, database: o.database, user: o.user, password: o.password },
    { host: "banco", port: 6543, database: "uep", user: "app", password: "s3nh4" }
  );
  assert.throws(() => opcoesDoPool({ NODE_ENV: "production" }), /DB_PASSWORD/);
});

test("avisarErroDoPool: registra o erro da conexão ociosa sem lançar", (t) => {
  const erro = t.mock.method(console, "error", () => {});
  const falha = new Error("conexão encerrada pelo servidor");
  assert.doesNotThrow(() => avisarErroDoPool(falha));
  assert.deepEqual(erro.mock.calls[0].arguments, ["Erro inesperado no pool do Postgres:", falha]);
});
