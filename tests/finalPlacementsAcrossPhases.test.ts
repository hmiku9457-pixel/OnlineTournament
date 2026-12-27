import {reviewAll} from './reviewAll';
import { getPendingGroupCutoff, resolveGroupCutoff } from '@/services/mockRuntime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockTournament, getMockTournament, updateMockTournamentStatus } from '@/services/mockTournamentStore';
import { getActiveSwissRecordLookup } from '@/services/activeSwissRecords';
import { getStageEntrants, isStageCompleted, startFirstStage, startStage } from '@/services/mockPhaseLifecycle';
import { completeMockMatch, getMockStageMatches, withdrawMockParticipant, getPendingSwissCutoff, recordSwissCutoffLot } from '@/services/mockRuntime';
import { getMockFinalStandings } from '@/services/mockParticipantProgress';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal('window', Object.assign(new EventTarget(), { localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, String(value)); },
    removeItem: (key: string) => { store.delete(key); },
  } }));
  vi.stubGlobal('CustomEvent', class<T> extends Event {
    detail: T;
    constructor(type: string, options?: CustomEventInit<T>) { super(type); this.detail = options?.detail as T; }
  });
});
afterEach(() => vi.unstubAllGlobals());

const result = [{ number: 1, sideAScore: 11, sideBScore: 4 }];
const names = Array.from({ length: 20 }, (_, index) => `Spieler ${index + 1}`);
function tournament(phases: Array<{ type: 'SWISS' | 'GROUPS' | 'KNOCKOUT'; entrants: number; groups?: number }>) {
  return createMockTournament({
    name: 'Phasenrang-Test', sport: 'table_tennis', discipline: 'SINGLES', tables: 8, minimumMatches: 1,
    participantNames: names, estimatedDurationMinutes: 100,
    phases: phases.map((p, index) => ({ type: p.type, label: `Phase ${index + 1}`, entrantCount: p.entrants,
      groupCount: p.groups ?? 1, swissRounds: 2, bestOf: 1, knockoutBestOf: [1, 1, 1, 1],
    })),
  });
}
function finish(t: ReturnType<typeof tournament>, index: number) {
  const stage = t.stages[index];
  for (let attempt = 0; attempt < 15 && !isStageCompleted(t, stage); attempt += 1) {
    for (const match of getMockStageMatches(t, stage)) {
      if (match.status !== 'FINISHED' && !['Freilos', 'TBD'].includes(match.sideA) && !['Freilos', 'TBD'].includes(match.sideB)) {
        completeMockMatch(match.id, result);
      }
    }
    const decision = getPendingGroupCutoff(t);
    if (decision) expect(resolveGroupCutoff(t, decision.tie.players.slice(-decision.tie.slots), 'LOT', 'Los gezogen')).toBeNull();
    reviewAll(t);
  }
  // A fully level Swiss qualification cutoff now requires the director's decision.
  const pending = getPendingSwissCutoff(t);
  if (pending?.stageId === stage.id) {
    expect(recordSwissCutoffLot(t, pending.tie.players.slice(0, pending.tie.slots))).toBeNull();
    reviewAll(t);
  }
  expect(isStageCompleted(t, stage)).toBe(true);
}

describe('Gesamtrangfolge über mehrere Phasen', () => {
  it('berücksichtigt sportlich geteilte Endränge; Rückzug behält seinen Wertungsrang', () => {
    const t = tournament([
      { type: 'SWISS', entrants: 20 },
      { type: 'GROUPS', entrants: 15, groups: 5 },
      { type: 'KNOCKOUT', entrants: 10 },
    ]);
    expect(startFirstStage(t)).toBe(true);
    updateMockTournamentStatus(t.id, 'RUNNING');
    const withdrawn = getMockStageMatches(t, t.stages[0])[0].sideA;
    expect(withdrawMockParticipant(t, withdrawn)).toBe(true);
    finish(t, 0);
    expect(getStageEntrants(t, t.stages[1])).toHaveLength(15);
    expect(startStage(t, t.stages[1])).toBe(true);
    finish(t, 1);
    expect(getStageEntrants(t, t.stages[2])).toHaveLength(10);
    expect(startStage(t, t.stages[2])).toBe(true);
    finish(t, 2);

    const standings = getMockFinalStandings(getMockTournament(t.id));
    expect(standings).toHaveLength(20);
    expect(standings.map((row) => row.placementNumber)).toEqual([...standings.map((row) => row.placementNumber)].sort((a, b) => a - b));
    expect(standings.filter((row) => row.stageIndex === 2)).toHaveLength(10);
    expect(standings.filter((row) => row.stageIndex === 1)).toHaveLength(5);
    expect(standings.filter((row) => row.stageIndex === 0)).toHaveLength(5);
    expect(standings.filter((row) => row.stageIndex === 1).every((row) => /^Platz 11–15 · 3\. Platz Gruppe [A-E]$/.test(row.placement ?? ''))).toBe(true);
    expect(standings.filter((row) => row.stageIndex === 0).map((row) => row.placementNumber)).toEqual([16, 17, 17, 17, 17]);
    const withdrawnRow = standings.find((row) => row.name === withdrawn);
    expect(withdrawnRow).toMatchObject({ status: 'Zurückgezogen', stageIndex: 0 });
    expect(withdrawnRow?.placementNumber).toBeGreaterThanOrEqual(16);
    expect(withdrawnRow?.placement).toMatch(/^Platz (16|17–20)$/);
  });

  it('zeigt das Schweizer Standing nur während der zugehörigen laufenden Schweizer Phase', () => {
    const t = tournament([{ type: 'SWISS', entrants: 20 }, { type: 'SWISS', entrants: 8 }]);
    expect(getActiveSwissRecordLookup(t)({ stageId: t.stages[0].id }, names[0])).toBeUndefined();
    expect(startFirstStage(t)).toBe(true);
    updateMockTournamentStatus(t.id, 'RUNNING');
    const first = getMockStageMatches(t, t.stages[0])[0];
    expect(getActiveSwissRecordLookup(t)(first, first.sideA)).toBe('0:0');
    finish(t, 0);
    expect(getActiveSwissRecordLookup(t)(first, first.sideA)).toBeUndefined();
    expect(startStage(t, t.stages[1])).toBe(true);
    const second = getMockStageMatches(t, t.stages[1])[0];
    const recordForCurrent = getActiveSwissRecordLookup(t);
    expect(recordForCurrent(first, first.sideA)).toBeUndefined();
    expect(recordForCurrent(second, second.sideA)).toBe('0:0');
  });

  it('vergibt bei exakt identischen Gruppenergebnissen geteilte Plätze 5–16', () => {
    const t = createMockTournament({
      name: 'Vier Gruppen', sport: 'table_tennis', discipline: 'SINGLES', tables: 8, minimumMatches: 1,
      participantNames: names.slice(0, 16), estimatedDurationMinutes: 100,
      phases: [{ type: 'GROUPS', label: 'Gruppen', entrantCount: 16, groupCount: 4, swissRounds: 2, bestOf: 1, knockoutBestOf: [] }],
    });
    expect(startFirstStage(t)).toBe(true);
    updateMockTournamentStatus(t.id, 'RUNNING');
    finish(t, 0);
    const standings = getMockFinalStandings(getMockTournament(t.id));
    expect(standings[0]).toMatchObject({ status: 'Turniersieger', placement: 'Platz 1' });
    expect(standings.filter((r) => r.placement?.startsWith('Platz 2–4 · 1. Platz Gruppe'))).toHaveLength(3);
    expect(standings.filter((r) => r.placement?.startsWith('Platz 5–16 · 2. Platz Gruppe'))).toHaveLength(12);
  });
});
