import readline from "node:readline";

/* Senha digitada no terminal, duas vezes (ou NOVA_SENHA, para automação),
   para não ficar no histórico do shell nem na lista de processos. Usada
   pelos comandos redefinir-senha.js e conta-diretoria.js. */
export async function lerSenha() {
  if (process.env.NOVA_SENHA) return process.env.NOVA_SENHA;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: false });
  const linhas = [];
  process.stdout.write("Nova senha e confirmação (uma por linha): ");
  for await (const linha of rl) {
    linhas.push(linha);
    if (linhas.length === 2) break;
  }
  rl.close();
  if (linhas.length < 2) throw new Error("Digite a nova senha e repita na linha seguinte.");
  if (linhas[0] !== linhas[1]) throw new Error("As senhas não conferem.");
  return linhas[0];
}
