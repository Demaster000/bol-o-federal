#!/bin/bash
# Busca no GitHub a versão aprovada mais nova e põe no ar. Fica em /usr/local/sbin/sorte-receber e roda a cada 2 minutos.
# O código publicado nunca roda como root: o site são arquivos prontos, e as funções e migrações rodam dentro do Docker do bolão.
# Se o site, o banco ou as funções não responderem, o site e as funções anteriores voltam.
set -Eeuo pipefail; umask 022; export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin; cd /
DE="${SORTE_ORIGEM:-https://github.com/Demaster000/bol-o-federal/releases/latest/download}" APP=/opt/sorte SITE=/var/www/sorte SB=/opt/sorte/supabase DOMINIO=sortecompartilhada.com.br PORTA=8100
exec 9> /run/lock/sorte-instalar.lock; flock -n 9 || exit 0
NOVA="$(curl -fsSL -m 30 --max-filesize 200 "$DE/versao.txt" 2>/dev/null | head -1)" || exit 0
[[ "$NOVA" =~ ^v[0-9]+\ [0-9a-f]{7,40}\ [0-9a-f]{64}$ ]] || exit 0
[ "$NOVA" != "$(cat "$APP/tentada" 2>/dev/null || true)" ] || exit 0
read -r V _ SOMA <<< "$NOVA"; echo "$NOVA" > "$APP/tentada"; echo "Chegou a versão $V."
E="$(mktemp -d /var/tmp/sorte.XXXXXX)"; chmod 755 "$E"; MEXEU=""
aviso() { printf '%s\n' "$1" > "$SITE/publicacao.txt"; chmod 644 "$SITE/publicacao.txt"; }
compor() { ( cd "$SB" && docker compose "$@" ); }
por_funcoes() { local f; for f in "$1"/*/; do f="$(basename "$f")"; [[ "$f" =~ ^[a-z][a-z0-9-]*$ ]] && [ "$f" != main ] || continue; rsync -a --delete "$1/$f/" "$SB/volumes/functions/$f/"; done; compor restart functions >/dev/null 2>&1; }
falhou() {
  trap - ERR; set +e; echo "A versão $V não entrou: $1"
  if [ -n "$MEXEU" ]; then [ -d "$SITE.antes" ] && { mv "$SITE" "$SITE.ruim-$V"; mv "$SITE.antes" "$SITE"; }; por_funcoes "$E/funcoes-antes"; echo "A versão anterior voltou."; fi
  aviso "falhou $V: $1"; exit 1
}
trap 'falhou "erro na linha $LINENO"' ERR

curl -fsSL -m 300 --retry 3 --max-filesize 60000000 "$DE/bolao.tar.gz" -o "$E/p.tar.gz" || true
# baixou no meio de uma troca de versão? tenta de novo daqui a pouco
if ! echo "$SOMA  $E/p.tar.gz" | sha256sum -c --quiet - 2>/dev/null; then : > "$APP/tentada"; echo "O pacote ainda não está completo. Tento de novo em 2 minutos."; exit 0; fi
install -d -o nobody -g nogroup "$E/novo"; runuser -u nobody -- tar -xzf "$E/p.tar.gz" -C "$E/novo" --no-same-owner --no-same-permissions
[ -z "$(find "$E/novo" ! -type f ! -type d -print -quit)" ] || falhou "o pacote tem atalhos, e isso não é permitido"
N="$E/novo"; for f in dist/index.html dist/assets supabase/functions/asaas-create-charge/index.ts supabase/functions/asaas-webhook/index.ts supabase/migrations; do [ -e "$N/$f" ] || falhou "falta $f"; done
CHAVE="$(sed -n 's/^ANON_KEY=//p' "$SB/.env")"; grep -rq __CHAVE_PUBLICA__ "$N/dist/assets" || falhou "o site veio sem o lugar da chave"

bash /usr/local/lib/sorte/copia.sh || falhou "a cópia de segurança falhou"
bash /usr/local/lib/sorte/migrar.sh "$N/supabase/migrations" || falhou "uma mudança no banco não passou"
docker exec supabase-db psql -qtA -U postgres -d postgres -c "notify pgrst, 'reload schema'" >/dev/null

mkdir "$E/funcoes-antes" "$E/funcoes"; for f in asaas-create-charge asaas-check-status asaas-webhook whatsapp-send whatsapp-reset-password; do cp -r "$SB/volumes/functions/$f" "$E/funcoes-antes/"; cp -r "$N/supabase/functions/$f" "$E/funcoes/"; done
S="$SITE.novo-$V"; rsync -a --delete "$N/dist/" "$S/"; chown -R root:root "$S"; chmod -R u=rwX,go=rX "$S"
grep -rl __CHAVE_PUBLICA__ "$S" | while read -r f; do sed -i "s|__CHAVE_PUBLICA__|$CHAVE|g" "$f"; done
[ ! -d "$SITE.antes" ] || mv "$SITE.antes" "$E/site-velho"
MEXEU=sim; mv "$SITE" "$SITE.antes"; mv "$S" "$SITE"; por_funcoes "$E/funcoes"

L=(curl -fsS -m 15 -o /dev/null --resolve "$DOMINIO:443:127.0.0.1"); J="$(sed -n 's#.*src="\(/assets/[^"]*\.js\)".*#\1#p' "$SITE/index.html" | head -1)"
vivo() {
  "${L[@]}" "https://$DOMINIO/" && "${L[@]}" "https://$DOMINIO$J" && "${L[@]}" -H "apikey: $CHAVE" "https://$DOMINIO/rest/v1/pools?select=id&limit=1" && "${L[@]}" -H "apikey: $CHAVE" "https://$DOMINIO/auth/v1/health" || return 1
  local f; for f in "$E"/funcoes/*/; do "${L[@]}" -X OPTIONS "https://$DOMINIO/functions/v1/$(basename "$f")" || return 1; done
}
OK=""; for _ in $(seq 1 24); do sleep 5; if vivo 2>/dev/null; then OK=sim; break; fi; done
[ -n "$OK" ] || falhou "o site, o banco ou uma função não respondeu"
echo "$NOVA" > "$APP/versao"; aviso "ok $V"; echo "Pronto. A versão $V está no ar."
