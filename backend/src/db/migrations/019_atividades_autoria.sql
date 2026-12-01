-- Quem editou uma atividade por último (CONS-08/17). O autor já ficava em
-- criado_por; a edição não deixava rastro na própria linha.
ALTER TABLE atividades ADD COLUMN IF NOT EXISTS atualizado_por INTEGER REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_atividades_criado_por ON atividades (criado_por, created_at DESC);
