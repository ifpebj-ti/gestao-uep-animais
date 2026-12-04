import { ApiError } from "../utils/ApiError.js";
import { limites } from "../utils/limiteTentativas.js";

/* Conta cada chamada da rota por conta e responde 429 quando passa do teto
   da janela. Deve vir depois de authenticate. */
function limitePorConta(janela, mensagem) {
  return (req, _res, next) => {
    const chave = `u${req.user.id}`;
    const espera = janela().segundosBloqueado(chave) || janela().registrarFalha(chave);
    if (espera > 0) return next(ApiError.tooManyRequests(mensagem, espera));
    next();
  };
}

/* Limita rotas que geram arquivo (relatório, união de PDFs) por conta:
   cada geração custa CPU e memória, e sem teto uma conta derrubava a API
   (CONS-15). */
export const limitarExportacao = limitePorConta(
  () => limites.exportacoesPorConta,
  "Muitos arquivos gerados em sequência. Aguarde um minuto."
);

/* Limita o envio de PDFs por conta: cada envio guarda até 10 MB no banco.
   Vem antes do multer, para um envio barrado nem ser lido. A cota total de
   armazenamento fica em documentos.service.js. */
export const limitarUpload = limitePorConta(
  () => limites.uploadsPorConta,
  "Muitos documentos enviados em sequência. Tente de novo mais tarde."
);
