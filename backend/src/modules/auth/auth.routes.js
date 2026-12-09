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

// Recuperação de senha por e-mail (precisa de SMTP configurado; ver .env.example)
// POST /api/auth/esqueci-senha    { email }  -> 202, mesma resposta exista ou não a conta
// POST /api/auth/redefinir-senha  { token, novaSenha } -> 204
router.post("/esqueci-senha", authController.esqueciSenha);
router.post("/redefinir-senha", authController.redefinirSenha);

// Segundo fator da Diretoria (#304, ver mfa.service.js). O desafio vem do
// 401 do login (details.mfa.desafio) e vale 5 minutos.
// POST /api/auth/mfa/ativacao            { desafio }          -> QR code
// POST /api/auth/mfa/ativacao/confirmar  { desafio, codigo }  -> sessão + códigos de recuperação
// POST /api/auth/mfa/verificar           { desafio, codigo } | { desafio, codigoRecuperacao } -> sessão
router.post("/mfa/ativacao", authController.mfaIniciarAtivacao);
router.post("/mfa/ativacao/confirmar", authController.mfaConfirmarAtivacao);
router.post("/mfa/verificar", authController.mfaVerificar);

// POST /api/auth/logout  (Bearer token)
// Encerra no servidor todas as sessões da conta: o token usado e os outros
// emitidos antes dele param de funcionar na hora.
router.post("/logout", authenticate, authController.logout);

export default router;
