#!/bin/bash
# Liga o banco, o login, a API e as funções de verdade (Docker), como no servidor, e faz uma compra de ponta a ponta.
set -euo pipefail; RAIZ="$(cd "$(dirname "$0")/.." && pwd)"; T="$(mktemp -d)"; cd "$T"; U=http://127.0.0.1:8100
passo() { echo "✓ $*"; }; erro() { echo "::error::$*"; docker compose ps; docker compose logs --tail 40; exit 1; }
cp -r "$RAIZ/servidor/supabase/." .; cp .env.example .env; sh utils/generate-keys.sh --update-env >/dev/null
sed -i -e "s|^API_GW_HTTP_PORT=.*|API_GW_HTTP_PORT=127.0.0.1:8100|" -e "s|^ENABLE_EMAIL_AUTOCONFIRM=.*|ENABLE_EMAIL_AUTOCONFIRM=true|" -e "s|^PGRST_DB_SCHEMAS=.*|PGRST_DB_SCHEMAS=public|" -e "s|^COMPOSE_FILE=.*|COMPOSE_FILE=docker-compose.yml:docker-compose.sorte.yml:teste.yml|" .env
printf "ASAAS_API_KEY='\$chave_de_teste'\nASAAS_WEBHOOK_TOKEN=tok\nCRON_SECRET=seg\n" >> .env
printf 'services:\n  functions:\n    environment: { ASAAS_URL_TESTE: "http://host.docker.internal:8099" }\n    extra_hosts: ["host.docker.internal:host-gateway"]\n' > teste.yml
for f in asaas-create-charge asaas-check-status asaas-webhook whatsapp-send whatsapp-reset-password; do cp -r "$RAIZ/supabase/functions/$f" volumes/functions/; done
python3 "$RAIZ/testes/asaas-falso.py" & FALSO=$!; trap 'kill $FALSO 2>/dev/null || true' EXIT
docker compose up -d --wait --wait-timeout 300 db auth rest realtime functions api-gw || erro "algum serviço não ligou"; passo "serviços ligados"
sql() { docker exec -i supabase-db psql -v ON_ERROR_STOP=1 -qtA -U postgres -d postgres "$@"; }
sql < "$RAIZ/banco/instalar_banco.sql" >/dev/null 2>"$T/e" || { cat "$T/e"; erro "o banco não instalou"; }; passo "banco instalado"
for v in 1 2; do for m in "$RAIZ"/supabase/migrations/20[2-9][0-9]*.sql; do n="$(basename "$m")"; if [[ "$n" > "2027" ]]; then sql -1 < "$m" >/dev/null 2>"$T/e" || { cat "$T/e"; erro "a migração $n não pode rodar de novo"; }; fi; done; done; passo "migrações podem repetir"
sql -c "select vault.create_secret('http://api-gw:8000','project_url')" -c "notify pgrst, 'reload schema'" >/dev/null; sleep 3
A="$(sed -n 's/^ANON_KEY=//p' .env)"; api() { curl -sS -m 60 -H "apikey: $A" -H "Authorization: Bearer ${TK:-$A}" -H 'Content-Type: application/json' "$@"; }
j() { python3 -c "import sys,json;d=json.load(sys.stdin);print(d$1)"; }
TK="$(api "$U/auth/v1/signup" -d '{"email":"teste@exemplo.com","password":"senha-de-teste-1","data":{"full_name":"Teste","phone":"11999999999","cpf":"12345678909"}}' | j '["access_token"]')" || erro "o cadastro falhou"; passo "cadastro e login"
[ "$(api "$U/rest/v1/profiles?select=cpf" | j '[0]["cpf"]')" = 12345678909 ] || erro "o perfil não foi criado"; passo "perfil criado"
LT="$(api "$U/rest/v1/lottery_types?select=id&name=eq.Mega-Sena" | j '[0]["id"]')"
B="{\"lottery_type_id\":\"$LT\",\"title\":\"Teste\",\"price_per_quota\":10,\"total_quotas\":3,\"draw_date\":\"$(date -u -d '+3 days' +%FT%TZ)\"}"
[ "$(api -o /dev/null -w '%{http_code}' "$U/rest/v1/pools" -d "$B")" = 403 ] || erro "um usuário comum conseguiu criar bolão"; passo "usuário comum não cria bolão"
sql -c "insert into user_roles(user_id,role) select id,'admin' from auth.users" ; P="$(api -H 'Prefer: return=representation' "$U/rest/v1/pools" -d "$B" | j '[0]["id"]')" || erro "o administrador não conseguiu criar bolão"; passo "administrador cria bolão"
C="{\"pool_id\":\"$P\",\"quantity\":2,\"method\":\"PIX\",\"cpfCnpj\":\"12345678909\",\"name\":\"Teste\"}"
R="$(api "$U/functions/v1/asaas-create-charge" -d "$C")"; echo "$R" | grep -q 000201PIX || erro "a cobrança PIX não saiu: $R"; passo "QR Code do PIX gerado"; ID="$(echo "$R" | j '["payment_id"]')"
api "$U/functions/v1/asaas-create-charge" -d "$C" | grep -q 'Insufficient' || erro "vendeu acima do limite"; passo "não vende acima do limite"
X="$(sql -c "select txid from pix_payments where id='$ID'")"; E="{\"event\":\"PAYMENT_RECEIVED\",\"payment\":{\"id\":\"$X\"}}"; curl -s -X POST "http://127.0.0.1:8099/pagar/$X" -d '' >/dev/null
W() { curl -sS -m 60 -o /dev/null -w '%{http_code}' -H "asaas-access-token: $1" "$U/functions/v1/asaas-webhook" -d "$E"; }
[ "$(W errado)" = 401 ] || erro "o webhook aceitou um token errado"; [ "$(W tok)" = 200 ] && [ "$(W tok)" = 200 ] || erro "o webhook falhou"
[ "$(sql -c "select sold_quotas||'/'||(select count(*) from pool_purchases) from pools")" = 2/1 ] || erro "as cotas não foram registradas direito"; passo "pagamento confirmado uma vez só"
api "$U/functions/v1/asaas-check-status" -d "{\"payment_id\":\"$ID\"}" | grep -q '"paid"' || erro "a consulta não mostrou o pagamento"; passo "consulta do pagamento"
D="$(api -H 'Prefer: return=representation' "$U/rest/v1/pools" -d "${B/\"title\"/\"status\":\"draft\",\"title\"}" | j '[0]["id"]')" || erro "o rascunho não foi criado"
[ "$(curl -sS -m 60 -H "apikey: $A" "$U/rest/v1/pools?select=id&id=eq.$D")" = "[]" ] || erro "o rascunho aparece para o público"; passo "rascunho só para administradores"
K="$(sql -c "select id from pool_purchases limit 1")"; I="$(sql -c "select user_id from pool_purchases limit 1")"
Q="{\"user_id\":\"$I\",\"pool_id\":\"$P\",\"purchase_id\":\"$K\",\"cpf\":\"12345678909\",\"pix_key\":\"x\",\"full_name\":\"Teste\",\"amount\":999999}"
[ "$(api -o /dev/null -w '%{http_code}' "$U/rest/v1/prize_claims" -d "$Q")" = 400 ] || erro "aceitou pedido de prêmio antes do sorteio"
sql -c "update pools set status='drawn', prize_amount=100 where id='$P'"; api "$U/rest/v1/prize_claims" -d "$Q" >/dev/null
[ "$(sql -c "select amount from prize_claims")" = 90.00 ] || erro "o valor do prêmio não foi calculado pelo banco"; passo "prêmio calculado pelo banco"
[ "$(curl -sS -m 60 -o /dev/null -w '%{http_code}' "$U/functions/v1/whatsapp-send" -d '{"type":"test"}')" = 403 ] || erro "o WhatsApp está aberto para qualquer um"; passo "WhatsApp protegido"
docker exec supabase-db pg_dump -U supabase_admin -Fc postgres | wc -c | awk '$1<10000{exit 1}' || erro "a cópia de segurança falhou"; passo "cópia de segurança"
docker stats --no-stream --format '{{.Name}}: {{.MemUsage}}'; echo "TUDO CERTO"
