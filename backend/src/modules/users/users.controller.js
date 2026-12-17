import { usersService } from "./users.service.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { executarComAuditoria } from "../auditoria/auditoria.service.js";
import { apagarCookieDeSessao, gravarCookieDeSessao } from "../../utils/sessaoCookie.js";
import { parseBooleanoOpcional } from "../../utils/validacao.js";

/* req.user ({ id, role }) vem do token JWT (authenticate) e é passado como
   "actor" pro service, que aplica a hierarquia Diretoria -> Professor ->
   Equipe (ver users.policy.js). */
export const usersController = {
  list: asyncHandler(async (req, res) => {
    const { role, ativo, professorId, semVinculo } = req.query;
    const users = await usersService.list(req.user, {
      role,
      ativo: parseBooleanoOpcional(ativo, "ativo"),
      professorId,
      semVinculo: parseBooleanoOpcional(semVinculo, "semVinculo"),
    });
    res.json(users);
  }),

  getById: asyncHandler(async (req, res) => {
    const user = await usersService.getById(req.user, req.params.id);
    res.json(user);
  }),

  me: asyncHandler(async (req, res) => {
    const user = await usersService.getSelf(req.user.id);
    res.json(user);
  }),

  create: asyncHandler(async (req, res) => {
    const user = await usersService.create(req.user, req.body);
    res.status(201).json(user);
  }),

  reenviarConvite: asyncHandler(async (req, res) => {
    res.status(202).json(await usersService.reenviarConvite(req.user, req.params.id));
  }),

  update: asyncHandler(async (req, res) => {
    // perfil, ativo e UEPs: os campos mudados vão para a trilha; os valores, não
    const campos = Object.keys(req.body ?? {}).filter((c) => ["nome", "role", "ativo", "uepId", "uepIds", "professorId"].includes(c));
    const user = await executarComAuditoria(req, { detalhes: { campos } }, () =>
      usersService.update(req.user, req.params.id, req.body)
    );
    res.json(user);
  }),

  changePassword: asyncHandler(async (req, res) => {
    await executarComAuditoria(req, { status: 204, alvoTipo: "users", alvoId: Number(req.params.id) || null }, () =>
      usersService.changePassword(req.user, req.params.id, req.body)
    );
    res.status(204).send();
  }),

  aprovar: asyncHandler(async (req, res) => {
    const campos = ["ativo", ...["role", "uepIds"].filter((c) => req.body?.[c] !== undefined)];
    const conta = await executarComAuditoria(req, { detalhes: { campos } }, () =>
      usersService.aprovar(req.user, req.params.id, req.body ?? {})
    );
    res.json(conta);
  }),

  recusar: asyncHandler(async (req, res) => {
    const conta = await executarComAuditoria(req, {}, () => usersService.recusar(req.user, req.params.id));
    res.json(conta);
  }),

  definirSenhaInicial: asyncHandler(async (req, res) => {
    await usersService.definirSenhaInicial(req.user.id, req.body ?? {});
    gravarCookieDeSessao(res, await usersService.novaSessao(req.user.id));
    res.status(204).send();
  }),

  changeOwnPassword: asyncHandler(async (req, res) => {
    // as outras sessões caem; esta continua com um cookie novo
    await usersService.changeOwnPassword(req.user.id, req.body);
    gravarCookieDeSessao(res, await usersService.novaSessao(req.user.id));
    res.status(204).send();
  }),

  deactivateSelf: asyncHandler(async (req, res) => {
    await executarComAuditoria(req, { status: 204, alvoTipo: "users", alvoId: req.user.id }, () =>
      usersService.deactivateSelf(req.user.id, req.body)
    );
    apagarCookieDeSessao(res);
    res.status(204).send();
  }),
};
