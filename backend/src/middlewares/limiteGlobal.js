import rateLimit from "express-rate-limit";

/*
 * Teto global de requisicoes por IP. Serve contra uso abusivo e contra laco
 * acidental no cliente; nao substitui os limites especificos de login
 * (limiteTentativas) e de exportacao (limiteExportacao), que protegem as
 * rotas caras com regras bem mais apertadas.
 *
 * A chave e o IP, e nao o usuario, porque este middleware roda antes da
 * autenticacao: confiar no "sub" de um token ainda nao verificado deixaria
 * o atacante trocar de chave a vontade e escapar do limite.
 *
 * O teto e proposital de folga. No campus do IFPE toda a turma sai pelo
 * mesmo IP publico: cada tela faz varias consultas, e trinta pessoas clicando
 * juntas passam de 600 por minuto, o que travava a sala inteira ate a janela
 * virar. Com 3000 por minuto (50 por segundo), quem segura a carga e a propria
 * VM, que no teste de carga atendeu uns 40 a 48 por segundo; o teto ainda
 * barra um laco ou um script que dispare sem parar.
 */
const JANELA_MS = Number(process.env.LIMITE_GLOBAL_JANELA_MS || 60_000);
const MAXIMO = Number(process.env.LIMITE_GLOBAL_MAXIMO || 3000);

export const limiteGlobal = rateLimit({
  windowMs: JANELA_MS,
  limit: MAXIMO,
  // RateLimit-* padronizados (RFC 9239); os X-RateLimit-* antigos ficam de fora.
  standardHeaders: "draft-7",
  legacyHeaders: false,
  // O healthcheck do Docker e o monitor externo batem de minuto em minuto
  // e nao podem consumir a cota de ninguem.
  skip: (req) => req.path === "/health" || req.path === "/api/health",
  handler: (req, res) => {
    // Sem corpo detalhado: a mensagem nao revela a politica exata.
    console.warn(`[limite-global] teto atingido por ${req.ip} em ${req.method} ${req.path}`);
    res.status(429).json({ erro: "Muitas requisições. Tente novamente em instantes." });
  },
});

export default limiteGlobal;
