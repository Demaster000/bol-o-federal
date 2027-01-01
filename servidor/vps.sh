#!/bin/bash
# Instala ou atualiza o bolão com um comando só, direto no servidor (serve pelo celular):
#   curl -fsSL https://raw.githubusercontent.com/Demaster000/bol-o-federal/main/servidor/vps.sh | bash
# A instalação roda por conta própria: se a conexão cair, rode o mesmo comando para ver como está.
principal() {
  set -uo pipefail
  local DE=https://github.com/Demaster000/bol-o-federal/releases/latest/download SOMA
  local U=sorte-instalacao L=/var/log/sorte-instalacao.log F=/var/log/sorte-instalacao.fim D
  [ "$(id -u)" = 0 ] || { echo "Entre no servidor como root."; return 1; }
  if systemctl is-active --quiet "$U"; then echo "A instalação já está em andamento. Acompanhando:"; else
    # fica em /var/tmp, que o próprio sistema limpa depois de alguns dias
    D="$(mktemp -d /var/tmp/bolao.XXXXXX)"; : > "$F"
    SOMA="$(curl -fsSL --retry 3 "$DE/versao.txt" | awk '{print $3}')"
    curl -fsSL --retry 3 "$DE/bolao.tar.gz" -o "$D/p.tar.gz" && echo "$SOMA  $D/p.tar.gz" | sha256sum -c --quiet - && tar -xzf "$D/p.tar.gz" -C "$D" || { echo "O pacote não baixou direito. Espere 2 minutos e rode de novo. Nada foi mudado."; return 1; }
    : > "$L"; chmod 600 "$L"
    systemd-run --quiet --collect --unit="$U" --setenv=HOME=/root /bin/bash -c "bash $D/servidor/instalar.sh >$L 2>&1 </dev/null; echo \$? >$F" || { echo "Não consegui começar. Nada foi mudado."; return 1; }
    echo "Começou. Demora de 5 a 15 minutos. Se a tela apagar, não tem problema: rode o mesmo comando para voltar a acompanhar."
  fi
  tail -n +1 -f "$L" & local T=$!
  while [ ! -s "$F" ]; do sleep 2; systemctl is-active --quiet "$U" || { sleep 2; break; }; done; sleep 1; kill $T 2>/dev/null; wait $T 2>/dev/null
  if [ "$(cat "$F" 2>/dev/null)" = 0 ]; then printf '\nTERMINOU BEM.\n'; else printf '\nNÃO TERMINOU. Copie o texto acima e mande para o Claude.\n'; return 1; fi
}
principal </dev/null
