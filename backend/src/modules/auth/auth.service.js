import bcrypt from "bcryptjs";
import { OAuth2Client } from "google-auth-library";
import { usersRepository } from "../users/users.repository.js";
import { usersService } from "../users/users.service.js";
import { tokenDeSessao } from "../../utils/jwt.js";
import { ApiError } from "../../utils/ApiError.js";
import { isEmailInstitucional } from "../../utils/emailInstitucional.js";
import { limites } from "../../utils/limiteTentativas.js";
import { usaSenhaPadraoPublica } from "../../db/contasSemente.js";

// Papéis que permitem autocadastro público (POST /auth/register).
// PROFESSOR saiu daqui: com a hierarquia nova, Professor gerencia equipe,
// então virar Professor exige avaliação da Diretoria — ou ela concede o
// acesso pelo Controle de Acesso, ou a pessoa entra com o Google (conta
// nasce pendente e a Diretoria aprova).
const SELF_REGISTER_ROLES = ["ALUNO", "TECNICO", "ESTAGIARIO"];

const MSG_PENDENTE =
  "Sua conta foi criada e está aguardando aprovação da Diretoria. " +
  "Você recebe acesso assim que ela liberar seu perfil.";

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

    if (!user) {
      user = await usersRepository.createGoogleUser({
        nome: payload.name || email,
        email,
        googleId: payload.sub,
        role: "PROFESSOR",
        ativo: false,
      });
    } else if (!user.google_id) {
      await usersRepository.linkGoogleId(user.id, payload.sub);
    }

    if (!user.ativo) {
      return { pendente: true, message: MSG_PENDENTE };
    }

    const token = tokenDeSessao(user);
    return {
      token,
      user: { id: user.id, nome: user.nome, email: user.email, role: user.role },
    };
  },

  /* POST /auth/logout: encerra todas as sessões da conta (o token usado e
     qualquer outro emitido antes). */
  async logout(userId) {
    await usersRepository.encerrarSessoes(userId);
  },

  async register({ nome, email, senha, role }) {
    if (!role || !SELF_REGISTER_ROLES.includes(role)) {
      throw ApiError.badRequest(
        `Autocadastro não permitido para o perfil '${role}'. ` +
        `Perfis aceitos: ${SELF_REGISTER_ROLES.join(", ")}`
      );
    }

    // createAccount já valida campos obrigatórios, e-mail duplicado e hash da senha
    const user = await usersService.createAccount({ nome, email, senha, role });
    const token = tokenDeSessao(user);

    return {
      token,
      user: { id: user.id, nome: user.nome, email: user.email, role: user.role },
    };
  },
};
