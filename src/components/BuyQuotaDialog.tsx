import { brl } from '@/lib/money';
import { useState, useEffect, useRef } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Minus, Plus, Copy, Check, Loader2, QrCode, Clock } from 'lucide-react';
import { Tables } from '@/integrations/supabase/types';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';

interface BuyQuotaDialogProps {
  pool: (Tables<'pools'> & { lottery_types: Tables<'lottery_types'> | null }) | null;
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
  /** cobrança já criada, para reabrir o QR Code */
  resume?: PendingPix | null;
}

export type PendingPix = Pick<Tables<'pix_payments'>, 'id' | 'quantity' | 'total_amount' | 'qr_code' | 'qr_code_image' | 'expires_at'>;

type PixState = {
  step: 'form' | 'pix' | 'success' | 'error' | 'expired' | 'review';
  paymentId?: string;
  qrCode?: string;
  qrCodeImage?: string;
  totalAmount?: number;
  expiresAt?: string;
};

const BuyQuotaDialog = ({ pool, open, onClose, onSuccess, resume }: BuyQuotaDialogProps) => {
  const [quantity, setQuantity] = useState(1);
  const [buyer, setBuyer] = useState({ name: '', cpf: '' });
  const [editBuyer, setEditBuyer] = useState(false);
  const [showTerms, setShowTerms] = useState(false);
  const [loading, setLoading] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [copied, setCopied] = useState(false);
  const [pixState, setPixState] = useState<PixState>({ step: 'form' });
  const [timeLeft, setTimeLeft] = useState('');
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const { user } = useAuth();
  const { toast } = useToast();

  const total = pool ? quantity * pool.price_per_quota : 0;
  const left = pool && !pool.unlimited_quotas ? Math.max(0, pool.total_quotas - (pool.sold_quotas ?? 0)) : 1000;
  const maxQuantity = Math.min(1000, Math.max(1, left));
  const changeQuantity = (n: number) => setQuantity(Math.min(maxQuantity, Math.max(1, n || 1)));
  const cpfDigits = buyer.cpf.replace(/\D/g, '');
  const maskedCpf = `***.${cpfDigits.slice(3, 6)}.${cpfDigits.slice(6, 9)}-**`;

  // Nome e CPF vêm do cadastro
  useEffect(() => {
    if (!open || !user) return;
    supabase.from('profiles').select('full_name, cpf').eq('user_id', user.id).single().then(({ data }) => {
      const name = data?.full_name ?? '', cpf = data?.cpf ?? '';
      setBuyer({ name, cpf });
      setEditBuyer(!name || cpf.replace(/\D/g, '').length !== 11);
    });
  }, [open, user]);

  // Reabre um PIX que ainda está no prazo
  useEffect(() => {
    if (!open || !resume) return;
    setQuantity(resume.quantity);
    setPixState({ step: 'pix', paymentId: resume.id, qrCode: resume.qr_code ?? undefined, qrCodeImage: resume.qr_code_image ?? undefined, totalAmount: Number(resume.total_amount), expiresAt: resume.expires_at });
    checkPayment(resume.id);
    startPolling(resume.id);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, resume]);

  // Cleanup polling on unmount or close
  useEffect(() => {
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  const checkPayment = async (paymentId: string) => {
    try {
      const { data: session } = await supabase.auth.getSession();
      const token = session?.session?.access_token;
      if (!token) return;

      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/asaas-check-status`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
            apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
          },
          body: JSON.stringify({ payment_id: paymentId }),
        }
      );

      const data = await response.json();

      if (data.status === 'paid') {
        setPixState(prev => ({ ...prev, step: 'success' }));
        if (pollRef.current) clearInterval(pollRef.current);
        toast({ 
          title: 'Pagamento confirmado! 🎉', 
          description: (
            <div className="space-y-1">
              <p>Suas cotas foram registradas com sucesso.</p>
              <a 
                href="https://chat.whatsapp.com/DuEM6vpNAVeELSP4wuIamg" 
                target="_blank" 
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[#25D366] font-semibold hover:underline mt-1"
              >
                📱 Entre na nossa comunidade do WhatsApp!
              </a>
            </div>
          ),
          duration: 10000,
        });
        onSuccess();
      } else if (data.status === 'expired') {
        setPixState(prev => ({ ...prev, step: 'expired' }));
        if (pollRef.current) clearInterval(pollRef.current);
      } else if (data.status === 'review') {
        setPixState(prev => ({ ...prev, step: 'review' }));
        if (pollRef.current) clearInterval(pollRef.current);
      }
    } catch (err) {
      console.error('Poll error:', err);
    }
  };

  const startPolling = (paymentId: string) => {
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = setInterval(() => checkPayment(paymentId), 5000);
  };

  // Timer countdown
  useEffect(() => {
    if (pixState.step !== 'pix' || !pixState.expiresAt) return;

    const interval = setInterval(() => {
      const now = new Date().getTime();
      const expires = new Date(pixState.expiresAt!).getTime();
      const diff = expires - now;

      if (diff <= 0) {
        setTimeLeft('Expirado');
        // Última consulta: confirma se foi pago no fim do prazo ou cancela a cobrança vencida
        if (pixState.paymentId) checkPayment(pixState.paymentId);
        setPixState(prev => ({ ...prev, step: 'expired' }));
        if (pollRef.current) clearInterval(pollRef.current);
        clearInterval(interval);
        return;
      }

      const minutes = Math.floor(diff / 60000);
      const seconds = Math.floor((diff % 60000) / 1000);
      setTimeLeft(`${minutes}:${seconds.toString().padStart(2, '0')}`);
    }, 1000);

    return () => clearInterval(interval);
  }, [pixState.step, pixState.expiresAt]);

  if (!pool) return null;

  const handleGeneratePix = async () => {
    if (!user) {
      toast({ title: 'Erro', description: 'Faça login para comprar cotas.', variant: 'destructive' });
      return;
    }
    if (!accepted) {
      toast({ title: 'Erro', description: 'Você precisa aceitar os termos para continuar.', variant: 'destructive' });
      return;
    }

    setLoading(true);
    try {
      const { data: session } = await supabase.auth.getSession();
      const token = session?.session?.access_token;

      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/asaas-create-charge`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
            apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
          },
          body: JSON.stringify({ pool_id: pool.id, quantity, method: 'PIX', name: buyer.name, cpfCnpj: buyer.cpf }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Erro ao gerar PIX');
      }

      setPixState({
        step: 'pix',
        paymentId: data.payment_id,
        qrCode: data.qr_code,
        qrCodeImage: data.qr_code_image,
        totalAmount: data.total_amount,
        expiresAt: data.expires_at,
      });

      // Start polling for payment confirmation
      startPolling(data.payment_id);
    } catch (err: any) {
      console.error('PIX error:', err);
      const messages: Record<string, string> = {
        'Insufficient quotas': 'Não há cotas suficientes. Diminua a quantidade ou aguarde: outras pessoas podem estar com cotas reservadas.',
        'Sales closed': 'As vendas deste bolão já encerraram.',
        'Pool unavailable': 'Este bolão não está mais aberto.',
      };
      const known = Object.keys(messages).find((k) => String(err.message).includes(k));
      toast({ title: 'Não deu certo', description: known ? messages[known] : 'Não foi possível gerar o PIX agora. Tente de novo em instantes.', variant: 'destructive' });
      setPixState({ step: 'form' });
    } finally {
      setLoading(false);
    }
  };

  const handleCopyPixCode = () => {
    if (pixState.qrCode) {
      navigator.clipboard.writeText(pixState.qrCode);
      setCopied(true);
      toast({ title: 'Código copiado!', description: 'Cole no app do seu banco.' });
      setTimeout(() => setCopied(false), 3000);
    }
  };

  const handleClose = () => {
    if (pollRef.current) clearInterval(pollRef.current);
    setPixState({ step: 'form' });
    setQuantity(1);
    setAccepted(false);
    setCopied(false);
    onClose();
  };

  // PIX success screen
  if (pixState.step === 'success') {
    return (
      <Dialog open={open} onOpenChange={(o) => { if (!o) handleClose(); }}>
        <DialogContent className="bg-card border-border w-[95vw] max-w-lg p-4 sm:p-6">
          <div className="text-center py-8 space-y-4">
            <div className="mx-auto w-16 h-16 rounded-full bg-green-500/20 flex items-center justify-center">
              <Check className="h-8 w-8 text-green-400" />
            </div>
            <h2 className="font-display text-xl font-bold text-foreground">Pagamento Confirmado!</h2>
            <p className="text-muted-foreground">{quantity === 1 ? 'Sua cota foi registrada' : `Suas ${quantity} cotas foram registradas`} com sucesso.</p>
            <Button onClick={handleClose} className="bg-gradient-green hover:opacity-90 text-primary-foreground">
              Fechar
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  if (pixState.step === 'review') return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) handleClose(); }}>
      <DialogContent className="bg-card border-border w-[95vw] max-w-lg p-8 text-center space-y-4">
        <Clock className="mx-auto h-9 w-9 text-primary" />
        <DialogTitle>Pagamento em análise</DialogTitle>
        <DialogDescription>
          Recebemos uma atualização do seu pagamento, mas as cotas não puderam ser registradas automaticamente.
          Não pague novamente: nossa equipe vai verificar e entrar em contato.
        </DialogDescription>
        <Button variant="outline" onClick={handleClose}>Fechar</Button>
      </DialogContent>
    </Dialog>
  );

  // PIX expired screen
  if (pixState.step === 'expired') {
    return (
      <Dialog open={open} onOpenChange={(o) => { if (!o) handleClose(); }}>
        <DialogContent className="bg-card border-border w-[95vw] max-w-lg p-4 sm:p-6">
          <div className="text-center py-8 space-y-4">
            <div className="mx-auto w-16 h-16 rounded-full bg-red-500/20 flex items-center justify-center">
              <Clock className="h-8 w-8 text-red-400" />
            </div>
            <h2 className="font-display text-xl font-bold text-foreground">PIX Expirado</h2>
            <p className="text-muted-foreground">O tempo para pagamento expirou. Gere um novo QR Code.</p>
            <div className="flex gap-2 justify-center">
              <Button variant="outline" onClick={handleClose}>Fechar</Button>
              <Button onClick={() => setPixState({ step: 'form' })} className="bg-gradient-green hover:opacity-90 text-primary-foreground">
                Tentar Novamente
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  // PIX QR Code screen
  if (pixState.step === 'pix') {
    return (
      <Dialog open={open} onOpenChange={(o) => { if (!o) handleClose(); }}>
        <DialogContent className="bg-card border-border w-[95vw] max-w-lg max-h-[90vh] overflow-y-auto p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle className="font-display text-lg sm:text-xl">Pagar com PIX</DialogTitle>
            <DialogDescription className="text-muted-foreground">
              Suas cotas ficam reservadas até o fim do prazo.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {/* Timer */}
            <div className="flex items-center justify-center gap-2 rounded-lg border border-primary/30 bg-primary/10 p-3">
              <Clock className="h-4 w-4 text-primary" />
              <span className="text-sm font-medium text-foreground">
                Expira em: <strong>{timeLeft}</strong>
              </span>
            </div>

            {/* Amount */}
            <div className="rounded-lg bg-muted p-3 text-center">
              <p className="text-xs text-muted-foreground">Valor a pagar</p>
              <p className="font-display font-bold text-2xl text-gradient-gold">
                {brl((pixState.totalAmount ?? total))}
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                {quantity} {quantity === 1 ? 'cota' : 'cotas'} • {pool.title}
              </p>
            </div>

            {/* No celular, copiar o código é o caminho principal */}
            {pixState.qrCode && (
              <Button size="lg" onClick={handleCopyPixCode} className="w-full bg-gradient-green font-display font-semibold text-primary-foreground hover:opacity-90">
                {copied ? <Check className="mr-2 h-5 w-5" /> : <Copy className="mr-2 h-5 w-5" />}
                {copied ? 'Código copiado' : 'Copiar código PIX'}
              </Button>
            )}
            <p className="text-center text-sm text-muted-foreground">No app do banco, escolha PIX Copia e Cola e cole o código. Ou leia o QR Code:</p>

            {/* QR Code Image */}
            {pixState.qrCodeImage && (
              <div className="flex justify-center">
                <div className="bg-white rounded-xl p-4">
                  <img
                    src={pixState.qrCodeImage}
                    alt="QR Code PIX"
                    className="w-48 h-48 sm:w-56 sm:h-56"
                  />
                </div>
              </div>
            )}

            {/* Polling indicator */}
            <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Aguardando confirmação do pagamento...</span>
            </div>

            <div className="pt-2 border-t border-border">
              <Button variant="outline" className="w-full" onClick={handleClose}>Fechar</Button>
              <p className="mt-2 text-center text-xs text-muted-foreground">Você pode fechar: este PIX continua em Meus Bolões até o prazo acabar.</p>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  // Form screen (default)
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) handleClose(); }}>
      <DialogContent className="flex max-h-[92vh] w-[95vw] max-w-lg flex-col gap-0 border-border bg-card p-0">
        <DialogHeader className="border-b border-border p-4 pr-12 text-left">
          <DialogTitle className="font-display text-lg leading-snug">{pool.title}</DialogTitle>
          <DialogDescription className="text-muted-foreground">{pool.lottery_types?.name} • {brl(pool.price_per_quota)} por cota</DialogDescription>
        </DialogHeader>

        <div className="flex-1 space-y-5 overflow-y-auto p-4">
          <div>
            <Label htmlFor="quota-quantity" className="text-sm">Quantas cotas?</Label>
            <div className="mt-2 flex items-center gap-2">
              <Button variant="outline" size="icon" className="h-12 w-12" aria-label="Menos uma cota" onClick={() => changeQuantity(quantity - 1)} disabled={quantity <= 1}><Minus className="h-5 w-5" /></Button>
              <Input id="quota-quantity" inputMode="numeric" value={quantity} onFocus={(e) => e.target.select()} onChange={(e) => changeQuantity(parseInt(e.target.value.replace(/\D/g, '')))} className="h-12 w-20 bg-muted text-center text-lg font-bold" />
              <Button variant="outline" size="icon" className="h-12 w-12" aria-label="Mais uma cota" onClick={() => changeQuantity(quantity + 1)} disabled={quantity >= maxQuantity}><Plus className="h-5 w-5" /></Button>
              {maxQuantity > 5 && <Button variant="outline" className="h-12" onClick={() => changeQuantity(quantity + 5)}>+5</Button>}
            </div>
            {!pool.unlimited_quotas && <p className="mt-2 text-xs text-muted-foreground">{left} {left === 1 ? 'cota disponível' : 'cotas disponíveis'}</p>}
          </div>

          {editBuyer ? (
            <div className="space-y-3">
              <div className="space-y-1.5"><Label htmlFor="buyer-name">Nome completo</Label><Input id="buyer-name" autoComplete="name" className="h-11 bg-muted" value={buyer.name} onChange={(e) => setBuyer({ ...buyer, name: e.target.value })} /></div>
              <div className="space-y-1.5"><Label htmlFor="buyer-cpf">CPF</Label><Input id="buyer-cpf" inputMode="numeric" maxLength={14} className="h-11 bg-muted" value={buyer.cpf} onChange={(e) => setBuyer({ ...buyer, cpf: e.target.value })} /></div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3 rounded-lg bg-muted/50 p-3 text-sm">
              <p className="min-w-0 truncate text-foreground">{buyer.name}<span className="block text-muted-foreground">CPF {maskedCpf}</span></p>
              <Button variant="ghost" size="sm" onClick={() => setEditBuyer(true)}>Alterar</Button>
            </div>
          )}

          <div className="space-y-3">
            <label htmlFor="accept-buy-terms" className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3">
              <Checkbox id="accept-buy-terms" checked={accepted} onCheckedChange={(v) => setAccepted(v === true)} className="mt-0.5 h-5 w-5" />
              <span className="text-sm leading-snug text-foreground">Li e aceito as regras: taxa de 10% sobre o prêmio, bolão não oficial da Caixa e impostos sobre prêmios altos.</span>
            </label>
            <button type="button" onClick={() => setShowTerms(!showTerms)} aria-expanded={showTerms} className="min-h-10 text-sm font-medium text-primary underline underline-offset-4">{showTerms ? 'Ocultar regras completas' : 'Ler regras completas'}</button>
            {showTerms && (
              <div className="space-y-2 rounded-lg border border-border p-3 text-sm leading-relaxed text-muted-foreground">
                <p>
                  Ao efetuar o pagamento da cota, o participante declara ciência e aceitação plena destas regras,
                  constituindo acordo consensual e informal, independente da Caixa Econômica Federal, regido pela
                  liberdade contratual (art. 421 e ss. do Código Civil) e boa-fé objetiva (art. 422 do CC).
                  Este bolão não é oficial da Caixa.
                </p>
                <p>10% do prêmio será destinado à plataforma como taxa de administração. O valor do prêmio por cota apresentado já considera esse desconto.</p>
                <p>Pagamento de prêmio acima de 2.500 UFESP (R$ 96 mil em 2026) incidirá ITCMD de 4% + 1% de assessoria jurídica.</p>
              </div>
            )}
          </div>
        </div>

        {/* Total e botão sempre à vista */}
        <div className="border-t border-border p-4">
          <p className="mb-3 flex items-baseline justify-between text-sm text-muted-foreground">
            {quantity} {quantity === 1 ? 'cota' : 'cotas'} <span className="font-display text-2xl font-bold text-foreground">{brl(total)}</span>
          </p>
          <Button size="lg" onClick={handleGeneratePix} disabled={loading || !accepted || !buyer.name.trim() || cpfDigits.length !== 11} className="w-full bg-gradient-green font-display font-semibold text-primary-foreground hover:opacity-90">
            {loading ? <><Loader2 className="mr-2 h-5 w-5 animate-spin" /> Gerando PIX...</> : <><QrCode className="mr-2 h-5 w-5" /> Pagar com PIX</>}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default BuyQuotaDialog;
