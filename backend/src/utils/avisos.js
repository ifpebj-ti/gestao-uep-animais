import { query } from "../config/db.js";
import { emailConfigurado, enviarEmailEmSegundoPlano } from "./email.js";

/*
 * Aviso por e-mail às outras contas ativas da Diretoria em ações de alto
 * impacto (recomendação do relatório de segurança, §6.6): quem tem o mesmo
 * poder fica sabendo, e um token de Diretoria roubado não age em silêncio.
 * Sem SMTP configurado não faz nada.
 */
export async function avisarDiretoria(exceto, assunto, texto) {
  if (!emailConfigurado()) return 0;
  const { rows } = await query(
    `SELECT email FROM users WHERE role IN ('ADMIN', 'SUPERADMIN') AND ativo AND id <> $1`,
    [exceto?.id ?? 0]
  );
  const corpo = `${texto}\n\nFeito por: ${exceto?.email ?? "desconhecido"}\nConsulte a trilha em GET /api/auditoria.`;
  rows.forEach(({ email }) => enviarEmailEmSegundoPlano({ para: email, assunto: `SISGEP: ${assunto}`, texto: corpo }));
  return rows.length;
}
