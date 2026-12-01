import { animaisService } from "./animais.service.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { resolverEscopo } from "../ueps/ueps.acesso.js";
import { validarFiltros } from "./animais.validators.js";
import { registrarEvento, eventoDaRequisicao } from "../auditoria/auditoria.service.js";

const MAX_LIMIT = 100;

/**
 * UEPs que esta requisição enxerga:
 *  - rota aninhada (/ueps/:uepId/animais): só aquela UEP (o requireUepAccess
 *    já conferiu o acesso e deixou req.uepId);
 *  - rota da raiz (/animais): as UEPs do usuário, ou só a do ?uepId= (que
 *    precisa ser uma delas). Diretoria sem ?uepId= -> null (todas).
 */
async function escopoDe(req, uepIdPedido = req.query.uepId) {
  if (req.uepId) return [req.uepId];
  return resolverEscopo(req.user, uepIdPedido);
}

/**
 * Le page/limit da query. Sem limit, a listagem devolve tudo (compatibilidade).
 * page e 1-based; limit e limitado a MAX_LIMIT.
 */
function parsePagination(req) {
  const { page, limit } = req.query;
  if (limit === undefined) return {};

  const parsedLimit = Math.min(Math.max(parseInt(limit, 10) || 20, 1), MAX_LIMIT);
  const parsedPage = Math.max(parseInt(page, 10) || 1, 1);
  return { limit: parsedLimit, offset: (parsedPage - 1) * parsedLimit };
}

export const animaisController = {
  list: asyncHandler(async (req, res) => {
    const filtros = validarFiltros(req.query);
    const animais = await animaisService.list(await escopoDe(req), filtros, parsePagination(req));
    res.json(animais);
  }),

  getById: asyncHandler(async (req, res) => {
    const animal = await animaisService.getById(await escopoDe(req, null), req.params.id);
    res.json(animal);
  }),

  search: asyncHandler(async (req, res) => {
    const resultados = await animaisService.searchByIdentifier(await escopoDe(req), req.query);
    res.json(resultados);
  }),

  censo: asyncHandler(async (req, res) => {
    const resultado = await animaisService.censo(await escopoDe(req), validarFiltros(req.query));
    res.json(resultado);
  }),

  disponibilidade: asyncHandler(async (req, res) => {
    res.json(await animaisService.disponibilidade(await escopoDe(req), validarFiltros(req.query)));
  }),

  genealogia: asyncHandler(async (req, res) => {
    res.json(await animaisService.genealogia(await escopoDe(req, null), req.params.id));
  }),

  create: asyncHandler(async (req, res) => {
    const uepId = req.uepId ?? req.body?.uepId;
    const animal = await animaisService.create(
      await escopoDe(req, null),
      uepId,
      req.body,
      req.user?.id
    );
    res.status(201).json(animal);
  }),

  update: asyncHandler(async (req, res) => {
    const { animal, justificativa, anterior } = await animaisService.update(
      await escopoDe(req, null),
      req.params.id,
      req.body,
      req.user
    );
    if (justificativa) {
      // correção fora das transições normais: quem, de quê para quê e por quê
      await registrarEvento(
        eventoDaRequisicao(req, "animais.correcao_de_estado", {
          alvoTipo: "animais",
          alvoId: animal.id,
          uepId: animal.uep_id,
          statusHttp: 200,
          detalhes: {
            justificativa,
            de: { status: anterior.status_reprodutivo, motivo: anterior.motivo_indisponibilidade },
            para: { status: animal.status_reprodutivo, motivo: animal.motivo_indisponibilidade },
          },
        })
      );
    }
    res.json(animal);
  }),

  remove: asyncHandler(async (req, res) => {
    await animaisService.remove(await escopoDe(req, null), req.params.id);
    res.status(204).send();
  }),
};
