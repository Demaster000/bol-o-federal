-- Sorte Compartilhada: instalacao do banco do zero.
-- Rode UMA vez, em um projeto Supabase NOVO e vazio (SQL Editor > colar > Run).
-- Se algo falhar, nada e gravado: tudo roda em uma unica transacao.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS supabase_vault;
CREATE EXTENSION IF NOT EXISTS pgmq;

-- ===== 20260224113436_68b1569b-d0a3-4012-b87a-4499ed677085.sql
-- Lottery types table
CREATE TABLE public.lottery_types (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  description TEXT,
  color TEXT,
  active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- Pools (bolões)
CREATE TABLE public.pools (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lottery_type_id UUID REFERENCES public.lottery_types(id) NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  price_per_quota DECIMAL(10,2) NOT NULL,
  total_quotas INTEGER NOT NULL,
  sold_quotas INTEGER DEFAULT 0,
  numbers JSONB,
  draw_date TIMESTAMPTZ,
  status TEXT DEFAULT 'open',
  result JSONB,
  prize_amount DECIMAL(12,2),
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Pool purchases
CREATE TABLE public.pool_purchases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pool_id UUID REFERENCES public.pools(id) NOT NULL,
  user_id UUID NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  total_paid DECIMAL(10,2) NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- Profiles
CREATE TABLE public.profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL UNIQUE,
  full_name TEXT,
  phone TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- User roles
CREATE TYPE public.app_role AS ENUM ('admin', 'user');

CREATE TABLE public.user_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  role app_role NOT NULL DEFAULT 'user',
  UNIQUE(user_id, role)
);

-- Security definer function for role checks
CREATE OR REPLACE FUNCTION public.has_role(_user_id UUID, _role app_role)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role = _role
  )
$$;

-- Enable RLS on all tables
ALTER TABLE public.lottery_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pools ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pool_purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

-- Lottery types: public read, admin write
CREATE POLICY "Anyone can view lottery types" ON public.lottery_types FOR SELECT USING (true);
CREATE POLICY "Admins can insert lottery types" ON public.lottery_types FOR INSERT WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Admins can update lottery types" ON public.lottery_types FOR UPDATE USING (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Admins can delete lottery types" ON public.lottery_types FOR DELETE USING (public.has_role(auth.uid(), 'admin'));

-- Pools: public read, admin write
CREATE POLICY "Anyone can view pools" ON public.pools FOR SELECT USING (true);
CREATE POLICY "Admins can insert pools" ON public.pools FOR INSERT WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Admins can update pools" ON public.pools FOR UPDATE USING (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Admins can delete pools" ON public.pools FOR DELETE USING (public.has_role(auth.uid(), 'admin'));

-- Purchases: users see own + admin sees all
CREATE POLICY "Users can view own purchases" ON public.pool_purchases FOR SELECT USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Users can create purchases" ON public.pool_purchases FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Admins can update purchases" ON public.pool_purchases FOR UPDATE USING (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Admins can delete purchases" ON public.pool_purchases FOR DELETE USING (public.has_role(auth.uid(), 'admin'));

-- Profiles
CREATE POLICY "Users can view own profile" ON public.profiles FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can update own profile" ON public.profiles FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can insert own profile" ON public.profiles FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Admins can view all profiles" ON public.profiles FOR SELECT USING (public.has_role(auth.uid(), 'admin'));

-- User roles
CREATE POLICY "Users can view own roles" ON public.user_roles FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Admins can manage roles" ON public.user_roles FOR ALL USING (public.has_role(auth.uid(), 'admin'));

-- Auto-create profile and user role on signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (user_id, full_name)
  VALUES (NEW.id, NEW.raw_user_meta_data->>'full_name');
  
  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, 'user');
  
  RETURN NEW;
END;
$$;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- Auto-update sold_quotas on purchase
CREATE OR REPLACE FUNCTION public.update_sold_quotas()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.pools
  SET sold_quotas = sold_quotas + NEW.quantity,
      updated_at = now()
  WHERE id = NEW.pool_id;
  RETURN NEW;
END;
$$;

CREATE TRIGGER on_purchase_created
  AFTER INSERT ON public.pool_purchases
  FOR EACH ROW
  EXECUTE FUNCTION public.update_sold_quotas();

-- Seed lottery types
INSERT INTO public.lottery_types (name, description, color) VALUES
  ('Mega-Sena', 'Acerte 6 números de 1 a 60', '#209869'),
  ('Lotofácil', 'Acerte 15 números de 1 a 25', '#930089'),
  ('Quina', 'Acerte 5 números de 1 a 80', '#260085'),
  ('Lotomania', 'Acerte 20 números de 1 a 100', '#F78100'),
  ('Dupla Sena', 'Duas chances de ganhar', '#A61324'),
  ('Timemania', 'Acerte 7 números de 1 a 80', '#00FF48'),
  ('Dia de Sorte', 'Acerte 7 números de 1 a 31 + mês', '#CB8833'),
  ('Super Sete', 'Acerte 7 colunas de 0 a 9', '#A0CF1B'),
  ('+Milionária', 'Acerte 6 números + 2 trevos', '#002561'),
  ('Federal', 'Loteria Federal', '#00838F');

-- ===== 20260225004757_24a53ecd-1249-4f2c-a737-e9d4dbb668c2.sql
-- Make total_quotas optional with a very high default (no real limit)
ALTER TABLE public.pools ALTER COLUMN total_quotas SET DEFAULT 999999999;

-- ===== 20260226004941_a036ad7d-0998-464a-b177-2faecd35a0c0.sql
-- Notifications table
CREATE TABLE public.notifications (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  pool_id UUID REFERENCES public.pools(id),
  message TEXT NOT NULL,
  read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own notifications" ON public.notifications
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can update own notifications" ON public.notifications
  FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "Admins can insert notifications" ON public.notifications
  FOR INSERT WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

-- Prize claims table
CREATE TABLE public.prize_claims (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  pool_id UUID NOT NULL REFERENCES public.pools(id),
  cpf TEXT NOT NULL,
  pix_key TEXT NOT NULL,
  amount NUMERIC NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  accepted_terms BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.prize_claims ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own claims" ON public.prize_claims
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own claims" ON public.prize_claims
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Admins can view all claims" ON public.prize_claims
  FOR SELECT USING (has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Admins can update claims" ON public.prize_claims
  FOR UPDATE USING (has_role(auth.uid(), 'admin'::app_role));

-- Enable realtime for notifications
ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;

-- ===== 20260226005926_8974fe87-7995-4977-b775-4943fb23b85d.sql
ALTER TABLE public.prize_claims 
ADD COLUMN full_name text NOT NULL DEFAULT '',
ADD COLUMN signed_contract jsonb;

-- ===== 20260228010845_0293a5f9-4dfa-47f4-9dff-9a0d30f1b5ae.sql
-- Add purchase_id column to prize_claims
ALTER TABLE public.prize_claims ADD COLUMN purchase_id uuid REFERENCES public.pool_purchases(id);

-- Drop existing unique constraint if any (pool_id + user_id)
-- Add new unique constraint on purchase_id to ensure one claim per purchase
CREATE UNIQUE INDEX idx_prize_claims_purchase_id ON public.prize_claims(purchase_id) WHERE purchase_id IS NOT NULL;

-- ===== 20260301154628_76b80772-0f71-41fa-9890-c4c2217d7b57.sql
-- Table to track PIX payment attempts
CREATE TABLE public.pix_payments (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid NOT NULL,
  pool_id uuid NOT NULL REFERENCES public.pools(id),
  quantity integer NOT NULL DEFAULT 1,
  total_amount numeric NOT NULL,
  txid text,
  loc_id text,
  qr_code text,
  qr_code_image text,
  status text NOT NULL DEFAULT 'pending',
  efi_charge_id text,
  paid_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  expires_at timestamp with time zone NOT NULL DEFAULT (now() + interval '30 minutes')
);

-- RLS
ALTER TABLE public.pix_payments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own pix payments" ON public.pix_payments
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own pix payments" ON public.pix_payments
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Admins can view all pix payments" ON public.pix_payments
  FOR SELECT USING (has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Service role can update pix payments" ON public.pix_payments
  FOR UPDATE USING (true);

-- Enable realtime for pix_payments
ALTER PUBLICATION supabase_realtime ADD TABLE public.pix_payments;

-- ===== 20260301154928_c8d61dd9-d876-46a8-80bf-5049c266d71b.sql
-- Replace overly permissive update policy with a more specific one
DROP POLICY "Service role can update pix payments" ON public.pix_payments;

-- Only allow updates to own payments (webhook will use service_role key which bypasses RLS)
CREATE POLICY "Users can view own pix payments for updates" ON public.pix_payments
  FOR UPDATE USING (auth.uid() = user_id);

-- ===== 20260302000000_add_unlimited_quotas.sql
-- Adicionar campo unlimited_quotas à tabela pools
ALTER TABLE public.pools ADD COLUMN IF NOT EXISTS unlimited_quotas BOOLEAN DEFAULT FALSE;

-- Comentário explicativo
COMMENT ON COLUMN public.pools.unlimited_quotas IS 'Indica se o bolão possui cotas ilimitadas ou um limite fixo.';

-- ===== 20260303215211_6ce75b9e-725a-499c-935c-728b1e27e94b.sql
CREATE TABLE public.whatsapp_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  api_url text DEFAULT '',
  api_key text DEFAULT '',
  instance_name text DEFAULT '',
  group_id text DEFAULT '',
  notify_new_pool boolean DEFAULT true,
  notify_result boolean DEFAULT true,
  broadcast_open_pools boolean DEFAULT false,
  broadcast_interval_minutes integer DEFAULT 60,
  enabled boolean DEFAULT false,
  created_at timestamp with time zone DEFAULT now(),
  updated_at timestamp with time zone DEFAULT now()
);

ALTER TABLE public.whatsapp_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can manage whatsapp settings"
  ON public.whatsapp_settings FOR ALL
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins can insert whatsapp settings"
  ON public.whatsapp_settings FOR INSERT
  TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- Insert default row
INSERT INTO public.whatsapp_settings (id) VALUES (gen_random_uuid());

-- ===== 20260304021137_08d8d834-0f62-4499-9b8c-282b90b957d5.sql
ALTER TABLE public.whatsapp_settings
  ADD COLUMN channel_id text DEFAULT '',
  ADD COLUMN send_to_channel boolean DEFAULT false;

-- ===== 20260304023939_632895aa-9abf-4591-81c1-0edf29caa75e.sql
ALTER TABLE public.whatsapp_settings ADD COLUMN site_url text DEFAULT '';

-- ===== 20260307000000_setup_whatsapp_cron.sql
-- Enable pg_cron and pgnet extensions if not already enabled



-- Create a function to trigger the WhatsApp broadcast
CREATE OR REPLACE FUNCTION public.trigger_whatsapp_broadcast()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  supabase_url text;
  service_role_key text;
BEGIN
  -- Get Supabase URL and Service Role Key from environment variables or settings
  -- Note: In a real Supabase environment, these are usually available via vault or decrypted secrets
  -- For this implementation, we assume the function will be called by pg_cron
  
  supabase_url := 'https://' || current_setting('app.settings.supabase_project_id', true) || '.supabase.co/functions/v1/whatsapp-send';
  service_role_key := current_setting('app.settings.supabase_service_role_key', true);

  IF supabase_url IS NOT NULL AND service_role_key IS NOT NULL THEN
    PERFORM
      net.http_post(
        url := supabase_url,
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || service_role_key
        ),
        body := jsonb_build_object(
          'type', 'scheduled_broadcast'
        )
      );
  END IF;
END;
$$;

-- Schedule the job to run every minute
-- The edge function itself handles the interval check based on whatsapp_settings
SELECT cron.schedule(
  'whatsapp-periodic-broadcast',
  '* * * * *', -- Every minute
  $$ SELECT public.trigger_whatsapp_broadcast(); $$
);

-- ===== 20260307000001_add_missing_whatsapp_columns.sql
ALTER TABLE public.whatsapp_settings ADD COLUMN IF NOT EXISTS channel_id text DEFAULT '';
ALTER TABLE public.whatsapp_settings ADD COLUMN IF NOT EXISTS send_to_channel boolean DEFAULT false;

-- ===== 20260307000002_improve_whatsapp_scheduling.sql
-- Improve the WhatsApp broadcast scheduling logic
-- This migration replaces the cron job with a more reliable approach

-- Drop the old cron job if it exists
SELECT cron.unschedule('whatsapp-periodic-broadcast') WHERE EXISTS (
  SELECT 1 FROM cron.job WHERE jobname = 'whatsapp-periodic-broadcast'
);

-- Create an improved function that handles the broadcast more reliably
CREATE OR REPLACE FUNCTION public.trigger_whatsapp_broadcast_v2()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  supabase_url text;
  service_role_key text;
  project_id text;
BEGIN
  -- Get Supabase project ID and service role key
  -- These should be set in the database configuration
  project_id := current_setting('app.settings.supabase_project_id', true);
  service_role_key := current_setting('app.settings.supabase_service_role_key', true);

  IF project_id IS NOT NULL AND service_role_key IS NOT NULL THEN
    supabase_url := 'https://' || project_id || '.supabase.co/functions/v1/whatsapp-send';
    
    BEGIN
      PERFORM
        net.http_post(
          url := supabase_url,
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'Authorization', 'Bearer ' || service_role_key,
            'X-Cron-Trigger', 'true'
          ),
          body := jsonb_build_object(
            'type', 'scheduled_broadcast'
          ),
          timeout_milliseconds := 30000
        );
    EXCEPTION WHEN OTHERS THEN
      -- Log the error but don't fail the cron job
      RAISE WARNING 'WhatsApp broadcast trigger failed: %', SQLERRM;
    END;
  ELSE
    RAISE WARNING 'WhatsApp broadcast configuration incomplete: project_id=%, has_key=%', 
      project_id IS NOT NULL, service_role_key IS NOT NULL;
  END IF;
END;
$$;

-- Schedule the improved function to run every 5 minutes
-- This ensures the broadcast is triggered more frequently
SELECT cron.schedule(
  'whatsapp-periodic-broadcast-v2',
  '*/5 * * * *', -- Every 5 minutes
  $$ SELECT public.trigger_whatsapp_broadcast_v2(); $$
);

-- ===== 20260307000003_add_broadcast_tracking.sql
-- Add broadcast tracking to ensure scheduled broadcasts run reliably

-- Create a table to track the last broadcast time
CREATE TABLE IF NOT EXISTS public.whatsapp_broadcast_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  broadcast_type text NOT NULL DEFAULT 'open_pools',
  last_run_at timestamp with time zone DEFAULT now(),
  next_run_at timestamp with time zone,
  success boolean DEFAULT true,
  message text,
  created_at timestamp with time zone DEFAULT now(),
  updated_at timestamp with time zone DEFAULT now()
);

-- Add index for faster lookups
CREATE INDEX IF NOT EXISTS idx_whatsapp_broadcast_log_type ON public.whatsapp_broadcast_log(broadcast_type);

-- Add RLS policy
ALTER TABLE public.whatsapp_broadcast_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can view broadcast logs"
  ON public.whatsapp_broadcast_log FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

-- Update the whatsapp_settings table to add last_broadcast_at
ALTER TABLE public.whatsapp_settings ADD COLUMN IF NOT EXISTS last_broadcast_at timestamp with time zone;

-- Initialize the broadcast log
INSERT INTO public.whatsapp_broadcast_log (broadcast_type, last_run_at, success, message)
VALUES ('open_pools', now(), true, 'Initialized')
ON CONFLICT DO NOTHING;

-- ===== 20260308164920_c7360222-d743-4416-a38d-d844cbb7338b.sql
CREATE POLICY "Users can delete own rejected claims"
ON public.prize_claims
FOR DELETE
TO authenticated
USING (auth.uid() = user_id AND status = 'rejected');

-- ===== 20260308175752_ceb18070-ff25-4c9c-b366-581e1dee7bdb.sql
CREATE OR REPLACE FUNCTION public.trigger_whatsapp_broadcast()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public
AS $function$
BEGIN
  PERFORM
    net.http_post(
      url := 'https://' || current_setting('app.settings.supabase_project_id') || '.supabase.co/functions/v1/whatsapp-send',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || current_setting('app.settings.supabase_service_role_key')
      ),
      body := jsonb_build_object(
        'type', 'scheduled_broadcast'
      )
    );
END;
$function$;

-- ===== 20260308180037_b058fcbf-8cbc-4135-be4a-7201de978114.sql
-- Fix 1: Remove dangerous UPDATE policy on pix_payments (only service_role/webhook should update)
DROP POLICY IF EXISTS "Users can view own pix payments for updates" ON public.pix_payments;

-- Fix 2: Remove direct INSERT on pool_purchases for users (only edge functions with service_role create purchases)
DROP POLICY IF EXISTS "Users can create purchases" ON public.pool_purchases;

-- ===== 20260308191647_be80ab41-a061-4486-9708-d76a7e738a57.sql
-- Add referral_code to profiles
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS referral_code TEXT UNIQUE;

-- Generate referral codes for existing profiles
UPDATE public.profiles SET referral_code = UPPER(SUBSTR(MD5(user_id::text || now()::text), 1, 8)) WHERE referral_code IS NULL;

-- Make referral_code NOT NULL with default
ALTER TABLE public.profiles ALTER COLUMN referral_code SET DEFAULT UPPER(SUBSTR(MD5(gen_random_uuid()::text), 1, 8));

-- Create referrals table
CREATE TABLE IF NOT EXISTS public.referrals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  referrer_id UUID NOT NULL,
  referred_id UUID NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  rewarded_at TIMESTAMPTZ
);

-- Create referral_rewards table to track bonus quotas given
CREATE TABLE IF NOT EXISTS public.referral_rewards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  referral_id UUID REFERENCES public.referrals(id) NOT NULL,
  referrer_id UUID NOT NULL,
  pool_id UUID REFERENCES public.pools(id) NOT NULL,
  purchase_id UUID REFERENCES public.pool_purchases(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.referrals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referral_rewards ENABLE ROW LEVEL SECURITY;

-- RLS for referrals
CREATE POLICY "Users can view own referrals" ON public.referrals FOR SELECT USING (auth.uid() = referrer_id OR auth.uid() = referred_id);
CREATE POLICY "Service role inserts referrals" ON public.referrals FOR INSERT WITH CHECK (auth.uid() = referred_id);
CREATE POLICY "Admins can view all referrals" ON public.referrals FOR SELECT USING (public.has_role(auth.uid(), 'admin'));

-- RLS for referral_rewards
CREATE POLICY "Users can view own rewards" ON public.referral_rewards FOR SELECT USING (auth.uid() = referrer_id);
CREATE POLICY "Admins can view all rewards" ON public.referral_rewards FOR SELECT USING (public.has_role(auth.uid(), 'admin'));

-- Update handle_new_user to generate referral_code
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (user_id, full_name, phone, referral_code)
  VALUES (
    NEW.id, 
    NEW.raw_user_meta_data->>'full_name',
    NEW.raw_user_meta_data->>'phone',
    UPPER(SUBSTR(MD5(NEW.id::text || now()::text), 1, 8))
  );
  
  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, 'user');
  
  RETURN NEW;
END;
$$;

-- Enable realtime for referrals
ALTER PUBLICATION supabase_realtime ADD TABLE public.referrals;
ALTER PUBLICATION supabase_realtime ADD TABLE public.referral_rewards;

-- ===== 20260308191951_5685d909-1eb6-42fc-ae11-3d0c2131f935.sql
-- Allow anyone authenticated to look up referral codes (needed for signup referral validation)
CREATE POLICY "Anyone can lookup referral codes" ON public.profiles FOR SELECT USING (true);

-- ===== 20260308193419_a46ecc6f-5886-4dd7-aa4b-cae30392aab5.sql
-- 1) Create a secure function for referral code lookup (returns only user_id for a given code)
CREATE OR REPLACE FUNCTION public.lookup_referral_code(_code text)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT user_id FROM public.profiles WHERE referral_code = upper(_code) LIMIT 1
$$;

-- 2) Drop the overly permissive "Anyone can lookup referral codes" policy
DROP POLICY IF EXISTS "Anyone can lookup referral codes" ON public.profiles;

-- ===== 20260308193931_082f293b-d68c-41fa-958f-2f27232baea0.sql
-- 1) Fix prize_claims INSERT policy to validate purchase ownership
DROP POLICY IF EXISTS "Users can insert own claims" ON public.prize_claims;
CREATE POLICY "Users can insert own claims" ON public.prize_claims
FOR INSERT TO authenticated
WITH CHECK (
  auth.uid() = user_id
  AND purchase_id IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM public.pool_purchases pp
    WHERE pp.id = purchase_id
      AND pp.user_id = auth.uid()
      AND pp.pool_id = prize_claims.pool_id
  )
);

-- 2) Fix referrals INSERT policy - block client-side inserts entirely
-- Referrals should only be created by the referred user during signup (validated in code)
DROP POLICY IF EXISTS "Service role inserts referrals" ON public.referrals;
CREATE POLICY "Referred user can insert own referral" ON public.referrals
FOR INSERT TO authenticated
WITH CHECK (
  auth.uid() = referred_id
  AND referrer_id != referred_id
  AND NOT EXISTS (
    SELECT 1 FROM public.referrals r WHERE r.referred_id = auth.uid()
  )
);

-- ===== 20260308204544_334e3bf6-1c3a-477d-97b4-965ec7228e99.sql
-- Add CPF column to profiles
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS cpf text;

-- Update handle_new_user to store CPF
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (user_id, full_name, phone, cpf, referral_code)
  VALUES (
    NEW.id, 
    NEW.raw_user_meta_data->>'full_name',
    NEW.raw_user_meta_data->>'phone',
    NEW.raw_user_meta_data->>'cpf',
    UPPER(SUBSTR(MD5(NEW.id::text || now()::text), 1, 8))
  );
  
  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, 'user');
  
  RETURN NEW;
END;
$$;

-- ===== 20260308205425_534036e1-9a6f-4697-a0c7-911003dfb7af.sql
-- Fix: allow deleting pools by cascading to referral_rewards
ALTER TABLE public.referral_rewards DROP CONSTRAINT referral_rewards_pool_id_fkey;
ALTER TABLE public.referral_rewards ADD CONSTRAINT referral_rewards_pool_id_fkey FOREIGN KEY (pool_id) REFERENCES public.pools(id) ON DELETE CASCADE;

-- Also cascade for other tables referencing pools
ALTER TABLE public.pix_payments DROP CONSTRAINT pix_payments_pool_id_fkey;
ALTER TABLE public.pix_payments ADD CONSTRAINT pix_payments_pool_id_fkey FOREIGN KEY (pool_id) REFERENCES public.pools(id) ON DELETE CASCADE;

ALTER TABLE public.notifications DROP CONSTRAINT notifications_pool_id_fkey;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_pool_id_fkey FOREIGN KEY (pool_id) REFERENCES public.pools(id) ON DELETE CASCADE;

ALTER TABLE public.prize_claims DROP CONSTRAINT prize_claims_pool_id_fkey;
ALTER TABLE public.prize_claims ADD CONSTRAINT prize_claims_pool_id_fkey FOREIGN KEY (pool_id) REFERENCES public.pools(id) ON DELETE CASCADE;

-- ===== 20260312000000_fix_duplicate_cron_jobs.sql
-- Migration to fix duplicate WhatsApp broadcast cron jobs
-- This script unschedules all potential duplicate jobs and reschedules only the correct one

-- Unschedule all known job names to start fresh
SELECT cron.unschedule('whatsapp-periodic-broadcast') WHERE EXISTS (
  SELECT 1 FROM cron.job WHERE jobname = 'whatsapp-periodic-broadcast'
);

SELECT cron.unschedule('whatsapp-periodic-broadcast-v2') WHERE EXISTS (
  SELECT 1 FROM cron.job WHERE jobname = 'whatsapp-periodic-broadcast-v2'
);

-- Schedule only ONE job to run every minute
-- The Edge Function now has a strict check (totalMinutes % interval === 0)
-- to ensure it only sends messages at the exact minute of the interval.
SELECT cron.schedule(
  'whatsapp-periodic-broadcast',
  '* * * * *', -- Every minute
  $$ SELECT public.trigger_whatsapp_broadcast(); $$
);

-- Ensure the trigger function is the latest version
CREATE OR REPLACE FUNCTION public.trigger_whatsapp_broadcast()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  project_id text;
  service_role_key text;
BEGIN
  project_id := current_setting('app.settings.supabase_project_id', true);
  service_role_key := current_setting('app.settings.supabase_service_role_key', true);

  IF project_id IS NOT NULL AND service_role_key IS NOT NULL THEN
    PERFORM
      net.http_post(
        url := 'https://' || project_id || '.supabase.co/functions/v1/whatsapp-send',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || service_role_key
        ),
        body := jsonb_build_object(
          'type', 'scheduled_broadcast'
        ),
        timeout_milliseconds := 30000
      );
  END IF;
END;
$$;

-- ===== 20260315000000_fix_whatsapp_settings_rls.sql
-- Garantir que a política de SELECT permita que administradores leiam as configurações.
-- A política existente 'Admins can manage whatsapp settings' já usa FOR ALL, 
-- mas vamos adicionar uma específica para SELECT para garantir clareza e evitar problemas.

DO $$ 
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies 
        WHERE tablename = 'whatsapp_settings' 
        AND policyname = 'Admins can select whatsapp settings'
    ) THEN
        CREATE POLICY "Admins can select whatsapp settings"
          ON public.whatsapp_settings FOR SELECT
          TO authenticated
          USING (public.has_role(auth.uid(), 'admin'));
    END IF;
END $$;

-- ===== 20260315221716_2413c404-f470-4d86-b7d1-363716a562ea.sql
-- Table for n8n/Facebook posting settings
CREATE TABLE public.facebook_post_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  n8n_webhook_url text DEFAULT '',
  enabled boolean DEFAULT false,
  groups jsonb DEFAULT '[]'::jsonb,
  interval_minutes integer DEFAULT 5,
  created_at timestamp with time zone DEFAULT now(),
  updated_at timestamp with time zone DEFAULT now()
);

ALTER TABLE public.facebook_post_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can manage facebook settings"
  ON public.facebook_post_settings FOR ALL
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

-- Table for scheduled/queued Facebook posts
CREATE TABLE public.facebook_post_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message text NOT NULL,
  image_url text DEFAULT NULL,
  groups jsonb NOT NULL DEFAULT '[]'::jsonb,
  interval_minutes integer DEFAULT 5,
  current_index integer DEFAULT 0,
  total_groups integer DEFAULT 0,
  status text DEFAULT 'pending',
  created_at timestamp with time zone DEFAULT now(),
  next_run_at timestamp with time zone DEFAULT now(),
  completed_at timestamp with time zone DEFAULT NULL
);

ALTER TABLE public.facebook_post_jobs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can manage facebook jobs"
  ON public.facebook_post_jobs FOR ALL
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

-- Insert default settings row
INSERT INTO public.facebook_post_settings (id) VALUES (gen_random_uuid());

-- ===== 20260315223612_email_infra.sql
-- Email infrastructure
-- Creates the queue system, send log, send state, suppression, and unsubscribe
-- tables used by both auth and transactional emails.

-- Extensions required for queue processing




-- Create email queues (auth = high priority, transactional = normal)
-- Wrapped in DO blocks to handle "queue already exists" errors idempotently.
DO $$ BEGIN PERFORM pgmq.create('auth_emails'); EXCEPTION WHEN OTHERS THEN NULL; END $$;
DO $$ BEGIN PERFORM pgmq.create('transactional_emails'); EXCEPTION WHEN OTHERS THEN NULL; END $$;

-- Dead-letter queues for messages that exceed max retries
DO $$ BEGIN PERFORM pgmq.create('auth_emails_dlq'); EXCEPTION WHEN OTHERS THEN NULL; END $$;
DO $$ BEGIN PERFORM pgmq.create('transactional_emails_dlq'); EXCEPTION WHEN OTHERS THEN NULL; END $$;

-- Email send log table (audit trail for all send attempts)
-- UPDATE is allowed for the service role so the suppression edge function
-- can update a log record's status when a bounce/complaint/unsubscribe occurs.
CREATE TABLE IF NOT EXISTS public.email_send_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id TEXT,
  template_name TEXT NOT NULL,
  recipient_email TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'sent', 'suppressed', 'failed', 'bounced', 'complained', 'dlq')),
  error_message TEXT,
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.email_send_log ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "Service role can read send log"
    ON public.email_send_log FOR SELECT
    USING (auth.role() = 'service_role');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE POLICY "Service role can insert send log"
    ON public.email_send_log FOR INSERT
    WITH CHECK (auth.role() = 'service_role');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE POLICY "Service role can update send log"
    ON public.email_send_log FOR UPDATE
    USING (auth.role() = 'service_role')
    WITH CHECK (auth.role() = 'service_role');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_email_send_log_created ON public.email_send_log(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_email_send_log_recipient ON public.email_send_log(recipient_email);

-- Backfill: add message_id column to existing tables that predate this migration
DO $$ BEGIN
  ALTER TABLE public.email_send_log ADD COLUMN message_id TEXT;
EXCEPTION WHEN duplicate_column THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_email_send_log_message ON public.email_send_log(message_id);

-- Prevent duplicate sends: only one 'sent' row per message_id.
-- If VT expires and another worker picks up the same message, the pre-send
-- check catches it. This index is a DB-level safety net for race conditions.
CREATE UNIQUE INDEX IF NOT EXISTS idx_email_send_log_message_sent_unique
  ON public.email_send_log(message_id) WHERE status = 'sent';

-- Backfill: update status CHECK constraint for existing tables that predate new statuses
DO $$ BEGIN
  ALTER TABLE public.email_send_log DROP CONSTRAINT IF EXISTS email_send_log_status_check;
  ALTER TABLE public.email_send_log ADD CONSTRAINT email_send_log_status_check
    CHECK (status IN ('pending', 'sent', 'suppressed', 'failed', 'bounced', 'complained', 'dlq'));
END $$;

-- Rate-limit state and queue config (single row, tracks Retry-After cooldown + throughput settings)
CREATE TABLE IF NOT EXISTS public.email_send_state (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  retry_after_until TIMESTAMPTZ,
  batch_size INTEGER NOT NULL DEFAULT 10,
  send_delay_ms INTEGER NOT NULL DEFAULT 200,
  auth_email_ttl_minutes INTEGER NOT NULL DEFAULT 15,
  transactional_email_ttl_minutes INTEGER NOT NULL DEFAULT 60,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.email_send_state (id) VALUES (1) ON CONFLICT DO NOTHING;

-- Backfill: add config columns to existing tables that predate this migration
DO $$ BEGIN
  ALTER TABLE public.email_send_state ADD COLUMN batch_size INTEGER NOT NULL DEFAULT 10;
EXCEPTION WHEN duplicate_column THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE public.email_send_state ADD COLUMN send_delay_ms INTEGER NOT NULL DEFAULT 200;
EXCEPTION WHEN duplicate_column THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE public.email_send_state ADD COLUMN auth_email_ttl_minutes INTEGER NOT NULL DEFAULT 15;
EXCEPTION WHEN duplicate_column THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE public.email_send_state ADD COLUMN transactional_email_ttl_minutes INTEGER NOT NULL DEFAULT 60;
EXCEPTION WHEN duplicate_column THEN NULL;
END $$;

ALTER TABLE public.email_send_state ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "Service role can manage send state"
    ON public.email_send_state FOR ALL
    USING (auth.role() = 'service_role')
    WITH CHECK (auth.role() = 'service_role');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- RPC wrappers so Edge Functions can interact with pgmq via supabase.rpc()
-- (PostgREST only exposes functions in the public schema; pgmq functions are in the pgmq schema)
CREATE OR REPLACE FUNCTION public.enqueue_email(queue_name TEXT, payload JSONB)
RETURNS BIGINT
LANGUAGE sql SECURITY DEFINER
AS $$ SELECT pgmq.send(queue_name, payload); $$;

CREATE OR REPLACE FUNCTION public.read_email_batch(queue_name TEXT, batch_size INT, vt INT)
RETURNS TABLE(msg_id BIGINT, read_ct INT, message JSONB)
LANGUAGE sql SECURITY DEFINER
AS $$ SELECT msg_id, read_ct, message FROM pgmq.read(queue_name, vt, batch_size); $$;

CREATE OR REPLACE FUNCTION public.delete_email(queue_name TEXT, message_id BIGINT)
RETURNS BOOLEAN
LANGUAGE sql SECURITY DEFINER
AS $$ SELECT pgmq.delete(queue_name, message_id); $$;

CREATE OR REPLACE FUNCTION public.move_to_dlq(
  source_queue TEXT, dlq_name TEXT, message_id BIGINT, payload JSONB
)
RETURNS BIGINT
LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE new_id BIGINT;
BEGIN
  SELECT pgmq.send(dlq_name, payload) INTO new_id;
  PERFORM pgmq.delete(source_queue, message_id);
  RETURN new_id;
END;
$$;

-- Restrict queue RPC wrappers to service_role only (SECURITY DEFINER runs as owner,
-- so without this any authenticated user could manipulate the email queues)
REVOKE EXECUTE ON FUNCTION public.enqueue_email(TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.enqueue_email(TEXT, JSONB) TO service_role;

REVOKE EXECUTE ON FUNCTION public.read_email_batch(TEXT, INT, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.read_email_batch(TEXT, INT, INT) TO service_role;

REVOKE EXECUTE ON FUNCTION public.delete_email(TEXT, BIGINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_email(TEXT, BIGINT) TO service_role;

REVOKE EXECUTE ON FUNCTION public.move_to_dlq(TEXT, TEXT, BIGINT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.move_to_dlq(TEXT, TEXT, BIGINT, JSONB) TO service_role;

-- Suppressed emails table (tracks unsubscribes, bounces, complaints)
-- Append-only: no DELETE or UPDATE policies to prevent bypassing suppression.
CREATE TABLE IF NOT EXISTS public.suppressed_emails (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('unsubscribe', 'bounce', 'complaint')),
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(email)
);

ALTER TABLE public.suppressed_emails ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "Service role can read suppressed emails"
    ON public.suppressed_emails FOR SELECT
    USING (auth.role() = 'service_role');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE POLICY "Service role can insert suppressed emails"
    ON public.suppressed_emails FOR INSERT
    WITH CHECK (auth.role() = 'service_role');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_suppressed_emails_email ON public.suppressed_emails(email);

-- Email unsubscribe tokens table (one token per email address for unsubscribe links)
-- No DELETE policy to prevent removing tokens. UPDATE allowed only to mark tokens as used.
CREATE TABLE IF NOT EXISTS public.email_unsubscribe_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  token TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  used_at TIMESTAMPTZ
);

ALTER TABLE public.email_unsubscribe_tokens ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "Service role can read tokens"
    ON public.email_unsubscribe_tokens FOR SELECT
    USING (auth.role() = 'service_role');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE POLICY "Service role can insert tokens"
    ON public.email_unsubscribe_tokens FOR INSERT
    WITH CHECK (auth.role() = 'service_role');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE POLICY "Service role can mark tokens as used"
    ON public.email_unsubscribe_tokens FOR UPDATE
    USING (auth.role() = 'service_role')
    WITH CHECK (auth.role() = 'service_role');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_unsubscribe_tokens_token ON public.email_unsubscribe_tokens(token);

-- ============================================================
-- POST-MIGRATION STEPS (applied dynamically by setup_email_infra)
-- These steps contain project-specific secrets and URLs and
-- cannot be expressed as static SQL. They are applied via the
-- Supabase Management API (ExecuteSQL) each time the tool runs.
-- ============================================================
--
-- 1. VAULT SECRET
--    Stores (or updates) the Supabase service_role key in
--    vault as 'email_queue_service_role_key'.
--    Uses vault.create_secret / vault.update_secret (upsert).
--    To revert: DELETE FROM vault.secrets WHERE name = 'email_queue_service_role_key';
--
-- 2. CRON JOB (pg_cron)
--    Creates job 'process-email-queue' with a 5-second interval.
--    The job checks:
--      a) rate-limit cooldown (email_send_state.retry_after_until)
--      b) whether auth_emails or transactional_emails queues have messages
--    If conditions are met, it calls the process-email-queue Edge Function
--    via net.http_post using the vault-stored service_role key.
--    To revert: SELECT cron.unschedule('process-email-queue');

-- ===== 20260315223646_c11858ff-96dd-4b46-b5ee-74a21d1ecc63.sql
-- So onde o servico de arquivos existe (no servidor proprio ele fica desligado; o site nao usa).
DO $do$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='storage' AND table_name='buckets' AND column_name='public')
     AND to_regclass('storage.objects') IS NOT NULL THEN
    EXECUTE $x$INSERT INTO storage.buckets (id, name, public) VALUES ('email-assets', 'email-assets', true) ON CONFLICT (id) DO NOTHING$x$;
    EXECUTE $x$CREATE POLICY "Public read access for email assets" ON storage.objects FOR SELECT TO public USING (bucket_id = 'email-assets')$x$;
  END IF;
END $do$;

-- ===== 20260315224116_5407b719-75aa-4442-9657-012083fad7b8.sql
CREATE TABLE public.password_reset_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  phone text NOT NULL,
  code text NOT NULL,
  expires_at timestamptz NOT NULL,
  used boolean DEFAULT false,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE public.password_reset_codes ENABLE ROW LEVEL SECURITY;

-- No RLS policies needed - this table is only accessed via service_role in edge functions

-- Index for lookups
CREATE INDEX idx_password_reset_codes_phone_code ON public.password_reset_codes (phone, code);

-- Auto-cleanup old codes (older than 1 hour)
CREATE OR REPLACE FUNCTION cleanup_expired_reset_codes()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM public.password_reset_codes WHERE expires_at < now() - interval '1 hour';
$$;

-- ===== 20260315224649_4d058c44-52ea-480c-bd44-765c9c23f1df.sql
CREATE UNIQUE INDEX idx_profiles_phone_unique ON public.profiles (phone) WHERE phone IS NOT NULL AND phone != '';

-- ===== 20261122000000_protect_purchases.sql
-- Prevent users from creating unpaid purchases directly via the public API.
-- Authorized payment confirmation and referral bonuses use service-role clients.
DROP POLICY IF EXISTS "Users can create purchases" ON public.pool_purchases;
-- Existing SELECT, UPDATE and DELETE policies are preserved.

-- ===== 20261122010000_atomic_pix_settlement.sql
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

-- ===== 20261122020000_asaas_provider.sql
-- Apply ONLY after backup, staging review and existing migrations.
ALTER TABLE public.pix_payments ADD COLUMN IF NOT EXISTS payment_provider text NOT NULL DEFAULT 'mercadopago';
ALTER TABLE public.pix_payments ADD COLUMN IF NOT EXISTS payment_method text NOT NULL DEFAULT 'PIX';
CREATE INDEX IF NOT EXISTS pix_payments_provider_reference_idx ON public.pix_payments(payment_provider, txid);
-- Never expose card data in this table. Provider status is authoritative.

-- ===== 20261122030000_asaas_reservations_and_review.sql
-- Run AFTER 20261122020000_asaas_provider.sql. Test on staging and back up first.
ALTER TABLE public.pix_payments ADD COLUMN IF NOT EXISTS reserved_until timestamptz;
ALTER TABLE public.pix_payments ADD COLUMN IF NOT EXISTS financial_review_reason text;
ALTER TABLE public.pix_payments ADD COLUMN IF NOT EXISTS financial_review_at timestamptz;
CREATE INDEX IF NOT EXISTS pix_payment_reservations_idx ON public.pix_payments(pool_id,reserved_until) WHERE status = 'pending' AND payment_provider='asaas';
CREATE TABLE IF NOT EXISTS public.asaas_webhook_events (
 id text PRIMARY KEY, payment_id uuid REFERENCES public.pix_payments(id), event_type text NOT NULL,
 received_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.asaas_webhook_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.asaas_webhook_events FROM PUBLIC, anon, authenticated;

-- Serializes reservations on the pool row; no race between simultaneous purchases.
CREATE OR REPLACE FUNCTION public.reserve_asaas_order(p_user_id uuid,p_pool_id uuid,p_quantity integer,p_method text)
RETURNS TABLE(order_id uuid, amount numeric, reservation_expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_pool public.pools%ROWTYPE; v_reserved bigint; v_amount numeric; v_order uuid; v_until timestamptz;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
 IF p_quantity NOT BETWEEN 1 AND 1000 OR p_method NOT IN ('PIX','CREDIT_CARD') THEN RAISE EXCEPTION 'Invalid order'; END IF;
 SELECT * INTO v_pool FROM public.pools WHERE id=p_pool_id FOR UPDATE;
 IF NOT FOUND OR v_pool.status <> 'open' THEN RAISE EXCEPTION 'Pool unavailable'; END IF;
 IF v_pool.draw_date IS NOT NULL AND now() >= v_pool.draw_date - interval '5 hours' THEN RAISE EXCEPTION 'Sales closed'; END IF;
 SELECT COALESCE(sum(quantity),0) INTO v_reserved FROM public.pix_payments
 WHERE pool_id=p_pool_id AND payment_provider='asaas' AND status='pending' AND reserved_until>now();
 IF NOT COALESCE(v_pool.unlimited_quotas,false) AND
   COALESCE(v_pool.sold_quotas,0)+v_reserved+p_quantity>v_pool.total_quotas THEN RAISE EXCEPTION 'Insufficient quotas'; END IF;
 v_amount := round(v_pool.price_per_quota*p_quantity,2);
 IF v_amount<=0 THEN RAISE EXCEPTION 'Invalid price'; END IF;
 v_until := now()+interval '30 minutes';
 INSERT INTO public.pix_payments(user_id,pool_id,quantity,total_amount,status,payment_provider,payment_method,reserved_until,expires_at)
 VALUES(p_user_id,p_pool_id,p_quantity,v_amount,'pending','asaas',p_method,v_until,v_until) RETURNING id INTO v_order;
 RETURN QUERY SELECT v_order,v_amount,v_until;
END $$;
REVOKE ALL ON FUNCTION public.reserve_asaas_order(uuid,uuid,integer,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_asaas_order(uuid,uuid,integer,text) TO service_role;

-- Record financial reversals; do not silently delete historical purchases or paid quotas.
CREATE OR REPLACE FUNCTION public.flag_asaas_reversal(p_payment_id uuid,p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
 UPDATE public.pix_payments SET financial_review_reason=left(p_reason,200), financial_review_at=now()
 WHERE id=p_payment_id AND payment_provider='asaas';
END $$;
REVOKE ALL ON FUNCTION public.flag_asaas_reversal(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.flag_asaas_reversal(uuid,text) TO service_role;

-- Settlement still uses existing atomic settlement function. Reservation expiry does NOT
-- authorize deleting a paid order: late payments require manual reconciliation.
-- Apply these guards via a wrapper to ensure expired reservations do not settle.
CREATE OR REPLACE FUNCTION public.settle_asaas_reserved_payment(p_payment_id uuid,p_provider_payment_id text,p_provider_amount numeric)
RETURNS TABLE(settlement_status text,settled_purchase_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_payment public.pix_payments%ROWTYPE;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Forbidden'; END IF;
 SELECT * INTO v_payment FROM public.pix_payments WHERE id=p_payment_id FOR UPDATE;
 IF NOT FOUND OR v_payment.payment_provider <> 'asaas' THEN RAISE EXCEPTION 'Asaas payment not found'; END IF;
 IF v_payment.status <> 'paid' AND (v_payment.reserved_until IS NULL OR v_payment.reserved_until<now()) THEN
   RAISE EXCEPTION 'Reservation expired; paid charge requires manual reconciliation';
 END IF;
 RETURN QUERY SELECT * FROM public.settle_pix_payment(p_payment_id,p_provider_payment_id,p_provider_amount);
 UPDATE public.pix_payments SET reserved_until=NULL WHERE id=p_payment_id;
END $$;
REVOKE ALL ON FUNCTION public.settle_asaas_reserved_payment(uuid,text,numeric) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.settle_asaas_reserved_payment(uuid,text,numeric) TO service_role;

-- ===== 20270101000000_correcoes_pagamento_seguranca.sql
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

-- ===== 20270102000000_melhorias_de_uso.sql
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

-- ===== 20270103000000_compra_por_link.sql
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

-- ===== 20270104000000_sem_api_whatsapp.sql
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

-- ===== 20270105000000_indicacao.sql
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

-- ===== 20270106000000_avisar_clientes.sql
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

-- ===== 20270107000000_data_do_sorteio.sql
-- Bolao so abre para venda com data de sorteio, e com a venda ainda no prazo (fecha 5 horas antes do sorteio).
-- So confere ao abrir ou ao mudar a data: vendas e ajustes em boloes ja abertos continuam funcionando.
CREATE OR REPLACE FUNCTION public.check_pool_draw_date()
RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
  IF NEW.status = 'open' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'open' OR NEW.draw_date IS DISTINCT FROM OLD.draw_date) THEN
    IF NEW.draw_date IS NULL THEN RAISE EXCEPTION 'Informe a data do sorteio para abrir as vendas.'; END IF;
    IF NEW.draw_date - interval '5 hours' <= now() THEN RAISE EXCEPTION 'As vendas fecham 5 horas antes do sorteio, e esse prazo já passou. Confira a data.'; END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS check_pool_draw_date ON public.pools;
CREATE TRIGGER check_pool_draw_date BEFORE INSERT OR UPDATE ON public.pools FOR EACH ROW EXECUTE FUNCTION public.check_pool_draw_date();
REVOKE ALL ON FUNCTION public.check_pool_draw_date() FROM PUBLIC, anon, authenticated;

COMMIT;
