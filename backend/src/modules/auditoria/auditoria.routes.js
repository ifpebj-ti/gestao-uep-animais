import { Router } from "express";
import { authenticate } from "../../middlewares/authMiddleware.js";
import { authorize } from "../../middlewares/rbacMiddleware.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { DIRETORIA_ROLES } from "../../config/roles.js";
import { auditoriaService } from "./auditoria.service.js";

const router = Router();

// GET /api/auditoria?acao=&usuarioId=&alvoTipo=&alvoId=&uepId=&de=&ate=&page=&limit=
// Só leitura e só para a Diretoria. Não existe rota de alteração nem de exclusão.
router.get(
  "/",
  authenticate,
  authorize(...DIRETORIA_ROLES),
  asyncHandler(async (req, res) => {
    res.json(await auditoriaService.listar(req.query));
  })
);

export default router;
