import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Check, CheckCircle2, Clock, Copy, Loader2, Minus, Plus, QrCode } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import { lotteryColor } from '@/lib/lottery';
import { clearReferral, savedReferral } from '@/lib/referral';
import BuyQuotaDialog from '@/components/BuyQuotaDialog';
import BuyTerms from '@/components/BuyTerms';
import PoolGames from '@/components/PoolGames';
import { formatPrize } from '@/lib/formatPrize';
import { brl } from '@/lib/money';
import { callFunction, loginWithCpf, maskCpf, maskPhone, onlyDigits, readOrder, saveOrder, validCpf, type GuestOrder } from '@/lib/guest';

type PoolWithType = Tables<'pools'> & { lottery_types: Tables<'lottery_types'> | null };
type Step = 'form' | 'pix' | 'password' | 'login' | 'expired' | 'review';

const SALES_CLOSE_BEFORE = 5 * 60 * 60 * 1000;
const MESSAGES: Record<string, string> = {
  'Insufficient quotas': 'Não há cotas suficientes. Diminua a quantidade ou aguarde: outras pessoas podem estar com cotas reservadas.',
  'Sales closed': 'As vendas deste bolão já encerraram.',
  'Pool unavailable': 'Este bolão não está mais aberto.',
};
const PRIMARY = 'w-full font-bold';

/** Página de um bolão: o link que vai para o grupo. Compra sem conta, paga e só depois cria a senha. */
const PoolPage = () => {
  const { id = '' } = useParams();
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [pool, setPool] = useState<PoolWithType | null>(null);
  const [loading, setLoading] = useState(true);
  const [step, setStep] = useState<Step>('form');
  const [order, setOrder] = useState<GuestOrder | null>(null);
  const [form, setForm] = useState({ quantity: 1, name: '', cpf: '', phone: '', accepted: false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [timeLeft, setTimeLeft] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const top = useRef<HTMLDivElement>(null);

  const loadPool = useCallback(async () => {
    if (!/^[0-9a-f-]{36}$/i.test(id)) { setLoading(false); return; }
    const { data } = await supabase.from('pools').select('*, lottery_types(*)').eq('id', id).maybeSingle();
    setPool(data as PoolWithType | null);
    setLoading(false);
  }, [id]);
  useEffect(() => { loadPool(); }, [loadPool]);

  const check = useCallback(async (o: GuestOrder) => {
    const { ok, data } = await callFunction('asaas-check-status', { payment_id: o.paymentId, guest_token: o.token });
    if (!ok) return;
    if (data.status === 'paid') { clearReferral(); setStep((s) => (s === 'login' ? s : 'password')); loadPool(); }
    else if (data.status === 'review') setStep('review');
    else if (data.status === 'expired') { setStep('expired'); saveOrder({ ...o, qrCode: undefined, qrCodeImage: undefined }); }
  }, [loadPool]);

  // Voltou para a página no mesmo aparelho: continua de onde parou
  useEffect(() => {
    const saved = readOrder();
    if (saved?.poolId !== id || !saved.qrCode) return;
    setOrder(saved); setStep('pix'); check(saved);
  }, [id, check]);

  useEffect(() => {
    if (step !== 'pix' || !order) return;
    const poll = setInterval(() => check(order), 5000);
    const back = () => { if (!document.hidden) check(order); }; // voltou do app do banco
    document.addEventListener('visibilitychange', back);
    let asked = false;
    const tick = () => {
      const left = new Date(order.expiresAt).getTime() - Date.now();
      setTimeLeft(left > 0 ? `${Math.floor(left / 60000)}:${String(Math.floor(left / 1000) % 60).padStart(2, '0')}` : '0:00');
      if (left <= 0 && !asked) { asked = true; check(order); }
    };
    tick();
    const clock = setInterval(tick, 1000);
    return () => { clearInterval(poll); clearInterval(clock); document.removeEventListener('visibilitychange', back); };
  }, [step, order, check]);

  useEffect(() => { if (step !== 'form') top.current?.scrollIntoView({ block: 'start' }); }, [step]);

  if (loading || authLoading) return <div className="min-h-screen bg-background"><Header /><div className="mx-auto mt-6 h-96 max-w-lg animate-pulse rounded-2xl bg-card" /></div>;
  if (!pool) return (
    <div className="min-h-screen bg-background"><Header />
      <div className="mx-auto max-w-lg px-4 py-16 text-center">
        <h1 className="font-display text-xl font-bold text-foreground">Este bolão não está disponível</h1>
        <p className="mt-2 text-muted-foreground">O link pode estar errado ou o bolão foi retirado.</p>
        <Link to="/"><Button className="mt-6 bg-gradient-green text-primary-foreground">Ver bolões abertos</Button></Link>
      </div>
    </div>
  );

  const left = pool.unlimited_quotas ? 50 : Math.max(0, pool.total_quotas - (pool.sold_quotas ?? 0));
  const max = Math.min(50, Math.max(1, left));
  const deadline = pool.draw_date ? new Date(pool.draw_date).getTime() - SALES_CLOSE_BEFORE : null;
  const closed = pool.status !== 'open' || left === 0 || (deadline !== null && Date.now() >= deadline);
  const setQuantity = (n: number) => setForm((f) => ({ ...f, quantity: Math.min(max, Math.max(1, n || 1)) }));
  const lotteryName = pool.lottery_types?.name ?? '';

  const pay = async (e: React.FormEvent) => {
    e.preventDefault();
    const found: Record<string, string> = {};
    if (form.name.trim().split(/\s+/).length < 2) found.name = 'Informe nome e sobrenome.';
    if (!validCpf(form.cpf)) found.cpf = 'CPF inválido. Confira os números.';
    if (onlyDigits(form.phone).length < 10) found.phone = 'Informe o DDD e o número.';
    if (!form.accepted) found.accepted = 'Marque para continuar.';
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) { document.getElementById(first === 'accepted' ? 'accept-buy-terms' : `buy-${first}`)?.focus(); return; }

    setBusy(true);
    const { ok, data } = await callFunction('asaas-create-charge', {
      pool_id: pool.id, quantity: form.quantity,
      guest: { name: form.name, cpf: form.cpf, phone: form.phone, accepted: form.accepted, token: readOrder()?.token, ref: savedReferral() },
    });
    setBusy(false);
    if (!ok || !data.qr_code) {
      const text = String(data.error ?? '');
      const known = Object.keys(MESSAGES).find((k) => text.includes(k));
      const friendly = known ? MESSAGES[known] : /^[A-ZÀ-Ú][^:{]*\.$|\. /.test(text) ? text : 'Não foi possível gerar o PIX agora. Tente de novo em instantes.';
      toast({ title: 'Não deu certo', description: friendly, variant: 'destructive' });
      return;
    }
    const created: GuestOrder = {
      token: data.guest_token, paymentId: data.payment_id, poolId: pool.id, cpf: onlyDigits(form.cpf), quantity: form.quantity,
      total: Number(data.total_amount), qrCode: data.qr_code, qrCodeImage: data.qr_code_image ?? undefined, expiresAt: data.expires_at,
    };
    saveOrder(created); setOrder(created); setStep('pix');
  };

  const finish = () => { saveOrder(null); toast({ title: 'Tudo certo!', description: 'Suas cotas estão em Meus Bolões.' }); navigate('/dashboard', { replace: true }); };

  const createPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order) return;
    if (password.length < 6) { setErrors({ password: 'Use pelo menos 6 caracteres.' }); return; }
    setErrors({}); setBusy(true);
    const { ok, data } = await callFunction('whatsapp-reset-password', { action: 'create_password', guest_token: order.token, password });
    if (ok) {
      if (data.session) { await supabase.auth.setSession(data.session); setBusy(false); finish(); }
      else { setBusy(false); saveOrder(null); navigate('/login'); }
      return;
    }
    setBusy(false);
    if (data.has_account) { setPassword(''); setStep('login'); return; }
    setErrors({ password: data.error });
  };

  const login = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order) return;
    setBusy(true);
    const { error } = await loginWithCpf(order.cpf, password, order.token);
    setBusy(false);
    if (error) setErrors({ password: error.message }); else finish();
  };

  const copy = async () => {
    await navigator.clipboard.writeText(order?.qrCode ?? '');
    setCopied(true); setTimeout(() => setCopied(false), 3000);
  };

  const field = (name: 'name' | 'cpf' | 'phone', label: string, props: React.ComponentProps<typeof Input>, mask = (v: string) => v) => (
    <div className="space-y-1.5">
      <Label htmlFor={`buy-${name}`}>{label}</Label>
      <Input id={`buy-${name}`} className="h-12 text-base" value={form[name]} aria-invalid={!!errors[name]} aria-describedby={errors[name] ? `err-${name}` : undefined}
        onChange={(e) => { const v = mask(e.target.value); setForm((f) => ({ ...f, [name]: v })); setErrors((x) => ({ ...x, [name]: '' })); }} {...props} />
      {errors[name] && <p id={`err-${name}`} className="text-sm text-destructive">{errors[name]}</p>}
    </div>
  );
  const passwordField = (label: string, auto: string) => (
    <div className="space-y-1.5">
      <Label htmlFor="buy-password">{label}</Label>
      <Input id="buy-password" type="password" autoComplete={auto} className="h-12 text-base" value={password} onChange={(e) => setPassword(e.target.value)} />
      {errors.password && <p className="text-sm text-destructive" role="alert">{errors.password}</p>}
    </div>
  );
  const quotas = (n: number) => `${n} ${n === 1 ? 'cota' : 'cotas'}`;

  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <div ref={top} className="scroll-mt-16 text-white" style={{ background: lotteryColor(lotteryName) }}>
        <div className={`mx-auto max-w-lg px-4 pt-5 ${step === 'form' ? 'pb-16' : 'pb-14'}`}>
          <p className="font-semibold text-white/90">{lotteryName}</p>
          <h1 className="text-2xl font-extrabold leading-tight">{pool.title}</h1>
          {step === 'form' && (
            <>
              {Number(pool.prize_amount) > 0 && <p className="mt-3 text-sm text-white/90">Prêmio estimado <span className="block font-display text-4xl font-extrabold leading-tight text-white">{formatPrize(Number(pool.prize_amount))}</span></p>}
              <p className="mt-2 flex items-start gap-1.5 text-sm text-white/90">
                <Clock className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  {closed ? (left === 0 ? 'Todas as cotas foram vendidas' : 'Vendas encerradas') : deadline ? `Compre até ${new Date(deadline).toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }).replace('.,', ',')}` : 'Sorteio com data a definir'}
                  {!closed && !pool.unlimited_quotas && <span className="block">{left} {left === 1 ? 'cota disponível' : 'cotas disponíveis'}</span>}
                </span>
              </p>
            </>
          )}
        </div>
      </div>
      <main className="mx-auto -mt-10 w-full max-w-lg flex-1 space-y-4 px-4 pb-10">
        {step === 'form' && closed && <div className="rounded-2xl bg-card p-4 shadow-md shadow-mata/10"><p className="mb-4 font-semibold text-foreground">Este bolão não aceita mais compras.</p><Link to="/"><Button size="lg" className={PRIMARY}>Ver bolões abertos</Button></Link></div>}

        {step === 'form' && !closed && user && (
          <div className="rounded-2xl bg-card p-4 shadow-md shadow-mata/10">
            <p className="mb-4 text-muted-foreground">Cota <span className="block font-display text-3xl font-extrabold leading-tight text-foreground">{brl(pool.price_per_quota)}</span></p>
            <Button size="lg" className={PRIMARY} onClick={() => setDialogOpen(true)}>Comprar cota</Button>
          </div>
        )}

        {step === 'form' && !closed && !user && (
          <form onSubmit={pay} noValidate className="space-y-5 rounded-2xl bg-card p-4 shadow-md shadow-mata/10">
            <div>
              <Label htmlFor="buy-quantity">Quantas cotas? <span className="font-normal text-muted-foreground">{brl(pool.price_per_quota)} cada</span></Label>
              <div className="mt-2 flex items-center gap-2">
                <Button type="button" variant="outline" size="icon" className="h-12 w-12" aria-label="Menos uma cota" disabled={form.quantity <= 1} onClick={() => setQuantity(form.quantity - 1)}><Minus className="h-5 w-5" /></Button>
                <Input id="buy-quantity" inputMode="numeric" className="h-12 w-20 text-center text-lg font-bold" value={form.quantity} onFocus={(e) => e.target.select()} onChange={(e) => setQuantity(parseInt(onlyDigits(e.target.value)))} />
                <Button type="button" variant="outline" size="icon" className="h-12 w-12" aria-label="Mais uma cota" disabled={form.quantity >= max} onClick={() => setQuantity(form.quantity + 1)}><Plus className="h-5 w-5" /></Button>
                <p className="ml-auto text-right font-display text-xl font-bold text-foreground" aria-live="polite">{brl(form.quantity * pool.price_per_quota)}</p>
              </div>
            </div>
            {field('name', 'Nome completo', { autoComplete: 'name', maxLength: 120 })}
            {field('cpf', 'CPF', { inputMode: 'numeric', placeholder: '000.000.000-00' }, maskCpf)}
            {field('phone', 'WhatsApp', { type: 'tel', autoComplete: 'tel-national', placeholder: '(00) 00000-0000' }, maskPhone)}
            <p className="text-sm text-muted-foreground">O prêmio só é pago para uma chave PIX deste CPF.</p>
            <div>
              <BuyTerms accepted={form.accepted} onChange={(v) => { setForm((f) => ({ ...f, accepted: v })); setErrors((x) => ({ ...x, accepted: '' })); }} />
              {errors.accepted && <p className="text-sm text-destructive">{errors.accepted}</p>}
            </div>
            <Button type="submit" size="lg" disabled={busy} className={PRIMARY}>
              {busy ? <><Loader2 className="mr-2 h-5 w-5 animate-spin" /> Gerando PIX...</> : <><QrCode className="mr-2 h-5 w-5" /> Gerar PIX de {brl(form.quantity * pool.price_per_quota)}</>}
            </Button>
            <p className="text-center text-sm text-muted-foreground">Já tem conta? <Link to={`/login?pool=${pool.id}`} className="font-medium text-primary underline underline-offset-4">Entrar</Link></p>
          </form>
        )}

        {step === 'pix' && order && (
          <section className="space-y-4 rounded-2xl bg-card p-4 shadow-md shadow-mata/10 text-center">
            <p className="text-muted-foreground">{quotas(order.quantity)}<span className="block font-display text-3xl font-bold text-foreground">{brl(order.total)}</span></p>
            <p className="text-sm text-foreground">Cotas reservadas por <strong className="tabular-nums">{timeLeft}</strong></p>
            <Button size="lg" onClick={copy} className={PRIMARY}>{copied ? <Check className="mr-2 h-5 w-5" /> : <Copy className="mr-2 h-5 w-5" />}{copied ? 'Código copiado' : 'Copiar código PIX'}</Button>
            <p className="text-sm text-muted-foreground">No app do banco, escolha PIX Copia e Cola e cole o código. Depois volte para esta página.</p>
            {order.qrCodeImage && <img src={order.qrCodeImage} alt="QR Code do PIX" className="mx-auto h-52 w-52 rounded-xl bg-white p-3" />}
            <p className="flex items-center justify-center gap-2 text-sm text-muted-foreground" role="status"><Loader2 className="h-4 w-4 animate-spin" /> Aguardando o pagamento</p>
          </section>
        )}

        {(step === 'password' || step === 'login') && order && (
          <section className="space-y-5 rounded-2xl bg-card p-4 shadow-md shadow-mata/10">
            <div className="text-center">
              <CheckCircle2 className="mx-auto h-12 w-12 text-primary" />
              <h2 className="mt-2 font-display text-2xl font-bold text-foreground">{order.quantity === 1 ? 'Cota garantida!' : 'Cotas garantidas!'}</h2>
              <p className="mt-1 text-muted-foreground">Pagamento confirmado: {quotas(order.quantity)} no seu nome.</p>
            </div>
            {step === 'password' ? (
              <form onSubmit={createPassword} className="space-y-4">
                <p className="text-sm text-foreground">Crie uma senha para acompanhar o resultado e receber prêmios. Você vai entrar com o CPF {maskCpf(order.cpf)}.</p>
                <input type="text" autoComplete="username" value={order.cpf} readOnly hidden />
                {passwordField('Crie sua senha', 'new-password')}
                <Button type="submit" size="lg" disabled={busy} className={PRIMARY}>{busy ? 'Criando...' : 'Criar senha e ver minhas cotas'}</Button>
              </form>
            ) : (
              <form onSubmit={login} className="space-y-4">
                <p className="text-sm text-foreground">O CPF {maskCpf(order.cpf)} já tem conta. Entre para juntar estas cotas às suas.</p>
                <input type="text" autoComplete="username" value={order.cpf} readOnly hidden />
                {passwordField('Sua senha', 'current-password')}
                <Button type="submit" size="lg" disabled={busy} className={PRIMARY}>{busy ? 'Entrando...' : 'Entrar e juntar as cotas'}</Button>
              </form>
            )}
            <p className="text-center text-sm text-muted-foreground">Pode fazer isso depois: suas cotas já estão registradas. Volte a este link neste aparelho.</p>
          </section>
        )}

        {step === 'expired' && (
          <section className="space-y-4 rounded-2xl bg-card p-6 shadow-md shadow-mata/10 text-center">
            <h2 className="font-display text-xl font-bold text-foreground">O prazo do PIX acabou</h2>
            <p className="text-muted-foreground">Nada foi cobrado. Gere um PIX novo para reservar suas cotas.</p>
            <Button size="lg" className={PRIMARY} onClick={() => { setOrder(null); setStep('form'); loadPool(); }}>Tentar de novo</Button>
          </section>
        )}

        {step === 'review' && (
          <section className="space-y-2 rounded-2xl bg-card p-6 shadow-md shadow-mata/10 text-center">
            <h2 className="font-display text-xl font-bold text-foreground">Pagamento em análise</h2>
            <p className="text-muted-foreground">Recebemos seu PIX, mas as cotas não puderam ser registradas automaticamente. Não pague de novo: vamos falar com você pelo telefone informado.</p>
          </section>
        )}
        {step === 'form' && <div className="rounded-2xl bg-card px-4 py-1 empty:hidden"><PoolGames pool={pool} lotteryName={lotteryName} /></div>}
      </main>
      <Footer />
      <BuyQuotaDialog pool={pool} open={dialogOpen} onClose={() => setDialogOpen(false)} onSuccess={loadPool} />
    </div>
  );
};

export default PoolPage;
