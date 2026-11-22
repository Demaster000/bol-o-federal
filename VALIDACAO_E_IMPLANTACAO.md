# Bolão Federal — revisão integrada

## Entregas realizadas
- Identidade visual ajustada: contraste, hierarquia, foco visível, animação reduzida e navegação.
- Mensagens comerciais revisadas para evitar promessas não verificadas.
- Catálogo com contador de resultados filtrados.
- Fluxo PIX: confirmação e registro de participação em uma transação SQL atômica, com idempotência por pagamento.
- Recompensa por indicação integrada à mesma transação, limitada a uma por indicado/bolão e respeitando capacidade.
- RLS: impedida inserção de compras e cobranças PIX diretamente pelo usuário.
- Proteção contra venda acima da capacidade no gatilho do banco.
- Funções espelhadas nos diretórios de deploy Supabase.

## Implantação obrigatória (não realizada)
1. Backup do banco de produção e teste em ambiente de homologação com dados anonimizados.
2. Revisar migrações anteriores, executar 20261122000000 e 20261122010000 em ordem, no projeto Supabase correto.
3. Publicar pix-create-charge, pix-webhook e pix-check-status, com variáveis de ambiente válidas.
4. Validar que a função SQL está acessível apenas ao service_role.
5. Testar compra PIX real em sandbox do Mercado Pago, callback duplicado, polling simultâneo, falha de rede, valor divergente, última cota e prêmio por indicação.
6. Conciliar manualmente cobranças pagas sem compra de versões anteriores; não executar scripts de correção cegamente.
7. Configurar alertas para falha na liquidação; pagamentos aprovados sem cota devem ser tratados por atendimento e eventual reembolso.
8. Verificar termos, autorizações, proteção de dados, regras de premiação e exigências legais antes de publicar.

## Limitações relevantes
- Não foi possível instalar dependências nem executar a aplicação completa neste ambiente; não há acesso ao banco, chaves ou Mercado Pago do proprietário.
- O estoque é validado no momento da liquidação, mas **não é reservado durante os 30 minutos do PIX**. Uma compra paga pode ficar sem cota se esgotar o estoque; exige reserva transacional de cotas ou reembolso operacional antes de produção.
- O webhook consulta a API oficial do provedor para validar status e valor, mas assinatura de origem e monitoramento de entrega devem ser configurados e testados.
- Recompensas e vendas dependem das migrações e triggers já existentes no banco de destino.
- Nenhuma garantia de 100% funcional sem testes de ponta a ponta e implantação em homologação.
