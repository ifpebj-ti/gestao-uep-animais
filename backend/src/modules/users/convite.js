import crypto from "node:crypto";
import { usersRepository } from "./users.repository.js";
import { emailConfigurado, enviarEmailEmSegundoPlano, urlDoApp } from "../../utils/email.js";
import { isEmailInstitucional } from "../../utils/emailInstitucional.js";

/*
 * Conta criada sem senha (sem a "senha temporária" que o Professor tinha de
 * inventar e repassar). A pessoa entra de um destes jeitos:
 *   - pelo Google, se o e-mail for institucional (@ifpe.edu.br e subdomínios);
 *   - pelo link do convite, que leva à mesma tela de "criar nova senha" da
 *     recuperação (#/redefinir-senha?token=...). Vale 3 dias e uma vez.
 * O token usa a mesma tabela da recuperação (só o SHA-256 fica no banco).
 */
export const VALIDADE_CONVITE_MINUTOS = 3 * 24 * 60;

const hashDoToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

/** Como a conta sem senha vai entrar; null se não há jeito nenhum. */
export function caminhosDeAcesso(email) {
  const caminhos = { google: isEmailInstitucional(email), conviteEmail: emailConfigurado() };
  return caminhos.google || caminhos.conviteEmail ? caminhos : null;
}

function textoDoConvite(nome, quemConvidou, link, google, aprovado) {
  return [
    `Olá, ${nome}.`,
    "",
    aprovado
      ? `${quemConvidou} aprovou o seu acesso ao SISGEP, o sistema de gestão das UEPs do IFPE.`
      : `${quemConvidou} cadastrou você no SISGEP, o sistema de gestão das UEPs do IFPE.`,
    "Para escolher a sua senha, abra o link abaixo em até 3 dias:",
    "",
    link,
    "",
    google ? 'Se preferir, você também pode entrar com o seu e-mail institucional pelo botão "Continuar com o Google".' : "",
    "Se você não esperava este convite, ignore este e-mail.",
  ]
    .filter((linha, i, todas) => linha !== "" || todas[i - 1] !== "")
    .join("\n");
}

/** Gera o link de uso único e manda o e-mail em segundo plano. Devolve se mandou.
    aprovado = true: o texto fala do pedido de acesso aprovado. */
export async function enviarConvite(user, quemConvidou, { aprovado = false } = {}) {
  if (!emailConfigurado()) return false;
  const token = crypto.randomBytes(32).toString("base64url");
  await usersRepository.criarRecuperacao(user.id, hashDoToken(token), VALIDADE_CONVITE_MINUTOS, null);
  const link = `${urlDoApp()}/#/redefinir-senha?token=${encodeURIComponent(token)}`;
  enviarEmailEmSegundoPlano({
    para: user.email,
    assunto: aprovado ? "SISGEP: acesso aprovado, crie sua senha" : "SISGEP: você foi cadastrado, crie sua senha",
    texto: textoDoConvite(user.nome, quemConvidou, link, isEmailInstitucional(user.email), aprovado),
  });
  return true;
}
