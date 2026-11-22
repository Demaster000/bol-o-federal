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
