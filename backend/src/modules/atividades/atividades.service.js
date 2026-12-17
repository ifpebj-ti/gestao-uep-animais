import { ApiError } from "../../utils/ApiError.js";
import { parseId } from "../../utils/validacao.js";
import { ROLES, ehDiretoria } from "../../config/roles.js";
import { animaisRepository } from "../animais/animais.repository.js";
import { uepsRepository } from "../ueps/ueps.repository.js";
import { atividadesRepository } from "./atividades.repository.js";
import { validarAtividade, validarEstadoFinal, ajustarHorario, parseAno } from "./atividades.validators.js";

/*
 * Calendário de atividades (Sprint 14). Todas as rotas ficam dentro de
 * /ueps/:uepId, então o acesso à UEP já foi conferido (requireUepAccess).
 *
 * Quem pode o quê:
 *   ver e registrar  -> qualquer perfil com acesso à UEP (inclusive Aluno e
 *                       Estagiário: registrar atividade de campo é a função
 *                       deles, ver ADR 0006)
 *   editar e remover -> Diretoria; quem criou; o Professor responsável pela
 *                       UEP; ou o Professor de quem criou (a própria equipe).
 *                       Ter acesso à UEP não basta (CONS-08): um Professor não
 *                       reescreve a atividade de outro Professor nem da equipe dele.
 *
 * Agenda (front de 17/11): só AULA_MANEJO tem horário; os demais tipos são
 * "o dia todo" e a hora é sempre gravada como null (ver ajustarHorario).
 */

const JANELA_DUPLICADA_SEGUNDOS = 60;

export function podeAlterar(user, atividade, uep = null) {
  if (ehDiretoria(user.role)) return true;
  const id = Number(user.id);
  if (atividade.criado_por !== null && atividade.criado_por !== undefined && Number(atividade.criado_por) === id) {
    return true;
  }
  if (user.role !== ROLES.PROFESSOR) return false;
  if (uep?.responsavel_id != null && Number(uep.responsavel_id) === id) return true;
  return atividade.criado_por_professor_id != null && Number(atividade.criado_por_professor_id) === id;
}

async function animalDaUep(uepId, animalId) {
  if (!animalId) return null;
  const animal = await animaisRepository.findById(animalId);
  return animal && Number(animal.uep_id) === Number(uepId) ? animal : null;
}

async function carregar(uepId, idRaw) {
  const id = parseId(idRaw, "id");
  const atividade = await atividadesRepository.findById(uepId, id);
  if (!atividade) throw ApiError.notFound("Atividade não encontrada");
  return atividade;
}

function anoAtual() {
  return Number(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Recife", year: "numeric" }).format(new Date()));
}

export const atividadesService = {
  async listar(uepId, query = {}) {
    return atividadesRepository.findDoAno(uepId, parseAno(query.ano, anoAtual()));
  },

  async criar(user, uepId, body) {
    const dados = validarAtividade(body, { parcial: false });
    ajustarHorario(dados, dados);
    validarEstadoFinal(dados, await animalDaUep(uepId, dados.animal_id));
    if (await atividadesRepository.existeDuplicadaRecente(uepId, dados, user.id, JANELA_DUPLICADA_SEGUNDOS)) {
      throw ApiError.conflict("Essa mesma atividade acabou de ser registrada por você.");
    }
    return atividadesRepository.create(uepId, dados, user.id);
  },

  async atualizar(user, uepId, idRaw, body) {
    const atual = await carregar(uepId, idRaw);
    if (!podeAlterar(user, atual, await uepsRepository.findById(uepId))) {
      throw ApiError.forbidden("Só quem registrou a atividade, o professor dela ou o responsável pela UEP pode alterá-la.");
    }
    const dados = validarAtividade(body, { parcial: true });
    const final = { ...atual, ...dados };
    ajustarHorario(final, dados);
    validarEstadoFinal(final, await animalDaUep(uepId, final.animal_id));
    return atividadesRepository.update(uepId, atual.id, dados, user.id);
  },

  async remover(user, uepId, idRaw) {
    const atual = await carregar(uepId, idRaw);
    if (!podeAlterar(user, atual, await uepsRepository.findById(uepId))) {
      throw ApiError.forbidden("Só quem registrou a atividade, o professor dela ou o responsável pela UEP pode removê-la.");
    }
    await atividadesRepository.remove(uepId, atual.id);
  },
};
