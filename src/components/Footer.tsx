import { Link } from 'react-router-dom';
import logo from '@/assets/logo-menu.png';
import { GROUP_LINK } from '@/lib/messages';

const Footer = () => (
  <footer className="on-mata mt-auto bg-mata text-white">
    <div className="container mx-auto flex flex-col gap-6 px-4 py-8 sm:flex-row sm:items-center sm:justify-between">
      <img src={logo} alt="Sorte Compartilhada" className="h-16 w-auto self-start" />
      <nav aria-label="Rodapé" className="flex flex-wrap gap-x-6 text-sm font-medium [&>a]:flex [&>a]:min-h-10 [&>a]:items-center [&>a:hover]:text-secondary">
        <Link to="/">Bolões</Link>
        <Link to="/resultados">Resultados</Link>
        <Link to="/faq">Dúvidas</Link>
        <a href={GROUP_LINK} target="_blank" rel="noopener noreferrer">Grupo do WhatsApp</a>
      </nav>
    </div>
    <p className="container mx-auto border-t border-white/15 px-4 py-5 text-sm leading-relaxed text-white/75">
      Para maiores de 18 anos. Bolão independente, não oficial da Caixa. © {new Date().getFullYear()} Sorte Compartilhada
    </p>
  </footer>
);

export default Footer;
