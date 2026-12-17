import { Router } from "express";
import { usersController } from "./users.controller.js";
import { authenticate } from "../../middlewares/authMiddleware.js";
import { authorize } from "../../middlewares/rbacMiddleware.js";
import { USER_MANAGEMENT_ROLES } from "../../config/roles.js";

const router = Router();

router.use(authenticate);

// Qualquer usuário autenticado pode ver o próprio perfil
router.get("/me", usersController.me);

// Qualquer usuário troca a própria senha (exige a senha atual) e recebe um
// cookie de sessão novo; as outras sessões da conta são encerradas.
router.patch("/me/senha", usersController.changeOwnPassword);

// Quem foi aprovado sem senha (pedido de acesso) cria a própria; só vale
// enquanto a conta não tem senha.
router.post("/me/senha-inicial", usersController.definirSenhaInicial);

// A pessoa desativa a própria conta, confirmando a senha. Contas não são
// apagadas, só desativadas (ADR 0021). A última conta ativa da Diretoria não
// pode se desativar.
router.patch("/me/desativar", usersController.deactivateSelf);

// Gestão de usuários: ADMIN (só Professores) e PROFESSOR (só a própria
// equipe). O escopo de cada um é aplicado no service (users.policy.js).
// Não existe DELETE: desativar e reativar é PATCH /users/:id { ativo } (ADR 0021).
router.get("/", authorize(...USER_MANAGEMENT_ROLES), usersController.list);
router.get("/:id", authorize(...USER_MANAGEMENT_ROLES), usersController.getById);
router.post("/", authorize(...USER_MANAGEMENT_ROLES), usersController.create);
router.patch("/:id", authorize(...USER_MANAGEMENT_ROLES), usersController.update);
// Conta criada sem senha: manda de novo o link para a pessoa criar a dela.
router.post("/:id/convite", authorize(...USER_MANAGEMENT_ROLES), usersController.reenviarConvite);
// Aprova uma conta inativa (pedido de acesso ou Professor pendente) e recusa um pedido.
router.post("/:id/aprovar", authorize(...USER_MANAGEMENT_ROLES), usersController.aprovar);
router.post("/:id/recusar", authorize(...USER_MANAGEMENT_ROLES), usersController.recusar);
router.patch(
  "/:id/senha",
  authorize(...USER_MANAGEMENT_ROLES),
  usersController.changePassword
);

export default router;
