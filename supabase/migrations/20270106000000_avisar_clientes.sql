-- Avisar clientes: lista de contatos que aceitaram receber avisos e a fila de envio manual do administrador.
CREATE TABLE IF NOT EXISTS public.contacts (
  phone text PRIMARY KEY CHECK (phone ~ '^55[0-9]{10,11}$'),
  consented_at timestamptz NOT NULL DEFAULT now(),   -- quando o administrador declarou o aceite
  added_by uuid DEFAULT auth.uid(),
  opted_out_at timestamptz
);
CREATE TABLE IF NOT EXISTS public.notices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message text NOT NULL CHECK (length(message) BETWEEN 1 AND 4000),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE TABLE IF NOT EXISTS public.notice_sends (
  notice_id uuid NOT NULL REFERENCES public.notices(id) ON DELETE CASCADE,
  phone text NOT NULL REFERENCES public.contacts(phone) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('sent','skipped')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (notice_id, phone)
);
ALTER TABLE public.contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notice_sends ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins manage contacts" ON public.contacts;
CREATE POLICY "Admins manage contacts" ON public.contacts FOR ALL TO authenticated USING (public.has_role(auth.uid(),'admin')) WITH CHECK (public.has_role(auth.uid(),'admin'));
DROP POLICY IF EXISTS "Admins manage notices" ON public.notices;
CREATE POLICY "Admins manage notices" ON public.notices FOR ALL TO authenticated USING (public.has_role(auth.uid(),'admin')) WITH CHECK (public.has_role(auth.uid(),'admin'));
DROP POLICY IF EXISTS "Admins manage notice sends" ON public.notice_sends;
CREATE POLICY "Admins manage notice sends" ON public.notice_sends FOR ALL TO authenticated USING (public.has_role(auth.uid(),'admin')) WITH CHECK (public.has_role(auth.uid(),'admin'));
REVOKE ALL ON public.contacts, public.notices, public.notice_sends FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.contacts, public.notices, public.notice_sends TO authenticated;
GRANT ALL ON public.contacts, public.notices, public.notice_sends TO service_role;

-- As funcoes abaixo rodam com as permissoes de quem chama: sem ser administrador, as regras acima nao deixam ver nem gravar nada.
-- Junta numeros a lista. Quem ja pediu para sair continua fora.
CREATE OR REPLACE FUNCTION public.import_contacts(p_phones text[])
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE n integer;
BEGIN
  INSERT INTO public.contacts(phone) SELECT DISTINCT p FROM unnest(p_phones) p WHERE p ~ '^55[0-9]{10,11}$' ON CONFLICT (phone) DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

-- Proximos da fila de um aviso e os totais.
CREATE OR REPLACE FUNCTION public.notice_queue(p_notice uuid, p_limit integer DEFAULT 50)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
  WITH fila AS (
    SELECT c.phone, c.consented_at FROM public.contacts c
    WHERE c.opted_out_at IS NULL AND NOT EXISTS (SELECT 1 FROM public.notice_sends s WHERE s.notice_id = p_notice AND s.phone = c.phone)
  )
  SELECT jsonb_build_object(
    'phones', COALESCE((SELECT jsonb_agg(x.phone ORDER BY x.consented_at, x.phone) FROM (SELECT * FROM fila ORDER BY consented_at, phone LIMIT LEAST(GREATEST(p_limit,1),200)) x), '[]'::jsonb),
    'remaining', (SELECT count(*) FROM fila),
    'sent', (SELECT count(*) FROM public.notice_sends WHERE notice_id = p_notice AND status = 'sent'),
    'today', (SELECT count(*) FROM public.notice_sends WHERE status = 'sent' AND created_at >= (date_trunc('day', now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo')))
$$;

-- Tira da lista para sempre, mesmo que o numero venha em outro arquivo.
CREATE OR REPLACE FUNCTION public.opt_out_contact(p_phone text)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path=public AS $$
  INSERT INTO public.contacts(phone, opted_out_at) VALUES (p_phone, now())
  ON CONFLICT (phone) DO UPDATE SET opted_out_at = COALESCE(public.contacts.opted_out_at, now())
$$;
REVOKE ALL ON FUNCTION public.import_contacts(text[]), public.notice_queue(uuid,integer), public.opt_out_contact(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.import_contacts(text[]), public.notice_queue(uuid,integer), public.opt_out_contact(text) TO authenticated, service_role;
