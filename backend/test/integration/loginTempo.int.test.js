import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, api, criarCenario } from "./apoio.js";

/* CONS-11: o login não pode revelar, nem pela mensagem nem pelo tempo, se o
   e-mail tem cadastro. */
describe("Integração: login sem oráculo de enumeração", { skip: MOTIVO_SKIP }, () => {
  let c;
  let limites;
  before(async () => {
    await iniciarApi();
    ({ limites } = await import("../../src/utils/limiteTentativas.js"));
    c = await criarCenario("Tempo");
  });
  after(async () => {
    limites.reiniciar();
    if (c) await c.limpar();
    await encerrarApi();
  });

  async function medir(email) {
    limites.reiniciar();
    const inicio = process.hrtime.bigint();
    const r = await api("/auth/login", { metodo: "POST", body: { email, senha: "senha-errada-1" } });
    return { r, ms: Number(process.hrtime.bigint() - inicio) / 1e6 };
  }

  it("conta existente e inexistente: mesma mensagem e tempo da mesma ordem", async () => {
    const existentes = [];
    const inexistentes = [];
    for (let i = 0; i < 6; i++) {
      existentes.push(await medir(c.prof.email));
      inexistentes.push(await medir(`nao.existe.${i}@ifpe.edu.br`));
    }
    for (const { r } of [...existentes, ...inexistentes]) {
      assert.equal(r.status, 401);
      assert.equal(r.dados.error, existentes[0].r.dados.error);
    }
    const mediana = (l) => l.map((x) => x.ms).sort((a, b) => a - b)[Math.floor(l.length / 2)];
    const a = mediana(existentes);
    const b = mediana(inexistentes);
    // antes da correção a conta inexistente respondia ~10x mais rápido (sem bcrypt);
    // a margem larga evita falso alarme com a máquina ocupada por outros testes
    assert.ok(b > a / 5, `inexistente ${b.toFixed(1)} ms vs existente ${a.toFixed(1)} ms`);
  });

  it("conta desativada responde igual a senha errada", async () => {
    await api(`/users/${c.aluno.id}`, { metodo: "PATCH", token: c.tokenProf, body: { ativo: false } });
    const r = await api("/auth/login", { metodo: "POST", body: { email: c.aluno.email, senha: "senha123" } });
    assert.equal(r.status, 401);
    assert.match(r.dados.error, /E-mail ou senha incorretos/);
    await api(`/users/${c.aluno.id}`, { metodo: "PATCH", token: c.tokenProf, body: { ativo: true } });
  });
});
