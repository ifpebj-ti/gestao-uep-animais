#!/usr/bin/env bash
# Backup diário do Postgres de produção.
#
# Gera um dump comprimido em ~/backups, mantém os últimos 7 dias e
# guarda uma cópia semanal (domingo) por 4 semanas. Depois, envia uma
# cópia criptografada para fora da VM (scripts/enviar-backup.sh, ADR 0014).
#
# Uso manual:   ./scripts/backup-db.sh
# Na cron:      0 3 * * * /home/ubuntu/gestao-uep-animais/scripts/backup-db.sh >> /home/ubuntu/backups/backup.log 2>&1
set -euo pipefail

PROJETO="${PROJETO:-$HOME/gestao-uep-animais}"
DESTINO="${DESTINO:-$HOME/backups}"
MANTER_DIARIOS="${MANTER_DIARIOS:-7}"
MANTER_SEMANAIS="${MANTER_SEMANAIS:-4}"

cd "$PROJETO"
set -a; . ./.env; set +a          # DB_NAME, DB_USER e DB_PASSWORD

mkdir -p "$DESTINO/diario" "$DESTINO/semanal"
CARIMBO="$(date +%Y-%m-%d_%H%M)"
ARQUIVO="$DESTINO/diario/uep_${CARIMBO}.sql.gz"

echo "[$(date -Is)] inicio do backup"

# -T: sem TTY, senão o dump sai com caracteres de controle.
# O pg_dump roda dentro do contêiner; nada do banco é exposto fora dele.
docker compose exec -T db \
  pg_dump -U "$DB_USER" -d "$DB_NAME" --clean --if-exists \
  | gzip -9 > "$ARQUIVO.parcial"

# Só vira backup válido depois que o dump terminou inteiro.
mv "$ARQUIVO.parcial" "$ARQUIVO"

TAMANHO="$(du -h "$ARQUIVO" | cut -f1)"
if [ "$(stat -c%s "$ARQUIVO")" -lt 1024 ]; then
  echo "ERRO: dump menor que 1 KB, provavelmente vazio" >&2
  exit 1
fi

# Cópia semanal aos domingos
if [ "$(date +%u)" = "7" ]; then
  cp "$ARQUIVO" "$DESTINO/semanal/"
fi

# Expurgo
find "$DESTINO/diario"  -name 'uep_*.sql.gz' -mtime +"$MANTER_DIARIOS"           -delete
find "$DESTINO/semanal" -name 'uep_*.sql.gz' -mtime +$((MANTER_SEMANAIS * 7))    -delete

echo "[$(date -Is)] fim: $ARQUIVO ($TAMANHO); $(ls -1 "$DESTINO/diario" | wc -l) diarios, $(ls -1 "$DESTINO/semanal" | wc -l) semanais"

# Cópia criptografada fora da VM (ADR 0014). Uma falha no envio fica no log,
# mas não desfaz o backup local, que já está gravado.
if ! bash "$PROJETO/scripts/enviar-backup.sh" "$ARQUIVO"; then
  echo "[$(date -Is)] ERRO: o envio para fora da VM falhou; o backup local continua em $ARQUIVO" >&2
  exit 1
fi
