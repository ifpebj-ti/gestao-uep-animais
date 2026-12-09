-- Exclusão lógica de insumo, como já é com as UEPs (ADR 0008). Antes, excluir
-- um insumo apagava em cascata todo o histórico de movimentações dele, e os
-- relatórios de estoque perdiam as entradas e saídas do período.
ALTER TABLE insumos ADD COLUMN IF NOT EXISTS excluido_em TIMESTAMPTZ;
ALTER TABLE insumos ADD COLUMN IF NOT EXISTS excluido_por INTEGER;

-- O nome só precisa ser único entre os insumos não excluídos da UEP: dá para
-- cadastrar de novo uma "Ração" depois de excluir a antiga.
ALTER TABLE insumos DROP CONSTRAINT IF EXISTS uq_insumos_uep_nome;
CREATE UNIQUE INDEX IF NOT EXISTS uq_insumos_uep_nome_ativo ON insumos (uep_id, nome) WHERE excluido_em IS NULL;
