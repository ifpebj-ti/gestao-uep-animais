import { Router } from "express";
import { estoqueController } from "./estoque.controller.js";
import { authenticate } from "../../middlewares/authMiddleware.js";
import { allowWriteOrReadOnly } from "../../middlewares/rbacMiddleware.js";

// mergeParams permite ler :uepId quando montado em /api/ueps/:uepId
const router = Router({ mergeParams: true });

// Leitura liberada a todo usuario autenticado; escrita bloqueada para
// ALUNO/ESTAGIARIO (mesma regra do modulo de animais).
router.get("/insumos", authenticate, estoqueController.listInsumos);
router.post("/insumos", authenticate, allowWriteOrReadOnly, estoqueController.createInsumo);
// Antes de "/insumos/:insumoId" para "excluidos" não ser lido como id.
router.get("/insumos/excluidos", authenticate, estoqueController.listarExcluidos);
router.get("/insumos/:insumoId", authenticate, estoqueController.getInsumo);
router.patch(
  "/insumos/:insumoId",
  authenticate,
  allowWriteOrReadOnly,
  estoqueController.updateInsumo
);

// Exclusão lógica do insumo (o histórico fica) e restauração.
router.delete("/insumos/:insumoId", authenticate, allowWriteOrReadOnly, estoqueController.removeInsumo);
router.post(
  "/insumos/:insumoId/restaurar",
  authenticate,
  allowWriteOrReadOnly,
  estoqueController.restaurarInsumo
);

router.get("/estoque/movimentacoes", authenticate, estoqueController.listMovimentacoes);
router.get("/estoque/alertas", authenticate, estoqueController.alertasDaUep);
router.post(
  "/estoque/movimentacoes",
  authenticate,
  allowWriteOrReadOnly,
  estoqueController.registrarMovimentacao
);
// Apaga um lançamento feito por engano e desfaz o efeito no saldo.
router.delete(
  "/estoque/movimentacoes/:movimentacaoId",
  authenticate,
  allowWriteOrReadOnly,
  estoqueController.apagarMovimentacao
);

export default router;

// Montado em /api/estoque: alertas de todas as UEPs que o usuário enxerga.
export const estoqueRaizRouter = Router();
estoqueRaizRouter.get("/alertas", authenticate, estoqueController.alertasGerais);
