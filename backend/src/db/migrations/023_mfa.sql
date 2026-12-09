-- Segundo fator (TOTP) no login com senha da Diretoria (#304, ADR 0021).
-- O segredo fica cifrado (AES-256-GCM, ver utils/cifra.js). mfa_ultimo_passo
-- guarda o último período de 30 s aceito: o mesmo código não entra duas vezes.
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_segredo TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_ativo BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_ultimo_passo BIGINT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS mfa_ativado_em TIMESTAMPTZ;

-- Códigos de recuperação (para quem perdeu o celular): uso único, só o
-- SHA-256 fica guardado.
CREATE TABLE IF NOT EXISTS mfa_recuperacao (
  id           SERIAL PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  codigo_hash  CHAR(64) NOT NULL,
  usado_em     TIMESTAMPTZ,
  criado_em    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, codigo_hash)
);
