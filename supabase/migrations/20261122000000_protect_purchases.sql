-- Prevent users from creating unpaid purchases directly via the public API.
-- Authorized payment confirmation and referral bonuses use service-role clients.
DROP POLICY IF EXISTS "Users can create purchases" ON public.pool_purchases;
-- Existing SELECT, UPDATE and DELETE policies are preserved.
