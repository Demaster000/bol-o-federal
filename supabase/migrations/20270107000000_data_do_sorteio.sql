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
