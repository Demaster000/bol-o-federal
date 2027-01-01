import { useState } from 'react';
import { Checkbox } from '@/components/ui/checkbox';

const BuyTerms = ({ accepted, onChange }: { accepted: boolean; onChange: (v: boolean) => void }) => {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-2">
      <label htmlFor="accept-buy-terms" className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3">
        <Checkbox id="accept-buy-terms" checked={accepted} onCheckedChange={(v) => onChange(v === true)} className="mt-0.5 h-5 w-5" />
        <span className="text-sm leading-snug text-foreground">Tenho 18 anos ou mais e aceito as regras: taxa de 10% sobre o prêmio e bolão não oficial da Caixa.</span>
      </label>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="min-h-10 text-sm font-medium text-primary underline underline-offset-4">{open ? 'Ocultar regras completas' : 'Ler regras completas'}</button>
      {open && (
        <div className="space-y-2 rounded-lg border border-border p-3 text-sm leading-relaxed text-muted-foreground">
          <p>
            Ao efetuar o pagamento da cota, o participante declara ciência e aceitação plena destas regras,
            constituindo acordo consensual e informal, independente da Caixa Econômica Federal, regido pela
            liberdade contratual (art. 421 e ss. do Código Civil) e boa-fé objetiva (art. 422 do CC).
            Este bolão não é oficial da Caixa.
          </p>
          <p>10% do prêmio será destinado à plataforma como taxa de administração. O valor do prêmio por cota apresentado já considera esse desconto.</p>
          <p>O Imposto de Renda sobre prêmios de loteria é descontado pela Caixa antes do pagamento. Guarde o comprovante das suas cotas para declarar o valor recebido.</p>
          <p>Nome, CPF e telefone são usados para registrar suas cotas, falar com você e pagar prêmios. O CPF também é enviado ao Asaas, que processa o PIX.</p>
        </div>
      )}
    </div>
  );
};

export default BuyTerms;
