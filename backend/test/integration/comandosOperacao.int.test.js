import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { MOTIVO_SKIP, iniciarApi, encerrarApi, login, sufixo } from "./apoio.js";

// Os comandos que a equipe roda na VM (redefinir-senha.js e conta-diretoria.js),
// executados como lá: um processo novo, com a senha digitada no terminal ou em
// NOVA_SENHA. A lógica deles já tem testes próprios; aqui vale a linha de comando.
const BACKEND = fileURLToPath(new URL("../..", import.meta.url));

function rodar(script, args, { entrada = "", novaSenha } = {}) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.NOVA_SENHA;
    if (novaSenha) env.NOVA_SENHA = novaSenha;
    const filho = spawn(process.execPath, [`src/db/${script}`, ...args], { cwd: BACKEND, env });
    let saida = "";
    let erro = "";
    filho.stdout.on("data", (d) => (saida += d));
    filho.stderr.on("data", (d) => (erro += d));
    filho.on("error", reject);
    filho.on("close", (codigo) => resolve({ codigo, saida, erro }));
    filho.stdin.end(entrada);
  });
}

describe("Integração: comandos de operação na linha de comando", { skip: MOTIVO_SKIP }, () => {
  const SENHA = "Diretoria-2026-forte";
  const NOVA = "Outra-senha-2026-forte";
  const email = `dir.cli.${sufixo()}@ifpe.edu.br`;
  let query;

  before(async () => {
    await iniciarApi();
    ({ query } = await import("../../src/config/db.js"));
  });
  after(async () => {
    if (query) await query("DELETE FROM users WHERE email = $1", [email]);
    await encerrarApi();
  });

  it("conta-diretoria: sem comando válido mostra o uso e termina com erro", async () => {
    for (const args of [[], ["criar", email], ["apagar", email]]) {
      const r = await rodar("conta-diretoria.js", args);
      assert.equal(r.codigo, 1);
      assert.match(r.erro, /Uso: node src\/db\/conta-diretoria\.js/);
    }
  });

  it("conta-diretoria: cria com a senha de NOVA_SENHA, lista, desativa e reativa", async () => {
    const criar = await rodar("conta-diretoria.js", ["criar", email, "Diretoria CLI"], { novaSenha: SENHA });
    assert.equal(criar.codigo, 0, criar.erro);
    assert.match(criar.saida, new RegExp(`Conta da Diretoria criada: ${email}\\.`));
    assert.ok(await login(email, SENHA));

    const repetida = await rodar("conta-diretoria.js", ["criar", email, "De novo"], { novaSenha: SENHA });
    assert.equal(repetida.codigo, 1);
    assert.match(repetida.erro, /Já existe/);

    assert.match((await rodar("conta-diretoria.js", ["listar"])).saida, new RegExp(`\\tativa\\t${email}\\tDiretoria CLI`));

    const desativar = await rodar("conta-diretoria.js", ["desativar", email]);
    assert.match(desativar.saida, /desativada; as sessões abertas dela foram encerradas/);
    assert.match((await rodar("conta-diretoria.js", ["listar"])).saida, new RegExp(`\\tdesativada\\t${email}`));

    const reativar = await rodar("conta-diretoria.js", ["reativar", email]);
    assert.equal(reativar.codigo, 0, reativar.erro);
    assert.match(reativar.saida, new RegExp(`Conta ${email} reativada\\.`));
  });

  it("conta-diretoria: --geral cria um administrador geral, que aparece como tal na lista", async () => {
    const emailGeral = `geral.cli.${sufixo()}@ifpe.edu.br`;
    try {
      const criar = await rodar("conta-diretoria.js", ["criar", emailGeral, "Geral CLI", "--geral"], { novaSenha: SENHA });
      assert.equal(criar.codigo, 0, criar.erro);
      assert.match(criar.saida, new RegExp(`Conta de administrador geral criada: ${emailGeral}\\.`));
      assert.ok(await login(emailGeral, SENHA));
      assert.match((await rodar("conta-diretoria.js", ["listar"])).saida, new RegExp(`\\t${emailGeral}\\tGeral CLI\\tadmin geral`));
    } finally {
      await query("DELETE FROM users WHERE email = $1", [emailGeral]);
    }
  });

  it("redefinir-senha: pede a senha duas vezes no terminal e troca a senha", async () => {
    const r = await rodar("redefinir-senha.js", [email], { entrada: `${NOVA}\n${NOVA}\n` });
    assert.equal(r.codigo, 0, r.erro);
    assert.match(r.saida, /Nova senha e confirmação/);
    assert.match(r.saida, new RegExp(`Senha de ${email} \\(ADMIN\\) redefinida\\.`));
    assert.ok(await login(email, NOVA));
  });

  it("redefinir-senha: recusa falta de e-mail, senhas diferentes, confirmação ausente e conta inexistente", async () => {
    const casos = [
      [[], {}, /Uso: node src\/db\/redefinir-senha\.js <email>/],
      [[email], { entrada: `${NOVA}\nOutra-coisa-2026\n` }, /As senhas não conferem/],
      [[email], { entrada: `${NOVA}\n` }, /Digite a nova senha e repita/],
      [["ninguem.cli@ifpe.edu.br"], { novaSenha: NOVA }, /Nenhuma conta/],
    ];
    for (const [args, opcoes, erro] of casos) {
      const r = await rodar("redefinir-senha.js", args, opcoes);
      assert.equal(r.codigo, 1);
      assert.match(r.erro, erro);
    }
    assert.ok(await login(email, NOVA), "a senha não muda quando o comando falha");
  });

  // Mesmo arquivo porque o pool é um só e o after() acima o encerra.
  it("em development, cada query registra o texto, a duração e as linhas, sem os parâmetros", async (t) => {
    const antes = process.env.NODE_ENV;
    const log = t.mock.method(console, "log", () => {});
    process.env.NODE_ENV = "development";
    try {
      await query("SELECT $1::text AS segredo", ["valor-que-nao-vai-pro-log"]);
    } finally {
      process.env.NODE_ENV = antes;
    }
    const [rotulo, dados] = log.mock.calls.at(-1).arguments;
    assert.equal(rotulo, "SQL");
    assert.equal(dados.text, "SELECT $1::text AS segredo");
    assert.equal(dados.rows, 1);
    assert.equal(typeof dados.duration, "number");
    assert.ok(!JSON.stringify(dados).includes("valor-que-nao-vai-pro-log"));
  });
});
