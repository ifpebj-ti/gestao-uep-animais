import { Router } from "express";
import { limitarExportacao, limitarUpload } from "../../middlewares/limiteExportacao.js";
import multer from "multer";
import { authenticate } from "../../middlewares/authMiddleware.js";
import { authorize } from "../../middlewares/rbacMiddleware.js";
import { ROLES, DIRETORIA_ROLES } from "../../config/roles.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { enviarArquivo } from "../../utils/download.js";
import { documentosService, normalizarNomeArquivo } from "./documentos.service.js";
import { TAMANHO_MAXIMO } from "./documentos.pdf.js";
import { registrarEvento, eventoDaRequisicao } from "../auditoria/auditoria.service.js";

const router = Router();

// Upload em memória (o arquivo vai direto para o banco): 1 arquivo, até
// 10 MB, e só campos de texto curtos além dele.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: TAMANHO_MAXIMO, files: 1, fields: 10, fieldSize: 2048 },
});

// Professores enviam para a Diretoria; a Diretoria também adiciona PDFs.
router.use(authenticate, authorize(...DIRETORIA_ROLES, ROLES.PROFESSOR));

router.get(
  "/",
  asyncHandler(async (req, res) => {
    res.json(await documentosService.listar(req.user));
  })
);

router.post(
  "/",
  limitarUpload,
  upload.single("arquivo"),
  asyncHandler(async (req, res) => {
    try {
      const doc = await documentosService.enviar(req.user, req.file, req.body ?? {});
      res.status(201).json(doc);
    } catch (err) {
      // PDF com conteúdo executável (#306): a recusa é um 400, que a trilha
      // de escritas não grava; aqui fica registrado quem tentou e o quê.
      if (err.conteudoAtivo) {
        await registrarEvento(
          eventoDaRequisicao(req, "documentos.conteudo_ativo_recusado", {
            alvoTipo: "documentos",
            statusHttp: 400,
            detalhes: { arquivo: normalizarNomeArquivo(req.file?.originalname), conteudo: err.conteudoAtivo },
          })
        );
      }
      throw err;
    }
  })
);

// União de PDFs: só a Diretoria. Antes de "/:id" para não colidir.
router.post(
  "/unir",
  authorize(...DIRETORIA_ROLES),
  limitarExportacao,
  asyncHandler(async (req, res) => {
    enviarArquivo(res, await documentosService.unir(req.body?.itens));
  })
);

router.get(
  "/:id/arquivo",
  asyncHandler(async (req, res) => {
    enviarArquivo(res, { ...(await documentosService.arquivo(req.user, req.params.id)), inline: true });
  })
);

router.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    await documentosService.remover(req.user, req.params.id);
    res.status(204).send();
  })
);

export default router;
