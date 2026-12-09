import { estoqueService } from "./estoque.service.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { uepsAcessiveis } from "../ueps/ueps.acesso.js";
import { registrarEvento, eventoDaRequisicao } from "../auditoria/auditoria.service.js";

export const estoqueController = {
  listInsumos: asyncHandler(async (req, res) => {
    res.json(await estoqueService.listInsumos(req.params.uepId));
  }),

  createInsumo: asyncHandler(async (req, res) => {
    const insumo = await estoqueService.createInsumo(req.params.uepId, req.body, req.user?.id);
    res.status(201).json(insumo);
  }),

  alertasDaUep: asyncHandler(async (req, res) => {
    res.json(await estoqueService.alertasDaUep(req.params.uepId));
  }),

  // Rota da raiz: só as UEPs do usuário (Diretoria: todas)
  alertasGerais: asyncHandler(async (req, res) => {
    res.json(await estoqueService.alertasGerais(await uepsAcessiveis(req.user)));
  }),

  getInsumo: asyncHandler(async (req, res) => {
    res.json(await estoqueService.getInsumo(req.params.uepId, req.params.insumoId));
  }),

  updateInsumo: asyncHandler(async (req, res) => {
    res.json(await estoqueService.updateInsumo(req.params.uepId, req.params.insumoId, req.body));
  }),

  removeInsumo: asyncHandler(async (req, res) => {
    const { insumo, movimentacoes } = await estoqueService.removeInsumo(
      req.params.uepId,
      req.params.insumoId,
      req.user?.id
    );
    // além do registro automático do DELETE, guarda o que foi excluído
    await registrarEvento(
      eventoDaRequisicao(req, "estoque.insumo_excluido", {
        alvoTipo: "insumos",
        alvoId: insumo.id,
        uepId: insumo.uep_id,
        statusHttp: 204,
        detalhes: { nome: insumo.nome, unidade: insumo.unidade, saldo: insumo.saldo_atual, movimentacoes },
      })
    );
    res.status(204).send();
  }),

  listarExcluidos: asyncHandler(async (req, res) => {
    res.json(await estoqueService.listarExcluidos(req.params.uepId));
  }),

  restaurarInsumo: asyncHandler(async (req, res) => {
    res.json(await estoqueService.restaurarInsumo(req.params.uepId, req.params.insumoId));
  }),

  listMovimentacoes: asyncHandler(async (req, res) => {
    res.json(await estoqueService.listMovimentacoes(req.params.uepId, req.query));
  }),

  apagarMovimentacao: asyncHandler(async (req, res) => {
    const mov = await estoqueService.apagarMovimentacao(req.params.uepId, req.params.movimentacaoId);
    // a trilha guarda o lançamento apagado, já que ele some do histórico
    await registrarEvento(
      eventoDaRequisicao(req, "estoque.movimentacao_apagada", {
        alvoTipo: "estoque_movimentacoes",
        alvoId: mov.id,
        uepId: Number(req.params.uepId),
        statusHttp: 200,
        detalhes: {
          insumoId: mov.insumo_id,
          insumo: mov.insumo_nome,
          tipo: mov.tipo,
          quantidade: mov.quantidade,
          unidade: mov.unidade,
          data: mov.data,
          saldoAnterior: mov.saldoAnterior,
          saldoAtual: mov.saldoAtual,
        },
      })
    );
    res.json({ id: mov.id, insumoId: mov.insumo_id, saldoAtual: mov.saldoAtual });
  }),

  registrarMovimentacao: asyncHandler(async (req, res) => {
    const mov = await estoqueService.registrarMovimentacao(
      req.params.uepId,
      req.body,
      req.user?.id
    );
    res.status(201).json(mov);
  }),
};
