import { auditoriaRepository } from "./auditoria.repository.js";
import { parseData, parseId } from "../../utils/validacao.js";
import { parsePaginacao } from "../../utils/paginacao.js";

/*
 * Trilha de auditoria (CONS-03). Dois caminhos de entrada:
 *   - auditarEscritas: middleware que grava toda escrita autenticada da API
 *     (POST/PUT/PATCH/DELETE) que terminou em sucesso ou foi negada (403);
 *   - registrarEvento: eventos que não passam por ele, como login (sucesso e
 *     falha), logout e recuperação de senha.
 * O corpo da requisição nunca é gravado (senhas, PDFs).
 */

export function ipDe(req) {
  return (req?.ip || req?.socket?.remoteAddress || "").slice(0, 64) || null;
}

/* Falha ao gravar a trilha não derruba a requisição (ela já foi respondida),
   mas aparece no log do servidor. */
export async function registrarEvento(evento) {
  try {
    await auditoriaRepository.inserir(evento);
  } catch (err) {
    console.error("Falha ao gravar auditoria:", err.message);
  }
}

export function eventoDaRequisicao(req, acao, extra = {}) {
  return {
    usuarioId: req.user?.id ?? null,
    usuarioEmail: req.user?.email ?? null,
    usuarioRole: req.user?.role ?? null,
    acao,
    ip: ipDe(req),
    ...extra,
  };
}

const METODOS_DE_ESCRITA = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/* "/api/ueps/3/animais/12" -> acao "DELETE /api/ueps/:id/animais/:id",
   uep 3, alvo animais #12. Em POST sem id na URL o alvo é o id devolvido. */
export function descreverRota(metodo, caminho, idCriado) {
  const segmentos = caminho.split("?")[0].split("/").filter(Boolean);
  let uepId = null;
  let alvoTipo = null;
  let alvoId = null;

  segmentos.forEach((seg, i) => {
    if (/^\d+$/.test(seg)) {
      const n = Number(seg);
      if (segmentos[i - 1] === "ueps") uepId = n;
      alvoId = n;
    } else if (seg !== "api") {
      alvoTipo = seg;
      alvoId = null;
    }
  });
  if (alvoId === null && Number.isInteger(idCriado)) alvoId = idCriado;
  if (alvoTipo === "ueps" && alvoId !== null && uepId === null) uepId = alvoId;

  const rota = "/" + segmentos.map((s) => (/^\d+$/.test(s) ? ":id" : s)).join("/");
  return { acao: `${metodo} ${rota}`, alvoTipo, alvoId, uepId };
}

export function auditarEscritas(req, res, next) {
  if (!METODOS_DE_ESCRITA.has(req.method)) return next();

  let idCriado;
  const json = res.json.bind(res);
  res.json = (corpo) => {
    if (corpo && Number.isInteger(corpo.id)) idCriado = corpo.id;
    return json(corpo);
  };

  res.on("finish", () => {
    if (!req.user) return; // rotas públicas (/auth) registram os próprios eventos
    const sucesso = res.statusCode >= 200 && res.statusCode < 300;
    if (!sucesso && res.statusCode !== 403) return;
    const rota = descreverRota(req.method, req.originalUrl, idCriado);
    registrarEvento(
      eventoDaRequisicao(req, rota.acao, {
        alvoTipo: rota.alvoTipo,
        alvoId: rota.alvoId,
        uepId: rota.uepId,
        statusHttp: res.statusCode,
        detalhes: sucesso ? {} : { negado: true },
      })
    );
  });
  next();
}

export const auditoriaService = {
  async listar(query = {}) {
    const { page, limit, offset } = parsePaginacao(query, { padrao: 50, maximo: 200 });
    const filtros = {
      acao: typeof query.acao === "string" ? query.acao.slice(0, 120) : undefined,
      usuarioId: query.usuarioId ? parseId(query.usuarioId, "usuarioId") : undefined,
      alvoTipo: typeof query.alvoTipo === "string" ? query.alvoTipo.slice(0, 40) : undefined,
      alvoId: query.alvoId ? parseId(query.alvoId, "alvoId") : undefined,
      uepId: query.uepId ? parseId(query.uepId, "uepId") : undefined,
      de: parseData(query.de, "de") ?? undefined,
      ate: parseData(query.ate, "ate") ?? undefined,
    };
    const { itens, total } = await auditoriaRepository.listar({ ...filtros, limit, offset });
    return { itens, total, page, limit };
  },
};
