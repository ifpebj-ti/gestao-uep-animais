#!/usr/bin/env bash
# Restaura um backup gerado pelo backup-db.sh.
#
# ATENÇÃO: sobrescreve o banco do ambiente em que roda.
# Use primeiro num ambiente de teste, nunca direto em produção.
#
# Uso: ./scripts/restaurar-db.sh ~/backups/diario/uep_2026-12-03_0300.sql.gz
set -euo pipefail

ARQUIVO="${1:?informe o arquivo .sql.gz do backup}"
PROJETO="${PROJETO:-$HOME/gestao-uep-animais}"

cd "$PROJETO"
set -a; . ./.env; set +a

echo "Restaurando $ARQUIVO em $DB_NAME. Ctrl+C para desistir."
sleep 5

gunzip -c "$ARQUIVO" | docker compose exec -T db psql -U "$DB_USER" -d "$DB_NAME" -v ON_ERROR_STOP=1

echo "Restaurado. Conferindo:"
docker compose exec -T db psql -U "$DB_USER" -d "$DB_NAME" -c \
  "SELECT 'usuarios' t, COUNT(*) FROM users UNION ALL SELECT 'animais', COUNT(*) FROM animais UNION ALL SELECT 'ueps', COUNT(*) FROM ueps;"
