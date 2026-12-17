import bcrypt from "bcryptjs";
import { usersRepository } from "./users.repository.js";
import { uepsRepository } from "../ueps/ueps.repository.js";
import { ApiError } from "../../utils/ApiError.js";
import { validarSenha } from "../../utils/senha.js";
import { parseTexto } from "../../utils/validacao.js";
import { tokenDeSessao } from "../../utils/jwt.js";
import { limites } from "../../utils/limiteTentativas.js";
import { enviarEmailEmSegundoPlano } from "../../utils/email.js";
import { avisarDiretoria } from "../../utils/avisos.js";
import { caminhosDeAcesso, enviarConvite } from "./convite.js";
import { ALL_ROLES, ROLES, TEAM_ROLES, ehDiretoria } from "../../config/roles.js";
import {
  assertCanManage,
  assertCanAssignRole,
  scopeListFilters,
} from "./users.policy.js";

const SALT_ROUNDS = 10;
export { SENHA_MINIMA } from "../../utils/senha.js";

function assertValidRole(role) {
  if (!ALL_ROLES.includes(role)) {
    throw ApiError.badRequest(
      "Papel inválido."
    );
  }
}

/* Normaliza uepId/uepIds vindos do corpo pra uma lista de inteiros únicos.
   Aceita tanto um array (uepIds: [1,2]) quanto um valor único (uepId: 1),
   null/"" /[] viram lista vazia ("nenhuma UEP"). */
function normalizarUepIds(valor) {
  const bruta = Array.isArray(valor) ? valor : valor === undefined || valor === null || valor === "" ? [] : [valor];
  const ids = bruta
    .filter((v) => v !== null && v !== undefined && v !== "")
    .map((v) => Number(v));

  ids.forEach((n) => {
    if (!Number.isInteger(n) || n <= 0) {
      throw ApiError.badRequest("uepIds inválido: cada UEP precisa ser um id numérico válido.");
    }
  });

  return Array.from(new Set(ids));
}

/* Escolhe em qual UEP um novo integrante de equipe entra, validando que a
   UEP pedida (se veio alguma no corpo) está mesmo entre as que o Professor
   tem acesso — nunca confia cegamente no que o cliente manda. */
function escolherUepDaEquipe(idsPermitidos, uepIdEnviado) {
  if (idsPermitidos.length === 0) {
    throw ApiError.badRequest(
      "Você ainda não tem nenhuma UEP liberada pela Diretoria — peça a ela para te conceder acesso a pelo menos uma antes de cadastrar sua equipe."
    );
  }
  if (uepIdEnviado === undefined || uepIdEnviado === null || uepIdEnviado === "") {
    if (idsPermitidos.length === 1) return idsPermitidos[0];
    throw ApiError.badRequest("Selecione em qual das suas UEPs essa pessoa vai entrar.");
  }
  const escolhida = Number(uepIdEnviado);
  if (!Number.isInteger(escolhida) || !idsPermitidos.includes(escolhida)) {
    throw ApiError.forbidden("Você só pode cadastrar equipe em uma UEP que você mesmo tem acesso.");
  }
  return escolhida;
}

/* Equipe e UEP de um integrante, escolhidas pelo administrador geral: o
   Professor precisa existir e estar ativo, e a UEP precisa ser uma das UEPs
   dele. Sem UEP no pedido, fica a atual (se o Professor tem acesso a ela)
   ou a única do Professor. */
async function vinculoDeEquipe(professorIdBruto, uepIdBruto, uepAtual = null) {
  const professorId = Number(professorIdBruto);
  if (professorIdBruto === undefined || professorIdBruto === null || !Number.isInteger(professorId) || professorId <= 0) {
    throw ApiError.badRequest("Escolha o Professor responsável por essa pessoa.");
  }
  const professor = await usersRepository.findById(professorId);
  if (!professor || professor.role !== ROLES.PROFESSOR || !professor.ativo) {
    throw ApiError.badRequest("Professor não encontrado ou desativado.");
  }
  const ids = (professor.ueps || []).map((u) => Number(u.id));
  if (ids.length === 0) {
    throw ApiError.badRequest(`${professor.nome} ainda não tem nenhuma UEP liberada pela Diretoria.`);
  }
  if (uepIdBruto === undefined || uepIdBruto === null || uepIdBruto === "") {
    if (uepAtual != null && ids.includes(Number(uepAtual))) return { professorId, uepId: Number(uepAtual) };
    if (ids.length === 1) return { professorId, uepId: ids[0] };
    throw ApiError.badRequest("Escolha em qual UEP do Professor a pessoa vai ficar.");
  }
  const uepId = Number(uepIdBruto);
  if (!Number.isInteger(uepId) || !ids.includes(uepId)) {
    throw ApiError.badRequest("A UEP escolhida não é uma das UEPs desse Professor.");
  }
  return { professorId, uepId };
}

async function carregarNoEscopo(actor, id) {
  if (!Number.isInteger(Number(id)) || Number(id) <= 0) {
    throw ApiError.notFound("Usuário não encontrado");
  }
  const target = await usersRepository.findById(Number(id));
  assertCanManage(actor, target);
  return target;
}

export function validarNovaSenha(novaSenha, email) {
  validarSenha(novaSenha, { email });
}

const EMAIL_VALIDO = /^[^\s@<>()",;]+@[^\s@<>()",;]+\.[^\s@<>()",;]{2,}$/;

/* Nome e e-mail com tipo, formato e tamanho conferidos (CONS-21, CONS-32):
   texto gigante virava 500 e qualquer coisa era aceita como e-mail. */
function validarIdentidade({ nome, email }) {
  const nomeLimpo = parseTexto(nome, "nome", { max: 150, obrigatorio: true });
  if (typeof email !== "string" || !email.trim()) throw ApiError.badRequest("email é obrigatório");
  const emailLimpo = email.trim().toLowerCase();
  if (emailLimpo.length > 150 || !EMAIL_VALIDO.test(emailLimpo)) {
    throw ApiError.badRequest("E-mail inválido.");
  }
  return { nome: nomeLimpo, email: emailLimpo };
}

/* Confere a senha de quem está agindo. Errar conta como falha de login da
   conta, então não vira atalho para adivinhar a senha com um token roubado. */
async function conferirSenhaAtual(conta, senhaAtual) {
  if (!conta.password_hash) {
    throw ApiError.badRequest(
      "Esta conta entra pelo Google e não tem senha. Use \"Esqueci minha senha\" para criar uma."
    );
  }
  if (typeof senhaAtual !== "string" || !senhaAtual) {
    throw ApiError.badRequest("Informe a sua senha atual para confirmar.");
  }
  const segundos = limites.loginPorConta.segundosBloqueado(conta.email);
  if (segundos > 0) {
    throw ApiError.tooManyRequests("Muitas tentativas seguidas. Aguarde alguns minutos.", segundos);
  }
  if (!(await bcrypt.compare(senhaAtual, conta.password_hash))) {
    const bloqueio = limites.loginPorConta.registrarFalha(conta.email);
    if (bloqueio > 0) {
      throw ApiError.tooManyRequests("Muitas tentativas seguidas. Aguarde alguns minutos.", bloqueio);
    }
    throw ApiError.forbidden("Senha atual incorreta.");
  }
  limites.loginPorConta.limpar(conta.email);
}

export const usersService = {
  /* Criação "crua", sem regra de hierarquia — usada só internamente pelo
     autocadastro (auth.service.js -> register), que tem as próprias regras. */
  /* semSenha: a conta nasce sem senha e a pessoa entra pelo Google ou pelo
     link do convite (ver convite.js). */
  async createAccount({ nome, email, senha, role, ativo = true, uepId = null, professorId = null, semSenha = false }) {
    if (!nome || !email || (!senha && !semSenha)) {
      throw ApiError.badRequest("nome, email e senha são obrigatórios");
    }
    const identidade = validarIdentidade({ nome, email });
    if (!semSenha) validarSenha(senha, { email: identidade.email });
    assertValidRole(role);

    const emailNormalizado = identidade.email;
    nome = identidade.nome;
    const existing = await usersRepository.findByEmail(emailNormalizado);
    if (existing) throw ApiError.conflict("Já existe um usuário com esse e-mail");

    const passwordHash = semSenha ? null : await bcrypt.hash(senha, SALT_ROUNDS);
    return usersRepository.create({
      nome,
      email: emailNormalizado,
      passwordHash,
      role,
      ativo,
      uepId,
      professorId,
    });
  },

  async list(actor, query) {
    return usersRepository.findAll(scopeListFilters(actor, query));
  },

  /* GET /users/me — o próprio perfil, sem regra de hierarquia, com a lista
     de UEPs que esse usuário enxerga (ver accessibleUeps) — é o que o
     front usa pra decidir se pula a tela de seleção de setor. */
  async getSelf(id) {
    const user = await usersRepository.findById(id);
    if (!user) throw ApiError.notFound("Usuário não encontrado");
    const ueps = await this.accessibleUeps(user);
    return { ...user, ueps };
  },

  /* UEPs que um usuário pode acessar, pra tela de seleção de setor:
     - ADMIN (Diretoria): todas (ela supervisiona tudo).
     - PROFESSOR: as que a Diretoria concedeu (professor_ueps).
     - Equipe (Aluno/Técnico/Estagiário): só a própria (uep_id), 0 ou 1. */
  async accessibleUeps(user) {
    if (ehDiretoria(user.role)) {
      return uepsRepository.findAll({});
    }
    if (user.role === ROLES.PROFESSOR) {
      return user.ueps || usersRepository.findProfessorUeps(user.id);
    }
    if (user.uep_id) {
      const uep = await uepsRepository.findById(user.uep_id).catch(() => null);
      return uep ? [uep] : [];
    }
    return [];
  },

  async getById(actor, id) {
    return carregarNoEscopo(actor, id);
  },

  /* POST /users
     - ADMIN cria PROFESSOR, com uepIds opcional (lista de UEPs já
       concedidas na criação — pode vir vazio e a Diretoria concede depois).
     - PROFESSOR cria ALUNO/TECNICO/ESTAGIARIO na própria equipe. Nesse caso
       professor_id NUNCA vem do corpo: é sempre o id do token. uep_id
       também não vem cego do corpo — o cliente manda uepId só pra indicar
       qual das UEPs do PRÓPRIO professor aquela pessoa deve ocupar, e o
       backend valida que essa UEP está mesmo entre as dele (nunca aceita
       um id fora desse conjunto, senão um Professor mal-intencionado
       poderia colocar alguém numa UEP que não é dele). */
  async create(actor, { nome, email, senha, role, uepId, uepIds, professorId }) {
    assertValidRole(role);
    assertCanAssignRole(actor, role);

    // Sem senha: a pessoa entra pelo Google (e-mail institucional) ou pelo
    // link de convite por e-mail. Se não há nenhum dos dois, a senha
    // temporária continua obrigatória, senão a conta nasceria sem entrada.
    const semSenha = senha === undefined || senha === null || senha === "";
    if (semSenha && typeof email === "string" && !caminhosDeAcesso(email.trim().toLowerCase())) {
      throw ApiError.badRequest(
        "Sem e-mail institucional e sem envio de e-mail configurado no servidor, " +
          "informe uma senha temporária para essa pessoa."
      );
    }

    let criado;
    if (actor.role === ROLES.SUPERADMIN && TEAM_ROLES.includes(role)) {
      // o administrador geral cadastra direto na equipe de um Professor
      const vinculo = await vinculoDeEquipe(professorId, uepId);
      criado = await this.createAccount({ nome, email, senha, role, semSenha, ...vinculo });
    } else if (actor.role === ROLES.PROFESSOR) {
      const professor = await usersRepository.findById(actor.id);
      if (!professor) throw ApiError.unauthorized("Usuário do token não existe mais");

      const idsPermitidos = (professor.ueps || []).map((u) => u.id);
      const uepEscolhida = escolherUepDaEquipe(idsPermitidos, uepId);

      criado = await this.createAccount({
        nome,
        email,
        senha,
        role,
        uepId: uepEscolhida,
        professorId: professor.id,
        semSenha,
      });
    } else {
      criado = await this.createAccount({
        nome,
        email,
        senha,
        role,
        uepId: null,
        professorId: null,
        semSenha,
      });

      if (role === ROLES.PROFESSOR) {
        const ids = normalizarUepIds(uepIds);
        if (ids.length) await usersRepository.setProfessorUeps(criado.id, ids);
        criado.ueps = ids.length ? await usersRepository.findProfessorUeps(criado.id) : [];
      }
    }

    if (semSenha) {
      const caminhos = caminhosDeAcesso(criado.email);
      const conviteEnviado = await enviarConvite(criado, actor.email ?? "A equipe do SISGEP");
      criado.acesso = { semSenha: true, google: caminhos.google, conviteEnviado };
    }
    return criado;
  },

  /* POST /users/:id/convite — manda de novo o link para quem ainda não
     tem senha (o anterior deixa de valer). */
  async reenviarConvite(actor, id) {
    const target = await carregarNoEscopo(actor, id);
    const conta = await usersRepository.findCredenciaisById(target.id);
    if (conta.password_hash) {
      throw ApiError.conflict("Essa conta já tem senha. Para trocar, use a redefinição de senha.");
    }
    if (!(await enviarConvite(target, actor.email ?? "A equipe do SISGEP"))) {
      throw new ApiError(503, "O envio de e-mail não está configurado neste servidor.");
    }
    return { conviteEnviado: true };
  },

  /* PATCH /users/:id
     - ADMIN: edita Professores (nome, ativo, uepIds — substitui o conjunto
       inteiro de UEPs concedidas). Quando uma UEP sai do conjunto, quem da
       equipe daquele professor estava nela fica sem UEP (ver
       clearEquipeUepsForaDoEscopo).
     - PROFESSOR: edita a própria equipe (nome, role entre os papéis de
       equipe, ativo). Não pode mexer em uepId/uepIds — a UEP de um
       integrante é escolhida só na criação. */
  async update(actor, id, { nome, role, ativo, uepId, uepIds, professorId }) {
    const target = await carregarNoEscopo(actor, id);
    const alvoDeEquipe = TEAM_ROLES.includes(target.role);

    if (role !== undefined) {
      assertValidRole(role);
      assertCanAssignRole(actor, role);
      // Professor continua Professor; integrante de equipe muda só entre os papéis de equipe
      if (alvoDeEquipe !== TEAM_ROLES.includes(role)) {
        throw ApiError.badRequest("Esse perfil não pode ser trocado por esse papel.");
      }
    }

    // Administrador geral: muda a equipe (Professor) e a UEP de um integrante
    const mudaVinculo = actor.role === ROLES.SUPERADMIN && alvoDeEquipe && (professorId !== undefined || uepId !== undefined);
    if (professorId !== undefined && !mudaVinculo) {
      throw ApiError.forbidden("Só o administrador geral muda a equipe de uma pessoa.");
    }

    const mudaUeps = !mudaVinculo && (uepIds !== undefined || uepId !== undefined);
    if (mudaUeps) {
      if (!ehDiretoria(actor.role)) {
        throw ApiError.forbidden(
          "A UEP de um integrante da equipe é definida na criação, pelo próprio Professor."
        );
      }
      if (target.role !== ROLES.PROFESSOR) {
        throw ApiError.badRequest("Só é possível definir UEPs para contas de Professor.");
      }
    }

    const vinculo = mudaVinculo
      ? await vinculoDeEquipe(professorId !== undefined ? professorId : target.professor_id, uepId, target.uep_id)
      : null;

    if (nome !== undefined) nome = parseTexto(nome, "nome", { max: 150, obrigatorio: true });
    let updated = await usersRepository.update(target.id, { nome, role, ativo });
    if (vinculo) updated = await usersRepository.updateVinculo(target.id, vinculo);
    // desativada, a conta perde na hora as sessões abertas (ADR 0021)
    if (ativo === false) await usersRepository.encerrarSessoes(target.id);

    if (mudaUeps) {
      const novasUepIds = normalizarUepIds(uepIds !== undefined ? uepIds : [uepId]);
      await usersRepository.setProfessorUeps(updated.id, novasUepIds);
      await usersRepository.clearEquipeUepsForaDoEscopo(updated.id, novasUepIds);
      updated.ueps = await usersRepository.findProfessorUeps(updated.id);
    }

    return updated;
  },

  /* PATCH /users/:id/senha — senha de outra pessoa (CONS-02). A Diretoria
     precisa confirmar com a própria senha: assim um token de ADMIN roubado
     não basta para tomar a conta de um Professor. Para o Professor, que
     redefine a senha da equipe pela tela Minha Equipe, a confirmação é
     conferida quando vem. Em qualquer caso as sessões abertas da pessoa
     caem na hora (updatePassword incrementa a versão de sessão). */
  async changePassword(actor, id, { novaSenha, senhaAtual } = {}) {
    const target = await carregarNoEscopo(actor, id);
    if (ehDiretoria(actor.role) || senhaAtual !== undefined) {
      await conferirSenhaAtual(await usersRepository.findCredenciaisById(actor.id), senhaAtual);
    }
    validarNovaSenha(novaSenha, target.email);
    const passwordHash = await bcrypt.hash(novaSenha, SALT_ROUNDS);
    await usersRepository.updatePassword(target.id, passwordHash, { porTerceiro: true });
    // o titular fica sabendo (quando há SMTP configurado)
    enviarEmailEmSegundoPlano({
      para: target.email,
      assunto: "SISGEP: sua senha foi alterada",
      texto:
        `Olá, ${target.nome}.\n\nA senha da sua conta no SISGEP foi redefinida por ${actor.email}. ` +
        "As sessões abertas foram encerradas.\nSe você não esperava isso, procure a Diretoria.",
    });
    if (ehDiretoria(actor.role)) {
      const quem = target.role === ROLES.PROFESSOR ? "Professor" : "integrante de equipe";
      await avisarDiretoria(actor, `senha de ${quem} redefinida`, `A senha de ${target.nome} (${target.email}) foi redefinida pela Diretoria.`);
    }
  },

  /* POST /users/:id/aprovar — aprova uma conta inativa:
     - integrante de equipe (pedido de acesso ou conta pendente): o Professor
       dela ou o administrador geral, escolhendo o perfil (Aluno, Técnico ou
       Estagiário); a pessoa precisa ter Professor e UEP;
     - Professor pendente (entrou pelo Google): Diretoria ou administrador
       geral, escolhendo as UEPs dele.
     Sem senha própria, a conta fica marcada para criar a senha: vai o link
     por e-mail (com SMTP) e o próximo login com Google leva à mesma tela. */
  async aprovar(actor, id, { role, uepIds } = {}) {
    const target = await carregarNoEscopo(actor, id);
    if (target.ativo) throw ApiError.conflict("Essa conta já está ativa.");

    let aprovado;
    if (TEAM_ROLES.includes(target.role)) {
      const novoRole = role ?? target.role;
      assertValidRole(novoRole);
      if (!TEAM_ROLES.includes(novoRole)) {
        throw ApiError.badRequest("Escolha Aluno, Técnico ou Estagiário.");
      }
      if (!target.professor_id || !target.uep_id) {
        throw ApiError.badRequest("Coloque a pessoa na equipe de um Professor (mover) antes de aprovar.");
      }
      aprovado = await usersRepository.aprovar(target.id, { role: novoRole });
    } else {
      if (!ehDiretoria(actor.role)) throw ApiError.forbidden("Só a Diretoria aprova Professores.");
      const ids = normalizarUepIds(uepIds);
      if (ids.length === 0) throw ApiError.badRequest("Escolha pelo menos uma UEP para o Professor.");
      aprovado = await usersRepository.aprovar(target.id, {});
      await usersRepository.setProfessorUeps(target.id, ids);
      aprovado.ueps = await usersRepository.findProfessorUeps(target.id);
    }

    const conta = await usersRepository.findCredenciaisById(target.id);
    let conviteEnviado = false;
    if (!conta.password_hash) {
      conviteEnviado = await enviarConvite(aprovado, actor.email ?? "A equipe do SISGEP", { aprovado: true });
    } else {
      enviarEmailEmSegundoPlano({
        para: aprovado.email,
        assunto: "SISGEP: acesso aprovado",
        texto: `Olá, ${aprovado.nome}.\n\nSeu acesso ao SISGEP foi aprovado por ${actor.email}. Já dá para entrar.`,
      });
    }
    return { ...aprovado, conviteEnviado };
  },

  /* POST /users/:id/recusar — recusa um pedido de acesso pendente. A conta
     fica inativa e sem equipe (não é apagada, ADR 0021); a pessoa pode pedir
     de novo no próximo login com Google. */
  async recusar(actor, id) {
    const target = await carregarNoEscopo(actor, id);
    if (target.pedido_status !== "PENDENTE") {
      throw ApiError.conflict("Essa conta não tem pedido de acesso pendente.");
    }
    const recusado = await usersRepository.recusarPedido(target.id);
    if (!recusado) throw ApiError.conflict("Essa conta não tem pedido de acesso pendente.");
    enviarEmailEmSegundoPlano({
      para: recusado.email,
      assunto: "SISGEP: pedido de acesso recusado",
      texto:
        `Olá, ${recusado.nome}.\n\nSeu pedido de acesso ao SISGEP foi recusado. ` +
        "Se foi engano, entre de novo com o Google e peça acesso ao Professor certo.",
    });
    return recusado;
  },

  /* POST /users/me/senha-inicial — quem foi aprovado sem senha cria a
     própria, sem precisar de senha atual (só vale enquanto não tem senha). */
  async definirSenhaInicial(actorId, { novaSenha } = {}) {
    const conta = await usersRepository.findCredenciaisById(actorId);
    if (!conta) throw ApiError.unauthorized("Sessão encerrada. Entre novamente.");
    if (conta.password_hash) {
      throw ApiError.conflict("Você já tem senha. Para trocar, use Meu perfil.");
    }
    validarNovaSenha(novaSenha, conta.email);
    await usersRepository.updatePassword(conta.id, await bcrypt.hash(novaSenha, SALT_ROUNDS));
  },

  /* PATCH /users/me/senha — qualquer perfil troca a própria senha, inclusive
     a Diretoria, que antes só conseguia pelo comando no servidor (CONS-16).
     Exige a senha atual (errar conta para o limite de tentativas da conta).
     Trocar a senha derruba as outras sessões; esta recebe um token novo. */
  async changeOwnPassword(actorId, { senhaAtual, novaSenha } = {}) {
    const conta = await usersRepository.findCredenciaisById(actorId);
    if (!conta) throw ApiError.unauthorized("Sessão encerrada. Entre novamente.");
    await conferirSenhaAtual(conta, senhaAtual);
    validarNovaSenha(novaSenha, conta.email);
    if (await bcrypt.compare(novaSenha, conta.password_hash)) {
      throw ApiError.badRequest("A nova senha precisa ser diferente da atual.");
    }
    await usersRepository.updatePassword(conta.id, await bcrypt.hash(novaSenha, SALT_ROUNDS));
  },

  /* Sessão nova depois de trocar a própria senha: as outras caíram
     (sessao_versao subiu) e esta continua. Lê só o que vai no token, sem o
     hash da senha, e fica fora da troca de senha de propósito: o que a troca
     de senha devolvia era tratado como dado de senha até chegar ao cookie. */
  async novaSessao(actorId) {
    const conta = await usersRepository.findAuthById(actorId);
    if (!conta || !conta.ativo) throw ApiError.unauthorized("Sessão encerrada. Entre novamente.");
    return tokenDeSessao(conta);
  },

  /* PATCH /users/me/desativar — contas não são apagadas, só desativadas
     (ADR 0021): a conta fica com o histórico e a autoria dos registros, e
     quem a gerencia pode reativá-la. Exige a senha atual; as sessões abertas
     caem. A última conta ativa da Diretoria não se desativa. */
  async deactivateSelf(actorId, { senhaAtual } = {}) {
    const conta = await usersRepository.findCredenciaisById(actorId);
    if (!conta) throw ApiError.unauthorized("Sessão encerrada. Entre novamente.");
    await conferirSenhaAtual(conta, senhaAtual);
    if (conta.role === ROLES.ADMIN && (await usersRepository.contarDiretoriaAtiva()) <= 1) {
      throw ApiError.conflict(
        "Você é a única conta ativa da Diretoria. Crie ou reative outra antes de desativar esta."
      );
    }
    await usersRepository.update(conta.id, { ativo: false });
    await usersRepository.encerrarSessoes(conta.id);
  },
};
