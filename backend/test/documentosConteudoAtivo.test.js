import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFName, PDFString } from "pdf-lib";
import { conteudoAtivo, validarPdf } from "../src/modules/documentos/documentos.pdf.js";

/* PDFs com conteúdo ativo são recusados no envio (#306). Cada PDF de teste
   é gerado aqui, com o recurso que um PDF malicioso usaria. */

async function montarPdf(ajustar, { objectStreams = true } = {}) {
  const doc = await PDFDocument.create();
  const pagina = doc.addPage([300, 300]);
  if (ajustar) await ajustar(doc, pagina);
  return Buffer.from(await doc.save({ useObjectStreams: objectStreams }));
}

const acaoJs = (doc) => doc.context.obj({ S: "JavaScript", JS: PDFString.of("app.alert(1)") });

async function detectar(buffer) {
  return conteudoAtivo(buffer, await PDFDocument.load(buffer));
}

test("PDF comum não tem conteúdo ativo e é aceito", async () => {
  const pdf = await montarPdf();
  assert.deepEqual(await detectar(pdf), []);
  assert.equal(await validarPdf(pdf, "nota.pdf", { semConteudoAtivo: true }), 1);
});

test("link para site (URI) não é conteúdo ativo", async () => {
  const pdf = await montarPdf((doc, pagina) => {
    const link = doc.context.obj({
      Type: "Annot",
      Subtype: "Link",
      Rect: [0, 0, 100, 20],
      A: { S: "URI", URI: PDFString.of("https://www.ifpe.edu.br") },
    });
    pagina.node.set(PDFName.of("Annots"), doc.context.obj([doc.context.register(link)]));
  });
  assert.deepEqual(await detectar(pdf), []);
});

test("JavaScript ao abrir, mesmo dentro de object stream, é detectado", async () => {
  const pdf = await montarPdf((doc) => doc.catalog.set(PDFName.of("OpenAction"), acaoJs(doc)));
  // compactado: o texto cru não mostra o nome; só a leitura dos objetos acha
  assert.equal(pdf.toString("latin1").includes("JavaScript"), false);
  assert.deepEqual((await detectar(pdf)).sort(), ["JavaScript", "ação automática ao abrir"]);
});

test("ação automática de página (AA) e abertura de programa (Launch) são detectadas", async () => {
  const pdf = await montarPdf((doc, pagina) => {
    pagina.node.set(PDFName.of("AA"), doc.context.obj({ O: { S: "Launch", F: PDFString.of("cmd.exe") } }));
  });
  assert.deepEqual((await detectar(pdf)).sort(), ["abertura de programa", "ação automática"]);
});

test("arquivo anexado é detectado", async () => {
  const pdf = await montarPdf((doc) =>
    doc.attach(Buffer.from("MZ executavel"), "programa.exe", { mimeType: "application/octet-stream" })
  );
  assert.ok((await detectar(pdf)).includes("arquivo anexado"));
});

test("formulário XFA é detectado", async () => {
  const pdf = await montarPdf((doc) => {
    doc.catalog.set(PDFName.of("AcroForm"), doc.context.obj({ Fields: [], XFA: PDFString.of("<xdp/>") }));
  });
  assert.deepEqual(await detectar(pdf), ["formulário XFA"]);
});

test("nome disfarçado com #xx (/J#61vaScript) é detectado no texto cru", async () => {
  const original = await montarPdf((doc) => doc.catalog.set(PDFName.of("OpenAction"), acaoJs(doc)), {
    objectStreams: false,
  });
  const texto = original.toString("latin1");
  assert.ok(texto.includes("/JavaScript"));
  const disfarcado = Buffer.from(texto.replaceAll("/JavaScript", "/J#61vaScript"), "latin1");
  assert.ok(conteudoAtivo(disfarcado).includes("JavaScript"));
});

test("validarPdf com semConteudoAtivo recusa com 400 e informa o que achou", async () => {
  const pdf = await montarPdf((doc) => doc.catalog.set(PDFName.of("OpenAction"), acaoJs(doc)));
  await assert.rejects(
    () => validarPdf(pdf, "nota.pdf", { semConteudoAtivo: true }),
    (err) => {
      assert.equal(err.statusCode, 400);
      assert.match(err.message, /nota\.pdf tem conteúdo executável/);
      assert.deepEqual(err.conteudoAtivo.sort(), ["JavaScript", "ação automática ao abrir"]);
      return true;
    }
  );
});

test("sem a opção, validarPdf só confere se o PDF é legível", async () => {
  const pdf = await montarPdf((doc) => doc.catalog.set(PDFName.of("OpenAction"), acaoJs(doc)));
  assert.equal(await validarPdf(pdf, "nota.pdf"), 1);
});
