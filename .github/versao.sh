#!/bin/bash
# Cria a próxima versão com um pacote pronto e espera o servidor dizer se entrou. Uso: versao.sh PACOTE COMMIT TITULO
set -euo pipefail; N="$(gh release list --limit 200 --json tagName --jq '[.[].tagName|select(test("^v[0-9]+$"))|ltrimstr("v")|tonumber]|max // 0')"; V="v$((N+1))"
[ "$(basename "$1")" = bolao.tar.gz ]; echo "$V $2 $(sha256sum "$1" | cut -d' ' -f1)" > versao.txt
gh release create "$V" "$1" versao.txt --target "$2" --title "$V: $3" --notes "" --latest
echo "Versão $V criada. Esperando o servidor..."; echo "### Versão $V" >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
# vai direto ao servidor: o domínio pode estar em mudança
for _ in $(seq 1 60); do sleep 15; R="$(curl -fsSk -m 15 --resolve sortecompartilhada.com.br:443:89.116.27.233 "https://sortecompartilhada.com.br/publicacao.txt?$RANDOM" 2>/dev/null | head -1 | cut -c1-200 || true)"
  case "$R" in "ok $V") echo "No ar: $V"; exit 0;; "falhou $V:"*) echo "::error::$R. A versão anterior continua no ar."; exit 1;; esac; done
echo "::warning::A versão $V está pronta, mas o servidor ainda não a buscou. Se a publicação automática ainda não foi ligada no servidor, rode nele o comando do servidor/vps.sh."
