import { test } from "node:test";
import assert from "node:assert/strict";
import { emailConfigurado, enviarEmail, enviarEmailEmSegundoPlano, mensagensEnviadas, urlDoApp } from "../src/utils/email.js";

test("emailConfigurado: json, SMTP completo ou nada", () => {
  assert.equal(emailConfigurado({}), false);
  assert.equal(emailConfigurado({ SMTP_HOST: "smtp.x" }), false, "falta MAIL_FROM");
  assert.equal(emailConfigurado({ SMTP_HOST: "smtp.x", MAIL_FROM: "a@b" }), true);
  assert.equal(emailConfigurado({ MAIL_TRANSPORT: "json" }), true);
});

test("transporte json guarda a mensagem sem enviar", async () => {
  await enviarEmail({ para: "a@ifpe.edu.br", assunto: "Teste", texto: "oi" }, { MAIL_TRANSPORT: "json" });
  const ultima = mensagensEnviadas.at(-1);
  assert.equal(ultima.to, "a@ifpe.edu.br");
  assert.equal(ultima.subject, "Teste");
});

test("sem configuração: enviarEmail falha e o envio em segundo plano só devolve false", async () => {
  await assert.rejects(() => enviarEmail({ para: "a", assunto: "b", texto: "c" }, {}), /não configurado/);
  assert.equal(await enviarEmailEmSegundoPlano({ para: "a", assunto: "b", texto: "c" }, {}), false);
  assert.equal(await enviarEmailEmSegundoPlano({ para: "a@b.c", assunto: "b", texto: "c" }, { MAIL_TRANSPORT: "json" }), true);
});

test("falha do SMTP no segundo plano vai só para o log", async () => {
  const erros = [];
  const original = console.error;
  console.error = (...a) => erros.push(a.join(" "));
  try {
    const env = { SMTP_HOST: "127.0.0.1", SMTP_PORT: "1", MAIL_FROM: "x@y.z" };
    assert.equal(await enviarEmailEmSegundoPlano({ para: "a@b.c", assunto: "b", texto: "c" }, env), false);
  } finally {
    console.error = original;
  }
  assert.match(erros[0], /Falha ao enviar e-mail/);
});

test("urlDoApp: APP_URL, primeiro CORS ou localhost, sem barra no fim", () => {
  assert.equal(urlDoApp({ APP_URL: "https://uepanimais.me/" }), "https://uepanimais.me");
  assert.equal(urlDoApp({ CORS_ORIGINS: "https://a.b, https://c.d" }), "https://a.b");
  assert.equal(urlDoApp({}), "http://localhost:8080");
});
