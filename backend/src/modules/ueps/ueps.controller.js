import { uepsService } from "./ueps.service.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { executarComAuditoria } from "../auditoria/auditoria.service.js";
import { parseBooleanoOpcional } from "../../utils/validacao.js";

export const uepsController = {
  list: asyncHandler(async (req, res) => {
    const { tipo, ativo } = req.query;
    const ueps = await uepsService.list(
      { tipo, ativo: parseBooleanoOpcional(ativo, "ativo") },
      req.user
    );
    res.json(ueps);
  }),

  getById: asyncHandler(async (req, res) => {
    const uep = await uepsService.getById(req.params.id, req.user);
    res.json(uep);
  }),

  create: asyncHandler(async (req, res) => {
    const uep = await uepsService.create(req.body);
    res.status(201).json(uep);
  }),

  update: asyncHandler(async (req, res) => {
    const uep = await uepsService.update(req.params.id, req.body);
    res.json(uep);
  }),

  listarExcluidas: asyncHandler(async (_req, res) => {
    res.json(await uepsService.listarExcluidas());
  }),

  impacto: asyncHandler(async (req, res) => {
    res.json(await uepsService.impacto(req.params.id));
  }),

  remove: asyncHandler(async (req, res) => {
    const confirmacao = { ...req.query, ...(req.body ?? {}) };
    await executarComAuditoria(req, { status: 204, detalhes: { motivo: String(confirmacao.motivo ?? "").trim() } }, () =>
      uepsService.remove(req.params.id, confirmacao, req.user)
    );
    res.status(204).send();
  }),

  restaurar: asyncHandler(async (req, res) => {
    res.json(await executarComAuditoria(req, { alvoTipo: "ueps", alvoId: Number(req.params.id) || null }, () =>
      uepsService.restaurar(req.params.id, req.user)
    ));
  }),
};
