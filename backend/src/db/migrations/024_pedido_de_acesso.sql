-- Pedido de acesso de estudante (@discente.ifpe.edu.br) no primeiro login
-- com Google: a pessoa escolhe a UEP e o Professor, e a conta fica inativa
-- até o Professor (ou o administrador geral) aprovar.
--   pedido_status: PENDENTE (aguardando) ou RECUSADO (pode pedir de novo)
--   criar_senha:   aprovada e ainda sem senha própria; o próximo login com
--                  Google leva à tela de criar senha.
ALTER TABLE users ADD COLUMN IF NOT EXISTS pedido_status VARCHAR(10)
  CHECK (pedido_status IN ('PENDENTE', 'RECUSADO'));
ALTER TABLE users ADD COLUMN IF NOT EXISTS pedido_em TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS criar_senha BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS idx_users_pedido_pendente ON users (professor_id) WHERE pedido_status = 'PENDENTE';
