// Volante em que os números marcados formam um trevo. É só desenho: leitores de tela ignoram.
const MARKS = ['...XX.XX...', '...XXXXX...', '....XXX....', 'XX...X...XX', 'XXX.....XXX', '.XXX.X.XXX.', 'XXX.....XXX', 'XX...X...XX', '....XXX....', '...XXXXX...', '...XX.XX...'];

const Clover = ({ className = '', numbers = true }: { className?: string; numbers?: boolean }) => (
  <svg viewBox="0 0 440 440" className={className} aria-hidden="true" focusable="false">
    {MARKS.flatMap((row, y) => [...row].map((c, x) => {
      const on = c === 'X';
      return (
        <g key={`${y}-${x}`}>
          <circle cx={x * 40 + 20} cy={y * 40 + 20} r={16} fill={on ? 'hsl(44 100% 58%)' : 'none'} stroke={on ? 'none' : 'hsl(140 30% 70% / 0.35)'} strokeWidth={1.5} />
          {numbers && <text x={x * 40 + 20} y={y * 40 + 25} textAnchor="middle" fontSize={y * 11 + x > 98 ? 12 : 14} fontWeight={on ? 800 : 500} fill={on ? 'hsl(158 70% 14%)' : 'hsl(140 30% 78% / 0.6)'}>{String(y * 11 + x + 1).padStart(2, '0')}</text>}
        </g>
      );
    }))}
  </svg>
);

export default Clover;
