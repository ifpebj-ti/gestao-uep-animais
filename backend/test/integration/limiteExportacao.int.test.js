import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, api, criarCenario } from "./apoio.js";

process.env.EXPORTACOES_POR_MINUTO = "2";

describe("Integração: limite de exportações e teto das listagens", { skip: MOTIVO_SKIP }, () => {
  let c;
  before(async () => {
    await iniciarApi();
    c = await criarCenario("Export");
  });
  after(async () => {
    if (c) await c.limpar();
    await encerrarApi();
  });

  it("CONS-15: relatórios além do limite por minuto respondem 429 com Retry-After", async () => {
    const gerar = () => api("/relatorios/censo-geral/gerar", { metodo: "POST", token: c.tokenAdmin, body: { uepId: c.uep.id } });
    assert.equal((await gerar()).status, 200);
    assert.equal((await gerar()).status, 200);
    const terceiro = await gerar();
    assert.equal(terceiro.status, 429);
    assert.ok(Number(terceiro.headers.get("retry-after")) > 0);
    const unir = await api("/documentos/unir", { metodo: "POST", token: c.tokenAdmin, body: { itens: [] } });
    assert.equal(unir.status, 429, "o limite é por conta, somando relatórios e união");
  });

  it("listagem sem página tem teto", async () => {
    const { TETO_SEM_PAGINA } = await import("../../src/utils/paginacao.js");
    assert.equal(TETO_SEM_PAGINA, 1000);
    const r = await api("/animais", { token: c.tokenAdmin });
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.dados) && r.dados.length <= TETO_SEM_PAGINA);
    const pag = await api("/animais?limit=5000&page=1", { token: c.tokenAdmin });
    assert.ok(pag.dados.limit <= 100);
  });
});
