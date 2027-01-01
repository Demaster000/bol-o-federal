-- Rascunho de bolao, comprovante das apostas e pedido de premio com valor calculado pelo banco.
ALTER TABLE public.pools ADD COLUMN IF NOT EXISTS receipt_url text;

-- 1) Rascunho so aparece para administradores.
DROP POLICY IF EXISTS "Anyone can view pools" ON public.pools;
CREATE POLICY "Anyone can view pools" ON public.pools FOR SELECT
  USING (status IS DISTINCT FROM 'draft' OR public.has_role(auth.uid(), 'admin'));

-- 2) O valor do premio nunca vem do celular do cliente: o banco calcula e so aceita bolao ja sorteado e com premio.
CREATE OR REPLACE FUNCTION public.check_prize_claim()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_pool public.pools%ROWTYPE; v_purchase public.pool_purchases%ROWTYPE;
BEGIN
  SELECT * INTO v_purchase FROM public.pool_purchases WHERE id = NEW.purchase_id;
  IF NOT FOUND OR v_purchase.user_id <> NEW.user_id OR v_purchase.pool_id <> NEW.pool_id THEN
    RAISE EXCEPTION 'Compra invalida para este premio';
  END IF;
  SELECT * INTO v_pool FROM public.pools WHERE id = NEW.pool_id;
  IF v_pool.status NOT IN ('drawn', 'paid') OR COALESCE(v_pool.prize_amount, 0) <= 0 OR COALESCE(v_pool.sold_quotas, 0) <= 0 THEN
    RAISE EXCEPTION 'Este bolao nao tem premio a receber';
  END IF;
  NEW.amount := trunc(v_pool.prize_amount * 0.9 / v_pool.sold_quotas * v_purchase.quantity, 2);
  IF NEW.amount <= 0 THEN RAISE EXCEPTION 'Este bolao nao tem premio a receber'; END IF;
  NEW.status := 'pending';
  IF NEW.signed_contract IS NOT NULL THEN
    NEW.signed_contract := jsonb_set(NEW.signed_contract, '{amount}', to_jsonb(NEW.amount));
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS check_prize_claim ON public.prize_claims;
CREATE TRIGGER check_prize_claim BEFORE INSERT ON public.prize_claims
  FOR EACH ROW EXECUTE FUNCTION public.check_prize_claim();
REVOKE ALL ON FUNCTION public.check_prize_claim() FROM PUBLIC, anon, authenticated;
