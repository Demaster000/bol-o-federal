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
novo() { api "$U/rest/v1/pools" -d "$(echo "$B" | python3 -c "import sys,json;d=json.load(sys.stdin);d.update(json.loads(sys.argv[1]));print(json.dumps(d))" "$1")"; }
novo '{"draw_date":null}' | grep -q 'Informe a data' || erro "abriu bolão sem data do sorteio"
novo "{\"draw_date\":\"$(date -u -d '+4 hours' +%FT%TZ)\"}" | grep -q 'prazo já passou' || erro "abriu bolão com o prazo vencido"
[ -z "$(novo '{"draw_date":null,"status":"draft","title":"Sem data"}')" ] || erro "não salvou rascunho sem data"
api -X PATCH "$U/rest/v1/pools?title=eq.Sem%20data" -d '{"status":"open"}' | grep -q 'Informe a data' || erro "publicou rascunho sem data"; sql -c "delete from pools where title='Sem data'"; passo "data do sorteio obrigatória"
C="{\"pool_id\":\"$P\",\"quantity\":2,\"method\":\"PIX\",\"cpfCnpj\":\"12345678909\",\"name\":\"Teste\"}"
R="$(api "$U/functions/v1/asaas-create-charge" -d "$C")"; echo "$R" | grep -q 000201PIX || erro "a cobrança PIX não saiu: $R"; passo "QR Code do PIX gerado"; ID="$(echo "$R" | j '["payment_id"]')"
api "$U/functions/v1/asaas-create-charge" -d "$C" | grep -q 'Insufficient' || erro "vendeu acima do limite"; passo "não vende acima do limite"
X="$(sql -c "select txid from pix_payments where id='$ID'")"; E="{\"event\":\"PAYMENT_RECEIVED\",\"payment\":{\"id\":\"$X\"}}"; curl -s -X POST "http://127.0.0.1:8099/pagar/$X" -d '' >/dev/null
W() { curl -sS -m 60 -o /dev/null -w '%{http_code}' -H "asaas-access-token: $1" "$U/functions/v1/asaas-webhook" -d "$E"; }
[ "$(W errado)" = 401 ] || erro "o webhook aceitou um token errado"; [ "$(W tok)" = 200 ] && [ "$(W tok)" = 200 ] || erro "o webhook falhou"
[ "$(sql -c "select sold_quotas||'/'||(select count(*) from pool_purchases) from pools")" = 2/1 ] || erro "as cotas não foram registradas direito"; passo "pagamento confirmado uma vez só"
api "$U/functions/v1/asaas-check-status" -d "{\"payment_id\":\"$ID\"}" | grep -q '"paid"' || erro "a consulta não mostrou o pagamento"; passo "consulta do pagamento"
# compra por link, sem conta
fn() { curl -sS -m 60 -H "apikey: $A" -H "Authorization: Bearer $A" -H 'Content-Type: application/json' "$U/functions/v1/$1" -d "$2"; }
B2="$(api -H 'Prefer: return=representation' "$U/rest/v1/pools" -d "${B/\"total_quotas\":3/\"total_quotas\":20}" | j '[0]["id"]')"
G() { echo "{\"pool_id\":\"$B2\",\"quantity\":2,\"guest\":{\"name\":\"Ana Souza\",\"cpf\":\"$1\",\"phone\":\"$2\",\"accepted\":true}}"; }
fn asaas-create-charge "$(G 11111111111 11988887777)" | grep -q 'CPF inválido' || erro "aceitou CPF inválido"
fn asaas-create-charge "{\"pool_id\":\"$B2\",\"quantity\":1}" | grep -q payment_id && erro "vendeu sem conta e sem dados"
comprar() { R="$(fn asaas-create-charge "$(G "$1" "$2")")"; ID="$(echo "$R" | j '["payment_id"]')" || erro "a compra por link falhou: $R"; TG="$(echo "$R" | j '["guest_token"]')"; }
pagar() { X="$(sql -c "select txid from pix_payments where id='$ID'")"; curl -s -X POST "http://127.0.0.1:8099/pagar/$X" -d '' >/dev/null; fn asaas-check-status "{\"payment_id\":\"$ID\",\"guest_token\":\"$TG\"}" | grep -q '"paid"' || erro "o pagamento sem conta não foi confirmado"; }
comprar 52998224725 "(11) 98888-7777"; passo "compra por link gera PIX"
fn asaas-check-status "{\"payment_id\":\"$ID\",\"guest_token\":\"$(printf '0%.0s' {1..64})\"}" | grep -q 'não encontrado' || erro "outro aparelho viu a compra"
SENHA() { fn whatsapp-reset-password "{\"action\":\"create_password\",\"guest_token\":\"$TG\",\"password\":\"senha-nova-1\"}"; }
SENHA | grep -q 'ainda não foi confirmado' || erro "criou senha antes de pagar"
pagar; S="$(SENHA)"; TK2="$(echo "$S" | j '["session"]["access_token"]')" || erro "a senha não foi criada: $S"; passo "senha criada depois do pagamento"
minhas() { curl -sS -H "apikey: $A" -H "Authorization: Bearer $TK2" "$U/rest/v1/pool_purchases?select=quantity&pool_id=eq.$B2" | j '.__len__()'; }
[ "$(minhas)" = 1 ] || erro "as cotas não apareceram na conta"; passo "cotas na conta nova"
fn whatsapp-reset-password '{"action":"login","cpf":"52998224725","password":"errada"}' | grep -q 'incorretos' || erro "entrou com senha errada"
fn whatsapp-reset-password '{"action":"login","cpf":"529.982.247-25","password":"senha-nova-1"}' | grep -q access_token || erro "não entrou com o CPF"; passo "entrada com CPF e senha"
comprar 52998224725 11977776666; pagar; SENHA | grep -q has_account || erro "criou segunda conta para o mesmo CPF"
fn whatsapp-reset-password "{\"action\":\"login\",\"cpf\":\"52998224725\",\"password\":\"senha-nova-1\",\"guest_token\":\"$TG\"}" | grep -q '"attached":true' || erro "não juntou a compra à conta"
[ "$(minhas)" = 2 ] || erro "a segunda compra não entrou na conta"; passo "compra nova junta na conta que já existe"
comprar 39053344705 11966665555; comprar 39053344705 11966665555; fn asaas-create-charge "$(G 39053344705 11966665555)" | grep -q '2 PIX em aberto' || erro "deixou prender cotas sem limite"; passo "limite de reservas sem pagar"
[ "$(curl -sS -H "apikey: $A" -H "Authorization: Bearer $TK2" "$U/rest/v1/guest_buyers?select=id,cpf" | j '.__len__()')" = 0 ] || erro "um cliente viu dados de outros compradores"; passo "dados dos compradores protegidos"
# link de nova senha: só o administrador gera, vale uma vez
W2="$(sql -c "select user_id from profiles where cpf='52998224725'")"
link() { api "$U/functions/v1/whatsapp-reset-password" -d "{\"action\":\"create_link\",\"user_id\":\"$1\"}" | j '["token"]'; }
usar() { fn whatsapp-reset-password "{\"action\":\"use_link\",\"token\":\"$1\",\"password\":\"$2\"}"; }
entra() { fn whatsapp-reset-password "{\"action\":\"login\",\"cpf\":\"$1\",\"password\":\"$2\"}" | grep -q access_token; }
curl -sS -H "apikey: $A" -H "Authorization: Bearer $TK2" "$U/functions/v1/whatsapp-reset-password" -d "{\"action\":\"create_link\",\"user_id\":\"$W2\"}" | grep -q 'Acesso negado' || erro "um cliente gerou link de senha"
L1="$(link "$W2")" || erro "o link de senha não foi gerado"; L2="$(link "$W2")"
usar "$L1" senha-do-link-1 | grep -q 'já foi usado' || erro "o link antigo continuou valendo"
usar "$L2" senha-do-link-2 | grep -q access_token || erro "o link não trocou a senha"
usar "$L2" senha-do-link-3 | grep -q 'já foi usado' || erro "o link funcionou duas vezes"
entra 52998224725 senha-do-link-2 || erro "não entrou com a senha nova"; entra 52998224725 senha-nova-1 && erro "a senha antiga continuou valendo"; passo "link de nova senha"
pagar; GU="$(sql -c "select user_id from pix_payments where id='$ID'")"; L="$(link "$GU")" || erro "não gerou link para quem comprou sem conta"
usar "$L" senha-convidado | grep -q access_token && entra 39053344705 senha-convidado || erro "quem comprou sem conta não criou a senha pelo link"; passo "link para quem comprou sem conta"
curl -sS -X PATCH -H "apikey: $A" -H "Authorization: Bearer $TK2" -H 'Content-Type: application/json' "$U/rest/v1/site_settings?id=eq.true" -d '{"support_phone":"1"}' >/dev/null
[ -z "$(sql -c "select support_phone from site_settings")" ] || erro "um cliente mudou o telefone de atendimento"
# indicação: quem indica ganha 1 cota quando o amigo novo paga
IND="$(sql -c "select user_id from profiles where cpf='12345678909'")"; COD="$(sql -c "select referral_code from profiles where user_id='$IND'")"
novo_bolao() { api -H 'Prefer: return=representation' "$U/rest/v1/pools" -d "${B/\"total_quotas\":3/\"total_quotas\":$1}" | j '[0]["id"]'; }
indicado() { R="$(fn asaas-create-charge "{\"pool_id\":\"$1\",\"quantity\":$4,\"guest\":{\"name\":\"Amigo Novo\",\"cpf\":\"$2\",\"phone\":\"$3\",\"accepted\":true,\"ref\":\"$COD\"${5:+,\"token\":\"$5\"}}}")"; ID="$(echo "$R" | j '["payment_id"]')" || erro "a compra indicada falhou: $R"; TG="$(echo "$R" | j '["guest_token"]')"; }
gratis() { sql -c "select count(*) from pool_purchases where pool_id='$1' and user_id='$IND' and total_paid=0"; }
B3="$(novo_bolao 20)"; indicado "$B3" 11144477735 11955554444 2; [ "$(gratis "$B3")" = 0 ] || erro "deu cota antes do pagamento"
pagar; [ "$(gratis "$B3")" = 1 ] || erro "a compra sem conta não deu a cota da indicação"
indicado "$B3" 11144477735 11955554444 3 "$TG"; pagar; [ "$(gratis "$B3")" = 1 ] || erro "deu duas cotas no mesmo bolão"
SENHA | grep -q access_token || erro "o indicado não criou a senha"
[ "$(sql -c "select count(*) from referrals r join profiles p on p.user_id=r.referred_id where p.cpf='11144477735' and r.referrer_id='$IND'")" = 1 ] || erro "a indicação não acompanhou a conta"; passo "indicação na compra sem conta"
B4="$(novo_bolao 20)"; indicado "$B4" 52998224725 11955553333 1; pagar; [ "$(gratis "$B4")" = 0 ] || erro "cliente antigo contou como indicado"
indicado "$B4" 12345678909 11955552222 1; pagar; [ "$(gratis "$B4")" = 0 ] || erro "a pessoa indicou a si mesma"; passo "só cliente novo conta"
B5="$(novo_bolao 1)"; TN="$(curl -sS -H "apikey: $A" -H 'Content-Type: application/json' "$U/auth/v1/signup" -d '{"email":"amigo@exemplo.com","password":"senha-de-teste-2","data":{"full_name":"Amigo Conta","phone":"11944443333","cpf":"98765432100"}}' | j '["access_token"]')"
como() { curl -sS -m 60 -H "apikey: $A" -H "Authorization: Bearer $1" -H 'Content-Type: application/json' "$U/$2" -d "$3"; }
como "$TN" rest/v1/referrals "{\"referrer_id\":\"$IND\",\"referred_id\":\"$IND\"}" | grep -qi 'denied' || erro "o navegador gravou indicação direto"
[ "$(como "$TN" rest/v1/rpc/register_referral "{\"_code\":\"$COD\"}")" = true ] || erro "o cadastro pelo link não registrou a indicação"
[ "$(como "$TK2" rest/v1/rpc/register_referral "{\"_code\":\"$COD\"}")" = false ] || erro "cliente antigo virou indicado"
com_conta() { R="$(como "$TN" functions/v1/asaas-create-charge "{\"pool_id\":\"$1\",\"quantity\":1,\"cpfCnpj\":\"98765432100\",\"name\":\"Amigo Conta\"}")"; ID="$(echo "$R" | j '["payment_id"]')" || erro "a compra do indicado falhou: $R"; X="$(sql -c "select txid from pix_payments where id='$ID'")"; curl -s -X POST "http://127.0.0.1:8099/pagar/$X" -d '' >/dev/null; como "$TN" functions/v1/asaas-check-status "{\"payment_id\":\"$ID\"}" | grep -q '"paid"' || erro "o pagamento do indicado não foi confirmado"; }
com_conta "$B5"; [ "$(gratis "$B5")" = 0 ] || erro "deu cota grátis acima do limite do bolão"
com_conta "$B4"; [ "$(gratis "$B4")" = 1 ] || erro "o cadastro pelo link não deu a cota"
com_conta "$B3"; [ "$(gratis "$B3")" = 1 ] || erro "o mesmo amigo rendeu mais de uma cota"
[ "$(sql -c "select count(*) from notifications where user_id='$IND' and message like 'Você ganhou 1 cota%'")" = 2 ] || erro "quem indicou não foi avisado"; passo "indicação com cadastro"
# avisar clientes: só o administrador vê a lista; quem pediu para sair não volta
rpc() { api "$U/rest/v1/rpc/$1" -d "$2"; }
[ "$(rpc import_contacts '{"p_phones":["5511911110001","5511911110002","5511911110003","5511911110003","lixo"]}')" = 3 ] || erro "a lista de contatos não entrou"
NO="$(api -H 'Prefer: return=representation' "$U/rest/v1/notices" -d '{"message":"Oi"}' | j '[0]["id"]')"; fila() { rpc notice_queue "{\"p_notice\":\"$NO\"}" | j "[\"$1\"]"; }
[ "$(fila remaining)" = 3 ] || erro "a fila do aviso está errada"
api "$U/rest/v1/notice_sends" -d "{\"notice_id\":\"$NO\",\"phone\":\"5511911110001\",\"status\":\"sent\"}"; rpc opt_out_contact '{"p_phone":"5511911110002"}' >/dev/null
[ "$(fila remaining)/$(fila sent)/$(fila today)" = 1/1/1 ] || erro "a fila não andou"
[ "$(rpc import_contacts '{"p_phones":["5511911110002"]}')/$(fila remaining)" = 0/1 ] || erro "quem pediu para sair voltou para a lista"
[ "$(como "$TN" rest/v1/rpc/import_contacts '{"p_phones":["5511911110009"]}' | grep -c violates)" = 1 ] || erro "um cliente gravou na lista de contatos"
[ "$(curl -sS -H "apikey: $A" -H "Authorization: Bearer $TN" "$U/rest/v1/contacts" )" = "[]" ] || erro "um cliente viu a lista de contatos"; passo "avisar clientes"
D="$(api -H 'Prefer: return=representation' "$U/rest/v1/pools" -d "${B/\"title\"/\"status\":\"draft\",\"title\"}" | j '[0]["id"]')" || erro "o rascunho não foi criado"
[ "$(curl -sS -m 60 -H "apikey: $A" "$U/rest/v1/pools?select=id&id=eq.$D")" = "[]" ] || erro "o rascunho aparece para o público"; passo "rascunho só para administradores"
K="$(sql -c "select id from pool_purchases where pool_id='$P'")"; I="$(sql -c "select user_id from pool_purchases where pool_id='$P'")"
Q="{\"user_id\":\"$I\",\"pool_id\":\"$P\",\"purchase_id\":\"$K\",\"cpf\":\"12345678909\",\"pix_key\":\"x\",\"full_name\":\"Teste\",\"amount\":999999}"
[ "$(api -o /dev/null -w '%{http_code}' "$U/rest/v1/prize_claims" -d "$Q")" = 400 ] || erro "aceitou pedido de prêmio antes do sorteio"
sql -c "update pools set status='drawn', prize_amount=100 where id='$P'"; api "$U/rest/v1/prize_claims" -d "$Q" >/dev/null
[ "$(sql -c "select amount from prize_claims")" = 90.00 ] || erro "o valor do prêmio não foi calculado pelo banco"; passo "prêmio calculado pelo banco"
[ "$(api -o /dev/null -w '%{http_code}' "$U/functions/v1/whatsapp-send" -d '{"type":"test"}')" = 410 ] || erro "o envio antigo do WhatsApp ainda responde"
[ "$(sql -c "select count(*) from cron.job where jobname like 'whatsapp%'")" = 0 ] || erro "o agendador do WhatsApp continua ligado"; passo "API do WhatsApp desligada"
docker exec supabase-db pg_dump -U supabase_admin -Fc postgres | wc -c | awk '$1<10000{exit 1}' || erro "a cópia de segurança falhou"; passo "cópia de segurança"
docker stats --no-stream --format '{{.Name}}: {{.MemUsage}}'; echo "TUDO CERTO"
