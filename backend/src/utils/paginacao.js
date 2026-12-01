import { ApiError } from "./ApiError.js";

/**
 * Lê ?page=&limit= de uma listagem. limit tem teto (maximo): pedir mais que
 * isso é 400, não uma resposta gigante. Sem parâmetros usa a página 1 com
 * o tamanho padrão.
 */
export function parsePaginacao(query = {}, { padrao = 20, maximo = 100 } = {}) {
  const ler = (valor, label, fallback) => {
    if (valor === undefined || valor === null || valor === "") return fallback;
    const n = typeof valor === "string" && /^\d+$/.test(valor.trim()) ? Number(valor) : NaN;
    if (!Number.isSafeInteger(n) || n < 1) throw ApiError.badRequest(`${label} deve ser um inteiro positivo.`);
    return n;
  };
  const page = ler(query.page, "page", 1);
  const limit = ler(query.limit, "limit", padrao);
  if (limit > maximo) throw ApiError.badRequest(`limit deve ser no máximo ${maximo}.`);
  return { page, limit, offset: (page - 1) * limit };
}
