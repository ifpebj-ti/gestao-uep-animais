import { Router } from "express";
import { authController } from "./auth.controller.js";
import { authenticate } from "../../middlewares/authMiddleware.js";

const router = Router();

// POST /api/auth/login    { email, senha }
router.post("/login", authController.login);

// POST /api/auth/register -> 403 sempre: o autocadastro público foi desligado.
// A rota continua existindo para o front mostrar a orientação de como entrar.
router.post("/register", authController.register);

// POST /api/auth/google  { credential }
// credential = ID token (JWT) emitido pelo Google Identity Services no front.
// Cria a conta automaticamente no primeiro login (ver auth.service.js).
router.post("/google", authController.loginGoogle);

// Pedido de acesso de estudante sem conta (o login com Google devolveu um desafio)
// POST /api/auth/pedido/opcoes  { desafio }                       -> UEPs e Professores
// POST /api/auth/pedido         { desafio, uepId, professorId }   -> 202, conta pendente
router.post("/pedido/opcoes", authController.pedidoOpcoes);
router.post("/pedido", authController.pedidoEnviar);

// Recuperação de senha por e-mail (precisa de SMTP configurado; ver .env.example)
// POST /api/auth/esqueci-senha    { email }  -> 202, mesma resposta exista ou não a conta
// POST /api/auth/redefinir-senha  { token, novaSenha } -> 204
router.post("/esqueci-senha", authController.esqueciSenha);
router.post("/redefinir-senha", authController.redefinirSenha);

// POST /api/auth/logout  (Bearer token)
// Encerra no servidor todas as sessões da conta: o token usado e os outros
// emitidos antes dele param de funcionar na hora.
router.post("/logout", authenticate, authController.logout);

export default router;
