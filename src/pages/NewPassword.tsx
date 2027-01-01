import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Header from '@/components/Header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { callFunction } from '@/lib/guest';

/** Aberta pelo link de uso único que o administrador envia. O código vem depois do # para não ficar em registros. */
const NewPassword = () => {
  const [token] = useState(() => window.location.hash.slice(1));
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const { toast } = useToast();
  const valid = /^[0-9a-f]{64}$/.test(token);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 6) return setError('Use pelo menos 6 caracteres.');
    setError(''); setBusy(true);
    const { ok, data } = await callFunction('whatsapp-reset-password', { action: 'use_link', token, password });
    if (!ok) { setBusy(false); return setError(data.error ?? 'Não foi possível salvar agora.'); }
    await supabase.auth.signOut({ scope: 'local' });
    if (data.session) await supabase.auth.setSession(data.session);
    toast({ title: 'Senha salva', description: 'Nas próximas vezes, entre com o CPF e esta senha.' });
    navigate(data.session ? '/dashboard' : '/login', { replace: true });
  };

  return (
    <div className="min-h-screen bg-background">
      <Header />
      <main className="mx-auto max-w-md px-4 py-10">
        <section className="space-y-4 rounded-2xl border border-border bg-card p-5">
          <h1 className="font-display text-2xl font-bold text-foreground">{valid ? 'Escolha sua senha' : 'Link incompleto'}</h1>
          {valid ? (
            <form onSubmit={submit} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="new-password">Nova senha</Label>
                <Input id="new-password" type={show ? 'text' : 'password'} autoComplete="new-password" className="h-12 bg-muted text-base" value={password} onChange={(e) => { setPassword(e.target.value); setError(''); }} />
                <button type="button" onClick={() => setShow(!show)} className="min-h-10 text-sm font-medium text-primary underline underline-offset-4">{show ? 'Ocultar senha' : 'Mostrar senha'}</button>
                {error && <p className="text-sm text-red-400" role="alert">{error}</p>}
              </div>
              <Button type="submit" size="lg" disabled={busy} className="w-full bg-gradient-green font-semibold text-primary-foreground">{busy ? 'Salvando...' : 'Salvar e entrar'}</Button>
            </form>
          ) : (
            <>
              <p className="text-muted-foreground">Abra de novo o link que você recebeu no WhatsApp ou peça outro.</p>
              <Link to="/login" className="block"><Button variant="outline" size="lg" className="w-full">Ir para o login</Button></Link>
            </>
          )}
        </section>
      </main>
    </div>
  );
};

export default NewPassword;
