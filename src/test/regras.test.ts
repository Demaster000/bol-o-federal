import { describe, expect, it } from 'vitest';
import { parseList, showPhone } from '@/lib/contacts';
import { brl } from '@/lib/money';
import { maskPhone, validCpf } from "@/lib/guest";
import { countHits, gamesFromText, readGames } from '@/lib/games';

const s = (t: string) => t.replace(/\s/g, ' ');
describe('valores em reais', () => {
  it('sempre com vírgula e duas casas', () => {
    expect(s(brl(169.173))).toBe('R$ 169,17'); expect(s(brl(15))).toBe('R$ 15,00'); expect(s(brl(null))).toBe('R$ 0,00');
  });
});
describe('jogos', () => {
  it('lê um jogo por linha', () => {
    const g = gamesFromText('4 - 12, 23 31 45 59\n\n01 02 03 04 05 06');
    expect(readGames(g)).toEqual([['04', '12', '23', '31', '45', '59'], ['01', '02', '03', '04', '05', '06']]);
    expect(gamesFromText(' \n')).toBeNull(); expect(readGames(null)).toEqual([]);
  });
  it('conta acertos só onde faz sentido', () => {
    const g = ['04', '12', '23', '31', '45', '59'];
    expect(countHits(g, '4 12 23 1 2 3', 'Mega-Sena')).toBe(3);
    expect(countHits(g, '', 'Mega-Sena')).toBeNull(); expect(countHits(g, '4 12', 'Super Sete')).toBeNull();
  });
});
describe('dados de quem compra', () => {
  it('confere CPF e telefone', () => {
    expect(validCpf('529.982.247-25')).toBe(true); expect(validCpf('529.982.247-24')).toBe(false); expect(validCpf('111.111.111-11')).toBe(false);
    expect(maskPhone('11988887777')).toBe('(11) 98888-7777'); expect(maskPhone('1133334444')).toBe('(11) 3333-4444');
  });
});

describe('lista de números em TXT', () => {
  it('arruma, tira repetidos e aponta inválidos', () => {
    const r = parseList('11988887777\r\n+55 (11) 98888-7777\n\n1188887777\n(19) 3333-4444\nabc\n123\n5521977776666');
    expect(r.phones).toEqual(['5511988887777', '551933334444', '5521977776666']);
    expect(r.repeated).toBe(2); expect(r.invalid).toEqual(['abc', '123']);
    expect(showPhone('5511988887777')).toBe('(11) 98888-7777');
  });
  it('aguenta lista grande', () => {
    const text = Array.from({ length: 100000 }, (_, i) => `119${String(i).padStart(8, '0')}`).join('\n');
    expect(parseList(text).phones.length).toBe(100000);
  });
});
