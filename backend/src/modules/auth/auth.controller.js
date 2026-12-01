import { authService } from "./auth.service.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { registrarEvento, ipDe } from "../auditoria/auditoria.service.js";

/* Login e Google não passam pelo middleware de auditoria (não há usuário
   autenticado ainda), então registram aqui o sucesso e a falha. */
function eventoDeLogin(req, acao, { user, email, erro } = {}) {
  return registrarEvento({
    usuarioId: user?.id ?? null,
    usuarioEmail: user?.email ?? (typeof email === "string" ? email.trim().toLowerCase().slice(0, 150) : null),
    usuarioRole: user?.role ?? null,
    acao,
    alvoTipo: "users",
    alvoId: user?.id ?? null,
    ip: ipDe(req),
    statusHttp: erro?.statusCode ?? 200,
    detalhes: erro ? { motivo: erro.message } : {},
  });
}

async function comAuditoria(req, acao, email, executar) {
  try {
    const resultado = await executar();
    await eventoDeLogin(req, acao, { user: resultado.user, email });
    return resultado;
  } catch (erro) {
    await eventoDeLogin(req, `${acao}_falhou`, { email, erro });
    throw erro;
  }
}

export const authController = {
  login: asyncHandler(async (req, res) => {
    const result = await comAuditoria(req, "auth.login", req.body?.email, () =>
      authService.login(req.body, { ip: ipDe(req) })
    );
    res.json(result);
  }),

  logout: asyncHandler(async (req, res) => {
    await authService.logout(req.user.id);
    res.status(204).send();
  }),

  register: asyncHandler(async (req, res) => {
    const result = await authService.register(req.body);
    res.status(201).json(result);
  }),

  loginGoogle: asyncHandler(async (req, res) => {
    const result = await comAuditoria(req, "auth.google", null, () =>
      authService.loginWithGoogle(req.body?.credential, { ip: ipDe(req) })
    );
    // conta recém-criada e pendente de aprovação -> 202 (aceito, mas ainda
    // não pode ser usado); conta ativa -> 200 normal, com token.
    res.status(result.pendente ? 202 : 200).json(result);
  }),
};
