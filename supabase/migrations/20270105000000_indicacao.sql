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
