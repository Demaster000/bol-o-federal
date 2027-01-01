import { useState, useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';
import { Eye, EyeOff, LogIn, UserPlus, Gift, MessageCircle } from 'lucide-react';
import ForgotPasswordDialog from '@/components/ForgotPasswordDialog';
import { loginWithCpf } from '@/lib/guest';
import { savedReferral } from '@/lib/referral';
import logo from '@/assets/logo-menu.png';
import Clover from '@/components/Clover';

const Login = () => {
  const [searchParams] = useSearchParams();
  const initialMode = (searchParams.get('mode') as 'login' | 'register') || 'login';
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [cpf, setCpf] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const { signIn, signUp, user, loading: authLoading } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  // Get redirect URL and referral code from query params
  const redirectUrl = searchParams.get('redirect') || '/';
  const poolId = searchParams.get('pool');
  const refCode = searchParams.get('ref') ?? savedReferral();

  // Redirect if already logged in
  useEffect(() => {
    if (!authLoading && user) {
      if (poolId) {
        navigate(`/?pool=${poolId}`, { replace: true });
      } else {
        navigate('/dashboard', { replace: true });
      }
    }
  }, [user, authLoading, navigate, poolId]);

  // Build the redirect URL preserving the pool parameter
  const getRedirectUrl = () => {
    if (poolId) {
      return `/?pool=${poolId}`;
    }
    return redirectUrl;
  };

  const handleForgotPassword = () => {
    setResetDialogOpen(true);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    const { error } = email.includes('@') ? await signIn(email, password) : await loginWithCpf(email, password);
    setLoading(false);
    if (error) {
      const msg = error.message?.includes('Email not confirmed')
        ? 'Email ainda não confirmado. Verifique sua caixa de entrada.'
        : email.includes('@') ? 'E-mail ou senha incorretos.' : error.message;
      toast({ title: 'Erro', description: msg, variant: 'destructive' });
    } else {
      toast({ title: 'Bem-vindo!', description: 'Login realizado com sucesso.' });
      navigate(getRedirectUrl());
    }
  };

  const formatCpf = (value: string) => {
    const digits = value.replace(/\D/g, '').slice(0, 11);
    return digits
      .replace(/(\d{3})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d)/, '$1.$2')
      .replace(/(\d{3})(\d{1,2})$/, '$1-$2');
  };

  const validateCpf = (cpf: string): boolean => {
    const digits = cpf.replace(/\D/g, '');
    if (digits.length !== 11) return false;
    if (/^(\d)\1{10}$/.test(digits)) return false;
    let sum = 0;
    for (let i = 0; i < 9; i++) sum += parseInt(digits[i]) * (10 - i);
    let rest = (sum * 10) % 11;
    if (rest === 10) rest = 0;
    if (rest !== parseInt(digits[9])) return false;
    sum = 0;
    for (let i = 0; i < 10; i++) sum += parseInt(digits[i]) * (11 - i);
    rest = (sum * 10) % 11;
    if (rest === 10) rest = 0;
    return rest === parseInt(digits[10]);
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!validateCpf(cpf)) {
      toast({ title: 'Erro', description: 'CPF inválido. Verifique e tente novamente.', variant: 'destructive' });
      return;
    }
    
    if (!fullName.trim()) {
      toast({ title: 'Erro', description: 'Por favor, insira seu nome completo.', variant: 'destructive' });
      return;
    }

    if (password.length < 6) {
      toast({ title: 'Erro', description: 'A senha deve ter pelo menos 6 caracteres.', variant: 'destructive' });
      return;
    }

    if (password !== confirmPassword) {
      toast({ title: 'Erro', description: 'As senhas não conferem.', variant: 'destructive' });
      return;
    }

    setLoading(true);
    const { error } = await signUp(email, password, fullName, phone, cpf, refCode || undefined);
    setLoading(false);
    
    if (error) {
      toast({ title: 'Não deu certo', description: /already registered/i.test(error.message) ? 'Este e-mail já tem conta. Use a aba Entrar.' : 'Não foi possível criar a conta. Se este CPF ou WhatsApp já tem cadastro, use a aba Entrar.', variant: 'destructive' });
    } else {
      toast({ 
        title: 'Bem-vindo!', 
        description: 'Sua conta foi criada com sucesso. Você será redirecionado em breve.' 
      });
      // Aguardar um pouco para o usuário ver a mensagem, depois redirecionar
      setTimeout(() => {
        navigate(getRedirectUrl());
      }, 1500);
    }
  };

  return (
    <div className="on-mata relative flex min-h-screen items-center justify-center overflow-hidden bg-mata px-4 py-8">
      <Clover className="pointer-events-none absolute -right-40 -top-32 hidden w-[36rem] opacity-25 md:block" />
      <Clover className="pointer-events-none absolute -bottom-40 -left-40 hidden w-[36rem] opacity-25 md:block" />
      <div className="relative w-full max-w-md space-y-5">
        <div className="text-center text-white">
          <Link to="/" className="inline-block"><img src={logo} alt="Sorte Compartilhada, ir para o início" className="h-28 w-auto" /></Link>
          <h1 className="mt-3 text-3xl font-extrabold">{mode === 'login' ? 'Entrar na sua conta' : 'Criar conta'}</h1>
          <p className="mt-1 text-white/85">
            {mode === 'login'
              ? (poolId ? 'Entre para comprar com os dados do seu cadastro.' : 'Veja suas cotas, resultados e prêmios.')
              : 'Acompanhe suas cotas e ganhe indicando amigos.'}
          </p>
        </div>

        {/* Referral alert */}
        {refCode && mode === 'register' && (
          <div className="rounded-xl bg-secondary p-4 flex gap-3">
            <Gift className="h-5 w-5 text-secondary-foreground flex-shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="font-bold text-secondary-foreground">Você foi indicado</p>
              <p className="text-sm text-secondary-foreground mt-1">
                Quando você comprar cotas, quem te indicou ganha 1 cota grátis do mesmo sorteio.
              </p>
            </div>
          </div>
        )}

        {/* Mode Toggle */}
        <div className="flex gap-1 rounded-xl bg-white/10 p-1">
          <button
            onClick={() => setMode('login')}
            className={`flex-1 flex items-center justify-center gap-2 min-h-11 px-3 rounded-lg font-semibold ${
              mode === 'login'
                ? 'bg-white text-foreground'
                : 'text-white/85 hover:text-white'
            }`}
          >
            <LogIn className="h-4 w-4" />
            Entrar
          </button>
          <button
            onClick={() => setMode('register')}
            className={`flex-1 flex items-center justify-center gap-2 min-h-11 px-3 rounded-lg font-semibold ${
              mode === 'register'
                ? 'bg-white text-foreground'
                : 'text-white/85 hover:text-white'
            }`}
          >
            <UserPlus className="h-4 w-4" />
            Criar conta
          </button>
        </div>

        {/* Forms */}
        <div className="rounded-2xl bg-card p-5 sm:p-6 space-y-4">
          {mode === 'login' ? (
            <form onSubmit={handleLogin} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="login-email">CPF ou e-mail</Label>
                <Input
                  id="login-email"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  placeholder="000.000.000-00"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className="h-12"
                  disabled={loading}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="login-password">Senha</Label>
                <div className="relative">
                  <Input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    className="h-12 pr-12"
                    disabled={loading}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label="Mostrar ou ocultar a senha"
                    className="absolute right-0 top-0 flex h-12 w-12 items-center justify-center text-muted-foreground hover:text-foreground"
                    disabled={loading}
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>
              <Button 
                type="submit" 
                disabled={loading} 
                size="lg" className="w-full font-bold"
              >
                {loading ? 'Entrando...' : 'Entrar'}
              </Button>
              <button
                type="button"
                onClick={handleForgotPassword}
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 text-sm font-semibold text-primary hover:underline transition-colors py-2"
              >
                <MessageCircle className="h-4 w-4" />
                Esqueci minha senha
              </button>
            </form>
          ) : (
            <form onSubmit={handleRegister} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="register-cpf">CPF</Label>
                <Input
                  id="register-cpf"
                  placeholder="000.000.000-00"
                  value={cpf}
                  onChange={(e) => setCpf(formatCpf(e.target.value))}
                  maxLength={14}
                  required
                  className="h-12"
                  disabled={loading}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="register-name">Nome completo</Label>
                <Input
                  id="register-name"
                  placeholder="Seu nome (conforme documento)"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                  className="h-12"
                  disabled={loading}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="register-phone">WhatsApp</Label>
                <Input
                  id="register-phone"
                  placeholder="(00) 00000-0000"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  required
                  className="h-12"
                  disabled={loading}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="register-email">E-mail</Label>
                <Input
                  id="register-email"
                  type="email"
                  placeholder="seu@email.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className="h-12"
                  disabled={loading}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="register-password">Senha</Label>
                <div className="relative">
                  <Input
                    id="register-password"
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Mínimo 6 caracteres"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    className="h-12 pr-12"
                    disabled={loading}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label="Mostrar ou ocultar a senha"
                    className="absolute right-0 top-0 flex h-12 w-12 items-center justify-center text-muted-foreground hover:text-foreground"
                    disabled={loading}
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="register-confirm-password">Confirmar senha</Label>
                <div className="relative">
                  <Input
                    id="register-confirm-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    placeholder="Confirme sua senha"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    required
                    className="h-12 pr-12"
                    disabled={loading}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    aria-label="Mostrar ou ocultar a senha"
                    className="absolute right-0 top-0 flex h-12 w-12 items-center justify-center text-muted-foreground hover:text-foreground"
                    disabled={loading}
                  >
                    {showConfirmPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>
              <p className="text-xs text-muted-foreground mt-2 text-center">
                Os prêmios só são pagos para uma chave PIX <strong>no nome do titular</strong> do cadastro.
              </p>
              <Button 
                type="submit" 
                disabled={loading} 
                size="lg" className="w-full font-bold"
              >
                {loading ? 'Criando...' : 'Criar conta'}
              </Button>
            </form>
          )}
        </div>

        {/* Info Text */}
        <p className="text-center text-sm text-white/85">
          {mode === 'login' 
            ? 'Não precisa de conta para comprar. Escolha um bolão e pague por PIX.'
            : 'Comprou pelo link do grupo? Entre com o seu CPF e a senha que você criou.'}
        </p>
      </div>
      <ForgotPasswordDialog open={resetDialogOpen} onOpenChange={setResetDialogOpen} />
    </div>
  );
};

export default Login;
