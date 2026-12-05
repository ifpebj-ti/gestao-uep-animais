#!/usr/bin/env bash
# Envia um backup do banco para fora da VM (ADR 0014).
#
# O arquivo é criptografado com a chave pública do age antes de sair: a VM
# consegue criptografar, mas não abrir os backups (a chave privada fica com
# a equipe, fora da VM). O envio usa o rclone, com o remoto e o bucket de
# BACKUP_REMOTO (ex.: oci:uep-animais-backup).
#
# Chamado pelo backup-db.sh depois de cada backup. Uso manual:
#   ./scripts/enviar-backup.sh ~/backups/diario/uep_2026-12-05_0300.sql.gz
set -euo pipefail

# A cron roda com PATH=/usr/bin:/bin. O age instalado do site oficial fica em
# /usr/local/bin e precisa vir antes do age do apt, antigo demais para a
# chave pós-quântica (age1pq...).
export PATH="/usr/local/bin:$PATH"

ARQUIVO="${1:?informe o arquivo .sql.gz do backup}"
REMOTO="${BACKUP_REMOTO:-}"
CHAVE_PUBLICA="${BACKUP_CHAVE_PUBLICA:-$HOME/.backup-age.pub}"

if [ -z "$REMOTO" ]; then
  echo "[$(date -Is)] envio externo desligado (BACKUP_REMOTO vazio no .env)"
  exit 0
fi

for comando in age rclone; do
  if ! command -v "$comando" > /dev/null; then
    echo "ERRO: envio externo: comando $comando não encontrado" >&2
    exit 1
  fi
done

if [ ! -s "$CHAVE_PUBLICA" ]; then
  echo "ERRO: envio externo: chave pública não encontrada em $CHAVE_PUBLICA" >&2
  exit 1
fi

CIFRADO="$(mktemp)"
trap 'rm -f "$CIFRADO"' EXIT

DESTINO_REMOTO="${REMOTO%/}/diario/$(basename "$ARQUIVO").age"

age -R "$CHAVE_PUBLICA" -o "$CIFRADO" "$ARQUIVO"
# --no-check-dest: a credencial da VM só cria e lista arquivos; o rclone
# não precisa consultar nem substituir nada no destino.
rclone copyto --no-check-dest "$CIFRADO" "$DESTINO_REMOTO"

echo "[$(date -Is)] enviado para fora da VM: $DESTINO_REMOTO ($(du -h "$CIFRADO" | cut -f1))"
