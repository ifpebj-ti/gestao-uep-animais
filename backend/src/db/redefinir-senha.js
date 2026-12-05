/*
 * Uso (no servidor, dentro do container do backend):
 *   docker compose exec -it backend node src/db/redefinir-senha.js admin@ifpe.edu.br
 *
 * A nova senha é pedida no terminal (ou lida de NOVA_SENHA, para automação),
 * para não ficar no histórico do shell nem na lista de processos.
 */
import "dotenv/config";
import { pool } from "../config/db.js";
import { redefinirSenha } from "./redefinirSenha.js";
import { lerSenha } from "./lerSenha.js";

async function main() {
  const email = process.argv[2];
  if (!email) throw new Error("Uso: node src/db/redefinir-senha.js <email>");
  const conta = await redefinirSenha(email, await lerSenha());
  console.log(`Senha de ${conta.email} (${conta.role}) redefinida.`);
}

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
