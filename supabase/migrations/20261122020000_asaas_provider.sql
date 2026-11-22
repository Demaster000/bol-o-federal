-- Apply ONLY after backup, staging review and existing migrations.
ALTER TABLE public.pix_payments ADD COLUMN IF NOT EXISTS payment_provider text NOT NULL DEFAULT 'mercadopago';
ALTER TABLE public.pix_payments ADD COLUMN IF NOT EXISTS payment_method text NOT NULL DEFAULT 'PIX';
CREATE INDEX IF NOT EXISTS pix_payments_provider_reference_idx ON public.pix_payments(payment_provider, txid);
-- Never expose card data in this table. Provider status is authoritative.
