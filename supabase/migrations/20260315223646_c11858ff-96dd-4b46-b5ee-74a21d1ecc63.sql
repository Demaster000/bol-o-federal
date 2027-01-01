-- So onde o servico de arquivos existe (no servidor proprio ele fica desligado; o site nao usa).
DO $do$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='storage' AND table_name='buckets' AND column_name='public')
     AND to_regclass('storage.objects') IS NOT NULL THEN
    EXECUTE $x$INSERT INTO storage.buckets (id, name, public) VALUES ('email-assets', 'email-assets', true) ON CONFLICT (id) DO NOTHING$x$;
    EXECUTE $x$CREATE POLICY "Public read access for email assets" ON storage.objects FOR SELECT TO public USING (bucket_id = 'email-assets')$x$;
  END IF;
END $do$;
