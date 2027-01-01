# Hospedagem do Sorte Compartilhada

O bolão roda na mesma VPS da Bonecada, separado dela:

- arquivos em `/opt/sorte` e `/var/www/sorte`; cópias diárias em `/var/backups/sorte` (14 dias);
- banco Supabase próprio, em Docker, acessível só dentro do servidor (porta 8100 em 127.0.0.1);
- teto de 3 GB de memória e 2 núcleos para o bolão inteiro (`sorte.slice`);
- endereço em `/etc/caddy/outros/sorte.caddy`, lido pelo Caddyfile com uma linha `import`.

`instalar.sh` instala e atualiza. Antes de montar o pacote, gere o site com `VITE_SUPABASE_URL=https://sortecompartilhada.com.br`
e `VITE_SUPABASE_PUBLISHABLE_KEY=__CHAVE_PUBLICA__`: o instalador troca o marcador pela chave do servidor.

Migrações novas devem se chamar `supabase/migrations/2027*.sql` e poder rodar mais de uma vez: todas são executadas a cada atualização.

No servidor: `sorte-admin` torna uma conta administradora e `sorte-asaas` guarda a chave do Asaas.
Nenhum segredo fica neste repositório: todos são criados no servidor, em `/opt/sorte/supabase/.env`.

A pasta `supabase/` vem do projeto oficial https://github.com/supabase/supabase (licença Apache 2.0, em `LICENSE`).
