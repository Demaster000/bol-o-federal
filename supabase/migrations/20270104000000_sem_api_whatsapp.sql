-- O site nao usa mais a API do WhatsApp: desliga o agendador e cria o link de nova senha enviado pelo administrador.
DO $do$ BEGIN
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname IN ('whatsapp-periodic-broadcast','whatsapp-periodic-broadcast-v2');
EXCEPTION WHEN undefined_table OR invalid_schema_name OR undefined_function THEN NULL;
END $do$;
UPDATE public.whatsapp_settings SET enabled = false WHERE enabled;

-- Link de uso unico para criar ou trocar a senha. Guarda so o resumo do codigo.
CREATE TABLE IF NOT EXISTS public.password_links (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL,                       -- conta, ou guest_buyers.id de quem comprou sem conta
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '24 hours',
  used_at timestamptz
);
CREATE INDEX IF NOT EXISTS password_links_user_idx ON public.password_links(user_id);
ALTER TABLE public.password_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.password_links FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.password_links TO service_role;

-- Telefone de atendimento, mostrado para quem esqueceu a senha.
CREATE TABLE IF NOT EXISTS public.site_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  support_phone text NOT NULL DEFAULT ''
);
INSERT INTO public.site_settings(id) VALUES (true) ON CONFLICT DO NOTHING;
ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Anyone can read site settings" ON public.site_settings;
CREATE POLICY "Anyone can read site settings" ON public.site_settings FOR SELECT USING (true);
DROP POLICY IF EXISTS "Admins can update site settings" ON public.site_settings;
CREATE POLICY "Admins can update site settings" ON public.site_settings FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));
REVOKE ALL ON public.site_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.site_settings TO anon, authenticated;
GRANT UPDATE ON public.site_settings TO authenticated;
GRANT ALL ON public.site_settings TO service_role;
