import { uepsRepository } from "./ueps.repository.js";
import { ApiError } from "../../utils/ApiError.js";
import { UEP_TIPOS } from "../../config/enums.js";
import { parseId, parseEnumOpcional, parseTexto, parseBooleanoOpcional } from "../../utils/validacao.js";
import { ROLES, ehDiretoria } from "../../config/roles.js";
import { usersRepository } from "../users/users.repository.js";
import { uepsAcessiveis } from "./ueps.acesso.js";
import { avisarDiretoria } from "../../utils/avisos.js";

function assertValidTipo(tipo) {
  if (!UEP_TIPOS.includes(tipo)) {
    throw ApiError.badRequest(
      "Tipo de UEP inválido."
    );
  }
}

/* Corpo de criação/edição (CONS-19): tipos e tamanhos conferidos aqui, para
   um nome em forma de objeto ou longo demais virar 400, não 500. */
function validarCorpo(body, { parcial }) {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    throw ApiError.badRequest("Corpo da requisição inválido.");
  }
  const dados = {};
  if (!parcial || body.nome !== undefined) {
    dados.nome = parseTexto(body.nome, "nome", { max: 150, obrigatorio: true });
  }
  if (!parcial || body.tipo !== undefined) {
    if (!body.tipo) throw ApiError.badRequest("nome e tipo são obrigatórios");
    if (typeof body.tipo !== "string") throw ApiError.badRequest("tipo inválido.");
    assertValidTipo(body.tipo);
    dados.tipo = body.tipo;
  }
  if (body.descricao !== undefined) dados.descricao = parseTexto(body.descricao, "descricao", { max: 1000 });
  if (body.responsavelId !== undefined && body.responsavelId !== null && body.responsavelId !== "") {
    dados.responsavelId = parseId(body.responsavelId, "responsavelId");
  }
  if (parcial && body.ativo !== undefined) dados.ativo = parseBooleanoOpcional(body.ativo, "ativo");
  return dados;
}

/* Responsável pelo setor só pode ser um Professor ativo (CONS-30); antes
   qualquer id de usuário era aceito, inclusive de Aluno. Numa UEP que já
   existe, ele também precisa ter acesso a ela (vínculo concedido pela
   Diretoria em Controle de Acesso). */
async function validarResponsavel(responsavelId, uepId = null) {
  if (responsavelId === undefined) return;
  const user = await usersRepository.findById(responsavelId);
  if (!user || user.role !== ROLES.PROFESSOR || !user.ativo) {
    throw ApiError.badRequest("O responsável pela UEP precisa ser um Professor ativo.");
  }
  if (uepId !== null && !(user.ueps || []).some((u) => Number(u.id) === Number(uepId))) {
    throw ApiError.badRequest("O responsável precisa ter acesso a esta UEP. Conceda o acesso em Controle de Acesso antes.");
  }
}

export const uepsService = {
  /* Diretoria vê todas; os demais, só as UEPs a que têm acesso (CONS-14).
     Antes qualquer conta logada listava todos os setores com responsável e
     total de animais. */
  async list(filters = {}, user) {
    const ueps = await uepsRepository.findAll({
      ...filters,
      tipo: parseEnumOpcional(filters.tipo, UEP_TIPOS, "tipo"),
    });
    if (!user || ehDiretoria(user.role)) return ueps;
    const acessiveis = await uepsAcessiveis(user);
    return ueps.filter((u) => acessiveis.includes(u.id));
  },

  /* UEP fora do alcance responde 404, igual a inexistente. */
  async getById(idRaw, user) {
    const id = parseId(idRaw, "id");
    const uep = await uepsRepository.findById(id);
    if (!uep) throw ApiError.notFound("UEP não encontrada");
    if (user && !ehDiretoria(user.role) && !(await uepsAcessiveis(user)).includes(uep.id)) {
      throw ApiError.notFound("UEP não encontrada");
    }
    return uep;
  },

  /* Na criação a UEP ainda não existe: o responsável indicado recebe o
     acesso a ela junto, para o vínculo existir desde o começo. */
  async create(body) {
    const dados = validarCorpo(body, { parcial: false });
    await validarResponsavel(dados.responsavelId);
    const criada = await uepsRepository.create(dados);
    if (dados.responsavelId) await usersRepository.concederUep(dados.responsavelId, criada.id);
    return criada;
  },

  async update(idRaw, body = {}) {
    const id = parseId(idRaw, "id");
    const dados = validarCorpo(body, { parcial: true });
    await validarResponsavel(dados.responsavelId, id);
    const updated = await uepsRepository.update(id, dados);
    if (!updated) throw ApiError.notFound("UEP não encontrada");
    return updated;
  },

  async listarExcluidas() {
    return uepsRepository.findAll({ excluidas: true });
  },

  async impacto(idRaw) {
    const uep = await this.getById(idRaw);
    return { uep: { id: uep.id, nome: uep.nome }, ...(await uepsRepository.impacto(uep.id)) };
  },

  /* DELETE /ueps/:id { confirmar, motivo } (CONS-04): exige o nome exato da
     UEP em "confirmar" e um motivo. A exclusão é lógica: nada é apagado, a
     UEP e tudo que é dela saem das telas e a Diretoria pode restaurar. */
  async remove(idRaw, { confirmar, motivo } = {}, actor = {}) {
    const uep = await this.getById(idRaw);
    if (typeof confirmar !== "string" || confirmar.trim() !== uep.nome) {
      throw ApiError.badRequest(
        "Para excluir, envie em \"confirmar\" o nome exato da UEP. Veja antes o que será afetado em GET /api/ueps/:id/impacto."
      );
    }
    const motivoLimpo = typeof motivo === "string" ? motivo.trim() : "";
    if (motivoLimpo.length < 5 || motivoLimpo.length > 500) {
      throw ApiError.badRequest("Informe o motivo da exclusão (de 5 a 500 caracteres).");
    }
    await uepsRepository.excluir(uep.id, { porUserId: actor.id ?? null, motivo: motivoLimpo });
    await avisarDiretoria(actor, `UEP "${uep.nome}" excluída`, `A UEP "${uep.nome}" (id ${uep.id}) foi excluída. Motivo: ${motivoLimpo}`);
  },

  async restaurar(idRaw, actor = {}) {
    const id = parseId(idRaw, "id");
    const existente = await uepsRepository.findById(id, { incluirExcluida: true });
    if (!existente || !existente.excluida_em) throw ApiError.notFound("UEP excluída não encontrada");
    const restaurada = await uepsRepository.restaurar(id);
    await avisarDiretoria(actor, `UEP "${restaurada.nome}" restaurada`, `A UEP "${restaurada.nome}" (id ${id}) foi restaurada.`);
    return restaurada;
  },
};
