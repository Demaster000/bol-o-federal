#!/bin/bash
# Cópia de segurança do bolão: banco inteiro e chaves. Guarda 14 dias.
set -euo pipefail; umask 077; C=/var/backups/sorte; mkdir -p "$C"; T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
docker exec supabase-db pg_dump -U supabase_admin -Fc postgres > "$T/banco.dump"
docker exec -i supabase-db pg_restore -l < "$T/banco.dump" > "$T/lista"; grep -q "TABLE DATA public pools" "$T/lista" || { echo "A cópia saiu incompleta."; exit 1; }
cp /opt/sorte/supabase/.env "$T/env.txt"; A="$C/copia-$(date +%F).tar.gz"; tar -czf "$A.novo" -C "$T" banco.dump env.txt; mv "$A.novo" "$A"; ln -sf "$(basename "$A")" "$C/ultima.tar.gz"
find "$C" -name 'copia-*.tar.gz' -mtime +14 -delete; echo "Cópia feita: $A"
