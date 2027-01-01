import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import PageTitle from '@/components/PageTitle';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { HelpCircle, Shield, CreditCard, Trophy, Gift } from 'lucide-react';

const faqs = [
  {
    category: 'Como funciona',
    icon: HelpCircle,
    items: [
      { q: 'O que é o Sorte Compartilhada?', a: 'O Sorte Compartilhada é uma plataforma de bolões da Loteria Federal. Reunimos várias pessoas para comprar bilhetes juntas, aumentando as chances de ganhar com cotas acessíveis.' },
      { q: 'Como participo de um bolão?', a: 'Escolha um bolão na página inicial, diga quantas cotas quer, informe nome, CPF e WhatsApp e pague o PIX. Com o pagamento confirmado, suas cotas estão garantidas e você cria uma senha para acompanhar tudo.' },
      { q: 'O que são cotas?', a: 'Cotas são frações de participação em um bolão. Quanto mais cotas você comprar, maior será sua parte proporcional do prêmio em caso de vitória.' },
      { q: 'Posso comprar mais de uma cota?', a: 'Sim, enquanto houver cotas disponíveis. Sem estar logado, o limite é de 50 cotas por compra.' },
    ],
  },
  {
    category: 'Pagamentos',
    icon: CreditCard,
    items: [
      { q: 'Como funciona o pagamento?', a: 'O pagamento é feito exclusivamente via PIX. Ao comprar cotas, você receberá um QR Code para realizar o pagamento. A confirmação é automática e leva apenas alguns segundos.' },
      { q: 'O QR Code expira?', a: 'Sim, o QR Code PIX é válido por 30 minutos. Após esse período, você precisará gerar um novo.' },
      { q: 'O pagamento é seguro?', a: 'Sim! O pagamento é feito por PIX, por meio do Asaas, e a confirmação é automática.' },
    ],
  },
  {
    category: 'Prêmios',
    icon: Trophy,
    items: [
      { q: 'Como recebo meu prêmio?', a: 'Quando um bolão é premiado, você receberá uma notificação. Acesse "Meus bolões", clique em "Receber Prêmio" e preencha seus dados (CPF, chave PIX). O pagamento será processado pelo administrador.' },
      { q: 'Qual a taxa sobre o prêmio?', a: 'É cobrada uma taxa de administração de 10% sobre o prêmio total. O restante é dividido proporcionalmente entre os participantes de acordo com suas cotas.' },
      { q: 'Como é calculado meu prêmio?', a: 'Seu prêmio = (Prêmio Total × 90%) × (Suas Cotas ÷ Total de Cotas Vendidas). Exemplo: em um prêmio de R$ 10.000 com 100 cotas vendidas e você tendo 5 cotas, seu prêmio seria R$ 450,00.' },
    ],
  },
  {
    category: 'Indique e ganhe',
    id: 'indicacao',
    icon: Gift,
    items: [
      { q: 'Como ganho uma cota grátis?', a: 'Entre na sua conta, copie seu link em "Meus bolões" e mande para um amigo. Quando ele pagar a primeira compra, você recebe 1 cota grátis no mesmo bolão. Ao compartilhar um bolão logado, o link já vai com a sua indicação.' },
      { q: 'Quem conta como indicado?', a: 'Quem nunca comprou no site e chegou pelo seu link, com ou sem cadastro. A compra precisa ser feita no mesmo aparelho em até 30 dias. Não vale indicar a si mesmo.' },
      { q: 'Ganho mais de uma vez pelo mesmo amigo?', a: 'Não. Cada amigo rende 1 cota, na primeira compra dele, não importa quantas cotas ele compre. Você pode indicar quantos amigos quiser.' },
      { q: 'Quando a cota grátis não é dada?', a: 'Quando o bolão já não tem cotas livres ou as vendas foram encerradas no momento em que o pagamento é confirmado. Nesse caso, a cota vem na próxima compra desse amigo.' },
    ],
  },
  {
    category: 'Segurança',
    icon: Shield,
    items: [
      { q: 'Meus dados estão seguros?', a: 'Sim! Utilizamos criptografia e as melhores práticas de segurança para proteger seus dados pessoais e financeiros.' },
      { q: 'Como posso confiar nos resultados?', a: 'Os resultados são baseados nos sorteios oficiais da Loteria Federal, verificáveis publicamente. Após o sorteio, publicamos os números e o valor do prêmio para total transparência.' },
      { q: 'Posso ver o histórico de bolões?', a: 'Sim! Na página de Resultados você pode ver todos os bolões finalizados com números sorteados e valores distribuídos.' },
    ],
  },
];

const FAQ = () => {
  const { hash } = useLocation();
  useEffect(() => { if (hash) document.getElementById(hash.slice(1))?.scrollIntoView(); }, [hash]);
  return (
  <div className="flex min-h-screen flex-col">
    <Header />
    <PageTitle title="Dúvidas" text="Como comprar, pagar e receber prêmios." />
    <main className="container mx-auto w-full max-w-4xl flex-1 space-y-8 px-4 py-6 md:py-10">
      {faqs.map((section) => (
        <section key={section.category} id={'id' in section ? section.id : undefined} className="scroll-mt-20">
          <h2 className="mb-2 flex items-center gap-2 text-xl font-extrabold text-foreground"><section.icon className="h-5 w-5 text-primary" /> {section.category}</h2>
          <Accordion type="multiple" className="rounded-2xl bg-card px-4 sm:px-6">
            {section.items.map((item, i) => (
              <AccordionItem key={i} value={`${section.category}-${i}`} className="border-border last:border-0">
                <AccordionTrigger className="gap-3 py-4 text-left text-base font-semibold text-foreground">{item.q}</AccordionTrigger>
                <AccordionContent className="max-w-prose pb-5 text-base leading-relaxed text-muted-foreground">{item.a}</AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </section>
      ))}
    </main>
    <Footer />
  </div>
  );
};

export default FAQ;
