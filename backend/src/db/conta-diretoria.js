/*
 * Contas da Diretoria, só pelo servidor (ver contaDiretoria.js e ADR 0013).
 * Uso, na VM, na pasta do projeto:
 *   docker compose exec -it backend node src/db/conta-diretoria.js listar
 *   docker compose exec -it backend node src/db/conta-diretoria.js criar <email> "<nome>"
 *   docker compose exec -it backend node src/db/conta-diretoria.js criar <email> "<nome>" --geral
 *     (--geral cria um administrador geral, que também gerencia as equipes)
 *   docker compose exec -it backend node src/db/conta-diretoria.js desativar <email>
 *   docker compose exec -it backend node src/db/conta-diretoria.js reativar <email>
 *
 * Em "criar", a senha é pedida no terminal (ou lida de NOVA_SENHA, para
 * automação), para não ficar no histórico do shell nem na lista de processos.
 */
import "dotenv/config";
import { pool } from "../config/db.js";
import { lerSenha } from "./lerSenha.js";
import { criarDiretoria, desativarDiretoria, reativarDiretoria, listarDiretoria } from "./contaDiretoria.js";

const USO =
  'Uso: node src/db/conta-diretoria.js listar | criar <email> "<nome>" [--geral] | desativar <email> | reativar <email>';

async function main() {
  const args = process.argv.slice(2);
  const geral = args.includes("--geral");
  const [comando, email, nome] = args.filter((a) => a !== "--geral");
  if (comando === "listar") {
    for (const c of await listarDiretoria()) {
      const tipo = c.role === "SUPERADMIN" ? "admin geral" : "Diretoria";
      console.log(`${c.id}\t${c.ativo ? "ativa" : "desativada"}\t${c.email}\t${c.nome}\t${tipo}`);
    }
  } else if (comando === "criar" && email && nome) {
    const conta = await criarDiretoria({ nome, email, senha: await lerSenha(), geral });
    console.log(`${geral ? "Conta de administrador geral" : "Conta da Diretoria"} criada: ${conta.email}.`);
  } else if (comando === "desativar" && email) {
    const conta = await desativarDiretoria(email);
    console.log(`Conta ${conta.email} desativada; as sessões abertas dela foram encerradas.`);
  } else if (comando === "reativar" && email) {
    const conta = await reativarDiretoria(email);
    console.log(`Conta ${conta.email} reativada.`);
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
