import { query, withTransaction } from "../../config/db.js";

export const mfaRepository = {
  async findConta(id) {
    const { rows } = await query(
      `SELECT id, nome, email, role, ativo, sessao_versao, mfa_segredo, mfa_ativo, mfa_ultimo_passo
       FROM users WHERE id = $1`,
      [id]
    );
    return rows[0] ?? null;
  },

  /* Segredo novo, ainda não confirmado: só vira ativo depois do primeiro código. */
  async guardarSegredoPendente(id, segredoCifrado) {
    await query(
      `UPDATE users SET mfa_segredo = $2, mfa_ultimo_passo = NULL, updated_at = now()
       WHERE id = $1 AND NOT mfa_ativo`,
      [id, segredoCifrado]
    );
  },

  /* Ativa e troca os códigos de recuperação, numa transação. */
  async ativar(id, passo, hashesRecuperacao) {
    await withTransaction(async () => {
      await query(
        `UPDATE users SET mfa_ativo = true, mfa_ultimo_passo = $2, mfa_ativado_em = now(), updated_at = now()
         WHERE id = $1`,
        [id, passo]
      );
      await query(`DELETE FROM mfa_recuperacao WHERE user_id = $1`, [id]);
      for (const hash of hashesRecuperacao) {
        await query(`INSERT INTO mfa_recuperacao (user_id, codigo_hash) VALUES ($1, $2)`, [id, hash]);
      }
    });
  },

  /* Grava o passo aceito só se ele for maior que o último: duas requisições
     com o mesmo código ao mesmo tempo não passam as duas. */
  async consumirPasso(id, passo) {
    const { rowCount } = await query(
      `UPDATE users SET mfa_ultimo_passo = $2
       WHERE id = $1 AND (mfa_ultimo_passo IS NULL OR mfa_ultimo_passo < $2)`,
      [id, passo]
    );
    return rowCount > 0;
  },

  async consumirRecuperacao(id, hash) {
    const { rowCount } = await query(
      `UPDATE mfa_recuperacao SET usado_em = now()
       WHERE user_id = $1 AND codigo_hash = $2 AND usado_em IS NULL`,
      [id, hash]
    );
    return rowCount > 0;
  },

  async recuperacoesRestantes(id) {
    const { rows } = await query(
      `SELECT COUNT(*)::int AS n FROM mfa_recuperacao WHERE user_id = $1 AND usado_em IS NULL`,
      [id]
    );
    return rows[0].n;
  },
};
