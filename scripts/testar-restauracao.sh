#!/usr/bin/env bash
# Testa se um backup do banco volta íntegro, sem tocar em nenhum banco real
# (#249, ADR 0014).
#
# Sobe um Postgres descartável, restaura o backup nele, conta as linhas de
# cada tabela e apaga o contêiner no fim. Roda no computador da equipe, que
# tem o Docker e a chave privada do age (a chave nunca vai para a VM).
#
# Uso (Git Bash ou Linux), na pasta do repositório:
#   ./scripts/testar-restauracao.sh uep_2026-12-08_0300.sql.gz.age chave-privada.txt
#   ./scripts/testar-restauracao.sh uep_2026-12-08_0300.sql.gz      (já aberto)
#
# O backup tem dados pessoais: o arquivo aberto só existe dentro do contêiner
# e numa pasta temporária, apagada no fim.
set -euo pipefail

BACKUP="${1:?informe o backup (.sql.gz ou .sql.gz.age)}"
CHAVE="${2:-}"
CONTEINER="uep-teste-restauracao"
IMAGEM="postgres:16-alpine"   # a mesma versão da produção

TEMP="$(mktemp -d)"
limpar() {
  docker rm -f "$CONTEINER" > /dev/null 2>&1 || true
  rm -rf "$TEMP"
}
trap limpar EXIT

DUMP="$BACKUP"
if [[ "$BACKUP" == *.age ]]; then
  [ -n "$CHAVE" ] || { echo "ERRO: backup criptografado; informe a chave privada do age" >&2; exit 1; }
  DUMP="$TEMP/backup.sql.gz"
  age -d -i "$CHAVE" -o "$DUMP" "$BACKUP"
fi

# O dump traz "OWNER TO <usuário do banco>": o Postgres de teste nasce com
# esse mesmo usuário, senão a restauração para no primeiro ALTER ... OWNER.
DONO="$(gunzip -c "$DUMP" | grep -m1 -oE 'OWNER TO [A-Za-z0-9_]+' | cut -d' ' -f3 || true)"
DONO="${DONO:-postgres}"

echo "Subindo um Postgres descartável ($IMAGEM)..."
docker rm -f "$CONTEINER" > /dev/null 2>&1 || true
docker run -d --name "$CONTEINER" \
  -e POSTGRES_USER="$DONO" -e POSTGRES_PASSWORD=teste -e POSTGRES_DB=restauracao \
  "$IMAGEM" > /dev/null

# pela rede (-h 127.0.0.1): enquanto cria o banco, o Postgres só atende pelo
# socket local e reinicia no fim; pela rede, só responde quando está pronto
for _ in $(seq 1 60); do
  docker exec "$CONTEINER" pg_isready -h 127.0.0.1 -U "$DONO" -d restauracao > /dev/null 2>&1 && break
  sleep 1
done

echo "Restaurando..."
INICIO=$(date +%s)
gunzip -c "$DUMP" | docker exec -i "$CONTEINER" \
  psql -q -U "$DONO" -d restauracao -v ON_ERROR_STOP=1 > /dev/null
echo "Restaurado sem erros em $(( $(date +%s) - INICIO )) s. Linhas por tabela:"

docker exec "$CONTEINER" psql -U "$DONO" -d restauracao -c "
  SELECT table_name AS tabela,
         (xpath('/row/c/text()',
                query_to_xml(format('SELECT count(*) AS c FROM %I', table_name), false, true, '')))[1]::text::int AS linhas
    FROM information_schema.tables
   WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
   ORDER BY tabela;"
