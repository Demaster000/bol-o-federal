import { splitNumbers } from '@/lib/games';

/** Números sorteados como bolinhas. Se o texto não for de números, mostra como foi escrito. */
const Balls = ({ numbers, color }: { numbers: string; color: string }) => {
  const list = splitNumbers(numbers);
  if (!list.length) return <p className="font-semibold text-foreground">{numbers}</p>;
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Números sorteados">
      {list.map((n, i) => <li key={i} className="flex h-9 w-9 items-center justify-center rounded-full text-sm font-bold tabular-nums text-white" style={{ background: color }}>{n}</li>)}
    </ul>
  );
};

export default Balls;
