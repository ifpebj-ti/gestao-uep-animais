import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, api } from "./apoio.js";

/* CONS-01: em produção a conta semente com a senha pública não entra. O CI
   cria a Diretoria demo com a senha padrão, então dá para simular. */
const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL || "admin@ifpe.edu.br";
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || "admin123";
const usaPadrao = ADMIN_PASSWORD === "admin123";

describe("Integração: senha padrão bloqueada em produção", { skip: MOTIVO_SKIP || (!usaPadrao && "admin sem senha padrão") }, () => {
  before(iniciarApi);
  after(encerrarApi);

  it("NODE_ENV=production recusa com 403; fora de produção entra", async () => {
    const anterior = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const r = await api("/auth/login", { metodo: "POST", body: { email: ADMIN_EMAIL, senha: ADMIN_PASSWORD } });
      assert.equal(r.status, 403);
      assert.match(r.dados.error, /senha padrão/);
      assert.equal(r.dados.token, undefined);
    } finally {
      process.env.NODE_ENV = anterior;
    }
    const ok = await api("/auth/login", { metodo: "POST", body: { email: ADMIN_EMAIL, senha: ADMIN_PASSWORD } });
    assert.equal(ok.status, 200);
  });
});
