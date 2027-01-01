-- Indicacao: vale tambem para quem compra sem conta, so para quem nunca comprou, e so o servidor registra.

-- Quem acabou de criar a conta pelo link de um amigo. Devolve true quando a indicacao foi registrada.
CREATE OR REPLACE FUNCTION public.register_referral(_code text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_me uuid := auth.uid(); v_referrer uuid;
BEGIN
  IF v_me IS NULL THEN RETURN false; END IF;
  SELECT user_id INTO v_referrer FROM public.profiles WHERE referral_code = upper(trim(_code)) LIMIT 1;
  IF v_referrer IS NULL OR v_referrer = v_me THEN RETURN false; END IF;
  -- so cliente novo: conta recente e nenhuma compra
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE user_id = v_me AND created_at > now() - interval '1 day')
    OR EXISTS (SELECT 1 FROM public.pool_purchases WHERE user_id = v_me)
    OR EXISTS (SELECT 1 FROM public.referrals WHERE referrer_id = v_me AND referred_id = v_referrer) THEN RETURN false; END IF;
  INSERT INTO public.referrals(referrer_id, referred_id) VALUES (v_referrer, v_me) ON CONFLICT (referred_id) DO NOTHING;
  RETURN FOUND;
END $$;

-- Compra sem conta: o indicado e o comprador (guest_buyers.id) ate ele criar a senha.
CREATE OR REPLACE FUNCTION public.register_guest_referral(p_guest uuid, p_code text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v public.guest_buyers%ROWTYPE; v_referrer uuid;
BEGIN
  SELECT * INTO v FROM public.guest_buyers WHERE id = p_guest AND claimed_by IS NULL;
  SELECT user_id INTO v_referrer FROM public.profiles WHERE referral_code = upper(trim(p_code)) LIMIT 1;
  IF v.id IS NULL OR v_referrer IS NULL THEN RETURN false; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('indicacao:' || v.cpf));
  -- so cliente novo: CPF sem conta e sem compra paga (isso tambem impede indicar a si mesmo)
  IF EXISTS (SELECT 1 FROM public.profiles WHERE regexp_replace(COALESCE(cpf,''),'\D','','g') = v.cpf)
    OR EXISTS (SELECT 1 FROM public.pool_purchases b JOIN public.guest_buyers g ON g.id = b.user_id WHERE g.cpf = v.cpf) THEN RETURN false; END IF;
  -- uma indicacao por CPF: vale a da tentativa mais recente
  DELETE FROM public.referrals r USING public.guest_buyers g WHERE r.referred_id = g.id AND g.cpf = v.cpf
    AND NOT EXISTS (SELECT 1 FROM public.referral_rewards w WHERE w.referral_id = r.id);
  INSERT INTO public.referrals(referrer_id, referred_id) VALUES (v_referrer, p_guest) ON CONFLICT (referred_id) DO NOTHING;
  RETURN FOUND;
END $$;

-- Ao criar a conta, a indicacao acompanha o comprador (as proximas compras tambem contam).
CREATE OR REPLACE FUNCTION public.move_guest_referral() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NEW.claimed_by IS NOT NULL AND OLD.claimed_by IS NULL THEN
    UPDATE public.referrals SET referred_id = NEW.claimed_by WHERE referred_id = NEW.id AND referrer_id <> NEW.claimed_by
      AND NOT EXISTS (SELECT 1 FROM public.referrals x WHERE x.referred_id = NEW.claimed_by);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS move_guest_referral ON public.guest_buyers;
CREATE TRIGGER move_guest_referral AFTER UPDATE OF claimed_by ON public.guest_buyers FOR EACH ROW EXECUTE FUNCTION public.move_guest_referral();

-- Desistiu da compra: apaga tambem a indicacao que nao valeu.
CREATE OR REPLACE FUNCTION public.drop_guest_referral() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  DELETE FROM public.referrals r WHERE r.referred_id = OLD.id AND NOT EXISTS (SELECT 1 FROM public.referral_rewards w WHERE w.referral_id = r.id);
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS drop_guest_referral ON public.guest_buyers;
CREATE TRIGGER drop_guest_referral AFTER DELETE ON public.guest_buyers FOR EACH ROW EXECUTE FUNCTION public.drop_guest_referral();

-- O navegador nao grava mais indicacoes direto na tabela.
DROP POLICY IF EXISTS "Referred user can insert own referral" ON public.referrals;
REVOKE INSERT, UPDATE, DELETE ON public.referrals FROM anon, authenticated;
REVOKE ALL ON FUNCTION public.register_referral(text), public.register_guest_referral(uuid,text), public.move_guest_referral(), public.drop_guest_referral() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.register_referral(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.register_guest_referral(uuid,text) TO service_role;
GRANT ALL ON public.referrals, public.referral_rewards TO service_role;

-- A indicacao rende 1 cota por amigo, na primeira compra (se o bolao estiver cheio, na seguinte).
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
  -- Uma unica cota por amigo indicado, na mesma transacao do pagamento.
  SELECT * INTO v_referral FROM public.referrals
    WHERE referred_id = v_payment.user_id FOR UPDATE;
  IF FOUND AND v_referral.referrer_id <> v_payment.user_id AND v_pool.status = 'open'
    AND NOT EXISTS (SELECT 1 FROM public.referral_rewards
                    WHERE referral_id = v_referral.id)
    AND (COALESCE(v_pool.unlimited_quotas,false)
      OR (SELECT COALESCE(p.sold_quotas,0) + COALESCE((SELECT sum(r.quantity) FROM public.pix_payments r
            WHERE r.pool_id = p.id AND r.status = 'pending' AND r.reserved_until > now()),0) < p.total_quotas
          FROM public.pools p WHERE p.id = v_payment.pool_id)) THEN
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
