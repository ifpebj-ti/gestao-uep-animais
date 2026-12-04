-- Senha definida por outra pessoa (quem cadastrou a conta, quem redefiniu
-- pela gestão de usuários ou pelo comando no servidor). Quando o titular
-- entra pelo Google pela primeira vez e prova que o e-mail é dele, essa
-- senha é descartada: sem isso, quem criou a conta com o e-mail de outra
-- pessoa continuava entrando nela com a senha que escolheu.
-- Só a troca feita pelo próprio titular (Minha conta ou o link de
-- recuperação) marca a senha como dele.
ALTER TABLE users ADD COLUMN IF NOT EXISTS senha_de_terceiro BOOLEAN NOT NULL DEFAULT false;

-- Contas antigas com senha e ainda sem Google: não há como saber quem
-- escolheu a senha, então vale a regra mais segura.
UPDATE users SET senha_de_terceiro = true WHERE password_hash IS NOT NULL AND google_id IS NULL;
