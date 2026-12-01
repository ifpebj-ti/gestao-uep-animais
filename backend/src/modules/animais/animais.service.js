import { animaisRepository } from "./animais.repository.js";
import { uepsRepository } from "../ueps/ueps.repository.js";
import { ApiError } from "../../utils/ApiError.js";
import { parseId, parseTexto } from "../../utils/validacao.js";
import { validarAnimal } from "./animais.validators.js";
import { validarCoerencia, validarGenealogia } from "./animais.genetica.js";
import { validarTransicao } from "./animais.estados.js";
import { resolverDisponibilidade } from "./animais.disponibilidade.js";
import { hojeISO } from "../../utils/validacao.js";

/*
 * Todas as operações recebem `escopo`: a lista de UEPs que a requisição pode
 * enxergar (null = todas, só para a Diretoria). Nas rotas aninhadas
 * (/ueps/:uepId/animais) o escopo é [uepId], já conferido pelo
 * requireUepAccess; nas rotas da raiz (/animais) é resolvido pelo controller
 * a partir das UEPs do usuário (ver ueps.acesso.js).
 */

function dentroDoEscopo(escopo, uepId) {
  return escopo === null || escopo.includes(Number(uepId));
}

async function carregarNoEscopo(escopo, idRaw) {
  const id = parseId(idRaw, "id");
  const animal = await animaisRepository.findById(id);
  // Animal de outra UEP responde 404 (e não 403): pela rota de um setor não
  // dá pra descobrir se existe um animal com aquele id em outro setor.
  if (!animal || !dentroDoEscopo(escopo, animal.uep_id)) {
    throw ApiError.notFound("Animal não encontrado");
  }
  return animal;
}

/**
 * Regras do Sprint 6 sobre o estado FINAL do animal (o que já existia + o
 * que mudou): categoria x sexo x fase reprodutiva e, quando pai/mãe ou a
 * data de nascimento mudam, a genealogia. Pai e mãe precisam ser da mesma UEP.
 */
async function validarRegrasGeneticas(final, mudou) {
  validarCoerencia(final);

  const mexeuNaGenealogia = ["pai_id", "mae_id", "data_nascimento"].some((c) => c in mudou);
  if (!mexeuNaGenealogia || (!final.pai_id && !final.mae_id)) return;

  const buscarNaUep = async (id) => {
    if (!id) return null;
    const animal = await animaisRepository.findById(id);
    return animal && Number(animal.uep_id) === Number(final.uep_id) ? animal : null;
  };
  const [pai, mae] = await Promise.all([buscarNaUep(final.pai_id), buscarNaUep(final.mae_id)]);
  validarGenealogia(final, { pai, mae, paiId: final.pai_id, maeId: final.mae_id });
}

export const animaisService = {
  async list(escopo, filtros = {}, paginacao = {}) {
    const consulta = { ...filtros, ...paginacao, uepIds: escopo };

    // Sem paginacao explicita: mantem o retorno como array simples
    if (paginacao.limit === undefined || paginacao.limit === null) {
      return animaisRepository.findAll(consulta);
    }

    const [data, total] = await Promise.all([
      animaisRepository.findAll(consulta),
      animaisRepository.countTotal(consulta),
    ]);

    const limit = paginacao.limit;
    const offset = paginacao.offset ?? 0;
    return {
      data,
      total,
      limit,
      offset,
      page: Math.floor(offset / limit) + 1,
      totalPages: Math.ceil(total / limit) || 1,
    };
  },

  async getById(escopo, id) {
    return carregarNoEscopo(escopo, id);
  },

  async searchByIdentifier(escopo, params = {}) {
    const brinco = parseTexto(params.brinco, "brinco", { max: 50 });
    const corteAustraliano = parseTexto(params.corteAustraliano, "corteAustraliano", { max: 50 });
    const sisbov = parseTexto(params.sisbov, "sisbov", { max: 15 });
    if (!brinco && !corteAustraliano && !sisbov) {
      throw ApiError.badRequest(
        "Informe ao menos um identificador: brinco, corteAustraliano ou sisbov"
      );
    }
    return animaisRepository.findByIdentifier({ brinco, corteAustraliano, sisbov, uepIds: escopo });
  },

  async censo(escopo, filtros = {}) {
    const consulta = { ...filtros, uepIds: escopo };
    const [porCategoria, porRaca, porEstagioVida, total] = await Promise.all([
      animaisRepository.countByCategoria(consulta),
      animaisRepository.countByRaca(consulta),
      animaisRepository.countByEstagioVida(consulta),
      animaisRepository.countTotal(consulta),
    ]);
    return { total, porCategoria, porRaca, porEstagioVida };
  },

  /** uepIdRaw: o :uepId da rota aninhada ou o uepId do corpo (rota da raiz). */
  async create(escopo, uepIdRaw, body, createdBy) {
    if (uepIdRaw === undefined || uepIdRaw === null || uepIdRaw === "") {
      throw ApiError.badRequest("uepId, categoria e sexo são obrigatórios");
    }
    const uepId = parseId(uepIdRaw, "uepId");
    const dados = validarAnimal(body, { parcial: false });

    if (!dentroDoEscopo(escopo, uepId)) {
      throw ApiError.forbidden("Você não tem acesso a esta UEP.");
    }
    const uep = await uepsRepository.findById(uepId);
    if (!uep) throw ApiError.notFound(`UEP ${uepId} não encontrada`);

    await validarRegrasGeneticas({ ...dados, uep_id: uepId }, dados);
    validarTransicao({}, dados, { hoje: hojeISO() });
    const disponibilidade = resolverDisponibilidade({}, dados, hojeISO());
    return animaisRepository.create({
      ...dados,
      ...disponibilidade,
      uep_id: uepId,
      created_by: createdBy ?? null,
    });
  },

  /* Devolve { animal, justificativa }: justificativa != null quando a
     mudança foi uma correção fora das transições normais (vai para a
     trilha de auditoria pelo controller). */
  async update(escopo, id, body, ator = {}) {
    const atual = await carregarNoEscopo(escopo, id);
    const dados = validarAnimal(body, { parcial: true });
    await validarRegrasGeneticas({ ...atual, ...dados }, dados);
    const justificativa = validarTransicao(atual, dados, {
      role: ator.role,
      justificativa: body?.justificativa,
      hoje: hojeISO(),
    });
    const disponibilidade = resolverDisponibilidade(atual, dados, hojeISO());
    const animal = await animaisRepository.update(atual.id, { ...dados, ...disponibilidade });
    return { animal, justificativa, anterior: atual };
  },

  async disponibilidade(escopo, filtros = {}) {
    return animaisRepository.resumoDisponibilidade({ ...filtros, uepIds: escopo });
  },

  async genealogia(escopo, id) {
    const animal = await carregarNoEscopo(escopo, id);
    const [pai, mae, filhos] = await Promise.all([
      animal.pai_id ? animaisRepository.findById(animal.pai_id) : null,
      animal.mae_id ? animaisRepository.findById(animal.mae_id) : null,
      animaisRepository.findFilhos(animal.id),
    ]);
    return { animal, pai, mae, filhos };
  },

  async remove(escopo, id) {
    const atual = await carregarNoEscopo(escopo, id);
    await animaisRepository.remove(atual.id);
  },
};
