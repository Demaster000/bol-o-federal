# Segurança e homologação Asaas

## Implementado neste pacote
- Reserva atômica de cotas por 30 minutos antes de criar cobrança, com bloqueio de concorrência no banco.
- Confirmação de pagamento vinculada a uma reserva ainda válida; pagamento tardio vai para reconciliação manual.
- Webhook de estorno/chargeback autenticado por token, conferido na API Asaas, com registro de evento e sinalização de revisão financeira.
- Cartão bloqueado no frontend **e backend** até captura de cartão homologada e antifraude validada.

## Ainda exige trabalho operacional
- **Não existe conformidade PCI DSS automática**: usar um provedor de campos hospedados/tokenização elegível, avaliar escopo PCI com adquirente/QSA e realizar homologação.
- Estorno/chargeback NÃO revoga automaticamente cotas já sorteadas: exige política financeira, auditoria e conciliação, antes de automatizar a revogação.
- Implementar job periódico para identificar cobranças Asaas expiradas e cancelá-las no provedor, sem cancelar pagamentos já recebidos.
- Aplicar SQL em staging; publicar Edge Functions; testar callbacks reais Sandbox, falhas de rede, replays, estornos e concorrência.
- Verificar aceite contratual do Asaas para operação de bolões/loterias.

## Ordem
1. Backup do banco e aplicação das migrações anteriores.
2. Aplicar `20261122030000_asaas_reservations_and_review.sql` em staging.
3. Publicar `asaas-create-charge`, `asaas-webhook`, `asaas-check-status`.
4. Validar fluxo PIX com dois compradores concorrentes e webhook duplicado.
5. Não habilitar cartão ou produção sem homologação e auditoria.
