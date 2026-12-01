import { usersService } from "./users.service.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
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

  update: asyncHandler(async (req, res) => {
    const user = await usersService.update(req.user, req.params.id, req.body);
    res.json(user);
  }),

  changePassword: asyncHandler(async (req, res) => {
    await usersService.changePassword(req.user, req.params.id, req.body);
    res.status(204).send();
  }),

  changeOwnPassword: asyncHandler(async (req, res) => {
    res.json(await usersService.changeOwnPassword(req.user.id, req.body));
  }),

  removeSelf: asyncHandler(async (req, res) => {
    await usersService.removeSelf(req.user.id, req.body);
    res.status(204).send();
  }),

  remove: asyncHandler(async (req, res) => {
    await usersService.remove(req.user, req.params.id);
    res.status(204).send();
  }),
};
