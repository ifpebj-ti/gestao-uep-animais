import { ROLES, ehDiretoria } from "../../config/roles.js";
import { ApiError } from "../../utils/ApiError.js";
import { parseId } from "../../utils/validacao.js";
import { usersRepository } from "../users/users.repository.js";
import { uepsRepository } from "./ueps.repository.js";
import { podeAcessarUep } from "./ueps.policy.js";

/**
 * Ids das UEPs que o usuário pode ver (pode ser vazia). Para a Diretoria são
 * todas as UEPs não excluídas: a lista explícita (e não "sem filtro") é o que
 * tira das consultas os dados de uma UEP excluída.
 */
export async function uepsAcessiveis(user) {
  if (!user) return [];
  if (ehDiretoria(user.role)) return (await uepsRepository.findAll({})).map((u) => u.id);
  if (user.role === ROLES.PROFESSOR) {
    return (await usersRepository.findProfessorUeps(user.id)).map((u) => u.id);
  }
  return user.uepId ? [Number(user.uepId)] : [];
}

/** true se o usuário pode acessar a UEP (regra de ueps.policy.js com os dados do banco). */
export async function temAcessoAUep(user, uepId) {
  if (ehDiretoria(user?.role)) return true;
  const professorUepIds =
    user?.role === ROLES.PROFESSOR
      ? (await usersRepository.findProfessorUeps(user.id)).map((u) => u.id)
      : [];
  return podeAcessarUep(user, uepId, professorUepIds);
}

/**
 * Escopo de UEPs de uma consulta "entre setores" (rotas na raiz, ex.
 * GET /api/animais). Se veio um uepId explícito, ele precisa ser uma das UEPs
 * do usuário (senão 403) e vira o único escopo. Sem uepId: as UEPs do usuário
 * (para a Diretoria, todas as não excluídas).
 */
export async function resolverEscopo(user, uepIdPedido) {
  const acessiveis = await uepsAcessiveis(user);
  if (uepIdPedido === undefined || uepIdPedido === null || uepIdPedido === "") {
    return acessiveis;
  }
  const uepId = parseId(uepIdPedido, "uepId");
  if (!acessiveis.includes(uepId)) {
    throw ApiError.forbidden("Você não tem acesso a esta UEP.");
  }
  return [uepId];
}
