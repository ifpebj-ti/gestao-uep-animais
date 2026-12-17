import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, api, login, sufixo, criarCenario, desativarConta } from "./apoio.js";

// Administrador geral (SUPERADMIN): tudo da Diretoria e, além disso, as
// equipes de todos os Professores. Só nasce no servidor (conta-diretoria.js --geral).
describe("Integração: administrador geral", { skip: MOTIVO_SKIP }, () => {
  let c;
  let token;
  let geral;
  let prof2;
  const SENHA = "AdminGeral-2026";
  const email = `geral.${sufixo()}@ifpe.edu.br`;

  before(async () => {
    await iniciarApi();
    c = await criarCenario("Geral");
    const cmd = await import("../../src/db/contaDiretoria.js");
    geral = await cmd.criarDiretoria({ nome: "Admin Geral", email, senha: SENHA, geral: true });
    token = await login(email, SENHA);
    // segundo Professor, com acesso à outra UEP do cenário
    prof2 = (await api("/users", {
      metodo: "POST", token: c.tokenAdmin,
      body: { nome: `Prof Dois ${c.sfx}`, email: `int.prof2.${c.sfx}@ifpe.edu.br`, senha: "senha123", role: "PROFESSOR", uepIds: [c.outra.id] },
    })).dados;
  });
  after(async () => {
    if (prof2) await desativarConta(c.tokenAdmin, prof2.id);
    if (c) await c.limpar();
    const { query } = await import("../../src/config/db.js");
    await query("UPDATE users SET ativo = false WHERE id = $1", [geral?.id ?? 0]);
    await encerrarApi();
  });

  it("nasce no servidor como SUPERADMIN e tem os poderes da Diretoria", async () => {
    assert.equal(geral.role, "SUPERADMIN");
    const eu = (await api("/users/me", { token })).dados;
    assert.equal(eu.role, "SUPERADMIN");
    assert.ok(eu.ueps.some((u) => u.id === c.uep.id), "enxerga todas as UEPs");
    assert.equal((await api("/auditoria", { token })).status, 200);
    assert.equal((await api(`/ueps/${c.uep.id}/insumos`, { token })).status, 200);
    assert.equal((await api("/ueps/excluidas", { token })).status, 200);
  });

  it("lista Professores e equipes de todos, com o Professor responsável e a UEP", async () => {
    const todos = (await api("/users", { token })).dados;
    const aluno = todos.find((u) => u.id === c.aluno.id);
    assert.ok(todos.some((u) => u.id === c.prof.id && u.role === "PROFESSOR"));
    assert.equal(aluno.professor_nome, "Prof Geral");
    assert.equal(aluno.uep_nome, c.uep.nome);
    assert.ok(!todos.some((u) => u.role === "ADMIN" || u.role === "SUPERADMIN"), "contas da Diretoria ficam fora");

    const daEquipe = (await api(`/users?professorId=${c.prof.id}`, { token })).dados;
    assert.ok(daEquipe.length >= 1 && daEquipe.every((u) => u.professor_id === c.prof.id));
    assert.equal((await api("/users?professorId=abc", { token })).status, 400);
    assert.ok((await api("/users?role=SUPERADMIN", { token })).dados.some((u) => u.email === email));
    // a Diretoria continua vendo só Professores, e não lista administradores gerais
    const daDiretoria = (await api("/users", { token: c.tokenAdmin })).dados;
    assert.ok(daDiretoria.every((u) => u.role === "PROFESSOR"));
    assert.equal((await api("/users?role=SUPERADMIN", { token: c.tokenAdmin })).status, 403);
  });

  it("desativa, ativa e troca o perfil de um integrante de qualquer equipe", async () => {
    const alvo = `/users/${c.aluno.id}`;
    assert.equal((await api(alvo, { metodo: "PATCH", token, body: { ativo: false } })).dados.ativo, false);
    assert.equal((await api(alvo, { metodo: "PATCH", token, body: { ativo: true } })).dados.ativo, true);
    assert.equal((await api(alvo, { metodo: "PATCH", token, body: { role: "TECNICO" } })).dados.role, "TECNICO");
    // integrante não vira Professor, e Professor não vira integrante
    assert.equal((await api(alvo, { metodo: "PATCH", token, body: { role: "PROFESSOR" } })).status, 400);
    assert.equal((await api(`/users/${c.prof.id}`, { metodo: "PATCH", token, body: { role: "ALUNO" } })).status, 400);
    await api(alvo, { metodo: "PATCH", token, body: { role: "ALUNO" } });
  });

  it("move um integrante para a equipe e a UEP de outro Professor", async () => {
    const alvo = `/users/${c.aluno.id}`;
    // a UEP precisa ser do Professor escolhido
    assert.equal((await api(alvo, { metodo: "PATCH", token, body: { professorId: prof2.id, uepId: c.uep.id } })).status, 400);
    assert.equal((await api(alvo, { metodo: "PATCH", token, body: { professorId: c.aluno.id } })).status, 400);

    const movido = await api(alvo, { metodo: "PATCH", token, body: { professorId: prof2.id } });
    assert.equal(movido.status, 200);
    assert.equal(movido.dados.professor_id, prof2.id);
    assert.equal(movido.dados.uep_id, c.outra.id, "a única UEP do Professor novo");
    // o Aluno passa a ver só a UEP nova, e o Professor antigo perde a pessoa
    // (login de novo: o teste anterior desativou a conta e derrubou a sessão)
    const tokenAluno = await login(c.aluno.email, "senha123");
    assert.equal((await api(`/ueps/${c.outra.id}/insumos`, { token: tokenAluno })).status, 200);
    assert.equal((await api(`/ueps/${c.uep.id}/insumos`, { token: tokenAluno })).status, 403);
    assert.equal((await api(alvo, { token: c.tokenProf })).status, 404);

    // só o administrador geral muda a equipe
    assert.equal((await api(alvo, { metodo: "PATCH", token: c.tokenAdmin, body: { professorId: c.prof.id } })).status, 404);
    const tokenProf2 = await login(`int.prof2.${c.sfx}@ifpe.edu.br`, "senha123");
    assert.equal((await api(alvo, { metodo: "PATCH", token: tokenProf2, body: { professorId: c.prof.id } })).status, 403);

    // volta para a equipe original, escolhendo a UEP
    const volta = await api(alvo, { metodo: "PATCH", token, body: { professorId: c.prof.id, uepId: c.uep.id } });
    assert.equal(volta.dados.uep_id, c.uep.id);
  });

  it("cadastra direto na equipe de um Professor e aprova conta pendente", async () => {
    const semProfessor = await api("/users", {
      metodo: "POST", token, body: { nome: "Sem Prof", email: `semprof.${c.sfx}@teste.com`, senha: "senha123", role: "ALUNO" },
    });
    assert.equal(semProfessor.status, 400);

    const novo = await api("/users", {
      metodo: "POST", token,
      body: { nome: "Estagiária Geral", email: `est.${c.sfx}@teste.com`, senha: "senha123", role: "ESTAGIARIO", professorId: c.prof.id },
    });
    assert.equal(novo.status, 201);
    assert.equal(novo.dados.professor_id, c.prof.id);
    assert.equal(novo.dados.uep_id, c.uep.id);

    // conta pendente (como as que nascem pelo Google): o administrador geral ativa
    await api(`/users/${novo.dados.id}`, { metodo: "PATCH", token, body: { ativo: false } });
    const pendentes = (await api("/users?ativo=false", { token })).dados;
    assert.ok(pendentes.some((u) => u.id === novo.dados.id));
    assert.equal((await api(`/users/${novo.dados.id}`, { metodo: "PATCH", token, body: { ativo: true } })).dados.ativo, true);
    await desativarConta(token, novo.dados.id);
  });

  it("aparece no comando do servidor como admin geral e pode ser desativado", async () => {
    const cmd = await import("../../src/db/contaDiretoria.js");
    assert.ok((await cmd.listarDiretoria()).some((x) => x.email === email && x.role === "SUPERADMIN"));
    const fora = await cmd.desativarDiretoria(email);
    assert.equal(fora.ativo, false);
    assert.equal((await cmd.reativarDiretoria(email)).ativo, true);
  });
});
