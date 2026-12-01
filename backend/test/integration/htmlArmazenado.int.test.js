import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, api, criarCenario } from "./apoio.js";

describe("Integração: XSS armazenado recusado e neutralizado", { skip: MOTIVO_SKIP }, () => {
  let c;
  before(async () => {
    await iniciarApi();
    c = await criarCenario("Html");
  });
  after(async () => {
    if (c) await c.limpar();
    await encerrarApi();
  });

  it("a API recusa marcação em brinco, nome de insumo, observação e nome de pessoa", async () => {
    const payload = "<img src=x onerror=alert(5)>";
    const respostas = [
      await api(`/ueps/${c.uep.id}/animais`, { metodo: "POST", token: c.tokenProf, body: { categoria: "VACA", sexo: "FEMEA", brinco: payload } }),
      await api(`/ueps/${c.uep.id}/insumos`, { metodo: "POST", token: c.tokenProf, body: { nome: payload, unidade: "kg" } }),
      await api(`/ueps/${c.uep.id}/atividades`, { metodo: "POST", token: c.tokenAluno, body: { tipo: "OUTRO", data: "2026-05-01", observacao: payload } }),
      await api(`/users/${c.aluno.id}`, { metodo: "PATCH", token: c.tokenProf, body: { nome: "<b>Aluno</b>" } }),
    ];
    for (const r of respostas) assert.equal(r.status, 400);
  });

  it("a migration 020 neutraliza o que já estava gravado", async () => {
    const { query } = await import("../../src/config/db.js");
    const { rows } = await query(
      "INSERT INTO animais (uep_id, categoria, sexo, brinco, observacoes) VALUES ($1, 'VACA', 'FEMEA', $2, $3) RETURNING id",
      [c.uep.id, `<b>X${c.sfx}</b>`, "peso < 300 kg"]
    );
    const sql = fs.readFileSync(
      path.join(path.dirname(fileURLToPath(import.meta.url)), "../../src/db/migrations/020_neutraliza_html_armazenado.sql"),
      "utf8"
    );
    await query(sql);
    const depois = (await query("SELECT brinco, observacoes FROM animais WHERE id = $1", [rows[0].id])).rows[0];
    assert.equal(depois.brinco, `‹b›X${c.sfx}‹/b›`);
    assert.equal(depois.observacoes, "peso < 300 kg", "texto sem tag fica como estava");
  });
});
