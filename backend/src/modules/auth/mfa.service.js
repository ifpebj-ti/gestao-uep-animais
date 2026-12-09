import crypto from "node:crypto";
import QRCode from "qrcode";
import { mfaRepository } from "./mfa.repository.js";
import { ApiError } from "../../utils/ApiError.js";
import { ROLES } from "../../config/roles.js";
import { limites } from "../../utils/limiteTentativas.js";
import { cifrar, decifrar } from "../../utils/cifra.js";
import { gerarSegredo, verificarCodigo, urlOtpauth } from "../../utils/totp.js";
import { assinarDesafioMfa, verificarDesafioMfa, tokenDeSessao } from "../../utils/jwt.js";

/*
 * Segundo fator (TOTP) no login com senha da Diretoria (#304, ADR 0021).
 *
 *   1. POST /auth/login com a senha certa de uma conta ADMIN responde 401
 *      com details.mfa = { etapa, desafio } em vez da sessão:
 *        etapa "ativar"    -> a conta ainda não tem MFA e precisa cadastrar;
 *        etapa "verificar" -> pedir o código do aplicativo.
 *   2a. ativar: POST /auth/mfa/ativacao { desafio } devolve o QR code;
 *       POST /auth/mfa/ativacao/confirmar { desafio, codigo } ativa, devolve
 *       os códigos de recuperação (mostrados uma vez só) e abre a sessão.
 *   2b. verificar: POST /auth/mfa/verificar { desafio, codigo } ou
 *       { desafio, codigoRecuperacao } abre a sessão.
 *
 * O desafio vale 5 minutos e cai junto se a senha for trocada (leva a
 * versão de sessão). Código errado conta no mesmo limite de tentativas do
 * login (por conta e por IP). O login pelo Google não passa por aqui: a
 * conta Google já tem as proteções dela.
 */
const QTD_CODIGOS_RECUPERACAO = 10;
const MSG_ATIVAR =
  "A Diretoria precisa ativar a verificação em duas etapas: cadastre o SISGEP num aplicativo autenticador para concluir o login.";
const MSG_VERIFICAR = "Digite o código de 6 dígitos do aplicativo autenticador para concluir o login.";
const MSG_MUITAS = "Muitas tentativas seguidas. Aguarde alguns minutos e tente de novo.";

/* MFA_DIRETORIA=obrigatorio liga a exigência para toda conta da Diretoria.
   Desligado, só pede o código de quem já ativou. */
export function mfaObrigatorio(env = process.env) {
  return (env.MFA_DIRETORIA ?? "").trim().toLowerCase() === "obrigatorio";
}

export function precisaDeMfa(user, env = process.env) {
  if (!user || user.role !== ROLES.ADMIN) return false;
  return Boolean(user.mfa_ativo) || mfaObrigatorio(env);
}

const hashCodigo = (codigo) =>
  crypto.createHash("sha256").update(String(codigo).toUpperCase().replace(/[^A-Z0-9]/g, "")).digest("hex");

/* 10 códigos como "K7Q2-M9XP": 40 bits cada, base32 sem letras confusas. */
export function gerarCodigosRecuperacao(qtd = QTD_CODIGOS_RECUPERACAO) {
  const alfabeto = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: qtd }, () => {
    const bytes = crypto.randomBytes(8);
    const letras = [...bytes].map((b) => alfabeto[b % alfabeto.length]).join("");
    return `${letras.slice(0, 4)}-${letras.slice(4, 8)}`;
  });
}

/** Erro que a etapa 1 do login devolve no lugar da sessão. */
export function exigirSegundoFator(user) {
  const etapa = user.mfa_ativo ? "verificar" : "ativar";
  return new ApiError(401, etapa === "ativar" ? MSG_ATIVAR : MSG_VERIFICAR, {
    mfa: { etapa, desafio: assinarDesafioMfa(user, etapa) },
  });
}

function barrar(ip, email) {
  const espera = Math.max(
    ip ? limites.loginPorIp.segundosBloqueado(ip) : 0,
    limites.loginPorConta.segundosBloqueado(email)
  );
  if (espera > 0) throw ApiError.tooManyRequests(MSG_MUITAS, espera);
}

function contarFalha(ip, email) {
  const espera = Math.max(
    ip ? limites.loginPorIp.registrarFalha(ip) : 0,
    limites.loginPorConta.registrarFalha(email)
  );
  if (espera > 0) throw ApiError.tooManyRequests(MSG_MUITAS, espera);
}

/* Confere o desafio e devolve a conta. Conta que mudou de senha, foi
   desativada ou deixou de ser Diretoria invalida o desafio. */
async function contaDoDesafio(desafio, etapaEsperada) {
  let payload;
  try {
    if (typeof desafio !== "string" || !desafio) throw new Error("sem desafio");
    payload = verificarDesafioMfa(desafio);
  } catch {
    throw ApiError.unauthorized("O tempo para a verificação acabou. Entre de novo com e-mail e senha.");
  }
  if (payload.etapa !== etapaEsperada) throw ApiError.badRequest("Etapa da verificação inválida.");
  const conta = await mfaRepository.findConta(Number(payload.sub));
  if (!conta || !conta.ativo || conta.role !== ROLES.ADMIN || (payload.ver ?? 0) !== conta.sessao_versao) {
    throw ApiError.unauthorized("O tempo para a verificação acabou. Entre de novo com e-mail e senha.");
  }
  if (etapaEsperada === "ativar" && conta.mfa_ativo) {
    throw ApiError.conflict("A verificação em duas etapas já está ativa nesta conta. Entre de novo.");
  }
  if (etapaEsperada === "verificar" && !conta.mfa_ativo) {
    throw ApiError.unauthorized("Entre de novo com e-mail e senha.");
  }
  return conta;
}

function sessaoDe(conta) {
  return {
    token: tokenDeSessao(conta),
    user: { id: conta.id, nome: conta.nome, email: conta.email, role: conta.role },
  };
}

function segredoPendente(conta) {
  if (!conta.mfa_segredo) return null;
  try {
    return decifrar(conta.mfa_segredo);
  } catch {
    return null; // cifrado com outra chave (MFA_CHAVE/JWT_SECRET trocados): gera outro
  }
}

export const mfaService = {
  /* POST /auth/mfa/ativacao: segredo novo (cifrado no banco, ainda inativo). */
  async iniciarAtivacao(desafio) {
    const conta = await contaDoDesafio(desafio, "ativar");
    // Reaproveita o segredo ainda não ativado: quem leu o QR, saiu e entrou
    // de novo continua com a conta certa no aplicativo. zerar-mfa apaga o
    // segredo, e aí um novo é gerado.
    let segredo = segredoPendente(conta);
    if (!segredo) {
      segredo = gerarSegredo();
      await mfaRepository.guardarSegredoPendente(conta.id, cifrar(segredo));
    }
    const url = urlOtpauth(segredo, conta.email);
    return {
      otpauthUrl: url,
      qrCode: await QRCode.toDataURL(url, { margin: 1, width: 240 }),
      segredo,
    };
  },

  /* POST /auth/mfa/ativacao/confirmar: o primeiro código prova que o
     aplicativo foi cadastrado. Devolve os códigos de recuperação. */
  async confirmarAtivacao(desafio, codigo, { ip } = {}) {
    const conta = await contaDoDesafio(desafio, "ativar");
    barrar(ip, conta.email);
    if (!conta.mfa_segredo) throw ApiError.badRequest("Gere o QR code antes de confirmar.");
    const passo = verificarCodigo(decifrar(conta.mfa_segredo), codigo);
    if (passo === null) {
      contarFalha(ip, conta.email);
      throw ApiError.unauthorized("Código incorreto. Confira o relógio do celular e tente o código atual.");
    }
    const codigos = gerarCodigosRecuperacao();
    await mfaRepository.ativar(conta.id, passo, codigos.map(hashCodigo));
    limites.loginPorConta.limpar(conta.email);
    return { ...sessaoDe(conta), codigosRecuperacao: codigos };
  },

  /* POST /auth/mfa/verificar: código do aplicativo ou de recuperação. */
  async verificar(desafio, { codigo, codigoRecuperacao } = {}, { ip } = {}) {
    const conta = await contaDoDesafio(desafio, "verificar");
    barrar(ip, conta.email);

    if (typeof codigoRecuperacao === "string" && codigoRecuperacao.trim()) {
      if (!(await mfaRepository.consumirRecuperacao(conta.id, hashCodigo(codigoRecuperacao)))) {
        contarFalha(ip, conta.email);
        throw ApiError.unauthorized("Código de recuperação inválido ou já usado.");
      }
      limites.loginPorConta.limpar(conta.email);
      return {
        ...sessaoDe(conta),
        usouRecuperacao: true,
        recuperacoesRestantes: await mfaRepository.recuperacoesRestantes(conta.id),
      };
    }

    const passo = verificarCodigo(decifrar(conta.mfa_segredo), codigo, { ultimoPasso: conta.mfa_ultimo_passo });
    // consumirPasso fecha a corrida de dois envios do mesmo código ao mesmo tempo
    if (passo === null || !(await mfaRepository.consumirPasso(conta.id, passo))) {
      contarFalha(ip, conta.email);
      throw ApiError.unauthorized("Código incorreto ou já usado. Aguarde o próximo código do aplicativo.");
    }
    limites.loginPorConta.limpar(conta.email);
    return { ...sessaoDe(conta), usouRecuperacao: false };
  },
};
