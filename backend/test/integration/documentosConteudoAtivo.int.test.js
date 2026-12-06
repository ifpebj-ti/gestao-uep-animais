import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFName, PDFString } from "pdf-lib";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, api, criarCenario } from "./apoio.js";

async function pdfComJavaScript() {
  const doc = await PDFDocument.create();
  doc.addPage([300, 300]);
  doc.catalog.set(PDFName.of("OpenAction"), doc.context.obj({ S: "JavaScript", JS: PDFString.of("app.alert(1)") }));
  return Buffer.from(await doc.save());
}

function formulario(buffer, nome) {
  const form = new FormData();
  form.append("arquivo", new Blob([buffer], { type: "application/pdf" }), nome);
  return form;
}

/* #306: PDF com conteúdo executável não entra no sistema, e a tentativa
   fica na trilha de auditoria com quem enviou e o que foi encontrado. */
describe("Integração: PDF com conteúdo ativo", { skip: MOTIVO_SKIP }, () => {
  let c;
  before(async () => {
    await iniciarApi();
    c = await criarCenario("Ativo");
  });
  after(async () => {
    if (c) await c.limpar();
    await encerrarApi();
  });

  it("recusa o envio com 400, não grava e registra na auditoria", async () => {
    const nome = `malicioso-${c.sfx}.pdf`;
    const r = await api("/documentos", { metodo: "POST", token: c.tokenProf, body: formulario(await pdfComJavaScript(), nome) });
    assert.equal(r.status, 400);
    assert.match(r.dados.error, /conteúdo executável/);

    const lista = await api("/documentos", { token: c.tokenProf });
    assert.equal(lista.dados.length, 0);

    const trilha = await api("/auditoria?acao=documentos.conteudo_ativo_recusado&limit=50", { token: c.tokenAdmin });
    assert.equal(trilha.status, 200);
    const evento = trilha.dados.itens.find((e) => e.detalhes?.arquivo === nome);
    assert.ok(evento, "a tentativa deveria estar na trilha de auditoria");
    assert.equal(evento.usuario_id, c.prof.id);
    assert.equal(evento.status_http, 400);
    assert.ok(evento.detalhes.conteudo.includes("JavaScript"));
  });
});
