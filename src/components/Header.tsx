import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { HelpCircle, Home, LogIn, LogOut, Menu, Settings, Ticket, Trophy, UserPlus } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import logo from '@/assets/logo-menu.png';

const Header = () => {
  const { user, isAdmin, signOut } = useAuth();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);

  const main = [
    { to: '/', label: 'Bolões', icon: Home },
    ...(user ? [{ to: '/dashboard', label: 'Meus bolões', icon: Ticket }] : []),
    { to: '/resultados', label: 'Resultados', icon: Trophy },
  ];
  const help = { to: '/faq', label: 'Dúvidas', icon: HelpCircle };
  const admin = { to: '/admin', label: 'Painel', icon: Settings };
  const menu = [...main, help, ...(isAdmin ? [admin] : []), ...(user ? [] : [{ to: '/login', label: 'Entrar', icon: LogIn }, { to: '/login?mode=register', label: 'Criar conta', icon: UserPlus }])];
  // no celular, quem está logado navega com o polegar
  const bottom = [...main, isAdmin ? admin : help];
  const current = (to: string) => (pathname === to ? 'page' as const : undefined);

  return (
    <>
      <header className="on-mata sticky top-0 z-40 bg-mata text-white">
        <div className="container mx-auto flex h-16 items-center justify-between gap-4 px-4">
          <Link to="/" className="shrink-0"><img src={logo} alt="Sorte Compartilhada" className="h-[3.25rem] w-auto" /></Link>

          <nav aria-label="Principal" className="hidden items-center gap-1 md:flex">
            {[...main, help, ...(isAdmin ? [admin] : [])].map((i) => (
              <Link key={i.to} to={i.to} aria-current={current(i.to)} className="flex h-10 items-center rounded-lg px-3 text-sm font-semibold text-white/80 hover:bg-white/10 hover:text-white aria-[current=page]:text-secondary">{i.label}</Link>
            ))}
            {user ? (
              <button onClick={signOut} className="ml-2 flex h-10 items-center gap-2 rounded-lg px-3 text-sm font-semibold text-white/80 hover:bg-white/10 hover:text-white"><LogOut className="h-4 w-4" /> Sair</button>
            ) : (
              <>
                <Link to="/login" className="ml-2 flex h-10 items-center rounded-lg border border-white/40 px-4 text-sm font-semibold hover:bg-white/10">Entrar</Link>
                <Link to="/login?mode=register" className="ml-1 flex h-10 items-center rounded-lg bg-secondary px-4 text-sm font-bold text-secondary-foreground hover:bg-secondary/90">Criar conta</Link>
              </>
            )}
          </nav>

          <div className="flex items-center gap-1 md:hidden">
            {!user && <Link to="/login" className="flex h-10 items-center rounded-lg border border-white/40 px-4 text-sm font-semibold">Entrar</Link>}
            <Sheet open={open} onOpenChange={setOpen}>
              <SheetTrigger asChild>
                <button aria-label="Abrir menu" className="flex h-11 w-11 items-center justify-center rounded-lg"><Menu className="h-6 w-6" /></button>
              </SheetTrigger>
              <SheetContent side="right" className="w-72 border-0 bg-card p-0">
                <SheetTitle className="sr-only">Menu</SheetTitle>
                <div className="bg-mata px-4 py-4"><img src={logo} alt="" className="h-14 w-auto" /></div>
                {user && <p className="truncate px-5 pt-4 text-sm text-muted-foreground">{user.user_metadata?.full_name || user.email}</p>}
                <nav aria-label="Menu" className="flex flex-col p-2">
                  {menu.map((i) => (
                    <Link key={i.to} to={i.to} onClick={() => setOpen(false)} aria-current={current(i.to)} className="flex min-h-12 items-center gap-3 rounded-lg px-3 font-semibold text-foreground hover:bg-muted aria-[current=page]:bg-accent aria-[current=page]:text-accent-foreground"><i.icon className="h-5 w-5" /> {i.label}</Link>
                  ))}
                  {user && <button onClick={() => { signOut(); setOpen(false); }} className="flex min-h-12 items-center gap-3 rounded-lg px-3 text-left font-semibold text-foreground hover:bg-muted"><LogOut className="h-5 w-5" /> Sair</button>}
                </nav>
              </SheetContent>
            </Sheet>
          </div>
        </div>
      </header>

      {user && (
        <nav aria-label="Atalhos" className="bottom-nav fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-border bg-card pb-[env(safe-area-inset-bottom)] md:hidden">
          {bottom.map((i) => (
            <Link key={i.to} to={i.to} aria-current={current(i.to)} className="group flex h-[4.25rem] flex-col items-center justify-center gap-1 text-xs font-semibold text-muted-foreground aria-[current=page]:text-primary">
              <span className="flex h-7 w-12 items-center justify-center rounded-full group-aria-[current=page]:bg-secondary group-aria-[current=page]:text-secondary-foreground"><i.icon className="h-5 w-5" /></span>
              {i.label}
            </Link>
          ))}
        </nav>
      )}
    </>
  );
};

export default Header;
