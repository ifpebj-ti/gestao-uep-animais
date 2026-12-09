import { query } from "../../config/db.js";

const BASE_SELECT = `
  SELECT u.id, u.nome, u.tipo, u.descricao, u.responsavel_id, u.ativo,
         u.created_at, u.updated_at, u.excluida_em, u.excluida_por, u.motivo_exclusao,
         (SELECT COUNT(*) FROM animais a WHERE a.uep_id = u.id) AS total_animais
  FROM ueps u
`;

export const uepsRepository = {
  /* UEP excluída (exclusão lógica, migration 018) não aparece em lugar
     nenhum; só a lista de excluídas da Diretoria (excluidas: true). */
  async findAll({ tipo, ativo, excluidas = false } = {}) {
    const conditions = [excluidas ? "u.excluida_em IS NOT NULL" : "u.excluida_em IS NULL"];
    const params = [];

    if (tipo) {
      params.push(tipo);
      conditions.push(`u.tipo = $${params.length}`);
    }
    if (ativo !== undefined) {
      params.push(ativo);
      conditions.push(`u.ativo = $${params.length}`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const { rows } = await query(`${BASE_SELECT} ${where} ORDER BY u.nome`, params);
    return rows;
  },

  async findById(id, { incluirExcluida = false } = {}) {
    const { rows } = await query(
      `${BASE_SELECT} WHERE u.id = $1 ${incluirExcluida ? "" : "AND u.excluida_em IS NULL"}`,
      [id]
    );
    return rows[0] ?? null;
  },

  /* Quanto some junto com a UEP: a Diretoria vê isso antes de confirmar. */
  async impacto(id) {
    const { rows } = await query(
      `SELECT
         (SELECT COUNT(*) FROM animais WHERE uep_id = $1)::int AS animais,
         (SELECT COUNT(*) FROM insumos WHERE uep_id = $1 AND excluido_em IS NULL)::int AS insumos,
         (SELECT COUNT(*) FROM estoque_movimentacoes m JOIN insumos i ON i.id = m.insumo_id WHERE i.uep_id = $1)::int AS movimentacoes,
         (SELECT COUNT(*) FROM atividades WHERE uep_id = $1)::int AS atividades,
         (SELECT COUNT(*) FROM documentos WHERE uep_id = $1)::int AS documentos,
         (SELECT COUNT(*) FROM professor_ueps WHERE uep_id = $1)::int AS professores,
         (SELECT COUNT(*) FROM users WHERE uep_id = $1)::int AS equipe`,
      [id]
    );
    return rows[0];
  },

  async excluir(id, { porUserId, motivo }) {
    const { rowCount } = await query(
      `UPDATE ueps SET excluida_em = now(), excluida_por = $2, motivo_exclusao = $3, ativo = false, updated_at = now()
       WHERE id = $1 AND excluida_em IS NULL`,
      [id, porUserId, motivo]
    );
    return rowCount > 0;
  },

  async restaurar(id) {
    const { rows } = await query(
      `UPDATE ueps SET excluida_em = NULL, excluida_por = NULL, motivo_exclusao = NULL, ativo = true, updated_at = now()
       WHERE id = $1 AND excluida_em IS NOT NULL
       RETURNING id`,
      [id]
    );
    return rows[0] ? this.findById(id) : null;
  },

  async create({ nome, tipo, descricao, responsavelId }) {
    const { rows } = await query(
      `INSERT INTO ueps (nome, tipo, descricao, responsavel_id)
       VALUES ($1, $2, $3, $4)
       RETURNING id, nome, tipo, descricao, responsavel_id, ativo, created_at, updated_at`,
      [nome, tipo, descricao ?? null, responsavelId ?? null]
    );
    return rows[0];
  },

  async update(id, { nome, tipo, descricao, responsavelId, ativo }) {
    const { rows } = await query(
      `UPDATE ueps
       SET nome = COALESCE($2, nome),
           tipo = COALESCE($3, tipo),
           descricao = COALESCE($4, descricao),
           responsavel_id = COALESCE($5, responsavel_id),
           ativo = COALESCE($6, ativo),
           updated_at = now()
       WHERE id = $1 AND excluida_em IS NULL
       RETURNING id, nome, tipo, descricao, responsavel_id, ativo, created_at, updated_at`,
      [id, nome ?? null, tipo ?? null, descricao ?? null, responsavelId ?? null, ativo ?? null]
    );
    return rows[0] ?? null;
  },
};
