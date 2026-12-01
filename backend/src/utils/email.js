import nodemailer from "nodemailer";

/*
 * Envio de e-mail (recuperação de senha e avisos de segurança). Configurado
 * só por variável de ambiente:
 *   SMTP_HOST, SMTP_PORT (587), SMTP_SECURE (true na porta 465),
 *   SMTP_USER, SMTP_PASS, MAIL_FROM ("SISGEP <no-reply@...>")
 * Ex.: Gmail com "senha de app" -> smtp.gmail.com, 465, SMTP_SECURE=true.
 *
 * MAIL_TRANSPORT=json não envia nada: guarda as mensagens em memória
 * (mensagensEnviadas). É o que os testes e o ambiente local usam.
 */
export const mensagensEnviadas = [];

let transporte = null;
let transporteDaConfig = null;

function configAtual(env = process.env) {
  return [env.MAIL_TRANSPORT, env.SMTP_HOST, env.SMTP_PORT, env.SMTP_SECURE, env.SMTP_USER, env.SMTP_PASS].join("|");
}

export function emailConfigurado(env = process.env) {
  return env.MAIL_TRANSPORT === "json" || Boolean(env.SMTP_HOST && env.MAIL_FROM);
}

function obterTransporte(env = process.env) {
  const config = configAtual(env);
  if (transporte && transporteDaConfig === config) return transporte;
  transporteDaConfig = config;
  if (env.MAIL_TRANSPORT === "json") {
    transporte = nodemailer.createTransport({ jsonTransport: true, disableFileAccess: true, disableUrlAccess: true });
  } else {
    const porta = Number(env.SMTP_PORT) || 587;
    transporte = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: porta,
      secure: env.SMTP_SECURE ? env.SMTP_SECURE === "true" : porta === 465,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
      disableFileAccess: true,
      disableUrlAccess: true,
    });
  }
  return transporte;
}

export async function enviarEmail({ para, assunto, texto }, env = process.env) {
  if (!emailConfigurado(env)) throw new Error("Envio de e-mail não configurado (SMTP_HOST/MAIL_FROM).");
  const mensagem = { from: env.MAIL_FROM || "SISGEP <no-reply@localhost>", to: para, subject: assunto, text: texto };
  await obterTransporte(env).sendMail(mensagem);
  if (env.MAIL_TRANSPORT === "json") {
    mensagensEnviadas.push(mensagem);
    if (mensagensEnviadas.length > 100) mensagensEnviadas.shift();
  }
}

/* Para avisos que não podem atrasar nem derrubar a resposta: falha vai só
   para o log. */
export function enviarEmailEmSegundoPlano(dados, env = process.env) {
  if (!emailConfigurado(env)) return Promise.resolve(false);
  return enviarEmail(dados, env)
    .then(() => true)
    .catch((err) => {
      console.error("Falha ao enviar e-mail:", err.message);
      return false;
    });
}

/* Endereço do front para montar links (ex.: https://uepanimais.me). */
export function urlDoApp(env = process.env) {
  const base = env.APP_URL || (env.CORS_ORIGINS || "").split(",")[0].trim() || "http://localhost:8080";
  return base.replace(/\/+$/, "");
}
