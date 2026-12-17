import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, api, login, criarCenario } from "./apoio.js";

describe("Integração: limite de tentativas de login", { skip: MOTIVO_SKIP }, () => {
  let c;
  let limites;
  before(async () => {
    await iniciarApi();
    ({ limites } = await import("../../src/utils/limiteTentativas.js"));
    c = await criarCenario("Limite");
  });
  // O padrão por IP é folgado (200, a turma inteira sai pelo IP do campus);
  // aqui ele fica em 20 para os testes de bloqueio do IP serem rápidos.
  let maximoPorIp;
  beforeEach(() => {
    limites.reiniciar();
    maximoPorIp ??= limites.loginPorIp.maximo;
    limites.loginPorIp.maximo = 20;
  });
  after(async () => {
    limites.reiniciar();
    if (maximoPorIp !== undefined) limites.loginPorIp.maximo = maximoPorIp;
    if (c) await c.limpar();
    await encerrarApi();
  });

  const tentar = (email, senha) => api("/auth/login", { metodo: "POST", body: { email, senha } });

  it("a 5ª senha errada seguida bloqueia a conta com 429 e Retry-After", async () => {
    for (let i = 0; i < 4; i++) assert.equal((await tentar(c.prof.email, "errada")).status, 401);
    const bloqueio = await tentar(c.prof.email, "errada");
    assert.equal(bloqueio.status, 429);
    assert.ok(Number(bloqueio.headers.get("retry-after")) > 0);

    // a 6ª, mesmo com a senha certa, continua barrada
    const certa = await tentar(c.prof.email, "senha123");
    assert.equal(certa.status, 429);
    assert.match(certa.dados.error, /Muitas tentativas/);

    // outra conta, do mesmo IP, entra normalmente
    assert.ok(await login(c.aluno.email, "senha123"));
  });

  it("e-mail inexistente bloqueia do mesmo jeito (não revela se a conta existe)", async () => {
    let ultimo;
    for (let i = 0; i < 5; i++) ultimo = await tentar("ninguem.aqui@ifpe.edu.br", "errada");
    assert.equal(ultimo.status, 429);
  });

  it("login certo zera as falhas da conta", async () => {
    for (let i = 0; i < 4; i++) await tentar(c.prof.email, "errada");
    assert.ok(await login(c.prof.email, "senha123"));
    assert.equal((await tentar(c.prof.email, "errada")).status, 401);
  });

  it("muitas falhas do mesmo IP em contas diferentes bloqueiam o IP", async () => {
    let ultimo;
    for (let i = 0; i < 20; i++) ultimo = await tentar(`varredura${i}@ifpe.edu.br`, "errada");
    assert.equal(ultimo.status, 429);
    assert.equal((await tentar(c.aluno.email, "senha123")).status, 429);
    assert.equal((await api("/auth/google", { metodo: "POST", body: { credential: "x" } })).status, 429);
  });

  it("token do Google inválido conta como falha do IP", async () => {
    const { definirVerificadorGoogle } = await import("../../src/modules/auth/auth.service.js");
    definirVerificadorGoogle(async () => {
      throw new Error("assinatura inválida");
    });
    try {
      let ultimo;
      for (let i = 0; i < 20; i++) ultimo = await api("/auth/google", { metodo: "POST", body: { credential: "x" } });
      assert.equal(ultimo.status, 429);
    } finally {
      definirVerificadorGoogle(undefined);
    }
  });
});
