-- Recuperação de senha por e-mail (tela "Esqueci minha senha" do front).
-- O token vai só no link do e-mail; aqui fica apenas o SHA-256 dele, então
-- quem lê o banco não consegue usar um link pendente. Vale 30 minutos e
-- uma única vez.
CREATE TABLE IF NOT EXISTS senha_recuperacao (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  CHAR(64) NOT NULL UNIQUE,
  expira_em   TIMESTAMPTZ NOT NULL,
  usado_em    TIMESTAMPTZ,
  ip          VARCHAR(64),
  criado_em   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_senha_recuperacao_user ON senha_recuperacao (user_id);
