import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';
import { Copy, Check, Share2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { myReferralCode } from '@/lib/referral';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const ReferralSection = () => {
  const { user } = useAuth();
  const { toast } = useToast();
  const [referralCode, setReferralCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [stats, setStats] = useState({ total: 0, rewarded: 0 });

  useEffect(() => {
    if (!user) return;

    const fetchData = async () => {
      setReferralCode(await myReferralCode(user.id));
      const [friends, rewards] = await Promise.all([
        supabase.from('referrals').select('id', { count: 'exact', head: true }).eq('referrer_id', user.id),
        supabase.from('referral_rewards').select('id', { count: 'exact', head: true }).eq('referrer_id', user.id),
      ]);
      setStats({ total: friends.count ?? 0, rewarded: rewards.count ?? 0 });
    };

    fetchData();
  }, [user]);

  const referralLink = `${window.location.origin}/?ref=${referralCode}`;

  const handleCopy = () => {
    navigator.clipboard.writeText(referralLink);
    setCopied(true);
    toast({ title: 'Link copiado!', description: 'Compartilhe com seus amigos.' });
    setTimeout(() => setCopied(false), 3000);
  };

  const handleShare = async () => {
    const text = `🍀 Participe dos bolões do Sorte Compartilhada pelo meu link. Você escolhe as cotas, paga por PIX e acompanha os jogos:\n\n${referralLink}`;

    if (navigator.share) {
      try {
        await navigator.share({ title: 'Sorte Compartilhada - Indicação', text });
      } catch {
        handleCopy();
      }
    } else {
      handleCopy();
    }
  };

  if (!referralCode) return null;

  return (
    <section className="grid gap-5 rounded-2xl bg-card p-5 md:grid-cols-2 md:gap-10 md:p-8">
      <div>
        <h2 className="text-2xl font-extrabold text-foreground">Indique um amigo e ganhe uma cota</h2>
        <p className="mt-2 leading-relaxed text-muted-foreground">Quando seu amigo comprar cotas pelo seu link, você ganha 1 cota grátis do mesmo sorteio. Vale para quem nunca comprou aqui. <Link to="/faq#indicacao" className="font-semibold text-primary underline underline-offset-4">Ver as regras</Link></p>
        <dl className="mt-4 flex gap-10">
          <div><dt className="text-sm text-muted-foreground">Amigos indicados</dt><dd className="font-display text-2xl font-extrabold text-foreground">{stats.total}</dd></div>
          <div><dt className="text-sm text-muted-foreground">Cotas ganhas</dt><dd className="font-display text-2xl font-extrabold text-primary">{stats.rewarded}</dd></div>
        </dl>
      </div>
      <div className="flex flex-col justify-center gap-3">
        <label htmlFor="referral-link" className="text-sm font-semibold text-foreground">Seu link</label>
        <div className="flex gap-2">
          <Input id="referral-link" readOnly value={referralLink} className="h-12 text-sm" onFocus={(e) => e.target.select()} />
          <Button variant="outline" size="icon" className="h-12 w-12 shrink-0" aria-label="Copiar link" onClick={handleCopy}>{copied ? <Check className="h-5 w-5 text-primary" /> : <Copy className="h-5 w-5" />}</Button>
        </div>
        <Button size="lg" onClick={handleShare} className="font-bold"><Share2 className="h-5 w-5" /> Enviar para um amigo</Button>
      </div>
    </section>
  );
};

export default ReferralSection;
