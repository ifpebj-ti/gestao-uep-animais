import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, api, criarCenario, excluirUep } from "./apoio.js";

describe("Integração: aviso à Diretoria em ações de alto impacto", { skip: MOTIVO_SKIP }, () => {
  let c;
  let mensagensEnviadas;
  let query;
  const outraDiretoria = `int.dir2.${Date.now()}@ifpe.edu.br`;
  before(async () => {
    process.env.MAIL_TRANSPORT = "json";
    await iniciarApi();
    ({ mensagensEnviadas } = await import("../../src/utils/email.js"));
    ({ query } = await import("../../src/config/db.js"));
    await query("INSERT INTO users (nome, email, password_hash, role) VALUES ('Dir 2', $1, 'x', 'ADMIN')", [outraDiretoria]);
    c = await criarCenario("Avisos");
  });
  after(async () => {
    delete process.env.MAIL_TRANSPORT;
    await query("DELETE FROM users WHERE email = $1", [outraDiretoria]);
    if (c) await c.limpar();
    await encerrarApi();
  });

  const esperarAviso = async (trecho) => {
    for (let i = 0; i < 200; i++) {
      const m = mensagensEnviadas.find((x) => x.to === outraDiretoria && x.subject.includes(trecho));
      if (m) return m;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error(`sem aviso "${trecho}"`);
  };

  it("excluir e restaurar UEP avisam as outras contas da Diretoria", async () => {
    const uep = (await api("/ueps", { metodo: "POST", token: c.tokenAdmin, body: { nome: `Aviso ${c.sfx}`, tipo: "OUTRO" } })).dados;
    assert.equal((await excluirUep(c.tokenAdmin, uep)).status, 204);
    const aviso = await esperarAviso("excluída");
    assert.match(aviso.text, /Motivo: limpeza do teste/);
    assert.equal((await api(`/ueps/${uep.id}/restaurar`, { metodo: "POST", token: c.tokenAdmin })).status, 200);
    await esperarAviso("restaurada");
    await excluirUep(c.tokenAdmin, uep);
  });

  it("Diretoria redefinindo senha de Professor avisa as outras", async () => {
    const r = await api(`/users/${c.prof.id}/senha`, {
      metodo: "PATCH", token: c.tokenAdmin,
      body: { novaSenha: "senha123", senhaAtual: process.env.SEED_ADMIN_PASSWORD || "admin123" },
    });
    assert.equal(r.status, 204);
    const aviso = await esperarAviso("senha de Professor");
    assert.ok(aviso.text.includes(c.prof.email));
  });
});
