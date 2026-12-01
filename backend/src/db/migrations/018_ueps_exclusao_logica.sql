-- Exclusão lógica de UEP (CONS-04). Antes, DELETE /api/ueps/:id apagava em
-- cascata animais, estoque, movimentações e atividades numa requisição só.
-- Agora a UEP só é marcada como excluída (com quem, quando e por quê) e some
-- de todas as telas e consultas; a Diretoria pode restaurar.
ALTER TABLE ueps ADD COLUMN IF NOT EXISTS excluida_em TIMESTAMPTZ;
ALTER TABLE ueps ADD COLUMN IF NOT EXISTS excluida_por INTEGER;
ALTER TABLE ueps ADD COLUMN IF NOT EXISTS motivo_exclusao TEXT;

-- O nome continua único só entre as UEPs não excluídas: dá para criar uma
-- nova "Bovinocultura" depois de excluir a antiga.
ALTER TABLE ueps DROP CONSTRAINT IF EXISTS ueps_nome_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_ueps_nome_ativa ON ueps (nome) WHERE excluida_em IS NULL;
