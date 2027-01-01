#!/bin/bash
# Instala ou atualiza o Sorte Compartilhada num servidor que já tem outro projeto. Pode rodar quantas vezes quiser.
# Não mexe nos arquivos, no banco nem nos serviços do outro projeto: só acrescenta uma linha "import" no Caddyfile.
set -Eeuo pipefail; umask 022
DOMINIO=sortecompartilhada.com.br APP=/opt/sorte SITE=/var/www/sorte COPIAS=/var/backups/sorte PORTA=8100
ORIGEM="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)" SB=$APP/supabase CADDY=/etc/caddy/Caddyfile
SERVICOS="db auth rest realtime functions api-gw"
fala() { printf '\n== %s\n' "$*"; }
morre() { trap - ERR; printf '\nPAROU: %s\n' "$*"; exit 1; }
trap 'printf "\nAlgo falhou na linha %s. Copie o texto acima e mande para o Claude.\n" "$LINENO"' ERR
compor() { ( cd "$SB" && docker compose "$@" ); }
banco() { docker exec -i supabase-db psql -v ON_ERROR_STOP=1 -qtA -U postgres -d postgres "$@"; }
# o outro projeto (Bonecada) está respondendo?
outro() { [ -f /opt/plataforma/.env ] || return 0; local h p; h="$(sed -n 's#^URL_PUBLICA=https\?://##p' /opt/plataforma/.env)"; p="$(sed -n 's/^PORTA=//p' /opt/plataforma/.env)"; curl -fs -m 10 -o /dev/null -H "Host: $h" -H "X-Forwarded-Proto: https" "http://127.0.0.1:${p:-3000}/"; }

[ "$(id -u)" = 0 ] || morre "entre no servidor como root."
. /etc/os-release; [ "$ID" = ubuntu ] && [ "${VERSION_ID%%.*}" -ge 22 ] || morre "este instalador é para Ubuntu 22.04 ou 24.04."
[ -f "$CADDY" ] && command -v caddy >/dev/null || morre "não achei o Caddy neste servidor. Confira se é a VPS da Bonecada."
exec 9> /run/lock/sorte-instalar.lock; flock -n 9 || morre "outra instalação está em andamento."

fala "1/7 Conferindo o servidor"
free -m; df -h /; nproc
outro || morre "a Bonecada não está respondendo agora. Nada foi mudado."
if [ ! -f "$SB/.pronto" ]; then
  LIVRE="$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo)"; DISCO="$(df --output=avail -m / | tail -1 | tr -d ' ')"
  [ "$LIVRE" -ge 3000 ] || morre "só há $LIVRE MB de memória livre, e o bolão precisa de 3000 MB para não atrapalhar a Bonecada. Nada foi mudado."
  [ "$DISCO" -ge 20000 ] || morre "só há $DISCO MB livres no disco, e o bolão precisa de 20000 MB. Nada foi mudado."
  if [ ! -d "$SB" ] && ss -ltnH "sport = :$PORTA" | grep -q .; then morre "a porta $PORTA já está em uso. Nada foi mudado."; fi
fi

fala "2/7 Docker"
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l # não reinicia os serviços do outro projeto
if ! docker compose version >/dev/null 2>&1; then apt-get update -q; apt-get install -yq docker.io docker-compose-v2; fi
command -v openssl >/dev/null && command -v rsync >/dev/null || apt-get install -yq openssl rsync
systemctl enable --now docker
# teto do bolão inteiro: 3 GB, 2 núcleos e menos prioridade que o resto do servidor
cat > /etc/systemd/system/sorte.slice <<'FIM'
[Unit]
Description=Limites do Sorte Compartilhada
[Slice]
MemoryMax=3G
MemorySwapMax=1G
CPUQuota=200%
CPUWeight=20
IOWeight=20
FIM
systemctl daemon-reload; systemctl start sorte.slice

fala "3/7 Arquivos"
mkdir -p "$SB" "$SITE" "$COPIAS"; chmod 700 "$APP" "$COPIAS"
cp -a "$ORIGEM/servidor/supabase/." "$SB/"; chown -R root:root "$SB/docker-compose.yml" "$SB/docker-compose.sorte.yml" "$SB/utils"
# só as funções que o site usa; as de e-mail dependiam da Lovable
for f in asaas-create-charge asaas-check-status asaas-webhook whatsapp-send whatsapp-reset-password; do rm -rf "$SB/volumes/functions/$f"; cp -r "$ORIGEM/supabase/functions/$f" "$SB/volumes/functions/$f"; done
if [ ! -f "$SB/.env" ]; then
  ( umask 077; cd "$SB"; cp .env.example .env; sh utils/generate-keys.sh --update-env >/dev/null; rm -f .env.old
    sed -i -e "s|^SUPABASE_PUBLIC_URL=.*|SUPABASE_PUBLIC_URL=https://$DOMINIO|" -e "s|^API_EXTERNAL_URL=.*|API_EXTERNAL_URL=https://$DOMINIO/auth/v1|" -e "s|^SITE_URL=.*|SITE_URL=https://$DOMINIO|" \
      -e "s|^API_GW_HTTP_PORT=.*|API_GW_HTTP_PORT=127.0.0.1:$PORTA|" -e "s|^ENABLE_EMAIL_AUTOCONFIRM=.*|ENABLE_EMAIL_AUTOCONFIRM=true|" -e "s|^FUNCTIONS_MEMORY_LIMIT=.*|FUNCTIONS_MEMORY_LIMIT=768m|" \
      -e "s|^PGRST_DB_SCHEMAS=.*|PGRST_DB_SCHEMAS=public|" -e "s|^COMPOSE_FILE=.*|COMPOSE_FILE=docker-compose.yml:docker-compose.sorte.yml|" .env
    printf '\nASAAS_API_KEY=\nASAAS_ENV=sandbox\nASAAS_WEBHOOK_TOKEN=%s\nCRON_SECRET=%s\n' "$(openssl rand -hex 24)" "$(openssl rand -hex 24)" >> .env )
fi
chmod 600 "$SB/.env"

fala "4/7 Banco e serviços (na primeira vez demora alguns minutos)"
compor config -q
( cd "$SB" && nice -n 15 docker compose pull -q $SERVICOS )
compor up -d --wait --wait-timeout 300 db || { compor logs --tail 40 db; morre "o banco não ligou. A Bonecada não foi afetada."; }
compor up -d --wait --wait-timeout 300 $SERVICOS || { compor ps; compor logs --tail 25 $SERVICOS; morre "algum serviço do bolão não ligou. A Bonecada não foi afetada."; }

fala "5/7 Tabelas"
if [ "$(banco -c "select to_regclass('public.pools') is not null")" = t ]; then
  /bin/bash "$ORIGEM/servidor/copia.sh"
  bash "$ORIGEM/servidor/migrar.sh" "$ORIGEM/supabase/migrations"; echo "Banco atualizado. Os dados continuam lá."
else
  banco < "$ORIGEM/banco/instalar_banco.sql" >/dev/null; bash "$ORIGEM/servidor/migrar.sh" "$ORIGEM/supabase/migrations" >/dev/null; echo "Banco criado."
fi
SEGREDO="$(sed -n 's/^CRON_SECRET=//p' "$SB/.env")"
banco >/dev/null <<FIM
select vault.create_secret('http://api-gw:8000','project_url') where not exists (select 1 from vault.decrypted_secrets where name='project_url');
select vault.create_secret('$SEGREDO','cron_secret') where not exists (select 1 from vault.decrypted_secrets where name='cron_secret');
notify pgrst, 'reload schema';
FIM
compor restart functions >/dev/null 2>&1

fala "6/7 Site"
CHAVE="$(sed -n 's/^ANON_KEY=//p' "$SB/.env")"; [ -n "$CHAVE" ] || morre "a chave pública não foi criada."
rm -rf "$SITE.novo"; cp -r "$ORIGEM/dist" "$SITE.novo"
grep -rl __CHAVE_PUBLICA__ "$SITE.novo" | xargs sed -i "s|__CHAVE_PUBLICA__|$CHAVE|g"
rm -rf "$SITE.antes"; mv "$SITE" "$SITE.antes"; mv "$SITE.novo" "$SITE"; chmod -R a+rX "$SITE"
OK=""; for _ in $(seq 1 30); do sleep 2; if curl -fs -m 10 -o /dev/null -H "apikey: $CHAVE" "http://127.0.0.1:$PORTA/rest/v1/pools?select=id&limit=1" && curl -fs -m 10 -o /dev/null -H "apikey: $CHAVE" "http://127.0.0.1:$PORTA/auth/v1/health"; then OK=sim; break; fi; done
[ -n "$OK" ] || { compor logs --tail 20 api-gw rest auth; morre "o banco ligou, mas não respondeu ao site. A Bonecada não foi afetada."; }

mkdir -p /etc/caddy/outros
cat > /etc/caddy/outros/sorte.caddy.novo <<FIM
$DOMINIO {
  encode zstd gzip
  header {
    X-Frame-Options DENY
    X-Content-Type-Options nosniff
    Referrer-Policy strict-origin-when-cross-origin
  }
  @api path /auth/v1/* /rest/v1/* /functions/v1/* /realtime/v1/*
  handle @api {
    reverse_proxy 127.0.0.1:$PORTA
  }
  handle {
    root * $SITE
    try_files {path} /index.html
    file_server
  }
}
www.$DOMINIO {
  redir https://$DOMINIO{uri} permanent
}
FIM
ANTES="$(mktemp -d)"; cp -a "$CADDY" "$ANTES/Caddyfile"; [ ! -f /etc/caddy/outros/sorte.caddy ] || cp -a /etc/caddy/outros/sorte.caddy "$ANTES/"
mv /etc/caddy/outros/sorte.caddy.novo /etc/caddy/outros/sorte.caddy
grep -qF 'import /etc/caddy/outros/*.caddy' "$CADDY" || printf '\n# outros sites deste servidor\nimport /etc/caddy/outros/*.caddy\n' >> "$CADDY"
if ! caddy validate --config "$CADDY" --adapter caddyfile >"$ANTES/log" 2>&1 || ! systemctl reload caddy || ! outro; then
  cp -a "$ANTES/Caddyfile" "$CADDY"; if [ -f "$ANTES/sorte.caddy" ]; then cp -a "$ANTES/sorte.caddy" /etc/caddy/outros/; else rm -f /etc/caddy/outros/sorte.caddy; fi
  systemctl reload caddy || true; tail -5 "$ANTES/log"; morre "a configuração do endereço não passou. Desfiz essa parte, e a Bonecada continua como estava."
fi

fala "7/7 Cópia de segurança e comandos"
install -d -m 755 /usr/local/lib/sorte; install -m 755 "$ORIGEM/servidor/copia.sh" "$ORIGEM/servidor/migrar.sh" /usr/local/lib/sorte/; install -m 755 "$ORIGEM/servidor/receber.sh" /usr/local/sbin/sorte-receber
install -m 755 "$ORIGEM/servidor/sorte-admin" "$ORIGEM/servidor/sorte-asaas" /usr/local/sbin/
cat > /etc/systemd/system/sorte-copia.service <<'FIM'
[Unit]
Description=Cópia de segurança do Sorte Compartilhada
[Service]
Type=oneshot
ExecStart=/bin/bash /usr/local/lib/sorte/copia.sh
FIM
cat > /etc/systemd/system/sorte-copia.timer <<'FIM'
[Unit]
Description=Cópia diária do Sorte Compartilhada
[Timer]
OnCalendar=*-*-* 05:15
Persistent=true
[Install]
WantedBy=timers.target
FIM
# publicação automática: a cada 2 minutos vê se há versão nova aprovada no GitHub
cat > /etc/systemd/system/sorte-receber.service <<'FIM'
[Unit]
Description=Publica a versão aprovada do Sorte Compartilhada
After=network-online.target docker.service
[Service]
Type=oneshot
ExecStart=/usr/local/sbin/sorte-receber
TimeoutStartSec=20min
Nice=10
FIM
cat > /etc/systemd/system/sorte-receber.timer <<'FIM'
[Unit]
Description=Procura versão nova do Sorte Compartilhada
[Timer]
OnBootSec=3min
OnUnitInactiveSec=2min
[Install]
WantedBy=timers.target
FIM
systemctl daemon-reload; systemctl enable --now sorte-receber.timer; systemctl start --no-block sorte-receber.service; systemctl enable --now sorte-copia.timer; bash /usr/local/lib/sorte/copia.sh; touch "$SB/.pronto"

outro && echo "A Bonecada continua respondendo normalmente."
docker stats --no-stream --format '{{.Name}}: {{.MemUsage}}'; free -m | head -2
IP="$(ip -4 route get 1.1.1.1 | sed -n 's/.* src \([0-9.]*\).*/\1/p')"; VE="$(getent ahostsv4 "$DOMINIO" | awk '{print $1}' | sort -u | tr '\n' ' ' || true)"
if [[ " $VE " == *" $IP "* ]]; then fala "Pronto. O site está em https://$DOMINIO (o cadeado pode levar alguns minutos)"
else fala "Pronto no servidor. Falta o domínio: $DOMINIO aponta para ${VE:-nenhum lugar}, e precisa apontar para $IP. Quando mudar, o site abre sozinho."; fi
