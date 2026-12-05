import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, api, login, sufixo } from "./apoio.js";

// Comando de servidor para contas da Diretoria (CONS-16, ADR 0013).
describe("Integração: contas da Diretoria pelo servidor", { skip: MOTIVO_SKIP }, () => {
  let cmd;
  let query;
  const SENHA = "Diretoria-2026-forte";
  const emailA = `dir.a.${sufixo()}@ifpe.edu.br`;
  const emailB = `dir.b.${sufixo()}@ifpe.edu.br`;

  before(async () => {
    await iniciarApi();
    cmd = await import("../../src/db/contaDiretoria.js");
    ({ query } = await import("../../src/config/db.js"));
  });
  after(async () => {
    if (query) await query(`DELETE FROM users WHERE email = ANY($1)`, [[emailA, emailB]]);
    await encerrarApi();
  });

  it("cria uma conta da Diretoria que entra no sistema e aparece na lista", async () => {
    const conta = await cmd.criarDiretoria({ nome: "Diretoria A", email: emailA.toUpperCase(), senha: SENHA });
    assert.equal(conta.email, emailA);
    assert.equal(conta.role, "ADMIN");
    const eu = await api("/users/me", { token: await login(emailA, SENHA) });
    assert.equal(eu.dados.role, "ADMIN");
    assert.ok((await cmd.listarDiretoria()).some((c) => c.email === emailA && c.ativo));
    await assert.rejects(() => cmd.criarDiretoria({ nome: "Outra", email: emailA, senha: SENHA }), /Já existe/);
  });

  it("desativar derruba as sessões; reativar devolve o acesso", async () => {
    await cmd.criarDiretoria({ nome: "Diretoria B", email: emailB, senha: SENHA });
    const token = await login(emailB, SENHA);
    await cmd.desativarDiretoria(emailB);
    assert.equal((await api("/users/me", { token })).status, 401);
    assert.equal((await api("/auth/login", { metodo: "POST", body: { email: emailB, senha: SENHA } })).status, 401);
    await assert.rejects(() => cmd.desativarDiretoria(emailB), /já está desativada/);

    await cmd.reativarDiretoria(emailB);
    assert.ok(await login(emailB, SENHA));
    await assert.rejects(() => cmd.reativarDiretoria(emailB), /já está ativa/);
  });

  it("recusa e-mail que não é da Diretoria e registra tudo na auditoria", async () => {
    await assert.rejects(() => cmd.desativarDiretoria("ninguem@ifpe.edu.br"), /Nenhuma conta/);
    const { rows } = await query(
      `SELECT acao FROM auditoria WHERE detalhes->>'email' = $1 ORDER BY id`,
      [emailB]
    );
    assert.deepEqual(rows.map((r) => r.acao), [
      "diretoria criada no servidor",
      "diretoria desativada no servidor",
      "diretoria reativada no servidor",
    ]);
  });
});
