/*
 * Contas da Diretoria, só pelo servidor (ver contaDiretoria.js e ADR 0013).
 * Uso, na VM, na pasta do projeto:
 *   docker compose exec -it backend node src/db/conta-diretoria.js listar
 *   docker compose exec -it backend node src/db/conta-diretoria.js criar <email> "<nome>"
 *   docker compose exec -it backend node src/db/conta-diretoria.js desativar <email>
 *   docker compose exec -it backend node src/db/conta-diretoria.js reativar <email>
 *   docker compose exec -it backend node src/db/conta-diretoria.js zerar-mfa <email>
 *
 * Em "criar", a senha é pedida no terminal (ou lida de NOVA_SENHA, para
 * automação), para não ficar no histórico do shell nem na lista de processos.
 */
import "dotenv/config";
import { pool } from "../config/db.js";
import { lerSenha } from "./lerSenha.js";
import {
  criarDiretoria,
  desativarDiretoria,
  reativarDiretoria,
  listarDiretoria,
  zerarMfaDiretoria,
} from "./contaDiretoria.js";

const USO =
  'Uso: node src/db/conta-diretoria.js listar | criar <email> "<nome>" | desativar <email> | reativar <email> | zerar-mfa <email>';

async function main() {
  const [comando, email, nome] = process.argv.slice(2);
  if (comando === "listar") {
    for (const c of await listarDiretoria()) {
      console.log(`${c.id}\t${c.ativo ? "ativa" : "desativada"}\t${c.email}\t${c.nome}\t${c.mfa_ativo ? "MFA ativo" : "sem MFA"}`);
    }
  } else if (comando === "criar" && email && nome) {
    const conta = await criarDiretoria({ nome, email, senha: await lerSenha() });
    console.log(`Conta da Diretoria criada: ${conta.email}.`);
  } else if (comando === "desativar" && email) {
    const conta = await desativarDiretoria(email);
    console.log(`Conta ${conta.email} desativada; as sessões abertas dela foram encerradas.`);
  } else if (comando === "reativar" && email) {
    const conta = await reativarDiretoria(email);
    console.log(`Conta ${conta.email} reativada.`);
  } else if (comando === "zerar-mfa" && email) {
    const conta = await zerarMfaDiretoria(email);
    console.log(`MFA da conta ${conta.email} zerado; as sessões abertas foram encerradas.`);
  } else {
    throw new Error(USO);
  }
}

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
