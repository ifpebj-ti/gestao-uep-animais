import { auditoriaRepository } from "./auditoria.repository.js";
import { withTransaction } from "../../config/db.js";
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
    if (req.auditadoNaTransacao) return; // já registrado junto com a ação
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

/*
 * Ações de alto impacto (excluir e restaurar UEP, mudar perfil, acesso ou
 * senha de outra pessoa, remover conta): a ação e o registro na trilha vão na
 * mesma transação. Se o registro falhar, a ação é desfeita e a API responde
 * erro; nada de alto impacto acontece sem ficar na trilha. As demais escritas
 * seguem registradas por auditarEscritas, depois da resposta.
 */
export async function executarComAuditoria(req, { status = 200, detalhes = {}, alvoTipo, alvoId } = {}, acao) {
  const rota = descreverRota(req.method, req.originalUrl);
  const resultado = await withTransaction(async () => {
    const valor = await acao();
    await auditoriaRepository.inserir(
      eventoDaRequisicao(req, rota.acao, {
        // em rotas como /users/:id/senha, o alvo é a conta, não "senha"
        alvoTipo: alvoTipo ?? rota.alvoTipo,
        alvoId: alvoId ?? rota.alvoId,
        uepId: rota.uepId,
        statusHttp: status,
        detalhes: { ...detalhes, transacional: true },
      })
    );
    return valor;
  });
  req.auditadoNaTransacao = true;
  return resultado;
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
