import { usersRepository } from "../users/users.repository.js";
import { ApiError } from "../../utils/ApiError.js";
import { verificarDesafioPedido } from "../../utils/jwt.js";
import { parseId } from "../../utils/validacao.js";
import { enviarEmailEmSegundoPlano, urlDoApp } from "../../utils/email.js";

/*
 * Pedido de acesso de estudante (@discente.ifpe.edu.br) no primeiro login
 * com Google. Sem conta, o login devolve um desafio (15 min) em vez de criar
 * a conta; com ele a pessoa vê as UEPs e os Professores de cada uma e pede
 * acesso a um deles. A conta nasce inativa, como Aluno, na equipe e na UEP
 * escolhidas, e só entra depois que o Professor (ou o administrador geral)
 * aprova. Um pedido recusado pode ser feito de novo.
 */

const MSG_RECUSADO = "Seu pedido anterior foi recusado. Escolha a UEP e o Professor para pedir de novo.";

function lerDesafio(desafio) {
  try {
    if (typeof desafio !== "string" || !desafio) throw new Error("sem desafio");
    return verificarDesafioPedido(desafio);
  } catch {
    throw ApiError.unauthorized("O tempo para pedir acesso acabou. Entre de novo com o Google.");
  }
}

export function mensagemDePedidoPendente(professorNome, uepNome) {
  return (
    `Seu pedido de acesso está com ${professorNome || "o Professor"}${uepNome ? ` (UEP ${uepNome})` : ""}. ` +
    "Você recebe um e-mail quando ele for aprovado."
  );
}

export const pedidoService = {
  MSG_RECUSADO,

  /* POST /auth/pedido/opcoes { desafio }: UEPs e os Professores ativos de cada uma. */
  async opcoes(desafio) {
    const dados = lerDesafio(desafio);
    const linhas = await usersRepository.opcoesDePedido();
    const porUep = new Map();
    linhas.forEach((l) => {
      if (!porUep.has(l.uep_id)) porUep.set(l.uep_id, { id: l.uep_id, nome: l.uep_nome, professores: [] });
      porUep.get(l.uep_id).professores.push({ id: l.professor_id, nome: l.professor_nome });
    });
    return { nome: dados.nome, email: dados.email, ueps: [...porUep.values()] };
  },

  /* POST /auth/pedido { desafio, uepId, professorId } */
  async enviar(desafio, { uepId: uepBruto, professorId: profBruto } = {}) {
    const dados = lerDesafio(desafio);
    const uepId = parseId(uepBruto, "uepId");
    const professorId = parseId(profBruto, "professorId");
    const valido = (await usersRepository.opcoesDePedido()).find(
      (l) => l.uep_id === uepId && l.professor_id === professorId
    );
    if (!valido) throw ApiError.badRequest("Escolha um Professor que tenha acesso à UEP escolhida.");

    const conta = await usersRepository.salvarPedido({
      email: dados.email,
      nome: dados.nome || dados.email,
      googleId: dados.gid,
      professorId,
      uepId,
    });
    if (!conta) {
      // a conta já existe e não está com pedido recusado (ativa ou já pendente)
      throw ApiError.conflict("Já existe um pedido ou uma conta com este e-mail. Entre de novo com o Google.");
    }

    const professor = await usersRepository.findById(professorId);
    enviarEmailEmSegundoPlano({
      para: professor.email,
      assunto: "SISGEP: pedido de acesso à sua equipe",
      texto:
        `Olá, ${professor.nome}.\n\n${conta.nome} (${conta.email}) pediu acesso à sua equipe na UEP ${valido.uep_nome}.\n` +
        `Para aprovar ou recusar, abra a aba Minha Equipe em ${urlDoApp()}.`,
    });
    return {
      conta,
      pendente: true,
      message: mensagemDePedidoPendente(valido.professor_nome, valido.uep_nome),
    };
  },
};
