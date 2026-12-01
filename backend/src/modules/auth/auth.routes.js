import { Router } from "express";
import { authController } from "./auth.controller.js";
import { authenticate } from "../../middlewares/authMiddleware.js";

const router = Router();

// POST /api/auth/login    { email, senha }
router.post("/login", authController.login);

// POST /api/auth/register  { nome, email, senha, role }
// Roles permitidos para autocadastro: ALUNO, TECNICO, ESTAGIARIO, PROFESSOR
router.post("/register", authController.register);

// POST /api/auth/google  { credential }
// credential = ID token (JWT) emitido pelo Google Identity Services no front.
// Cria a conta automaticamente no primeiro login (ver auth.service.js).
router.post("/google", authController.loginGoogle);

// POST /api/auth/logout  (Bearer token)
// Encerra no servidor todas as sessões da conta: o token usado e os outros
// emitidos antes dele param de funcionar na hora.
router.post("/logout", authenticate, authController.logout);

export default router;
