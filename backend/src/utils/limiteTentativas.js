/*
 * Limite de tentativas em memória (CONS-06/07). Conta FALHAS por chave
 * (IP ou e-mail) numa janela; ao passar do máximo, a chave fica bloqueada.
 * Cada novo bloqueio da mesma chave dura o dobro do anterior (até o teto),
 * e o histórico some depois de um dia sem falhas.
 *
 * O estado fica no processo: a API roda numa instância só (ver ADR 0004).
 * Com mais de uma réplica, isto precisa ir para um armazenamento comum
 * (Redis ou uma tabela no Postgres).
 */
const UM_DIA = 24 * 60 * 60 * 1000;
const MAX_CHAVES = 50_000;

export class JanelaDeFalhas {
  constructor({ maximo, janelaMs, bloqueioMs, bloqueioMaximoMs = UM_DIA, agora = () => Date.now() }) {
    this.maximo = maximo;
    this.janelaMs = janelaMs;
    this.bloqueioMs = bloqueioMs;
    this.bloqueioMaximoMs = bloqueioMaximoMs;
    this.agora = agora;
    this.chaves = new Map();
  }

  estado(chave) {
    const agora = this.agora();
    let e = this.chaves.get(chave);
    if (e && !e.bloqueadoAte && agora - e.ultimaFalha > UM_DIA) {
      this.chaves.delete(chave);
      e = undefined;
    }
    return e;
  }

  /** Segundos que faltam para liberar (0 = liberado). */
  segundosBloqueado(chave) {
    const e = this.estado(chave);
    if (!e?.bloqueadoAte) return 0;
    const resta = e.bloqueadoAte - this.agora();
    if (resta <= 0) {
      e.bloqueadoAte = 0;
      e.falhas = [];
      return 0;
    }
    return Math.ceil(resta / 1000);
  }

  /** Registra uma falha; devolve os segundos de bloqueio se ela bloqueou. */
  registrarFalha(chave) {
    const agora = this.agora();
    if (this.chaves.size >= MAX_CHAVES && !this.chaves.has(chave)) {
      this.chaves.delete(this.chaves.keys().next().value);
    }
    const e = this.estado(chave) ?? { falhas: [], bloqueios: 0, bloqueadoAte: 0, ultimaFalha: agora };
    e.ultimaFalha = agora;
    e.falhas = e.falhas.filter((t) => agora - t < this.janelaMs);
    e.falhas.push(agora);
    this.chaves.set(chave, e);

    if (e.falhas.length >= this.maximo) {
      const duracao = Math.min(this.bloqueioMs * 2 ** e.bloqueios, this.bloqueioMaximoMs);
      e.bloqueios += 1;
      e.bloqueadoAte = agora + duracao;
      e.falhas = [];
      return Math.ceil(duracao / 1000);
    }
    return 0;
  }

  /** Sucesso: esquece as falhas recentes (o histórico de bloqueios fica). */
  limpar(chave) {
    const e = this.chaves.get(chave);
    if (e) e.falhas = [];
  }

  reiniciar() {
    this.chaves.clear();
  }
}

function inteiroDaEnv(nome, padrao) {
  const n = Number(process.env[nome]);
  return Number.isInteger(n) && n > 0 ? n : padrao;
}

const QUINZE_MIN = 15 * 60 * 1000;
const UMA_HORA = 60 * 60 * 1000;

/* Valores padrão: 5 falhas por conta ou 200 por IP em 15 minutos bloqueiam
   por 15 minutos (30, 60... no próximo). Só falhas contam. O limite por IP é
   folgado porque a turma inteira sai pelo mesmo IP do campus: com 20, poucas
   senhas erradas na sala bloqueavam o login de todos. Quem tenta adivinhar a
   senha de uma conta continua barrado pelas 5 falhas por conta. */
export const limites = {
  loginPorConta: new JanelaDeFalhas({
    maximo: inteiroDaEnv("LOGIN_MAX_FALHAS_CONTA", 5),
    janelaMs: QUINZE_MIN,
    bloqueioMs: QUINZE_MIN,
  }),
  loginPorIp: new JanelaDeFalhas({
    maximo: inteiroDaEnv("LOGIN_MAX_FALHAS_IP", 200),
    janelaMs: QUINZE_MIN,
    bloqueioMs: QUINZE_MIN,
  }),
  // "Esqueci minha senha": até 5 pedidos por IP e 3 por e-mail por hora.
  recuperacaoPorIp: new JanelaDeFalhas({ maximo: 6, janelaMs: UMA_HORA, bloqueioMs: UMA_HORA }),
  recuperacaoPorConta: new JanelaDeFalhas({ maximo: 4, janelaMs: UMA_HORA, bloqueioMs: UMA_HORA }),
  // Relatórios e união de PDFs são caros (CONS-15): até 10 por minuto por conta.
  exportacoesPorConta: new JanelaDeFalhas({
    maximo: inteiroDaEnv("EXPORTACOES_POR_MINUTO", 10) + 1,
    janelaMs: 60 * 1000,
    bloqueioMs: 60 * 1000,
    bloqueioMaximoMs: 10 * 60 * 1000,
  }),
  // Envio de PDFs: até 30 por hora por conta (cada um tem até 10 MB).
  uploadsPorConta: new JanelaDeFalhas({
    maximo: inteiroDaEnv("UPLOADS_POR_HORA", 30) + 1,
    janelaMs: UMA_HORA,
    bloqueioMs: QUINZE_MIN,
    bloqueioMaximoMs: UMA_HORA,
  }),
  reiniciar() {
    this.exportacoesPorConta.reiniciar();
    this.uploadsPorConta.reiniciar();
    this.loginPorConta.reiniciar();
    this.loginPorIp.reiniciar();
    this.recuperacaoPorIp.reiniciar();
    this.recuperacaoPorConta.reiniciar();
  },
};
