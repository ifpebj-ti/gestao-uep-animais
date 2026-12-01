-- XSS armazenado (CONS-05): a API aceitava marcação HTML em qualquer texto, e
-- o front a executava (ex.: um alert() aparecendo no painel). A validação
-- nova recusa marcação daqui para a frente; esta migration neutraliza o que
-- já estava gravado, trocando < e > por ‹ e › só nos valores que abrem uma
-- tag. O texto continua legível, mas não vira mais HTML.
DO $$
DECLARE
  alvo RECORD;
  afetadas INTEGER;
BEGIN
  FOR alvo IN
    SELECT * FROM (VALUES
      ('users', 'nome'),
      ('ueps', 'nome'), ('ueps', 'descricao'), ('ueps', 'motivo_exclusao'),
      ('animais', 'brinco'), ('animais', 'corte_australiano'), ('animais', 'sisbov'),
      ('animais', 'raca'), ('animais', 'grau_sangue'), ('animais', 'observacoes'),
      ('insumos', 'nome'), ('insumos', 'unidade'),
      ('estoque_movimentacoes', 'observacao'),
      ('atividades', 'observacao'),
      ('documentos', 'descricao'), ('documentos', 'nome_original')
    ) AS t(tabela, coluna)
  LOOP
    EXECUTE format(
      'UPDATE %I SET %I = replace(replace(%I, ''<'', ''‹''), ''>'', ''›'') WHERE %I ~* ''<\s*[a-z/!?]''',
      alvo.tabela, alvo.coluna, alvo.coluna, alvo.coluna
    );
    GET DIAGNOSTICS afetadas = ROW_COUNT;
    IF afetadas > 0 THEN
      RAISE NOTICE 'HTML neutralizado em %.%: % linha(s)', alvo.tabela, alvo.coluna, afetadas;
    END IF;
  END LOOP;
END $$;
