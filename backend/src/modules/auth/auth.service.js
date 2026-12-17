import bcrypt from "bcryptjs";
import { OAuth2Client } from "google-auth-library";
import { usersRepository } from "../users/users.repository.js";
import { tokenDeSessao, assinarDesafioPedido } from "../../utils/jwt.js";
import { ApiError } from "../../utils/ApiError.js";
import { isEmailInstitucional, isEmailDiscente } from "../../utils/emailInstitucional.js";
import { uepsRepository } from "../ueps/ueps.repository.js";
import { pedidoService, mensagemDePedidoPendente } from "./pedido.service.js";
import { limites } from "../../utils/limiteTentativas.js";
import { usaSenhaPadraoPublica } from "../../db/contasSemente.js";

/* Autocadastro público desligado (CONS-09, CONS-10, CONS-32): qualquer
   pessoa criava conta ativa, com qualquer e-mail, e a resposta 409 revelava
   quem já tinha cadastro. As contas entram por dois caminhos controlados:
   o Professor cadastra a equipe (Minha Equipe) e Professores entram pelo
   Google com e-mail institucional (conta pendente até a Diretoria aprovar). */
export const MSG_CADASTRO_FECHADO =
  "O cadastro não é feito por aqui. Alunos, técnicos e estagiários são cadastrados pelo professor " +
  "responsável, na aba Minha Equipe. Professores entram com o e-mail institucional pelo botão " +
  '"Continuar com o Google" e aguardam a liberação da Diretoria.';

const MSG_PENDENTE =
  "Sua conta foi criada e está aguardando aprovação da Diretoria. " +
  "Você recebe acesso assim que ela liberar seu perfil.";

// Conta que já existia e está inativa: ainda não aprovada ou desativada (ADR 0021).
const MSG_PEDIDO =
  "Primeiro acesso: escolha a sua UEP e o Professor responsável para pedir acesso.";

const MSG_INATIVA =
  "Sua conta está inativa: ainda aguarda a aprovação ou foi desativada. " +
  "Fale com o seu professor ou com a Diretoria.";

// Confere a assinatura e a audience do ID token do Google e devolve o
// payload. Só existe se GOOGLE_CLIENT_ID estiver configurado: sem essa env
// (ex.: alguém rodando só com login por e-mail/senha), loginWithGoogle()
// falha com uma mensagem clara em vez de quebrar a subida do servidor.
export function criarVerificadorGoogle(clientId = process.env.GOOGLE_CLIENT_ID) {
  if (!clientId) return null;
  const client = new OAuth2Client(clientId);
  return async (credential) => {
    const ticket = await client.verifyIdToken({ idToken: credential, audience: clientId });
    return ticket.getPayload();
  };
}

let verificarCredencialGoogle = criarVerificadorGoogle();

/* Os testes trocam o verificador por um falso (não há como gerar um ID token
   real do Google no CI). Sem argumento, volta ao verificador da env. */
export function definirVerificadorGoogle(verificador) {
  verificarCredencialGoogle = verificador === undefined ? criarVerificadorGoogle() : verificador;
}

/* A conta já está ligada a uma conta Google e quem entrou agora é outra,
   com o mesmo e-mail (ex.: e-mail institucional reaproveitado para outra
   pessoa). O "sub" do Google não muda; o e-mail, sim. */
const MSG_OUTRA_CONTA_GOOGLE =
  "Este e-mail já está vinculado a outra conta Google. Procure a Diretoria para revisar o acesso.";

function assertMesmaContaGoogle(user, sub) {
  if (!user || user.google_id !== sub) throw ApiError.forbidden(MSG_OUTRA_CONTA_GOOGLE);
}

const MSG_MUITAS_TENTATIVAS = "Muitas tentativas de login seguidas. Aguarde alguns minutos e tente de novo.";

/* Força bruta (CONS-06/07): falhas contam por IP e por conta. Enquanto
   qualquer um dos dois estiver bloqueado, nem a senha certa entra. */
function barrarSeBloqueado(ip, email) {
  const segundos = Math.max(
    ip ? limites.loginPorIp.segundosBloqueado(ip) : 0,
    email ? limites.loginPorConta.segundosBloqueado(email) : 0
  );
  if (segundos > 0) throw ApiError.tooManyRequests(MSG_MUITAS_TENTATIVAS, segundos);
}

function contarFalha(ip, email) {
  const segundos = Math.max(
    ip ? limites.loginPorIp.registrarFalha(ip) : 0,
    email ? limites.loginPorConta.registrarFalha(email) : 0
  );
  if (segundos > 0) throw ApiError.tooManyRequests(MSG_MUITAS_TENTATIVAS, segundos);
}

/* Mesma resposta e mesmo tempo para qualquer falha (CONS-11): sem isso o
   bcrypt só rodava quando a conta existia, e medir o tempo da resposta
   revelava quais e-mails têm cadastro. Contas sem senha (Google) também
   caem na mensagem única, que já orienta quem usa o Google. */
const MSG_CREDENCIAIS =
  'E-mail ou senha incorretos. Se você entra com o Google, use o botão "Continuar com o Google".';
const HASH_FICTICIO = bcrypt.hashSync("senha-ficticia-para-igualar-o-tempo", 10);

async function conferirCredenciais(email, senha) {
  const user = await usersRepository.findByEmail(email);
  const hash = user?.ativo && user.password_hash ? user.password_hash : HASH_FICTICIO;
  const senhaOk = await bcrypt.compare(senha, hash);
  if (!senhaOk || hash === HASH_FICTICIO) {
    throw ApiError.unauthorized(MSG_CREDENCIAIS);
  }
  return user;
}

export const authService = {
  async login({ email, senha } = {}, { ip } = {}) {
    if (!email || !senha || typeof email !== "string" || typeof senha !== "string") {
      throw ApiError.badRequest("email e senha são obrigatórios");
    }

    // As contas são gravadas com e-mail em minúsculas (usersService.createAccount);
    // sem normalizar aqui, "Admin@ifpe.edu.br" não achava a conta.
    const emailNormalizado = email.trim().toLowerCase();
    barrarSeBloqueado(ip, emailNormalizado);

    try {
      const user = await conferirCredenciais(emailNormalizado, senha);
      limites.loginPorConta.limpar(emailNormalizado);
      if (usaSenhaPadraoPublica(emailNormalizado, senha)) {
        throw ApiError.forbidden(
          "Esta conta ainda usa a senha padrão de demonstração, que é pública, e está bloqueada. " +
            "Peça a quem administra o servidor para redefinir a senha."
        );
      }
      const token = tokenDeSessao(user);
      return {
        token,
        user: { id: user.id, nome: user.nome, email: user.email, role: user.role },
      };
    } catch (err) {
      if (err.statusCode === 401) contarFalha(ip, emailNormalizado);
      throw err;
    }
  },

  /* POST /auth/google — recebe o ID token (credential) emitido pelo Google
     Identity Services no front, valida a assinatura/audience com o
     GOOGLE_CLIENT_ID do backend, e então:
     - só aceita e-mail institucional (@ifpe.edu.br ou subdomínio, ex.:
       @discente.ifpe.edu.br) — qualquer outro domínio é recusado (403);
     - se já existe usuário com esse e-mail, associa o google_id (se ainda
       não tinha) e respeita o "ativo" dele;
     - se não existe, cria a conta SEMPRE pendente (ativo=false) como
       PROFESSOR, pra aparecer no Controle de Acesso da Diretoria, que
       aprova ou remove. Alunos/Técnicos/Estagiários devem ser cadastrados
       antes pelo professor na aba "Minha Equipe" — aí o login com Google
       só vincula a conta que já existe.
     Quando a conta está pendente, devolve { pendente: true, message } em
     vez de token — o controller usa isso pra responder 202 em vez de 200. */
  async loginWithGoogle(credential, { ip } = {}) {
    barrarSeBloqueado(ip, null);
    if (!credential) {
      throw ApiError.badRequest("credential (token do Google) é obrigatório");
    }
    if (!verificarCredencialGoogle) {
      throw ApiError.badRequest(
        "Login com Google não está configurado neste ambiente (falta GOOGLE_CLIENT_ID)."
      );
    }

    let payload;
    try {
      payload = await verificarCredencialGoogle(credential);
    } catch {
      contarFalha(ip, null);
      throw ApiError.unauthorized("Token do Google inválido ou expirado");
    }

    if (!payload || !payload.email_verified) {
      throw ApiError.unauthorized("E-mail do Google não verificado");
    }

    const email = payload.email.toLowerCase();
    if (!isEmailInstitucional(email)) {
      throw ApiError.forbidden(
        "O login com Google é exclusivo para e-mails institucionais do IFPE (@ifpe.edu.br)."
      );
    }

    let user = await usersRepository.findByEmail(email);

    // Estudante sem conta (ou com o pedido anterior recusado): antes de existir
    // conta, escolhe a UEP e o Professor e pede acesso (pedido.service.js).
    if (isEmailDiscente(email) && (!user || (user.pedido_status === "RECUSADO" && !user.ativo))) {
      return {
        pedido: true,
        desafio: assinarDesafioPedido({ email, nome: payload.name || email, googleId: payload.sub }),
        message: user ? pedidoService.MSG_RECUSADO : MSG_PEDIDO,
      };
    }
    if (user && user.pedido_status === "PENDENTE") {
      const professor = user.professor_id ? await usersRepository.findById(user.professor_id) : null;
      const uep = user.uep_id ? await uepsRepository.findById(user.uep_id).catch(() => null) : null;
      return { pendente: true, message: mensagemDePedidoPendente(professor?.nome, uep?.nome) };
    }

    const criadaAgora = !user;

    if (!user) {
      user = await usersRepository.createGoogleUser({
        nome: payload.name || email,
        email,
        googleId: payload.sub,
        role: "PROFESSOR",
        ativo: false,
      });
    } else if (!user.google_id) {
      // Primeiro login com Google numa conta que já existia. Se a senha
      // dela foi escolhida por outra pessoa, o vínculo a descarta (ver
      // linkGoogleId) e o token sai com a nova versão de sessão.
      const vinculo = await usersRepository.linkGoogleId(user.id, payload.sub);
      if (vinculo) {
        user = { ...user, sessao_versao: vinculo.sessao_versao };
      } else {
        // outra requisição vinculou no meio do caminho: vale a regra abaixo
        user = await usersRepository.findByEmail(email);
        assertMesmaContaGoogle(user, payload.sub);
      }
    } else {
      assertMesmaContaGoogle(user, payload.sub);
    }

    if (!user.ativo) {
      return { pendente: true, message: criadaAgora ? MSG_PENDENTE : MSG_INATIVA };
    }

    const token = tokenDeSessao(user);
    return {
      token,
      user: { id: user.id, nome: user.nome, email: user.email, role: user.role },
      // aprovada e ainda sem senha própria: o front leva à tela de criar senha
      criarSenha: Boolean(user.criar_senha),
    };
  },

  /* POST /auth/logout: encerra todas as sessões da conta (o token usado e
     qualquer outro emitido antes). */
  async logout(userId) {
    await usersRepository.encerrarSessoes(userId);
  },

  /* POST /auth/register: sempre 403 com a orientação acima, sem olhar o
     corpo, para não revelar nada sobre contas existentes. */
  register() {
    throw ApiError.forbidden(MSG_CADASTRO_FECHADO);
  },
};
