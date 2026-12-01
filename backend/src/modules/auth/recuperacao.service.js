import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { usersRepository } from "../users/users.repository.js";
import { validarNovaSenha } from "../users/users.service.js";
import { ApiError } from "../../utils/ApiError.js";
import { limites } from "../../utils/limiteTentativas.js";
import { emailConfigurado, enviarEmailEmSegundoPlano, urlDoApp } from "../../utils/email.js";

/*
 * "Esqueci minha senha" (front: #/esqueci-senha e #/redefinir-senha?token=).
 *   POST /auth/esqueci-senha    { email }            -> sempre a mesma resposta
 *   POST /auth/redefinir-senha  { token, novaSenha }  -> troca e derruba sessões
 * O link vale 30 minutos e uma vez. Pedir um novo invalida o anterior.
 */
const VALIDADE_MINUTOS = 30;
export const MSG_PEDIDO =
  "Se existir uma conta com esse e-mail, enviamos um link para criar uma nova senha.";
const MSG_SEM_EMAIL =
  "A recuperação por e-mail não está configurada neste servidor. " +
  "Peça ao seu professor ou à Diretoria para redefinir sua senha.";

export const hashDoToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

function textoDoEmail(nome, link) {
  return [
    `Olá, ${nome}.`,
    "",
    "Recebemos um pedido para criar uma nova senha no SISGEP. Para continuar, abra o link abaixo",
    `em até ${VALIDADE_MINUTOS} minutos:`,
    "",
    link,
    "",
    "Se não foi você, ignore este e-mail: sua senha atual continua valendo.",
  ].join("\n");
}

export const recuperacaoService = {
  async pedir(email, { ip } = {}) {
    if (typeof email !== "string" || !email.trim() || email.length > 150) {
      throw ApiError.badRequest("Informe o e-mail da conta.");
    }
    if (!emailConfigurado()) throw new ApiError(503, MSG_SEM_EMAIL);

    const espera = ip ? limites.recuperacaoPorIp.segundosBloqueado(ip) : 0;
    if (espera > 0) throw ApiError.tooManyRequests("Muitos pedidos seguidos. Tente de novo mais tarde.", espera);
    if (ip) {
      const bloqueio = limites.recuperacaoPorIp.registrarFalha(ip);
      if (bloqueio > 0) throw ApiError.tooManyRequests("Muitos pedidos seguidos. Tente de novo mais tarde.", bloqueio);
    }

    const normalizado = email.trim().toLowerCase();
    // limite por conta é silencioso: responder diferente revelaria a conta
    const contaLiberada =
      limites.recuperacaoPorConta.segundosBloqueado(normalizado) === 0 &&
      limites.recuperacaoPorConta.registrarFalha(normalizado) === 0;

    const user = contaLiberada ? await usersRepository.findByEmail(normalizado) : null;
    if (user?.ativo) {
      const token = crypto.randomBytes(32).toString("base64url");
      await usersRepository.criarRecuperacao(user.id, hashDoToken(token), VALIDADE_MINUTOS, ip ?? null);
      const link = `${urlDoApp()}/#/redefinir-senha?token=${encodeURIComponent(token)}`;
      // em segundo plano: esperar o SMTP só para quem existe viraria oráculo de tempo
      enviarEmailEmSegundoPlano({ para: user.email, assunto: "SISGEP: criar uma nova senha", texto: textoDoEmail(user.nome, link) });
      return { message: MSG_PEDIDO, usuario: user };
    }
    return { message: MSG_PEDIDO, usuario: null };
  },

  async redefinir({ token, novaSenha } = {}) {
    if (typeof token !== "string" || token.length < 20 || token.length > 200) {
      throw ApiError.badRequest("Link inválido ou expirado. Peça um novo em \"Esqueci minha senha\".");
    }
    validarNovaSenha(novaSenha);
    const user = await usersRepository.consumirRecuperacao(hashDoToken(token));
    if (!user) {
      throw ApiError.badRequest("Link inválido ou expirado. Peça um novo em \"Esqueci minha senha\".");
    }
    // a regra que depende do e-mail só dá para conferir depois de achar a conta;
    // se falhar aqui, o link já foi gasto e a pessoa pede outro
    validarNovaSenha(novaSenha, user.email);
    await usersRepository.updatePassword(user.id, await bcrypt.hash(novaSenha, 10));
    limites.loginPorConta.limpar(user.email);
    enviarEmailEmSegundoPlano({
      para: user.email,
      assunto: "SISGEP: sua senha foi alterada",
      texto: `Olá, ${user.nome}.\n\nA senha da sua conta no SISGEP acabou de ser alterada pelo link de recuperação.\nSe não foi você, avise a Diretoria imediatamente.`,
    });
    return user;
  },
};
