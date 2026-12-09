import { query } from "../../config/db.js";

/*
 * Consultas próprias dos relatórios (as contagens de censo reaproveitam o
 * animais.repository). uepIds: null = todas as UEPs; [id] = uma só.
 */

function filtroUep(uepIds, coluna, params) {
  if (!Array.isArray(uepIds)) return "";
  params.push(uepIds);
  return `${coluna} = ANY($${params.length}::int[])`;
}

export const relatoriosRepository = {
  async censoPorUep(uepIds) {
    const params = [];
    const filtro = filtroUep(uepIds, "u.id", params);
    const { rows } = await query(
      `SELECT u.nome AS uep,
              COUNT(a.id)::int AS total,
              COUNT(a.id) FILTER (WHERE a.disponivel)::int AS disponiveis,
              COUNT(a.id) FILTER (WHERE NOT a.disponivel)::int AS indisponiveis
       FROM ueps u
       LEFT JOIN animais a ON a.uep_id = u.id
       ${filtro ? `WHERE ${filtro}` : ""}
       GROUP BY u.id, u.nome
       ORDER BY u.nome`,
      params
    );
    return rows;
  },

  async statusPorCategoria(uepIds) {
    const params = [];
    const filtro = filtroUep(uepIds, "a.uep_id", params);
    const { rows } = await query(
      `SELECT a.categoria, a.status_reprodutivo, COUNT(*)::int AS total
       FROM animais a
       ${filtro ? `WHERE ${filtro}` : ""}
       GROUP BY a.categoria, a.status_reprodutivo
       ORDER BY a.categoria, a.status_reprodutivo`,
      params
    );
    return rows;
  },

  // Datas inclusivas nas duas pontas do período.
  async movimentacoes(uepIds, dataInicio, dataFim) {
    const params = [dataInicio, dataFim];
    const filtro = filtroUep(uepIds, "i.uep_id", params);
    const { rows } = await query(
      `SELECT to_char(m.data, 'DD/MM/YYYY') AS data, u.nome AS uep,
              i.nome || CASE WHEN i.excluido_em IS NOT NULL THEN ' (excluído)' ELSE '' END AS insumo,
              m.tipo, m.quantidade::float8 AS quantidade, i.unidade,
              us.nome AS responsavel, m.observacao
       FROM estoque_movimentacoes m
       JOIN insumos i ON i.id = m.insumo_id
       JOIN ueps u ON u.id = i.uep_id
       LEFT JOIN users us ON us.id = m.created_by
       WHERE m.data BETWEEN $1 AND $2 ${filtro ? `AND ${filtro}` : ""}
       ORDER BY m.data, m.created_at, m.id`,
      params
    );
    return rows;
  },

  async resumoMovimentacoes(uepIds, dataInicio, dataFim) {
    const params = [dataInicio, dataFim];
    const filtro = filtroUep(uepIds, "i.uep_id", params);
    const { rows } = await query(
      `SELECT u.nome AS uep,
              i.nome || CASE WHEN i.excluido_em IS NOT NULL THEN ' (excluído)' ELSE '' END AS insumo,
              i.unidade,
              COALESCE(SUM(m.quantidade) FILTER (WHERE m.tipo = 'ENTRADA'), 0)::float8 AS entradas,
              COALESCE(SUM(m.quantidade) FILTER (WHERE m.tipo = 'SAIDA'), 0)::float8 AS saidas,
              i.saldo_atual::float8 AS saldo_atual
       FROM insumos i
       JOIN ueps u ON u.id = i.uep_id
       LEFT JOIN estoque_movimentacoes m ON m.insumo_id = i.id AND m.data BETWEEN $1 AND $2
       ${filtro ? `WHERE ${filtro}` : ""}
       GROUP BY u.nome, i.id, i.nome, i.unidade, i.saldo_atual, i.excluido_em
       -- insumo excluído só aparece se teve movimentação no período
       HAVING i.excluido_em IS NULL OR COUNT(m.id) > 0
       ORDER BY u.nome, i.nome`,
      params
    );
    return rows;
  },
};
