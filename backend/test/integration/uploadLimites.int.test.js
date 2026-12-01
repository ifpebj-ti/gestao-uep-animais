import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, criarCenario } from "./apoio.js";

/* Re-teste pedido pelo relatório de segurança (§8.4): upload acima de 10 MB
   e multipart malformado não podem derrubar a API nem virar 500. */
describe("Integração: limites do upload de documentos", { skip: MOTIVO_SKIP }, () => {
  let c;
  let base;
  before(async () => {
    base = await iniciarApi();
    c = await criarCenario("Upload");
  });
  after(async () => {
    if (c) await c.limpar();
    await encerrarApi();
  });

  const enviar = (body, headers = {}) =>
    fetch(`${base}/documentos`, { method: "POST", headers: { Authorization: `Bearer ${c.tokenProf}`, ...headers }, body });

  it("arquivo acima de 10 MB responde 400 com mensagem clara", async () => {
    const grande = Buffer.alloc(10 * 1024 * 1024 + 1, 0x20);
    grande.write("%PDF-1.4\n", 0);
    const form = new FormData();
    form.append("arquivo", new Blob([grande], { type: "application/pdf" }), "grande.pdf");
    const r = await enviar(form);
    assert.equal(r.status, 400);
    assert.match((await r.json()).error, /10 MB/);
  });

  it("multipart malformado responde 400", async () => {
    const cortado = "--limite\r\nContent-Disposition: form-data; name=\"arquivo\"; filename=\"a.pdf\"\r\n\r\n%PDF-1.4 sem fim";
    const r = await enviar(cortado, { "Content-Type": "multipart/form-data; boundary=limite" });
    assert.equal(r.status, 400);
    const semBoundary = await enviar("qualquer coisa", { "Content-Type": "multipart/form-data" });
    assert.equal(semBoundary.status, 400);
  });

  it("a API continua respondendo depois", async () => {
    const r = await fetch(`${base}/health`);
    assert.equal(r.status, 200);
  });
});
