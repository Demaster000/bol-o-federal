# Revisão técnica — Bolão Federal

## Objetivo identificado
Plataforma de bolões de loteria com cotas, pagamento PIX via Mercado Pago, resultados, indicações, WhatsApp e administração.

## Ajustes aplicados nesta cópia
- Validação de quantidade inteira, limites e preço no endpoint de criação de cobrança PIX.
- Verificação preliminar da disponibilidade de cotas antes de gerar cobrança.
- Correção defensiva da paginação do carrossel e rótulos de acessibilidade.
- Migração SQL para impedir inserção direta de participações sem pagamento pelo cliente.

## Riscos ainda pendentes — NÃO considerar pronta para produção
1. Confirmação de PIX e criação de participação ocorrem em operações separadas. Uma falha intermediária pode deixar pagamento confirmado sem participação. Requer função transacional/idempotente no PostgreSQL e reconciliação.
2. A disponibilidade é verificada antes do PIX, mas não existe reserva atômica de cotas. Compras simultâneas podem exceder o limite. Implementar reserva com expiração e bloqueio transacional.
3. Validar o valor, moeda e vínculo do pagamento retornado pelo provedor antes de liberar cotas.
4. Auditar todas as políticas RLS e os caminhos de resgate de prêmio; executar testes de autorização com usuários reais de homologação.
5. Conferir regras jurídicas, operacionais e divulgação de probabilidades/participação em loterias antes da publicação.

## Validação obrigatória antes de implantar
- Aplicar a nova migração em ambiente de homologação; verificar se usuários comuns não conseguem inserir em pool_purchases.
- Testar login, cadastro, perfil, painel, admin, compras, PIX pendente/aprovado/expirado, webhook repetido, bônus de indicação e resgates.
- Testar concorrência de compras para última cota e falhas simuladas entre atualização do pagamento e gravação da compra.
- Executar `npm ci`, `npm run build`, `npm run lint`, `npm test` e testes de integração com Supabase/Mercado Pago de homologação.
- Não aplicar migração diretamente na produção sem backup e plano de reversão.
