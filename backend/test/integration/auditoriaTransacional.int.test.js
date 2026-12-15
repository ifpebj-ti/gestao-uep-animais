import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, api, login, criarCenario, excluirUep, sufixo } from "./apoio.js";

// Ações de alto impacto: a ação e o registro na trilha vão na mesma transação
// (recomendação 4 do relatório de segurança). Se o registro falhar, a ação é
// desfeita; se der certo, há um registro só, sem o do middleware.
const SENHA_ADMIN = process.env.SEED_ADMIN_PASSWORD || "admin123";

describe("Integração: auditoria na mesma transação das ações críticas", { skip: MOTIVO_SKIP }, () => {
  let c;
  let repo;
  let db;
  let redefinirSenha;

  before(async () => {
    await iniciarApi();
    c = await criarCenario("Transacao");
    ({ auditoriaRepository: repo } = await import("../../src/modules/auditoria/auditoria.repository.js"));
    db = await import("../../src/config/db.js");
    ({ redefinirSenha } = await import("../../src/db/redefinirSenha.js"));
  });
  after(async () => {
    if (c) await c.limpar();
    await encerrarApi();
  });

  const trilha = async (filtro) => (await api(`/auditoria?limit=50&${filtro}`, { token: c.tokenAdmin })).dados;
  const falharAuditoria = (t) =>
    t.mock.method(repo, "inserir", async () => {
      throw new Error("falha simulada ao gravar a auditoria");
    });

  async function novaUep() {
    const r = await api("/ueps", { metodo: "POST", token: c.tokenAdmin, body: { nome: `UEP transação ${sufixo()}`, tipo: "OUTRO" } });
    assert.equal(r.status, 201);
    return r.dados;
  }

  it("excluir e restaurar UEP: um registro de cada, com o motivo, gravado junto com a ação", async () => {
    const uep = await novaUep();
    assert.equal((await excluirUep(c.tokenAdmin, uep)).status, 204);
    const exclusao = await trilha(`acao=DELETE%20/api/ueps/:id&alvoId=${uep.id}`);
    assert.equal(exclusao.total, 1, "sem registro duplicado do middleware");
    assert.equal(exclusao.itens[0].status_http, 204);
    assert.deepEqual(exclusao.itens[0].detalhes, { motivo: "limpeza do teste de integração", transacional: true });

    assert.equal((await api(`/ueps/${uep.id}/restaurar`, { metodo: "POST", token: c.tokenAdmin })).status, 200);
    const restauro = await trilha(`acao=restaurar&alvoTipo=ueps&alvoId=${uep.id}`);
    assert.equal(restauro.total, 1);
    assert.equal(restauro.itens[0].detalhes.transacional, true);
    await excluirUep(c.tokenAdmin, uep);
  });

  it("se a auditoria falhar, a UEP não é excluída", async (t) => {
    const uep = await novaUep();
    falharAuditoria(t);
    assert.equal((await excluirUep(c.tokenAdmin, uep)).status, 500);
    t.mock.restoreAll();
    const ainda = await api(`/ueps/${uep.id}`, { token: c.tokenAdmin });
    assert.equal(ainda.status, 200, "a UEP continua lá");
    assert.equal((await trilha(`acao=DELETE%20/api/ueps/:id&alvoId=${uep.id}`)).total, 0);
    await excluirUep(c.tokenAdmin, uep);
  });

  it("troca de senha de outra pessoa: desfeita se a auditoria falhar, registrada uma vez se der certo", async (t) => {
    // Professor só deste teste: trocar a senha derruba as sessões dele
    const email = `prof.senha.${sufixo()}@ifpe.edu.br`;
    const prof = (await api("/users", {
      metodo: "POST", token: c.tokenAdmin,
      body: { nome: "Prof Senha", email, senha: "senha123", role: "PROFESSOR", uepIds: [c.uep.id] },
    })).dados;
    const corpo = { novaSenha: "Senha-nova-2026-prof", senhaAtual: SENHA_ADMIN };

    falharAuditoria(t);
    const falhou = await api(`/users/${prof.id}/senha`, { metodo: "PATCH", token: c.tokenAdmin, body: corpo });
    assert.equal(falhou.status, 500);
    t.mock.restoreAll();
    assert.ok(await login(email, "senha123"), "a senha antiga continua valendo");

    const ok = await api(`/users/${prof.id}/senha`, { metodo: "PATCH", token: c.tokenAdmin, body: corpo });
    assert.equal(ok.status, 204);
    const r = await trilha(`acao=PATCH%20/api/users/:id/senha&alvoTipo=users&alvoId=${prof.id}`);
    assert.equal(r.total, 1);
    assert.equal(r.itens[0].usuario_role, "ADMIN");
    assert.ok(!JSON.stringify(r.itens[0]).includes("Senha-nova"), "a senha não vai para a trilha");

    assert.equal((await api(`/users/${prof.id}`, { metodo: "PATCH", token: c.tokenAdmin, body: { ativo: false } })).status, 200);
    // o filtro de ação é por trecho: deixa de fora o registro de PATCH /api/users/:id/senha
    const desativacao = (await trilha(`acao=PATCH%20/api/users/:id&alvoId=${prof.id}`)).itens
      .filter((ev) => ev.acao === "PATCH /api/users/:id");
    assert.equal(desativacao.length, 1);
    assert.deepEqual(desativacao[0].detalhes, { campos: ["ativo"], transacional: true });
  });

  it("mudança de conta registra quais campos mudaram, sem os valores", async () => {
    const r = await api(`/users/${c.aluno.id}`, { metodo: "PATCH", token: c.tokenProf, body: { nome: "Nome auditado" } });
    assert.equal(r.status, 200);
    const ev = (await trilha(`acao=PATCH%20/api/users/:id&alvoId=${c.aluno.id}`)).itens[0];
    assert.deepEqual(ev.detalhes, { campos: ["nome"], transacional: true });
    assert.ok(!JSON.stringify(ev).includes("Nome auditado"));
  });

  it("senha redefinida no servidor entra na trilha, e não muda se o registro falhar", async (t) => {
    falharAuditoria(t);
    await assert.rejects(() => redefinirSenha(c.aluno.email, "Senha-servidor-2026"), /falha simulada/);
    t.mock.restoreAll();
    assert.ok(await login(c.aluno.email, "senha123"));

    await redefinirSenha(c.aluno.email, "Senha-servidor-2026");
    const r = await trilha(`acao=senha%20redefinida%20no%20servidor&alvoId=${c.aluno.id}`);
    assert.equal(r.total, 1);
    assert.equal(r.itens[0].detalhes.origem, "comando no servidor");
  });

  it("transação dentro de transação usa a mesma conexão, e o que roda depois do COMMIT usa o pool", async () => {
    let posterior;
    let liberar;
    const depoisDoCommit = new Promise((resolve) => (liberar = resolve));
    const mesma = await db.withTransaction(async (externa) => {
      const interna = await db.withTransaction(async (cliente) => cliente);
      // disparado de dentro da transação, mas só roda depois do COMMIT
      posterior = depoisDoCommit.then(() => db.query("SELECT 1 AS ok"));
      return interna === externa;
    });
    liberar();
    assert.equal(mesma, true);
    assert.equal((await posterior).rows[0].ok, 1);
  });
});
