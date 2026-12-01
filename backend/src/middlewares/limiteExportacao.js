import { ApiError } from "../utils/ApiError.js";
import { limites } from "../utils/limiteTentativas.js";

/* Limita rotas que geram arquivo (relatório, união de PDFs) por conta:
   cada geração custa CPU e memória, e sem teto uma conta derrubava a API
   (CONS-15). Deve vir depois de authenticate. */
export function limitarExportacao(req, _res, next) {
  const chave = `u${req.user.id}`;
  const espera = limites.exportacoesPorConta.segundosBloqueado(chave) || limites.exportacoesPorConta.registrarFalha(chave);
  if (espera > 0) {
    return next(ApiError.tooManyRequests("Muitos arquivos gerados em sequência. Aguarde um minuto.", espera));
  }
  next();
}
