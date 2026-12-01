-- Revogação de sessão (CONS-02, CONS-20, CONS-27). Cada token carrega a
-- versão de sessão da conta; trocar a senha ou sair pela API incrementa a
-- versão e todos os tokens emitidos antes deixam de valer na hora, sem
-- esperar as 8 h de validade.
ALTER TABLE users ADD COLUMN IF NOT EXISTS sessao_versao INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS senha_alterada_em TIMESTAMPTZ;
