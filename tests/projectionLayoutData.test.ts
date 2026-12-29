import { describe, it, expect } from 'vitest';
import { projectionNames, confirmedGame } from '@/services/projectionData';
import { BYE_SLOT, PENDING_SLOT } from '@/domain/matchSlots';
import { competitionColor } from '@/domain/eventDisplay';

describe('EP6.3 – Beamer', () => {
  const names = projectionNames({
    discipline: 'SINGLES',
    participantNames: ['Anna Wolf', 'Anton Wolf', 'Peter Wolf'],
  });
  it('hält Namen bei gleichem Initial unterscheidbar und Doppel zusammen', () => {
    expect(names('Anna Wolf')[0].short).toBe('Anna Wolf');
    expect(names('Anton Wolf')[0].short).toBe('Anton Wolf');
    expect(names('Peter Wolf')[0].short).toBe('P. Wolf');
    const pair = 'Peter Wolf / Anna Klein';
    expect(
      projectionNames({ discipline: 'DOUBLES', participantNames: [pair] })(pair).map((p) => p.full),
    ).toEqual(['Peter Wolf', 'Anna Klein']);
  });
  it('zeigt nur bestätigte Ergebnisse und unterscheidet technische Slots von Teilnehmernamen', () => {
    const m = {
      id: 'a',
      sideA: 'Freilos',
      sideB: 'Peter Wolf',
      winner: 'Peter Wolf',
      score: '1 : 3',
    };
    for (const status of ['READY', 'LIVE', 'CONFIRMATION', 'WAITING'])
      expect(confirmedGame({ ...m, status }, names)).toMatchObject({
        winnerSide: -1,
        scores: null,
        done: false,
      });
    expect(confirmedGame({ ...m, status: 'FINISHED' }, names)).toMatchObject({
      winnerSide: 1,
      scores: ['1', '3'],
      a: [{ full: 'Freilos' }],
    });
    expect(confirmedGame({ ...m, sideA: BYE_SLOT, sideB: PENDING_SLOT }, names)).toMatchObject({
      a: 'bye',
      b: null,
    });
    expect(
      confirmedGame({ ...m, score: 'Beide Platz 3', winner: undefined, status: 'FINISHED' }, names),
    ).toMatchObject({ winnerSide: -1, note: 'Beide Platz 3' });
  });
  it('erweitert die Wettbewerbspalette über acht Wettbewerbe hinaus', () => {
    const ids = Array.from({ length: 18 }, (_, i) => 'competition-' + i);
    expect(new Set(ids.map((id) => competitionColor(ids, id))).size).toBe(ids.length);
  });
});
