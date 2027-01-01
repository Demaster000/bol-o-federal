import type { ReactNode } from 'react';

/** Faixa do topo das páginas internas. */
const PageTitle = ({ title, text, children, wide = false }: { title: string; text?: string; children?: ReactNode; wide?: boolean }) => (
  <div className="on-mata bg-mata text-white">
    <div className={`container mx-auto px-4 pb-7 pt-5 md:pb-10 md:pt-8 ${wide ? '' : 'max-w-4xl'}`}>
      <h1 className="text-[1.75rem] font-extrabold leading-tight md:text-4xl">{title}</h1>
      {text && <p className="mt-1 text-white/85 md:text-lg">{text}</p>}
      {children}
    </div>
  </div>
);

export default PageTitle;
