import { test } from "node:test";
import assert from "node:assert/strict";
import { DEMO_USERS, resolverContaSemente, erroSenhaPadraoEmProducao } from "../src/db/contasSemente.js";

const admin = DEMO_USERS.find((c) => c.role === "ADMIN");

test("resolverContaSemente: sem variavel de ambiente usa e-mail e senha padrao", () => {
  assert.deepEqual(resolverContaSemente(admin, {}), {
    email: "admin@ifpe.edu.br",
    senha: "admin123",
    usaSenhaPadrao: true,
  });
});

test("resolverContaSemente: senha da variavel de ambiente deixa de ser a padrao", () => {
  const conta = resolverContaSemente(admin, { SEED_ADMIN_EMAIL: "diretoria@ifpe.edu.br", SEED_ADMIN_PASSWORD: "f0rte-e-l0nga" });
  assert.deepEqual(conta, { email: "diretoria@ifpe.edu.br", senha: "f0rte-e-l0nga", usaSenhaPadrao: false });
});

test("resolverContaSemente: definir a senha igual a padrao continua contando como padrao", () => {
  assert.equal(resolverContaSemente(admin, { SEED_ADMIN_PASSWORD: "admin123" }).usaSenhaPadrao, true);
});

test("DEMO_USERS: uma conta por perfil", () => {
  assert.deepEqual(DEMO_USERS.map((c) => c.role).sort(), ["ADMIN", "ALUNO", "ESTAGIARIO", "PROFESSOR", "TECNICO"]);
});

test("usaSenhaPadraoPublica: só em produção, só para a conta semente com a senha padrão dela", async () => {
  const { usaSenhaPadraoPublica } = await import("../src/db/contasSemente.js");
  const prod = { NODE_ENV: "production" };
  assert.equal(usaSenhaPadraoPublica("admin@ifpe.edu.br", "admin123", prod), true);
  assert.equal(usaSenhaPadraoPublica(" Admin@IFPE.edu.br ", "admin123", prod), true);
  assert.equal(usaSenhaPadraoPublica("admin@ifpe.edu.br", "admin123", {}), false, "fora de produção libera");
  assert.equal(usaSenhaPadraoPublica("admin@ifpe.edu.br", "outra-senha", prod), false);
  assert.equal(usaSenhaPadraoPublica("admin@ifpe.edu.br", "professor123", prod), false, "senha de outra conta semente");
  assert.equal(usaSenhaPadraoPublica("qualquer@ifpe.edu.br", "admin123", prod), false);
  const comEmail = { ...prod, SEED_ADMIN_EMAIL: "diretoria@ifpe.edu.br" };
  assert.equal(usaSenhaPadraoPublica("diretoria@ifpe.edu.br", "admin123", comEmail), true);
  assert.equal(usaSenhaPadraoPublica(undefined, "admin123", prod), false);
});

test("erroSenhaPadraoEmProducao: sem conta com senha padrão, a migração segue", () => {
  assert.equal(erroSenhaPadraoEmProducao([]), null);
});

test("erroSenhaPadraoEmProducao: com senha padrão, para e diz como trocar sem o backend de pé", () => {
  const erro = erroSenhaPadraoEmProducao(["admin@ifpe.edu.br", "aluno@ifpe.edu.br"]);
  assert.ok(erro.message.includes("admin@ifpe.edu.br, aluno@ifpe.edu.br"));
  assert.ok(erro.message.includes("docker compose run --rm backend node src/db/redefinir-senha.js <email>"));
});
