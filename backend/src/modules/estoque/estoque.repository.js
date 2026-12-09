import { TETO_SEM_PAGINA } from "../../utils/paginacao.js";
import { query, withTransaction } from "../../config/db.js";
import { ApiError } from "../../utils/ApiError.js";
import { formatarQuantidade } from "./estoque.validators.js";

// NUMERIC volta do pg como string; ::float8 entrega numero JS ao frontend.
const INSUMO_COLUMNS = `
  i.id, i.uep_id, i.nome, i.unidade,
  i.saldo_atual::float8 AS saldo_atual,
  i.estoque_minimo::float8 AS estoque_minimo,
  i.consumo_medio_diario::float8 AS consumo_medio_diario,
  i.created_at, i.updated_at, i.excluido_em
`;

// "responsavel" vem do JOIN com users (created_by), nunca do cliente.
const MOVIMENTACAO_SELECT = `
  SELECT m.id, m.insumo_id, i.nome AS insumo_nome, (i.excluido_em IS NOT NULL) AS insumo_excluido, m.tipo,
         m.quantidade::float8 AS quantidade, i.unidade,
         to_char(m.data, 'YYYY-MM-DD') AS data,
         u.nome AS responsavel, m.observacao, m.created_at
  FROM estoque_movimentacoes m
  JOIN insumos i ON i.id = m.insumo_id
  LEFT JOIN users u ON u.id = m.created_by
`;

async function findMovimentacaoById(client, id) {
  const { rows } = await client.query(`${MOVIMENTACAO_SELECT} WHERE m.id = $1`, [id]);
  return rows[0];
}

export const estoqueRepository = {
  /* Insumo excluído (exclusão lógica) não aparece na lista, nos alertas nem
     nas compras; com excluidos=true, só eles (para restaurar). */
  async findInsumos(uepId, { excluidos = false } = {}) {
    const { rows } = await query(
      `SELECT ${INSUMO_COLUMNS} FROM insumos i
       WHERE i.uep_id = $1 AND ${excluidos ? "i.excluido_em IS NOT NULL" : "i.excluido_em IS NULL"}
       ORDER BY i.nome, i.id`,
      [uepId]
    );
    return rows;
  },

  /** Insumos de várias UEPs (null = todas), com o nome da UEP — painel de alertas. */
  async findInsumosDasUeps(uepIds) {
    const params = [];
    let where = "WHERE i.excluido_em IS NULL";
    if (Array.isArray(uepIds)) {
      params.push(uepIds);
      where += " AND i.uep_id = ANY($1::int[])";
    }
    const { rows } = await query(
      `SELECT ${INSUMO_COLUMNS}, u.nome AS uep_nome
       FROM insumos i JOIN ueps u ON u.id = i.uep_id
       ${where}
       ORDER BY u.nome, i.nome, i.id`,
      params
    );
    return rows;
  },

  /* Exclusão lógica: o insumo sai das telas, mas ele e o histórico de
     movimentações continuam no banco e nos relatórios do período. */
  async excluirInsumo(uepId, insumoId, porUserId) {
    const { rows } = await query(
      `UPDATE insumos SET excluido_em = now(), excluido_por = $3, updated_at = now()
       WHERE id = $1 AND uep_id = $2 AND excluido_em IS NULL
       RETURNING id`,
      [insumoId, uepId, porUserId ?? null]
    );
    if (!rows[0]) return null;
    const { rows: movs } = await query(
      `SELECT COUNT(*)::int AS n FROM estoque_movimentacoes WHERE insumo_id = $1`,
      [insumoId]
    );
    return { movimentacoes: movs[0].n };
  },

  async restaurarInsumo(uepId, insumoId) {
    try {
      const { rowCount } = await query(
        `UPDATE insumos SET excluido_em = NULL, excluido_por = NULL, updated_at = now()
         WHERE id = $1 AND uep_id = $2 AND excluido_em IS NOT NULL`,
        [insumoId, uepId]
      );
      return rowCount > 0 ? this.findInsumo(uepId, insumoId) : null;
    } catch (err) {
      if (err.code === "23505") {
        throw ApiError.conflict("Já existe outro insumo com esse nome nesta UEP. Renomeie um deles antes de restaurar.");
      }
      throw err;
    }
  },

  async findInsumo(uepId, insumoId, { incluirExcluido = false } = {}) {
    const { rows } = await query(
      `SELECT ${INSUMO_COLUMNS} FROM insumos i
       WHERE i.id = $1 AND i.uep_id = $2 ${incluirExcluido ? "" : "AND i.excluido_em IS NULL"}`,
      [insumoId, uepId]
    );
    return rows[0] ?? null;
  },

  /**
   * Atualiza o cadastro do insumo (nome, unidade, mínimo, consumo). O saldo
   * NÃO entra aqui: ele só muda por movimentação, para o histórico sempre
   * explicar o saldo.
   */
  async updateInsumo(uepId, insumoId, campos) {
    const colunas = Object.keys(campos);
    if (colunas.length === 0) return this.findInsumo(uepId, insumoId);
    const sets = colunas.map((c, i) => `${c} = $${i + 3}`);
    try {
      const { rowCount } = await query(
        `UPDATE insumos SET ${sets.join(", ")}, updated_at = now()
         WHERE id = $1 AND uep_id = $2 AND excluido_em IS NULL`,
        [insumoId, uepId, ...colunas.map((c) => campos[c])]
      );
      if (rowCount === 0) return null;
      return this.findInsumo(uepId, insumoId);
    } catch (err) {
      if (err.code === "23505") {
        throw ApiError.badRequest("Já existe um insumo com esse nome nesta UEP.");
      }
      throw err;
    }
  },

  /**
   * Cria o insumo e, se saldoInicial > 0, a ENTRADA correspondente — tudo na
   * mesma transacao, para saldo e historico nunca divergirem.
   */
  async createInsumo({ uepId, nome, unidade, saldoInicial, estoqueMinimo, consumoMedioDiario, createdBy }) {
    try {
      return await withTransaction(async (client) => {
        const { rows } = await client.query(
          `INSERT INTO insumos
             (uep_id, nome, unidade, saldo_atual, estoque_minimo, consumo_medio_diario, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING id`,
          [uepId, nome, unidade, saldoInicial, estoqueMinimo, consumoMedioDiario, createdBy ?? null]
        );
        const insumoId = rows[0].id;

        if (saldoInicial > 0) {
          await client.query(
            `INSERT INTO estoque_movimentacoes (insumo_id, tipo, quantidade, observacao, created_by)
             VALUES ($1, 'ENTRADA', $2, 'Cadastro inicial do insumo', $3)`,
            [insumoId, saldoInicial, createdBy ?? null]
          );
        }

        const { rows: criado } = await client.query(
          `SELECT ${INSUMO_COLUMNS} FROM insumos i WHERE i.id = $1`,
          [insumoId]
        );
        return criado[0];
      });
    } catch (err) {
      if (err.code === "23505") {
        throw ApiError.badRequest("Já existe um insumo com esse nome nesta UEP.");
      }
      if (err.code === "22003") {
        throw ApiError.badRequest("Valor numérico fora do intervalo permitido.");
      }
      throw err;
    }
  },

  async findMovimentacoes(uepId, { tipo, insumoId } = {}) {
    const params = [uepId];
    const conditions = ["i.uep_id = $1"];

    if (tipo) {
      params.push(tipo);
      conditions.push(`m.tipo = $${params.length}`);
    }
    if (insumoId) {
      params.push(insumoId);
      conditions.push(`m.insumo_id = $${params.length}`);
    }

    const { rows } = await query(
      `${MOVIMENTACAO_SELECT}
       WHERE ${conditions.join(" AND ")}
       ORDER BY m.data DESC, m.created_at DESC, m.id DESC
       LIMIT ${TETO_SEM_PAGINA}`,
      params
    );
    return rows;
  },

  /**
   * Registra a movimentacao e atualiza insumos.saldo_atual numa transacao.
   * A linha do insumo e travada (FOR UPDATE) para que duas SAIDAS
   * simultaneas nao passem pela checagem de saldo ao mesmo tempo.
   */
  /**
   * Apaga uma movimentação lançada por engano e desfaz o efeito dela no
   * saldo, na mesma transação (o saldo continua explicado pelo histórico).
   * Apagar uma ENTRADA não pode deixar o saldo negativo: o que já saiu
   * depende dela. Insumo excluído não aceita (restaure antes).
   */
  async apagarMovimentacao(uepId, movimentacaoId) {
    return withTransaction(async (client) => {
      const { rows } = await client.query(
        `SELECT m.id, m.insumo_id, m.tipo, m.quantidade::float8 AS quantidade,
                to_char(m.data, 'YYYY-MM-DD') AS data, m.observacao,
                i.nome AS insumo_nome, i.unidade, i.saldo_atual::float8 AS saldo
         FROM estoque_movimentacoes m
         JOIN insumos i ON i.id = m.insumo_id
         WHERE m.id = $1 AND i.uep_id = $2 AND i.excluido_em IS NULL
         FOR UPDATE OF m, i`,
        [movimentacaoId, uepId]
      );
      const mov = rows[0];
      if (!mov) return null;

      if (mov.tipo === "ENTRADA") {
        const { rows: suf } = await client.query(
          `SELECT (saldo_atual >= $2) AS ok FROM insumos WHERE id = $1`,
          [mov.insumo_id, mov.quantidade]
        );
        if (!suf[0].ok) {
          throw ApiError.badRequest(
            `Não dá para apagar esta entrada: o saldo atual (${formatarQuantidade(mov.saldo)} ${mov.unidade}) ` +
              "ficaria negativo. Apague antes as saídas que usaram esse estoque."
          );
        }
      }

      const sinal = mov.tipo === "ENTRADA" ? "-" : "+";
      const { rows: atualizado } = await client.query(
        `UPDATE insumos SET saldo_atual = saldo_atual ${sinal} $2, updated_at = now()
         WHERE id = $1
         RETURNING saldo_atual::float8 AS saldo`,
        [mov.insumo_id, mov.quantidade]
      );
      await client.query(`DELETE FROM estoque_movimentacoes WHERE id = $1`, [mov.id]);
      return { ...mov, saldoAnterior: mov.saldo, saldoAtual: atualizado[0].saldo };
    });
  },

  async registrarMovimentacao({ uepId, insumoId, tipo, quantidade, data, observacao, createdBy }) {
    try {
      return await withTransaction(async (client) => {
        // Filtrar por uep_id garante o isolamento: um insumo de outra UEP e
        // tratado como inexistente.
        const { rows } = await client.query(
          `SELECT id, unidade, saldo_atual::float8 AS saldo, (saldo_atual >= $3) AS suficiente
           FROM insumos
           WHERE id = $1 AND uep_id = $2 AND excluido_em IS NULL
           FOR UPDATE`,
          [insumoId, uepId, quantidade]
        );
        const insumo = rows[0];
        if (!insumo) throw ApiError.notFound("Insumo não encontrado nesta UEP.");

        if (tipo === "SAIDA" && !insumo.suficiente) {
          throw ApiError.badRequest(
            `Quantidade maior que o saldo disponível (${formatarQuantidade(insumo.saldo)} ${insumo.unidade}).`
          );
        }

        const sinal = tipo === "ENTRADA" ? "+" : "-";
        await client.query(
          `UPDATE insumos
           SET saldo_atual = saldo_atual ${sinal} $2, updated_at = now()
           WHERE id = $1`,
          [insumoId, quantidade]
        );

        const { rows: inseridas } = await client.query(
          `INSERT INTO estoque_movimentacoes (insumo_id, tipo, quantidade, data, observacao, created_by)
           VALUES ($1, $2, $3, COALESCE($4::date, CURRENT_DATE), $5, $6)
           RETURNING id`,
          [insumoId, tipo, quantidade, data, observacao, createdBy ?? null]
        );

        return findMovimentacaoById(client, inseridas[0].id);
      });
    } catch (err) {
      if (err.code === "22003") {
        throw ApiError.badRequest("Valor numérico fora do intervalo permitido.");
      }
      throw err;
    }
  },
};
