import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, api, criarCenario } from "./apoio.js";

// Lidos na carga dos módulos: definidos antes de subir a API.
process.env.UPLOADS_POR_HORA = "4";

async function pdfDe(paginas) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < paginas; i++) doc.addPage([300, 300]);
  return Buffer.from(await doc.save());
}

function formulario(buffer) {
  const form = new FormData();
  form.append("arquivo", new Blob([buffer], { type: "application/pdf" }), "nota.pdf");
  return form;
}

/* Item 3 da revisão de segurança: sem teto, uma conta de Professor enchia o
   banco com PDFs de 10 MB. Agora há limite de envios por hora e uma cota de
   espaço por conta. */
describe("Integração: limite de envios e cota de documentos", { skip: MOTIVO_SKIP }, () => {
  let c;
  before(async () => {
    await iniciarApi();
    c = await criarCenario("Cota");
  });
  after(async () => {
    delete process.env.DOCUMENTOS_COTA_MB;
    if (c) await c.limpar();
    await encerrarApi();
  });

  it("passar da cota de espaço responde 413 e não grava", async () => {
    const pdf1 = await pdfDe(1);
    const pdf2 = await pdfDe(2);
    // cota um pouco acima do primeiro PDF: o segundo não cabe
    process.env.DOCUMENTOS_COTA_MB = String((pdf1.length + 10) / (1024 * 1024));
    const enviar = (pdf) => api("/documentos", { metodo: "POST", token: c.tokenProf, body: formulario(pdf) });

    assert.equal((await enviar(pdf1)).status, 201);
    const cheio = await enviar(pdf2);
    assert.equal(cheio.status, 413);
    assert.match(cheio.dados.error, /limite/);
    const lista = await api("/documentos", { token: c.tokenProf });
    assert.equal(lista.dados.length, 1);
    delete process.env.DOCUMENTOS_COTA_MB;
  });

  it("envios além do limite por hora respondem 429 com Retry-After", async () => {
    // já houve 2 envios no teste anterior; o limite é 4 por hora
    assert.equal((await api("/documentos", { metodo: "POST", token: c.tokenProf, body: formulario(await pdfDe(3)) })).status, 201);
    assert.equal((await api("/documentos", { metodo: "POST", token: c.tokenProf, body: formulario(await pdfDe(4)) })).status, 201);
    const barrado = await api("/documentos", { metodo: "POST", token: c.tokenProf, body: formulario(await pdfDe(5)) });
    assert.equal(barrado.status, 429);
    assert.ok(Number(barrado.headers.get("retry-after")) > 0);
    // o limite é por conta: a Diretoria continua enviando
    const daDiretoria = await api("/documentos", { metodo: "POST", token: c.tokenAdmin, body: formulario(await pdfDe(1)) });
    assert.equal(daDiretoria.status, 201);
    await api(`/documentos/${daDiretoria.dados.id}`, { metodo: "DELETE", token: c.tokenAdmin });
  });
});
