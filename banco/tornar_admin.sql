-- Rode DEPOIS de criar sua conta pelo site. Troque o e-mail abaixo pelo seu.
DO $$
DECLARE v_id uuid;
BEGIN
  SELECT id INTO v_id FROM auth.users WHERE lower(email) = lower('SEU_EMAIL@AQUI.COM');
  IF v_id IS NULL THEN RAISE EXCEPTION 'E-mail nao encontrado: crie a conta no site primeiro'; END IF;
  INSERT INTO public.user_roles (user_id, role) VALUES (v_id, 'admin') ON CONFLICT DO NOTHING;
END $$;
