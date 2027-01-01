import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';
import { Copy, Check, Share2 } from 'lucide-react';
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
      // Get referral code
      const { data: profile } = await supabase
        .from('profiles')
        .select('referral_code')
        .eq('user_id', user.id)
        .single();

      if (profile?.referral_code) {
        setReferralCode(profile.referral_code);
      }

      // Get referral stats
      const { data: referrals } = await supabase
        .from('referrals')
        .select('id, status')
        .eq('referrer_id', user.id);

      if (referrals) {
        setStats({
          total: referrals.length,
          rewarded: referrals.filter(r => r.status === 'rewarded').length,
        });
      }
    };

    fetchData();
  }, [user]);

  const referralLink = `https://sortecompartilhada.com.br/login?mode=register&ref=${referralCode}`;

  const handleCopy = () => {
    navigator.clipboard.writeText(referralLink);
    setCopied(true);
    toast({ title: 'Link copiado!', description: 'Compartilhe com seus amigos.' });
    setTimeout(() => setCopied(false), 3000);
  };

  const handleShare = async () => {
    const text = `🎰 Participe dos melhores bolões de loteria! Use meu link e quando você comprar, eu ganho 1 cota grátis do mesmo sorteio!\n\n${referralLink}`;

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
        <p className="mt-2 leading-relaxed text-muted-foreground">Quando seu amigo criar a conta pelo seu link e comprar cotas, você ganha 1 cota grátis do mesmo sorteio.</p>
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
