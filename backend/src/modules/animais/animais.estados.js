import { ApiError } from "../../utils/ApiError.js";
import { ROLES, ehDiretoria } from "../../config/roles.js";

/*
 * Máquina de estados do status reprodutivo (CONS-18). Antes o status era
 * livre: um animal saía do DESCARTE com uma troca de status, um animal com
 * óbito voltava ao rebanho e uma bezerra virava prenhe.
 *
 * Transições normais (sem justificativa):
 *   EM_CRESCIMENTO -> VAZIA, PRENHE, NAO_APLICAVEL, DESCARTE
 *   VAZIA          -> PRENHE, LACTANTE, DESCARTE
 *   PRENHE         -> LACTANTE, VAZIA (aborto/parto sem lactação), DESCARTE
 *   LACTANTE       -> VAZIA, PRENHE, DESCARTE
 *   NAO_APLICAVEL  -> EM_CRESCIMENTO, DESCARTE
 *   DESCARTE       -> nenhuma
 * Qualquer outra (inclusive sair do DESCARTE) é correção: só Professor ou
 * Diretoria, com "justificativa" (10 a 300 caracteres), que vai para a
 * trilha de auditoria.
 *
 * Animal com óbito ou vendido é registro encerrado: status e
 * disponibilidade não mudam mais, a não ser por correção da Diretoria.
 */
export const TRANSICOES = Object.freeze({
  EM_CRESCIMENTO: ["VAZIA", "PRENHE", "NAO_APLICAVEL", "DESCARTE"],
  VAZIA: ["PRENHE", "LACTANTE", "DESCARTE"],
  PRENHE: ["LACTANTE", "VAZIA", "DESCARTE"],
  LACTANTE: ["VAZIA", "PRENHE", "DESCARTE"],
  NAO_APLICAVEL: ["EM_CRESCIMENTO", "DESCARTE"],
  DESCARTE: [],
});

export const MOTIVOS_DEFINITIVOS = ["OBITO", "VENDIDO"];
export const IDADE_MINIMA_REPRODUTIVA_MESES = 6;

export function mesesEntre(inicioISO, fimISO) {
  const [a1, m1, d1] = inicioISO.split("-").map(Number);
  const [a2, m2, d2] = fimISO.split("-").map(Number);
  return (a2 - a1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0);
}

function lerJustificativa(valor) {
  if (valor === undefined || valor === null || valor === "") return null;
  if (typeof valor !== "string" || valor.trim().length < 10 || valor.trim().length > 300) {
    throw ApiError.badRequest("justificativa deve ter de 10 a 300 caracteres.");
  }
  return valor.trim();
}

/**
 * Confere a mudança pedida contra o estado atual. Devolve a justificativa
 * usada (string) quando a mudança foi uma correção, ou null.
 * Na criação, passe atual = {}.
 */
export function validarTransicao(atual, dados, { role, justificativa: bruta, hoje }) {
  const justificativa = lerJustificativa(bruta);
  const podeCorrigir = ehDiretoria(role) || role === ROLES.PROFESSOR;
  let usouJustificativa = false;

  const exigirCorrecao = (mensagem, { soDiretoria = false } = {}) => {
    const autorizado = soDiretoria ? ehDiretoria(role) : podeCorrigir;
    if (!justificativa || !autorizado) {
      throw ApiError.badRequest(
        `${mensagem} Para corrigir, ${soDiretoria ? "a Diretoria" : "um Professor ou a Diretoria"} precisa enviar uma justificativa.`
      );
    }
    usouJustificativa = true;
  };

  const mexeNoEstado =
    "status_reprodutivo" in dados || "disponivel" in dados || "motivo_indisponibilidade" in dados;
  const motivoAtual = atual.motivo_indisponibilidade ?? null;
  if (MOTIVOS_DEFINITIVOS.includes(motivoAtual) && mexeNoEstado) {
    const mudaDeVerdade =
      ("status_reprodutivo" in dados && dados.status_reprodutivo !== atual.status_reprodutivo) ||
      ("disponivel" in dados && dados.disponivel !== atual.disponivel) ||
      ("motivo_indisponibilidade" in dados && dados.motivo_indisponibilidade !== motivoAtual);
    if (mudaDeVerdade) {
      exigirCorrecao(`Animal registrado como ${motivoAtual === "OBITO" ? "óbito" : "vendido"} não volta ao rebanho.`, {
        soDiretoria: true,
      });
    }
  }

  const de = atual.status_reprodutivo;
  const para = dados.status_reprodutivo;
  if (de && para && para !== de && !TRANSICOES[de]?.includes(para) && !usouJustificativa) {
    exigirCorrecao(`Mudança de status ${de} para ${para} não é uma transição normal.`);
  }

  const statusFinal = para ?? de;
  const nascimento = "data_nascimento" in dados ? dados.data_nascimento : atual.data_nascimento;
  if (["PRENHE", "LACTANTE"].includes(statusFinal) && nascimento && hoje) {
    if (mesesEntre(nascimento, hoje) < IDADE_MINIMA_REPRODUTIVA_MESES) {
      throw ApiError.badRequest(
        `Status ${statusFinal} exige pelo menos ${IDADE_MINIMA_REPRODUTIVA_MESES} meses de idade pela data de nascimento.`
      );
    }
  }

  return usouJustificativa ? justificativa : null;
}
