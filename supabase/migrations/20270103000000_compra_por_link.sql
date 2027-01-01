-- Compra por link, sem conta: os dados de quem comprou ficam em guest_buyers ate a pessoa criar a senha.
CREATE TABLE IF NOT EXISTS public.guest_buyers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),   -- usado como user_id nas compras ate haver conta
  full_name text NOT NULL,
  cpf text NOT NULL,
  phone text NOT NULL,                              -- so digitos, com 55
  token_hash text NOT NULL UNIQUE,                  -- prova de que este aparelho fez a compra
  accepted_terms_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  claimed_by uuid,
  claimed_at timestamptz
);
CREATE INDEX IF NOT EXISTS guest_buyers_cpf_idx ON public.guest_buyers(cpf);
CREATE INDEX IF NOT EXISTS guest_buyers_phone_idx ON public.guest_buyers(phone);
ALTER TABLE public.guest_buyers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins can view guest buyers" ON public.guest_buyers;
CREATE POLICY "Admins can view guest buyers" ON public.guest_buyers FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));
REVOKE ALL ON public.guest_buyers FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, full_name, cpf, phone, accepted_terms_at, created_at, claimed_by, claimed_at) ON public.guest_buyers TO authenticated;
GRANT ALL ON public.guest_buyers TO service_role;

-- Um CPF, uma conta. Se ja houver repetidos, avisa e segue: a regra tambem e conferida no codigo.
DO $do$ BEGIN
  CREATE UNIQUE INDEX IF NOT EXISTS profiles_cpf_unique ON public.profiles(cpf) WHERE cpf IS NOT NULL AND cpf <> '';
EXCEPTION WHEN unique_violation THEN RAISE NOTICE 'Ha CPFs repetidos em profiles: indice unico nao criado';
END $do$;

-- Limite de tentativas (entrada por CPF, compras sem conta). Devolve false quando passou do limite.
CREATE TABLE IF NOT EXISTS public.rate_limits (key text NOT NULL, hit_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS rate_limits_key_idx ON public.rate_limits(key, hit_at);
ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rate_limits FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.rate_limits TO service_role;
CREATE OR REPLACE FUNCTION public.allow_hit(p_key text, p_max integer, p_minutes integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_key));
  DELETE FROM public.rate_limits WHERE hit_at < now() - interval '1 day';
  IF (SELECT count(*) FROM public.rate_limits WHERE key=p_key AND hit_at > now() - make_interval(mins => p_minutes)) >= p_max THEN RETURN false; END IF;
  INSERT INTO public.rate_limits(key) VALUES (p_key);
  RETURN true;
END $$;

-- Quantas reservas sem pagamento este CPF ou telefone tem agora.
CREATE OR REPLACE FUNCTION public.guest_open_reservations(p_cpf text, p_phone text)
RETURNS integer LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$
  SELECT count(*)::int FROM public.pix_payments p JOIN public.guest_buyers g ON g.id = p.user_id
  WHERE p.status='pending' AND p.reserved_until > now() AND (g.cpf = p_cpf OR g.phone = p_phone)
$$;

-- Passa as compras de quem comprou sem conta para a conta da pessoa. So aceita o mesmo CPF.
CREATE OR REPLACE FUNCTION public.attach_guest(p_guest uuid, p_user uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v public.guest_buyers%ROWTYPE; v_cpf text; n integer;
BEGIN
  SELECT * INTO v FROM public.guest_buyers WHERE id=p_guest FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Compra nao encontrada'; END IF;
  IF v.claimed_by IS NOT NULL THEN
    IF v.claimed_by = p_user THEN RETURN 0; END IF;
    RAISE EXCEPTION 'Compra ja ligada a outra conta';
  END IF;
  SELECT regexp_replace(COALESCE(cpf,''),'\D','','g') INTO v_cpf FROM public.profiles WHERE user_id=p_user;
  IF v_cpf IS DISTINCT FROM v.cpf THEN RAISE EXCEPTION 'CPF diferente'; END IF;
  -- pagamentos primeiro: espera uma confirmacao em andamento terminar antes de mover as compras
  UPDATE public.pix_payments SET user_id=p_user WHERE user_id=p_guest;
  UPDATE public.pool_purchases SET user_id=p_user WHERE user_id=p_guest;
  GET DIAGNOSTICS n = ROW_COUNT;
  UPDATE public.notifications SET user_id=p_user WHERE user_id=p_guest;
  UPDATE public.guest_buyers SET claimed_by=p_user, claimed_at=now() WHERE id=p_guest;
  RETURN n;
END $$;

-- Dados de quem desistiu de comprar nao ficam guardados.
CREATE OR REPLACE FUNCTION public.cleanup_guest_buyers()
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$
  DELETE FROM public.guest_buyers g WHERE g.created_at < now() - interval '7 days' AND g.claimed_by IS NULL
    AND NOT EXISTS (SELECT 1 FROM public.pool_purchases p WHERE p.user_id=g.id)
    AND NOT EXISTS (SELECT 1 FROM public.pix_payments x WHERE x.user_id=g.id AND x.status IN ('pending','review','paid'))
$$;

REVOKE ALL ON FUNCTION public.allow_hit(text,integer,integer), public.guest_open_reservations(text,text),
  public.attach_guest(uuid,uuid), public.cleanup_guest_buyers() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.allow_hit(text,integer,integer), public.guest_open_reservations(text,text),
  public.attach_guest(uuid,uuid), public.cleanup_guest_buyers() TO service_role;
