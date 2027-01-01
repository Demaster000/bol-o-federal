#!/bin/bash
# Aplica as migrações novas (de 2027 em diante) de uma pasta. Cada uma roda inteira ou não roda.
set -euo pipefail; PASTA="$1" LISTA=/opt/sorte/migracoes; touch "$LISTA"
for m in "$PASTA"/20[2-9][0-9]*.sql; do
  n="$(basename "$m")"; [[ "$n" =~ ^[0-9A-Za-z_-]+\.sql$ ]] && [[ "$n" > "2027" ]] || continue
  s="$(sha256sum < "$m" | cut -d' ' -f1)"; grep -qF "$n $s" "$LISTA" && continue
  if grep -q '^[[:space:]]*\\' "$m"; then echo "A migração $n tem um comando não permitido."; exit 1; fi
  docker exec -i supabase-db psql -v ON_ERROR_STOP=1 -qtA -1 -U postgres -d postgres < "$m" >/dev/null || { echo "A migração $n falhou e foi desfeita."; exit 1; }
  echo "$n $s" >> "$LISTA"; echo "Banco: $n aplicada."
done
