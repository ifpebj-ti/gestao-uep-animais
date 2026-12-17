import bcrypt from "bcryptjs";
import { query, withTransaction } from "../config/db.js";
import { problemaDaSenha } from "../utils/senha.js";
import { isEmailInstitucional } from "../utils/emailInstitucional.js";
import { TEM_MARCACAO } from "../utils/validacao.js";
import { auditoriaRepository } from "../modules/auditoria/auditoria.repository.js";

const SALT_ROUNDS = 10;

/*
 * Contas da Diretoria (ADMIN), geridas só no servidor (CONS-16, ADR 0013).
 * A API não deixa uma Diretoria criar ou desativar outra: um token roubado
 * não cria um ADMIN novo. Quem tem acesso à VM usa o comando
 * src/db/conta-diretoria.js, e cada ação fica na trilha de auditoria.
 */

function normalizarEmail(email) {
  if (typeof email !== "string" || !email.trim()) throw new Error("Informe o e-mail da conta.");
  return email.trim().toLowerCase();
}

async function auditar(acao, conta) {
  await auditoriaRepository.inserir({
    acao,
    alvoTipo: "users",
    alvoId: conta.id,
    detalhes: { email: conta.email, origem: "comando no servidor" },
  });
}

export function validarNovaDiretoria({ nome, email, senha }) {
  const nomeLimpo = typeof nome === "string" ? nome.trim() : "";
  if (!nomeLimpo || nomeLimpo.length > 150 || TEM_MARCACAO.test(nomeLimpo)) {
    throw new Error("Informe um nome de até 150 caracteres, sem HTML.");
  }
  const emailLimpo = normalizarEmail(email);
  if (emailLimpo.length > 150 || !isEmailInstitucional(emailLimpo)) {
    throw new Error("A conta da Diretoria precisa de um e-mail institucional (@ifpe.edu.br).");
  }
  const problema = problemaDaSenha(senha, { email: emailLimpo });
  if (problema) throw new Error(problema);
  return { nome: nomeLimpo, email: emailLimpo };
}

/* geral = true cria um administrador geral (SUPERADMIN) em vez de uma
   conta da Diretoria. Os dois só nascem aqui, no servidor. */
export async function criarDiretoria({ nome, email, senha, geral = false }) {
  const dados = validarNovaDiretoria({ nome, email, senha });
  const role = geral ? "SUPERADMIN" : "ADMIN";
  const hash = await bcrypt.hash(senha, SALT_ROUNDS);
  // a conta e o registro na auditoria entram juntos ou não entram
  return withTransaction(async () => {
    let conta;
    try {
      const { rows } = await query(
        `INSERT INTO users (nome, email, password_hash, role, ativo, senha_de_terceiro)
         VALUES ($1, $2, $3, $4, true, true)
         RETURNING id, nome, email, role, ativo`,
        [dados.nome, dados.email, hash, role]
      );
      conta = rows[0];
    } catch (err) {
      if (err.code === "23505") throw new Error(`Já existe uma conta com o e-mail ${dados.email}.`, { cause: err });
      throw err;
    }
    await auditar(geral ? "administrador geral criado no servidor" : "diretoria criada no servidor", conta);
    return conta;
  });
}

/* Desativa e derruba as sessões abertas. Nunca a última Diretoria ativa:
   sem ela, ninguém gerencia os Professores pelo sistema. */
export async function desativarDiretoria(email) {
  const alvo = normalizarEmail(email);
  return withTransaction(() => desativarNaTransacao(alvo));
}

async function desativarNaTransacao(alvo) {
  const { rows } = await query(
    `UPDATE users SET ativo = false, sessao_versao = sessao_versao + 1, updated_at = now()
     WHERE email = $1 AND role IN ('ADMIN', 'SUPERADMIN') AND ativo
       AND (role = 'SUPERADMIN' OR (SELECT COUNT(*) FROM users WHERE role = 'ADMIN' AND ativo) > 1)
     RETURNING id, nome, email, role, ativo`,
    [alvo]
  );
  if (!rows.length) {
    const atual = await buscarDiretoria(alvo);
    if (!atual) throw new Error(`Nenhuma conta da Diretoria com o e-mail ${alvo}.`);
    if (!atual.ativo) throw new Error(`A conta ${alvo} já está desativada.`);
    throw new Error("Esta é a única conta ativa da Diretoria. Crie ou reative outra antes.");
  }
  await auditar("diretoria desativada no servidor", rows[0]);
  return rows[0];
}

export async function reativarDiretoria(email) {
  const alvo = normalizarEmail(email);
  return withTransaction(() => reativarNaTransacao(alvo));
}

async function reativarNaTransacao(alvo) {
  const { rows } = await query(
    `UPDATE users SET ativo = true, updated_at = now()
     WHERE email = $1 AND role IN ('ADMIN', 'SUPERADMIN') AND NOT ativo
     RETURNING id, nome, email, role, ativo`,
    [alvo]
  );
  if (!rows.length) {
    const atual = await buscarDiretoria(alvo);
    if (!atual) throw new Error(`Nenhuma conta da Diretoria com o e-mail ${alvo}.`);
    throw new Error(`A conta ${alvo} já está ativa.`);
  }
  await auditar("diretoria reativada no servidor", rows[0]);
  return rows[0];
}

async function buscarDiretoria(email) {
  const { rows } = await query(`SELECT id, email, ativo FROM users WHERE email = $1 AND role IN ('ADMIN', 'SUPERADMIN')`, [email]);
  return rows[0] ?? null;
}

export async function listarDiretoria() {
  const { rows } = await query(
    `SELECT id, nome, email, role, ativo, created_at FROM users
     WHERE role IN ('ADMIN', 'SUPERADMIN') ORDER BY id`
  );
  return rows;
}
