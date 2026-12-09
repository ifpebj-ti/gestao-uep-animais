import bcrypt from "bcryptjs";
import { query, withTransaction } from "../config/db.js";
import { auditoriaRepository } from "../modules/auditoria/auditoria.repository.js";
import { problemaDaSenha } from "../utils/senha.js";

const SALT_ROUNDS = 10;

export function validarNovaSenha(email, senha) {
  if (typeof email !== "string" || !email.trim()) {
    throw new Error("Informe o e-mail da conta.");
  }
  const problema = problemaDaSenha(senha, { email });
  if (problema) throw new Error(problema);
}

/**
 * Troca a senha de qualquer conta direto no banco. Existe porque a API não
 * deixa a Diretoria trocar a própria senha nem a de outra conta da
 * Diretoria (ela só gerencia Professores), e as contas semente precisam sair
 * da senha padrão antes de o ambiente ir para os auditores.
 */
export async function redefinirSenha(email, senha) {
  validarNovaSenha(email, senha);
  const hash = await bcrypt.hash(senha, SALT_ROUNDS);
  return withTransaction(() => gravarSenha(email, hash));
}

/* A troca e o registro na trilha entram juntos: senha trocada pelo servidor
   também precisa aparecer em GET /api/auditoria. */
async function gravarSenha(email, hash) {
  const { rows } = await query(
    `UPDATE users
     SET password_hash = $2, sessao_versao = sessao_versao + 1,
         senha_de_terceiro = true, senha_alterada_em = now(), updated_at = now()
     WHERE email = $1
     RETURNING id, email, role`,
    [email.trim().toLowerCase(), hash]
  );
  if (!rows.length) throw new Error(`Nenhuma conta com o e-mail ${email}.`);
  await auditoriaRepository.inserir({
    acao: "senha redefinida no servidor",
    alvoTipo: "users",
    alvoId: rows[0].id,
    detalhes: { email: rows[0].email, origem: "comando no servidor" },
  });
  return rows[0];
}
