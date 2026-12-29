import { describe, it, expect } from 'vitest';
import { bracketWindows, hallWindows } from '../src/domain/projectionLayout';
import { projectionPosition } from '../src/domain/eventDisplay';
import { podiumRank } from '../src/domain/podium';
import { createVenueLayout } from '../src/domain/venueLayout';

describe('EP6.1 – Projektion und Ehrung', () => {
  it('bewahrt Position, Leerflächen und Richtung in langen Hallen', () => {
    const base = createVenueLayout(8);
    const cells = base.cells.slice(0, 8);
    const row = { ...base, cells, rows: 1, columns: 8 };
    expect(hallWindows(row, 'horizontal')).toMatchObject([{ width: 8, height: 1, cells }]);
    expect(hallWindows({ ...row, rows: 8, columns: 1 }, 'vertical')).toMatchObject([
      { width: 1, height: 8, cells },
    ]);
    expect(hallWindows(row, 'square').flatMap((p) => p.cells)).toEqual(cells);
    expect(
      hallWindows({ ...row, cells: ['', '', '', '', '', '', 'space', 'table:1'] }, 'square'),
    ).toMatchObject([{ col: 5, cells: ['', 'space', 'table:1'] }]);
  });
  it('zeigt nur zusammenhängende Teilbäume, dann Finale und Platz drei', () => {
    const rounds = ['AF', 'VF', 'HF', 'Finale', 'Spiel um Platz 3'].map((label, index) => ({
      label,
      matches: Array.from({ length: Math.max(1, 8 >> index) }, (_, n) => ({
        id: label + n,
        sideA: 'A',
        sideB: 'B',
        status: 'OPEN',
      })),
    }));
    const pages = bracketWindows(rounds);
    expect(pages).toHaveLength(2);
    expect(pages[1].rounds.map((r) => r.matches.map((m) => m.id))).toEqual([
      ['AF4', 'AF5', 'AF6', 'AF7'],
      ['VF2', 'VF3'],
      ['HF1'],
    ]);
    expect(pages[0].bronze).toBeUndefined();
    rounds[0].matches.forEach((m) => (m.status = 'FINISHED'));
    const [final] = bracketWindows(rounds);
    expect(final.rounds.map((r) => r.label)).toEqual(['VF', 'HF', 'Finale']);
    expect(final.bronze?.matches[0].id).toBe('Spiel um Platz 30');
    expect(bracketWindows(rounds.slice(0, -1))[0].bronze).toBeUndefined();
  });
  it('wechselt Teilbäume pro 60-s-Zeitfenster und Wettbewerb, Tabellen nach 15 s', () => {
    expect(projectionPosition(59, 1, 2, true)).toMatchObject({
      page: 0,
      remaining: 1,
      rotate: true,
    });
    expect(projectionPosition(60, 1, 2, true).page).toBe(1);
    expect(projectionPosition(60, 2, 2, true)).toMatchObject({ index: 1, page: 0 });
    expect(projectionPosition(120, 2, 2, true)).toMatchObject({ index: 0, page: 1 });
    expect(projectionPosition(15, 1, 2).page).toBe(1);
  });
  it('ordnet geteilte Bronze dem Podest zu und behält ungeklärte Ränge außerhalb', () => {
    expect(
      [
        'Platz 1',
        'Platz 2',
        'Platz 3',
        'Platz 3–4 · geteilt',
        'Platz 3 - 4',
        'Platz 2–3',
        'Platz 4',
        undefined,
      ].map(podiumRank),
    ).toEqual([1, 2, 3, 3, 3, undefined, undefined, undefined]);
  });
});
