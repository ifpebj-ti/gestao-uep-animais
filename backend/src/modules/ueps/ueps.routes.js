import { Router } from "express";
import { uepsController } from "./ueps.controller.js";
import { authenticate } from "../../middlewares/authMiddleware.js";
import { authorize } from "../../middlewares/rbacMiddleware.js";
import { requireUepAccess } from "../../middlewares/uepAccessMiddleware.js";
import { DIRETORIA_ROLES } from "../../config/roles.js";
import animaisRouter from "../animais/animais.routes.js";
import estoqueRouter from "../estoque/estoque.routes.js";
import comprasRouter from "../compras/compras.routes.js";
import atividadesRouter from "../atividades/atividades.routes.js";

const router = Router();

router.use(authenticate);

// CRUD de setores/UEPs (Sprint 4)
// A lista e o detalhe são liberados a todo usuário autenticado (a tela de
// Controle de Acesso e a seleção de setor precisam dos nomes). Criar,
// editar e excluir uma UEP é só da Diretoria (ADMIN). A exclusão é lógica.
router.get("/", uepsController.list);
router.get("/excluidas", authorize(...DIRETORIA_ROLES), uepsController.listarExcluidas);
router.get("/:id", uepsController.getById);
router.post("/", authorize(...DIRETORIA_ROLES), uepsController.create);
router.patch("/:id", authorize(...DIRETORIA_ROLES), uepsController.update);
// Exclusão lógica com confirmação: GET .../impacto mostra o que será
// afetado; DELETE exige { confirmar: "<nome exato>", motivo }; restaurar desfaz.
router.get("/:id/impacto", authorize(...DIRETORIA_ROLES), uepsController.impacto);
router.delete("/:id", authorize(...DIRETORIA_ROLES), uepsController.remove);
router.post("/:id/restaurar", authorize(...DIRETORIA_ROLES), uepsController.restaurar);

// Tudo que fica DENTRO de uma UEP passa pelo isolamento por setor: o
// usuário só chega aqui se a UEP for uma das dele (ver uepAccessMiddleware).
router.use("/:uepId", requireUepAccess);

// Dados de animais sempre associados/isolados por UEP:
// GET/POST /api/ueps/:uepId/animais
router.use("/:uepId/animais", animaisRouter);

// Apoio as compras (Sprint 12): necessidades consolidadas da UEP
// GET /api/ueps/:uepId/compras/necessidades?dias=30
router.use("/:uepId/compras", comprasRouter);

// Calendario de atividades dos animais (Sprint 14)
// GET/POST /api/ueps/:uepId/atividades, PATCH/DELETE /api/ueps/:uepId/atividades/:id
router.use("/:uepId/atividades", atividadesRouter);

// Estoque de insumos (racao) sempre isolado por UEP (Sprint 10):
// GET/POST /api/ueps/:uepId/insumos
// GET/POST /api/ueps/:uepId/estoque/movimentacoes
router.use("/:uepId", estoqueRouter);

export default router;
