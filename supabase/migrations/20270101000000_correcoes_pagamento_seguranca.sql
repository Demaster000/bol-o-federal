-- Correcoes de pagamento e seguranca. Pode ser executada mais de uma vez.

-- 1) Cota de indicacao nao pode consumir cota reservada por outro comprador.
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

-- 2) PIX pago: registra as cotas; com atraso, so se ainda houver cota livre e venda aberta.
--    Quando nao da para registrar, marca para revisao em vez de falhar (o webhook responde 200).
CREATE OR REPLACE FUNCTION public.settle_asaas_reserved_payment(p_payment_id uuid,p_provider_payment_id text,p_provider_amount numeric)
RETURNS TABLE(settlement_status text,settled_purchase_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_payment public.pix_payments%ROWTYPE; v_pool public.pools%ROWTYPE; v_others bigint; v_purchase uuid; v_reason text; v_pool_id uuid;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
 -- Bloqueia o bolao antes do pagamento, na mesma ordem para todos.
 SELECT pool_id INTO v_pool_id FROM public.pix_payments WHERE id=p_payment_id AND payment_provider='asaas';
 IF NOT FOUND THEN RAISE EXCEPTION 'Asaas payment not found'; END IF;
 SELECT * INTO v_pool FROM public.pools WHERE id=v_pool_id FOR UPDATE;
 SELECT * INTO v_payment FROM public.pix_payments WHERE id=p_payment_id FOR UPDATE;
 IF v_payment.status='paid' THEN RETURN QUERY SELECT 'paid'::text,v_payment.purchase_id; RETURN; END IF;
 IF v_payment.status='review' THEN RETURN QUERY SELECT 'review'::text,NULL::uuid; RETURN; END IF;
 IF v_payment.reserved_until IS NULL OR v_payment.reserved_until<now() THEN
   SELECT COALESCE(sum(quantity),0) INTO v_others FROM public.pix_payments
   WHERE pool_id=v_payment.pool_id AND id<>v_payment.id AND status='pending' AND reserved_until>now();
   IF v_pool.status<>'open' OR (v_pool.draw_date IS NOT NULL AND now()>=v_pool.draw_date-interval '5 hours') THEN
     v_reason:='PIX pago com atraso, com as vendas encerradas';
   ELSIF NOT COALESCE(v_pool.unlimited_quotas,false)
     AND COALESCE(v_pool.sold_quotas,0)+v_others+v_payment.quantity>v_pool.total_quotas THEN
     v_reason:='PIX pago com atraso, sem cotas disponiveis';
   END IF;
 END IF;
 IF v_reason IS NULL THEN
   BEGIN
     UPDATE public.pix_payments SET status='pending' WHERE id=p_payment_id AND status='expired';
     SELECT s.settled_purchase_id INTO v_purchase
     FROM public.settle_pix_payment(p_payment_id,p_provider_payment_id,p_provider_amount) s;
     UPDATE public.pix_payments SET reserved_until=NULL WHERE id=p_payment_id;
     RETURN QUERY SELECT 'paid'::text,v_purchase; RETURN;
   EXCEPTION WHEN raise_exception THEN v_reason:='PIX pago, mas nao registrado: '||SQLERRM;
   END;
 END IF;
 UPDATE public.pix_payments SET status='review',reserved_until=NULL,
   financial_review_reason=left(v_reason,200),financial_review_at=now() WHERE id=p_payment_id;
 RETURN QUERY SELECT 'review'::text,NULL::uuid;
END $$;

-- 3) Codigo de troca de senha: no maximo 5 tentativas e uso unico.
ALTER TABLE public.password_reset_codes ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 0;
CREATE OR REPLACE FUNCTION public.verify_reset_code(p_phone text,p_code text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v public.password_reset_codes%ROWTYPE;
BEGIN
 SELECT * INTO v FROM public.password_reset_codes
 WHERE phone=p_phone AND used=false AND expires_at>now() ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
 IF NOT FOUND OR v.attempts>=5 THEN RETURN NULL; END IF;
 IF v.code=p_code THEN
   UPDATE public.password_reset_codes SET used=true WHERE id=v.id; RETURN v.user_id;
 END IF;
 UPDATE public.password_reset_codes SET attempts=attempts+1 WHERE id=v.id;
 RETURN NULL;
END $$;

-- 4) Agendador do WhatsApp: le o endereco e o segredo do Vault.
--    Cadastre no Vault: project_url (https://SEU-PROJETO.supabase.co) e cron_secret
--    (o mesmo valor do segredo CRON_SECRET das funcoes).
CREATE OR REPLACE FUNCTION public.trigger_whatsapp_broadcast()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_url text; v_secret text;
BEGIN
 SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name='project_url';
 SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name='cron_secret';
 IF v_url IS NULL OR v_secret IS NULL THEN RETURN; END IF;
 PERFORM net.http_post(url:=rtrim(v_url,'/')||'/functions/v1/whatsapp-send',
   headers:=jsonb_build_object('Content-Type','application/json','x-cron-secret',v_secret),
   body:=jsonb_build_object('type','scheduled_broadcast'),timeout_milliseconds:=30000);
END $$;

-- ===== Permissoes explicitas (projetos novos nao liberam as tabelas sozinhos)
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT SELECT ON public.lottery_types, public.pools TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.lottery_types, public.pools, public.pool_purchases,
  public.profiles, public.user_roles, public.notifications, public.prize_claims,
  public.whatsapp_settings, public.facebook_post_settings, public.facebook_post_jobs TO authenticated;
GRANT SELECT, INSERT ON public.referrals TO authenticated;
GRANT SELECT ON public.pix_payments, public.referral_rewards, public.whatsapp_broadcast_log TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.lookup_referral_code(text) TO authenticated, service_role;
-- Funcoes internas: ninguem de fora pode chamar
REVOKE ALL ON FUNCTION public.trigger_whatsapp_broadcast(), public.trigger_whatsapp_broadcast_v2(),
  public.cleanup_expired_reset_codes(), public.verify_reset_code(text, text),
  public.settle_pix_payment(uuid, text, numeric), public.settle_asaas_reserved_payment(uuid, text, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_expired_reset_codes() TO service_role;
GRANT EXECUTE ON FUNCTION public.verify_reset_code(text, text), public.settle_pix_payment(uuid, text, numeric),
  public.settle_asaas_reserved_payment(uuid, text, numeric) TO service_role;
