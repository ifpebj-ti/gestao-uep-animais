import { PDFArray, PDFDict, PDFDocument, PDFName, PDFStream } from "pdf-lib";
import { ApiError } from "../../utils/ApiError.js";

/*
 * Utilitários de PDF dos documentos (Sprint 13): conferir que o arquivo é
 * um PDF de verdade e juntar vários PDFs em um só, na ordem pedida.
 */

export const TAMANHO_MAXIMO = 10 * 1024 * 1024; // 10 MB, o mesmo limite do front

/*
 * Conteúdo ativo (#306): o que um PDF usa para executar alguma coisa ao ser
 * aberto. Notas fiscais e documentos de setor não precisam de nada disso, e
 * a VM não comporta um antivírus (ADR 0015). Um PDF com qualquer um destes
 * nomes é recusado no envio.
 */
const NOMES_ATIVOS = new Map([
  ["JavaScript", "JavaScript"],
  ["JS", "JavaScript"],
  ["OpenAction", "ação automática ao abrir"],
  ["AA", "ação automática"],
  ["Launch", "abertura de programa"],
  ["EmbeddedFile", "arquivo anexado"],
  ["EmbeddedFiles", "arquivo anexado"],
  ["RichMedia", "mídia incorporada (Flash)"],
  ["XFA", "formulário XFA"],
  ["ImportData", "importação de dados"],
  ["SubmitForm", "envio de formulário"],
]);

/* Nomes de PDF em texto cru: "/J#61vaScript" é o mesmo que "/JavaScript". */
const NOME_CRU = /\/([^\s/<>[\](){}%]+)/g;
const decodificarNome = (nome) => nome.replace(/#([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));

function procurarNoTexto(buffer, achados) {
  for (const [, nome] of buffer.toString("latin1").matchAll(NOME_CRU)) {
    const descricao = NOMES_ATIVOS.get(decodificarNome(nome));
    if (descricao) achados.add(descricao);
  }
}

/* Percorre os objetos já interpretados pelo pdf-lib, inclusive os que vêm
   compactados em object streams, que a busca no texto cru não enxerga. */
function procurarNosObjetos(doc, achados) {
  const vistos = new Set();
  const visitar = (obj) => {
    if (!obj || vistos.has(obj)) return;
    vistos.add(obj);
    if (obj instanceof PDFName) {
      const descricao = NOMES_ATIVOS.get(obj.decodeText());
      if (descricao) achados.add(descricao);
    } else if (obj instanceof PDFDict) {
      for (const [chave, valor] of obj.entries()) {
        visitar(chave);
        visitar(valor);
      }
    } else if (obj instanceof PDFArray) {
      obj.asArray().forEach(visitar);
    } else if (obj instanceof PDFStream) {
      visitar(obj.dict);
    }
  };
  for (const [, obj] of doc.context.enumerateIndirectObjects()) visitar(obj);
  visitar(doc.context.trailerInfo.Root);
}

/** Lista o conteúdo ativo do PDF (vazia quando não há nada). */
export function conteudoAtivo(buffer, doc) {
  const achados = new Set();
  procurarNoTexto(buffer, achados);
  if (doc) procurarNosObjetos(doc, achados);
  return [...achados];
}

/** O arquivo começa com "%PDF-"? (a extensão e o Content-Type vêm do cliente) */
export function pareceSerPdf(buffer) {
  return Buffer.isBuffer(buffer) && buffer.length >= 5 && buffer.subarray(0, 5).toString("latin1") === "%PDF-";
}

/**
 * Abre o PDF com o pdf-lib; devolve o número de páginas ou lança 400.
 * Com { semConteudoAtivo: true }, também recusa PDF com conteúdo ativo; o
 * erro leva a lista em "conteudoAtivo", para a trilha de auditoria.
 */
export async function validarPdf(buffer, nome = "arquivo", { semConteudoAtivo = false } = {}) {
  if (!pareceSerPdf(buffer)) {
    throw ApiError.badRequest(`${nome} não é um arquivo PDF.`);
  }
  let doc;
  let paginas;
  try {
    doc = await PDFDocument.load(buffer, { updateMetadata: false });
    // um PDF sem estrutura abre, mas quebra ao contar as páginas
    paginas = doc.getPageCount();
  } catch (err) {
    if (/encrypted/i.test(err.message)) {
      throw ApiError.badRequest(`${nome} está protegido por senha e não pode ser usado.`);
    }
    throw ApiError.badRequest(`${nome} não é um PDF legível.`);
  }
  if (semConteudoAtivo) {
    const ativos = conteudoAtivo(buffer, doc);
    if (ativos.length) {
      const erro = ApiError.badRequest(
        `${nome} tem conteúdo executável (${ativos.join(", ")}) e não pode ser enviado. ` +
          "Gere o PDF de novo sem esses recursos, por exemplo com \"Imprimir como PDF\"."
      );
      erro.conteudoAtivo = ativos;
      throw erro;
    }
  }
  return paginas;
}

/**
 * Junta os PDFs na ordem do array. partes = [{ nome, buffer }].
 * Devolve o Buffer do PDF unido.
 */
export async function unirPdfs(partes, titulo = "União de documentos") {
  const final = await PDFDocument.create();
  final.setTitle(titulo);
  final.setProducer("SISGEP — IFPE");
  for (const parte of partes) {
    let origem;
    try {
      origem = await PDFDocument.load(parte.buffer, { updateMetadata: false });
    } catch (err) {
      throw ApiError.badRequest(`${parte.nome} não é um PDF legível.`);
    }
    const paginas = await final.copyPages(origem, origem.getPageIndices());
    paginas.forEach((p) => final.addPage(p));
  }
  return Buffer.from(await final.save());
}
