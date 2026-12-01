import { query } from "../../config/db.js";

const COLUNAS = `id, criado_em, usuario_id, usuario_email, usuario_role, acao, alvo_tipo,
  alvo_id, uep_id, ip, status_http, detalhes`;

export const auditoriaRepository = {
  async inserir(evento) {
    await query(
      `INSERT INTO auditoria
         (usuario_id, usuario_email, usuario_role, acao, alvo_tipo, alvo_id, uep_id, ip, status_http, detalhes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        evento.usuarioId ?? null,
        evento.usuarioEmail ?? null,
        evento.usuarioRole ?? null,
        evento.acao,
        evento.alvoTipo ?? null,
        evento.alvoId ?? null,
        evento.uepId ?? null,
        evento.ip ?? null,
        evento.statusHttp ?? null,
        JSON.stringify(evento.detalhes ?? {}),
      ]
    );
  },

  async listar({ acao, usuarioId, alvoTipo, alvoId, uepId, de, ate, limit, offset }) {
    const condicoes = [];
    const params = [];
    const filtro = (sql, valor) => {
      params.push(valor);
      condicoes.push(sql.replace("?", `$${params.length}`));
    };

    if (acao) filtro("acao ILIKE ?", `%${acao.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    if (usuarioId) filtro("usuario_id = ?", usuarioId);
    if (alvoTipo) filtro("alvo_tipo = ?", alvoTipo);
    if (alvoId) filtro("alvo_id = ?", alvoId);
    if (uepId) filtro("uep_id = ?", uepId);
    if (de) filtro("criado_em >= ?::date", de);
    if (ate) filtro("criado_em < (?::date + 1)", ate);

    const where = condicoes.length ? `WHERE ${condicoes.join(" AND ")}` : "";
    const total = await query(`SELECT COUNT(*)::int AS total FROM auditoria ${where}`, params);
    const { rows } = await query(
      `SELECT ${COLUNAS} FROM auditoria ${where}
       ORDER BY criado_em DESC, id DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset]
    );
    return { itens: rows, total: total.rows[0].total };
  },
};
