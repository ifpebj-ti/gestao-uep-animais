-- Trilha de auditoria (relatório de segurança, CONS-03): quem fez o quê,
-- quando, de onde e em qual registro. Guarda login (sucesso e falha) e toda
-- escrita autenticada da API.
--
-- usuario_id NÃO é chave estrangeira de propósito: a trilha precisa
-- sobreviver à remoção da conta (por isso o e-mail e o papel também ficam
-- copiados na linha), e um ON DELETE SET NULL seria um UPDATE na tabela.

CREATE TABLE IF NOT EXISTS auditoria (
  id             BIGSERIAL PRIMARY KEY,
  criado_em      TIMESTAMPTZ NOT NULL DEFAULT now(),
  usuario_id     INTEGER,
  usuario_email  VARCHAR(150),
  usuario_role   VARCHAR(20),
  acao           VARCHAR(120) NOT NULL,
  alvo_tipo      VARCHAR(40),
  alvo_id        INTEGER,
  uep_id         INTEGER,
  ip             VARCHAR(64),
  status_http    SMALLINT,
  detalhes       JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_auditoria_criado_em ON auditoria (criado_em DESC);
CREATE INDEX IF NOT EXISTS idx_auditoria_usuario ON auditoria (usuario_id, criado_em DESC);
CREATE INDEX IF NOT EXISTS idx_auditoria_acao ON auditoria (acao, criado_em DESC);
CREATE INDEX IF NOT EXISTS idx_auditoria_alvo ON auditoria (alvo_tipo, alvo_id);

-- Somente inserção: nem a aplicação nem um erro de código consegue reescrever
-- ou apagar o histórico. Não existe rota de exclusão.
CREATE OR REPLACE FUNCTION auditoria_somente_insercao() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'a trilha de auditoria é somente inserção';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_auditoria_somente_insercao ON auditoria;
CREATE TRIGGER trg_auditoria_somente_insercao
  BEFORE UPDATE OR DELETE ON auditoria
  FOR EACH ROW EXECUTE FUNCTION auditoria_somente_insercao();
