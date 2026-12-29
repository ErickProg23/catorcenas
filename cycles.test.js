// Cambio de fecha de cobro (S.cycles). Datos inventados.
import { describe, it, expect } from 'vitest';
import E from '../src/engine.js';
import { state, ts } from './fixtures.js';

const { computeSep, periodOf, periodStart, parseDate, iso, sepKey } = E;

// Ciclo viejo: 15-oct-2026 + 14k → …, 10-dic, 24-dic, (7-ene).
// Cambio: último cobro viejo 24-dic; el nuevo ciclo empieza el 14-ene-2027.
const base = { anchor: '2026-10-15' };
const cambio = { cycles: [{ from: '2027-01-14', last: '2026-12-24' }] };

const paydays = (S, k0, n) => Array.from({ length: n }, (_, i) => iso(periodStart(S, k0 + i)));

describe('Sin cambios de ciclo todo queda igual', () => {
  it('las catorcenas siguen cada 14 días desde el ancla', () => {
    const S = state(base);
    expect(paydays(S, 4, 4)).toEqual(['2026-12-10', '2026-12-24', '2027-01-07', '2027-01-21']);
    expect(periodOf(S, parseDate('2027-01-10'))).toBe(6);
  });
  it('cycles vacío o inválido se ignora', () => {
    expect(paydays(state({ ...base, cycles: [] }), 4, 3)).toEqual(['2026-12-10', '2026-12-24', '2027-01-07']);
    expect(paydays(state({ ...base, cycles: [{ from: '2026-12-01', last: '2026-12-24' }] }), 4, 3)).toEqual(['2026-12-10', '2026-12-24', '2027-01-07']);
  });
});

describe('Con el cambio de ciclo', () => {
  const S = state({ ...base, ...cambio });

  it('las catorcenas pasadas no se mueven', () => {
    expect(paydays(S, 0, 6)).toEqual(['2026-10-15', '2026-10-29', '2026-11-12', '2026-11-26', '2026-12-10', '2026-12-24']);
    expect(iso(periodStart(S, -1))).toBe('2026-10-01');
  });

  it('el 7-ene ya no es cobro: después del 24-dic sigue el 14-ene, 28-ene…', () => {
    expect(paydays(S, 5, 4)).toEqual(['2026-12-24', '2027-01-14', '2027-01-28', '2027-02-11']);
  });

  it('del 24-dic al 13-ene es una sola catorcena (larga)', () => {
    expect(periodOf(S, parseDate('2026-12-24'))).toBe(5);
    expect(periodOf(S, parseDate('2027-01-07'))).toBe(5);
    expect(periodOf(S, parseDate('2027-01-13'))).toBe(5);
    expect(periodOf(S, parseDate('2027-01-14'))).toBe(6);
    expect(periodOf(S, parseDate('2027-01-27'))).toBe(6);
    expect(periodOf(S, parseDate('2027-01-28'))).toBe(7);
  });

  it('el plan visto el 29-dic usa 24-dic, 14-ene, 28-ene', () => {
    const { P } = computeSep(S, new Date(2026, 11, 29));
    expect(P.slice(0, 3)).toEqual(['2026-12-24', '2027-01-14', '2027-01-28']);
    expect(P).not.toContain('2027-01-07');
  });

  it('un pago que vence el 7-ene se separa del cobro del 24-dic (nunca de uno que no existe)', () => {
    const S2 = state({ ...base, ...cambio,
      debts: { d1: { name: 'Tarjeta', kind: 'card', base: 5000, baseTs: 1, freq: 'monthly', day1: 7, amount: 2000, createdTs: ts(2026, 10, 1) } },
    });
    const { plan } = computeSep(S2, new Date(2026, 11, 29));
    const its = Object.values(plan).flat().filter(i => i.id === 'd1' && i.key === '2027-01-07');
    expect(its.map(i => i.payday)).toEqual(['2026-12-24']);
    expect(its[0].share).toBe(2000);
  });

  it('lo que ya separaste el 24-dic sigue en su lugar', () => {
    const S3 = state({ ...base, ...cambio,
      debts: { d1: { name: 'Tarjeta', kind: 'card', base: 5000, baseTs: 1, freq: 'monthly', day1: 7, amount: 2000, createdTs: ts(2026, 10, 1) } },
      sep: { [sepKey('2026-12-24', 'd1', '2027-01-07')]: { payday: '2026-12-24', debtId: 'd1', due: '2027-01-07', amount: 2000 } },
    });
    const { plan } = computeSep(S3, new Date(2026, 11, 29));
    const [it] = Object.values(plan).flat().filter(i => i.id === 'd1' && i.key === '2027-01-07');
    expect(it.payday).toBe('2026-12-24');
    expect(it.rec).toBeTruthy();
  });

  it('un pago del 20-ene se reparte entre 24-dic y 14-ene (ya no el 7-ene)', () => {
    const S4 = state({ ...base, ...cambio,
      debts: { d1: { name: 'Préstamo', kind: 'loan', base: 9000, baseTs: 1, freq: 'monthly', day1: 20, amount: 1000, createdTs: ts(2026, 10, 1) } },
    });
    const { plan } = computeSep(S4, new Date(2026, 11, 29));
    const its = Object.values(plan).flat().filter(i => i.id === 'd1' && i.key === '2027-01-20');
    expect(its.map(i => i.payday)).toEqual(['2026-12-24', '2027-01-14']);
    expect(its.reduce((s, i) => s + i.share, 0)).toBe(1000);
  });

  it('si el ciclo nuevo empieza antes (se acorta la catorcena), también funciona', () => {
    const S5 = state({ ...base, cycles: [{ from: '2026-12-31', last: '2026-12-24' }] });
    expect(paydays(S5, 4, 4)).toEqual(['2026-12-10', '2026-12-24', '2026-12-31', '2027-01-14']);
    expect(periodOf(S5, parseDate('2026-12-30'))).toBe(5);
    expect(periodOf(S5, parseDate('2026-12-31'))).toBe(6);
  });

  it('dos cambios seguidos', () => {
    const S6 = state({ ...base, cycles: [{ from: '2027-01-14', last: '2026-12-24' }, { from: '2027-03-01', last: '2027-02-11' }] });
    expect(paydays(S6, 5, 6)).toEqual(['2026-12-24', '2027-01-14', '2027-01-28', '2027-02-11', '2027-03-01', '2027-03-15']);
  });
});
