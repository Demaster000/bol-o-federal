# Sorte Compartilhada: regras para o Claude

Responda em português simples e curto.

1. Trabalhe em um ramo novo a partir de `origin/main` e abra um pull request. O GitHub roda os testes nele, sem mexer no site.
2. **Só junte na `main` quando a pessoa autorizar.** Juntar na `main` cria uma versão, e o servidor a publica sozinho em até 2 minutos.
3. Junte com "squash" e título em português simples. Acompanhe até o fim e diga o número da versão.
4. Mudança no banco: sempre uma migração nova em `supabase/migrations/AAAAMMDDHHMMSS_nome.sql`, que só acrescenta e pode rodar mais de uma vez. Não altere as já publicadas. Depois rode `python3 banco/gerar.py`.
5. Mudança em `servidor/` não entra sozinha: é preciso rodar no servidor o comando do `servidor/vps.sh`.
6. Para voltar: workflow "Voltar versão", só a pedido. Ele não desfaz mudanças no banco.

Nunca envie chaves, senhas, `.env` do servidor, cópias do banco ou dados de clientes ao GitHub: o repositório é público. Nunca force envio na `main` nem afrouxe um teste para publicar.
O código do site é o da raiz (`src`) e o do servidor fica em `supabase/functions` e `supabase/migrations`. As pastas `supabase/src`, `supabase/supabase`, `functions` e `migrations` são cópias antigas.
