import { authService } from "./auth.service.js";
import { recuperacaoService } from "./recuperacao.service.js";
import { mfaService } from "./mfa.service.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { registrarEvento, ipDe } from "../auditoria/auditoria.service.js";
import { gravarCookieDeSessao, apagarCookieDeSessao } from "../../utils/sessaoCookie.js";

/* O token vai só no cookie HttpOnly: o corpo leva os dados do usuário, nunca
   o token, para que nenhum script da página consiga ler a sessão. */
function semToken(res, { token, ...resto }) {
  if (token) gravarCookieDeSessao(res, token);
  return resto;
}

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
    // senha certa da Diretoria, esperando o segundo fator: não é falha
    const sufixo = erro.details?.mfa ? "_aguarda_mfa" : "_falhou";
    await eventoDeLogin(req, `${acao}${sufixo}`, { email, erro });
    throw erro;
  }
}

export const authController = {
  login: asyncHandler(async (req, res) => {
    const result = await comAuditoria(req, "auth.login", req.body?.email, () =>
      authService.login(req.body, { ip: ipDe(req) })
    );
    res.json(semToken(res, result));
  }),

  mfaIniciarAtivacao: asyncHandler(async (req, res) => {
    res.json(await mfaService.iniciarAtivacao(req.body?.desafio));
  }),

  // Ativou: devolve a sessão e os códigos de recuperação (mostrados uma vez só).
  mfaConfirmarAtivacao: asyncHandler(async (req, res) => {
    const result = await comAuditoria(req, "auth.mfa_ativado", null, () =>
      mfaService.confirmarAtivacao(req.body?.desafio, req.body?.codigo, { ip: ipDe(req) })
    );
    res.json(semToken(res, result));
  }),

  mfaVerificar: asyncHandler(async (req, res) => {
    const usaRecuperacao = typeof req.body?.codigoRecuperacao === "string" && req.body.codigoRecuperacao.trim();
    const acao = usaRecuperacao ? "auth.mfa_recuperacao" : "auth.mfa";
    const result = await comAuditoria(req, acao, null, () =>
      mfaService.verificar(req.body?.desafio, req.body ?? {}, { ip: ipDe(req) })
    );
    res.json(semToken(res, result));
  }),

  logout: asyncHandler(async (req, res) => {
    await authService.logout(req.user.id);
    apagarCookieDeSessao(res);
    res.status(204).send();
  }),

  esqueciSenha: asyncHandler(async (req, res) => {
    const { message, usuario } = await recuperacaoService.pedir(req.body?.email, { ip: ipDe(req) });
    if (usuario) {
      await registrarEvento({
        usuarioId: usuario.id, usuarioEmail: usuario.email, usuarioRole: usuario.role,
        acao: "auth.recuperacao_pedida", alvoTipo: "users", alvoId: usuario.id, ip: ipDe(req), statusHttp: 202,
      });
    }
    res.status(202).json({ message });
  }),

  redefinirSenha: asyncHandler(async (req, res) => {
    const usuario = await recuperacaoService.redefinir(req.body);
    await registrarEvento({
      usuarioId: usuario.id, usuarioEmail: usuario.email,
      acao: "auth.senha_redefinida_por_link", alvoTipo: "users", alvoId: usuario.id, ip: ipDe(req), statusHttp: 204,
    });
    res.status(204).send();
  }),

  register: asyncHandler(async () => {
    authService.register();
  }),

  loginGoogle: asyncHandler(async (req, res) => {
    const result = await comAuditoria(req, "auth.google", null, () =>
      authService.loginWithGoogle(req.body?.credential, { ip: ipDe(req) })
    );
    // conta recém-criada e pendente de aprovação -> 202 (aceito, mas ainda
    // não pode ser usado); conta ativa -> 200 normal, com o cookie de sessão.
    res.status(result.pendente ? 202 : 200).json(semToken(res, result));
  }),
};
