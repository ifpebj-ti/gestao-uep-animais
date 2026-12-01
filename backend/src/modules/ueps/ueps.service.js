import { uepsRepository } from "./ueps.repository.js";
import { ApiError } from "../../utils/ApiError.js";
import { UEP_TIPOS } from "../../config/enums.js";
import { parseId, parseEnumOpcional } from "../../utils/validacao.js";

function assertValidTipo(tipo) {
  if (!UEP_TIPOS.includes(tipo)) {
    throw ApiError.badRequest(
      `Tipo de UEP inválido: ${tipo}. Valores aceitos: ${UEP_TIPOS.join(", ")}`
    );
  }
}

export const uepsService = {
  async list(filters = {}) {
    return uepsRepository.findAll({
      ...filters,
      tipo: parseEnumOpcional(filters.tipo, UEP_TIPOS, "tipo"),
    });
  },

  async getById(idRaw) {
    const id = parseId(idRaw, "id");
    const uep = await uepsRepository.findById(id);
    if (!uep) throw ApiError.notFound("UEP não encontrada");
    return uep;
  },

  async create({ nome, tipo, descricao, responsavelId }) {
    if (!nome || !tipo) throw ApiError.badRequest("nome e tipo são obrigatórios");
    assertValidTipo(tipo);
    return uepsRepository.create({ nome, tipo, descricao, responsavelId });
  },

  async update(idRaw, data = {}) {
    const id = parseId(idRaw, "id");
    if (data.tipo) assertValidTipo(data.tipo);
    const updated = await uepsRepository.update(id, data);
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
  },

  async restaurar(idRaw) {
    const id = parseId(idRaw, "id");
    const existente = await uepsRepository.findById(id, { incluirExcluida: true });
    if (!existente || !existente.excluida_em) throw ApiError.notFound("UEP excluída não encontrada");
    const restaurada = await uepsRepository.restaurar(id);
    return restaurada;
  },
};
