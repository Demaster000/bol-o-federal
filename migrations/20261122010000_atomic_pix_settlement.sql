-- Apply after previous migrations. Run on staging first and audit existing purchases.
-- Only the backend service role may call this function.
DROP POLICY IF EXISTS "Users can insert own pix payments" ON public.pix_payments;
DROP POLICY IF EXISTS "Service role can update pix payments" ON public.pix_payments;
DROP POLICY IF EXISTS "Users can create purchases" ON public.pool_purchases;

CREATE UNIQUE INDEX IF NOT EXISTS pix_payments_txid_unique ON public.pix_payments(txid) WHERE txid IS NOT NULL;
ALTER TABLE public.pix_payments ADD COLUMN IF NOT EXISTS purchase_id uuid REFERENCES public.pool_purchases(id);
CREATE UNIQUE INDEX IF NOT EXISTS pix_payments_purchase_unique ON public.pix_payments(purchase_id) WHERE purchase_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.settle_pix_payment(p_payment_id uuid, p_provider_payment_id text, p_provider_amount numeric)
RETURNS TABLE(settlement_status text, settled_purchase_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_payment public.pix_payments%ROWTYPE;
  v_pool public.pools%ROWTYPE;
  v_purchase_id uuid;
  v_referral public.referrals%ROWTYPE;
  v_reward_purchase_id uuid;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_payment FROM public.pix_payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND OR v_payment.txid IS DISTINCT FROM p_provider_payment_id THEN
    RAISE EXCEPTION 'Payment not found or provider reference mismatch';
  END IF;
  IF p_provider_amount IS NULL OR p_provider_amount <> v_payment.total_amount THEN
    RAISE EXCEPTION 'Provider amount mismatch';
  END IF;
  IF v_payment.status = 'paid' AND v_payment.purchase_id IS NOT NULL THEN
    RETURN QUERY SELECT 'paid'::text, v_payment.purchase_id;
    RETURN;
  END IF;
  IF v_payment.status NOT IN ('pending', 'error') THEN
    RAISE EXCEPTION 'Payment cannot be settled from status %', v_payment.status;
  END IF;
  SELECT * INTO v_pool FROM public.pools WHERE id = v_payment.pool_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pool not found'; END IF;
  IF v_payment.quantity < 1 OR v_payment.total_amount <= 0 THEN
    RAISE EXCEPTION 'Invalid payment';
  END IF;
  -- Paid orders must be fulfilled even if the draw has since closed; capacity
  -- cannot be guaranteed without reserving quotas at charge creation.
  IF NOT COALESCE(v_pool.unlimited_quotas, false)
     AND COALESCE(v_pool.sold_quotas, 0) + v_payment.quantity > v_pool.total_quotas THEN
    RAISE EXCEPTION 'Paid order requires manual fulfillment/refund: no quotas available';
  END IF;
  INSERT INTO public.pool_purchases(pool_id, user_id, quantity, total_paid)
  VALUES(v_payment.pool_id, v_payment.user_id, v_payment.quantity, v_payment.total_amount)
  RETURNING id INTO v_purchase_id;
  UPDATE public.pix_payments
  SET status = 'paid', paid_at = now(), purchase_id = v_purchase_id
  WHERE id = v_payment.id;
  -- Reward exactly once per referred user and pool, within the same transaction.
  SELECT * INTO v_referral FROM public.referrals
    WHERE referred_id = v_payment.user_id FOR UPDATE;
  IF FOUND AND v_referral.referrer_id <> v_payment.user_id AND v_pool.status = 'open'
    AND NOT EXISTS (SELECT 1 FROM public.referral_rewards
                    WHERE referral_id = v_referral.id AND pool_id = v_payment.pool_id)
    AND (COALESCE(v_pool.unlimited_quotas,false)
      OR (SELECT sold_quotas < total_quotas FROM public.pools WHERE id = v_payment.pool_id)) THEN
    INSERT INTO public.pool_purchases(pool_id, user_id, quantity, total_paid)
    VALUES(v_payment.pool_id, v_referral.referrer_id, 1, 0)
    RETURNING id INTO v_reward_purchase_id;
    INSERT INTO public.referral_rewards(referral_id, referrer_id, pool_id, purchase_id)
    VALUES(v_referral.id, v_referral.referrer_id, v_payment.pool_id, v_reward_purchase_id);
    UPDATE public.referrals SET status = 'rewarded', rewarded_at = COALESCE(rewarded_at,now())
    WHERE id = v_referral.id AND status = 'pending';
    INSERT INTO public.notifications(user_id, pool_id, message)
    VALUES(v_referral.referrer_id, v_payment.pool_id, 'Você ganhou 1 cota de indicação no bolão ' || v_pool.title);
  END IF;
  RETURN QUERY SELECT 'paid'::text, v_purchase_id;
END;
$$;
REVOKE ALL ON FUNCTION public.settle_pix_payment(uuid,text,numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.settle_pix_payment(uuid,text,numeric) TO service_role;

-- Prevent overselling from any purchase insertion (including admin and rewards).
CREATE OR REPLACE FUNCTION public.update_sold_quotas()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.quantity <= 0 THEN RAISE EXCEPTION 'Quantity must be positive'; END IF;
  UPDATE public.pools
  SET sold_quotas = COALESCE(sold_quotas,0) + NEW.quantity, updated_at = now()
  WHERE id = NEW.pool_id AND (
    COALESCE(unlimited_quotas,false)
    OR COALESCE(sold_quotas,0) + NEW.quantity <= total_quotas
  );
  IF NOT FOUND THEN RAISE EXCEPTION 'Insufficient quotas'; END IF;
  RETURN NEW;
END;
$$;
