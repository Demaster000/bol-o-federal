# Asaas — migração em homologação (PIX + cartão)

Este pacote contém integração inicial real, mas **não está homologado para produção**.

1. Confirme com o Asaas a aceitação da atividade de bolões e habilitação da conta.
2. Faça backup do Supabase. Aplique as migrações anteriores e `20261122020000_asaas_provider.sql` em homologação.
3. Configure segredos: `ASAAS_API_KEY`, `ASAAS_ENV=sandbox`, `ASAAS_WEBHOOK_TOKEN`, além dos segredos padrão do Supabase.
4. Publique `asaas-create-charge`, `asaas-check-status`, `asaas-webhook` via Supabase CLI. O webhook deve aceitar chamadas sem JWT e validar `asaas-access-token`.
5. Configure o webhook no Asaas para `https://<project-ref>.supabase.co/functions/v1/asaas-webhook`.
6. Teste PIX, cartão aprovado/recusado, duplicação de webhook, timeout, reembolso, chargeback, expiração e concorrência de cotas.
7. **Bloqueadores conhecidos:** falta reserva atômica de cotas antes de cobrar; confirmação de pagamento pode falhar sem cotas; reembolso/chargeback ainda exige conciliação manual; o formulário de cartão próprio requer avaliação PCI DSS, antifraude e 3DS. Não ativar produção até solucionar.
8. Preserve funções e cobranças antigas do Mercado Pago até conciliação integral; não exclua registros históricos.
9. A interface administrativa antiga ainda contém instruções do Mercado Pago e deve ser atualizada antes de produção.
10. A consulta de status verifica o Asaas e tenta conciliar por `settle_pix_payment`; se a migração SQL anterior falhou, corrigir primeiro a função.

Os dados sensíveis de cartão não devem aparecer em logs, analytics, monitoramento nem ser armazenados. Use HTTPS e revise PCI DSS antes de usar captura direta.
