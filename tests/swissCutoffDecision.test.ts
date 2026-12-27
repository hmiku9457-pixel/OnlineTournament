import {reviewAll} from './reviewAll';
import { } from '@/services/mockRuntime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockTournament, updateMockTournamentStatus } from '@/services/mockTournamentStore';
import { getStageEntrants, isStageCompleted, isStageLockedWaiting, startFirstStage } from '@/services/mockPhaseLifecycle';
import {
  completeMockMatch, getMockStageMatches, getPendingSwissCutoff, getSwissCutoffHistory,
  getMockRuntimeMatches, getSwissRoundRobinMatches, getSwissCutoffSetMatches, beginSwissCutoffSetMatch, assignMockMatchToTable, findMockRuntimeMatch,
  recordSwissCutoffSet, recordSwissCutoffLot, resetSwissCutoffSets, refreshCompletedStageQualifiers,
  beginSwissCutoffPlayoff, recordSwissCutoffPlayoffResult, getPendingMockApproval, canEditMockMatch, getMockApprovalReviewSnapshot, confirmAllMockApprovalReviewMatches,
  restoreMockCorrectedResult,
} from '@/services/mockRuntime';
import { buildSwissStandings } from '@/services/mockCompetitionViews';
import { getMockAudit } from '@/services/mockAudit';
import { getMockStoredResult } from '@/services/mockRuntime';
import { estimateRemainingTournamentMinutes } from '@/services/mockDuration';
import { equalSwissSportingRank, findSwissCutoffTie } from '@/domain/swissCutoffTie';
import type { RankedParticipant } from '@/domain/standingRankings';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal('window', Object.assign(new EventTarget(), { localStorage: {
    getItem(key: string) { return store.get(key) ?? null; },
    setItem(key: string, value: string) { store.set(key, String(value)); },
    removeItem(key: string) { store.delete(key); },
  } }));
  vi.stubGlobal('CustomEvent', class<T> extends Event {
    detail: T;
    constructor(type: string, options?: CustomEventInit<T>) { super(type); this.detail = options?.detail as T; }
  });
});
afterEach(() => vi.unstubAllGlobals());

function create(players = 4, places = 1) {
  const tournament = createMockTournament({
    name: 'Entscheid an Grenze', sport: 'table_tennis', discipline: 'SINGLES',
    tables: Math.ceil(players / 2), minimumMatches: 1,
    participantNames: Array.from({ length: players }, (_, index) => `Spieler ${index + 1}`),
    estimatedDurationMinutes: 70,
    phases: [
      { type: 'SWISS', label: 'Schweizer', entrantCount: players, groupCount: 1, swissRounds: 1, bestOf: 1, knockoutBestOf: [] },
      { type: 'KNOCKOUT', label: 'Finalrunde', entrantCount: places, groupCount: 1, swissRounds: 1, bestOf: 1, knockoutBestOf: [] },
    ],
  });
  // Isolate the historical one-round cutoff fixtures. Such a short plan is no
  // longer startable. Load the already-running round as a recovery snapshot.
  expect(startFirstStage(tournament)).toBe(false);
  const stage = tournament.stages[0];
  store.set('online-tournament:mock-phase-lifecycle:v1', JSON.stringify([{
    tournamentId: tournament.id, startedStageIds: [stage.id], completedStageIds: [], approvedSwissRounds: {},
    stageEntrants: { [stage.id]: Object.values(tournament.participantIds!) },
  }]));
  updateMockTournamentStatus(tournament.id, 'RUNNING');
  return tournament;
}

function completeRound(tournament: ReturnType<typeof create>, differences: number[] = []) {
  const matches = getMockStageMatches(tournament, tournament.stages[0]);
  matches.forEach((match, index) => {
    completeMockMatch(match.id, [{ number: 1, sideAScore: 11, sideBScore: 11 - (differences[index] ?? 4) }]);
  });
}

describe('Stichentscheid nach letzter Schweizer Runde', () => {
  it('blockiert die automatische Weitergabe bei komplett gleichen Tie-Breakern (auch nach Reload)', () => {
    const t = create();
    completeRound(t);
    const pending = getPendingSwissCutoff(t);
    expect(pending?.tie.slots).toBe(1);
    expect(pending?.tie.players).toHaveLength(2);
    expect(isStageCompleted(t, t.stages[0])).toBe(false);
    expect(isStageLockedWaiting(t, t.stages[1])).toBe(true);
    expect(getPendingSwissCutoff(t)?.signature).toBe(pending?.signature);
    expect(recordSwissCutoffSet(t, 5, 5)).toContain('gültig');
    expect(recordSwissCutoffSet(t, 2, 3)).toContain('Ungültiges Satzergebnis');
    expect(isStageCompleted(t, t.stages[0])).toBe(false);
  });

  it('bestätigt alle regulären Ergebnisse ohne den erforderlichen Stichentscheid zu überspringen', () => {
    const t = create();
    completeRound(t);
    const snapshot = getMockApprovalReviewSnapshot(t)!;
    expect(snapshot.pending.awaitingCutoff).toBe(true);
    expect(snapshot.remaining).toBe(2);
    expect(confirmAllMockApprovalReviewMatches(t.id, snapshot.token)).toEqual({ advanced: null });
    expect(getMockStageMatches(t, t.stages[0]).every(m => getMockStoredResult(m.id)?.reviewConfirmed)).toBe(true);
    expect(getPendingSwissCutoff(t)).not.toBeNull();
    expect(isStageCompleted(t, t.stages[0])).toBe(false);
    expect(isStageLockedWaiting(t, t.stages[1])).toBe(true);
  });

  it('zeigt einen geplanten Entscheidungssatz in Warteschlange und an einem Tisch als BO1-Karte', () => {
    const t = create();
    completeRound(t);
    const pending = getPendingSwissCutoff(t)!;
    expect(beginSwissCutoffSetMatch(t)).toBeNull();
    expect(getPendingSwissCutoff(t)?.decision?.mode).toBe('SET');
    const waiting = getMockRuntimeMatches(t);
    expect(waiting).toHaveLength(1);
    const match = waiting[0];
    expect(match).toMatchObject({
      sideA: pending.tie.players[0], sideB: pending.tie.players[1],
      status: 'WAITING', table: 'Noch offen', bestOf: 1, requiresWinner: true,
    });
    expect(match.phase).toContain('Stichentscheid');
    expect(getMockStageMatches(t, t.stages[0]).some((game) => game.id === match.id)).toBe(false);
    expect(findMockRuntimeMatch(match.id)?.match.id).toBe(match.id);
    expect(assignMockMatchToTable(t, match.id, 'Tisch 1')).toBe(true);
    expect(getMockRuntimeMatches(t)[0]).toMatchObject({ status: 'LIVE', table: 'Tisch 1' });
    expect(assignMockMatchToTable(t, match.id, 'Tisch 2')).toBe(false);
    expect(isStageCompleted(t, t.stages[0])).toBe(false);

    completeMockMatch(match.id, [{ number: 1, sideAScore: 11, sideBScore: 7 }]);
    expect(reviewAll(t)?.kind).toBe('STAGE');
    expect(isStageCompleted(t, t.stages[0])).toBe(true);
    expect(getPendingSwissCutoff(t)).toBeNull();
    expect(getStageEntrants(t, t.stages[1])).toEqual([pending.tie.players[0]]);
    expect(getMockStoredResult(match.id)?.adminConfirmed).toBe(true);
    expect(getSwissCutoffSetMatches(t, t.stages[0])).toHaveLength(1);
    expect(getSwissCutoffHistory(t, t.stages[0])?.sets[0]).toMatchObject({
      sideA: pending.tie.players[0], sideB: pending.tie.players[1], pointsA: 11, pointsB: 7,
    });
    // The independent play-off result must not count toward Swiss wins/BHZ.
    const stats = buildSwissStandings(t, t.stages[0]);
    expect(stats.reduce((sum, row) => sum + row.played, 0)).toBe(4);
  });

  it('kann einen vorgemerkten Stichentscheid ohne Ergebnis zurücknehmen', () => {
    const t = create();
    completeRound(t);
    expect(beginSwissCutoffSetMatch(t)).toBeNull();
    const match = getMockRuntimeMatches(t)[0];
    expect(assignMockMatchToTable(t, match.id, 'Tisch 1')).toBe(true);
    resetSwissCutoffSets(t);
    expect(getPendingSwissCutoff(t)?.decision).toBeNull();
    expect(getMockRuntimeMatches(t).find((game) => game.id === match.id)).toBeUndefined();
    expect(beginSwissCutoffSetMatch(t)).toBeNull();
    expect(getMockRuntimeMatches(t)[0].table).toBe('Noch offen');
  });

  it('setzt nach bestätigtem Entscheidungssatz den Sieger vor den Verlierer und gibt die Folgephase frei', () => {
    const t = create();
    completeRound(t);
    const pending = getPendingSwissCutoff(t)!;
    const [winner, loser] = pending.tie.players;
    expect(recordSwissCutoffSet(t, 11, 7)).toBeNull();
    expect(getPendingSwissCutoff(t)).toBeNull();
    expect(reviewAll(t)?.kind).toBe('STAGE');
    expect(isStageCompleted(t, t.stages[0])).toBe(true);
    expect(getStageEntrants(t, t.stages[1])).toEqual([winner]);
    const standings = buildSwissStandings(t, t.stages[0]);
    expect(standings.findIndex((row) => row.name === winner)).toBeLessThan(standings.findIndex((row) => row.name === loser));
    expect(standings.find((row) => row.name === winner)?.wins).toBe(1);
  });

  it('speichert den physisch ermittelten Losentscheid auch gegen die alphabetische Sortierung', () => {
    const t = create();
    completeRound(t);
    const pending = getPendingSwissCutoff(t)!;
    const [alphabetical, chosen] = pending.tie.players;
    expect(recordSwissCutoffLot(t, [alphabetical, chosen])).toContain('genau 1');
    expect(isStageCompleted(t, t.stages[0])).toBe(false);
    expect(recordSwissCutoffLot(t, [chosen])).toBeNull();
    expect(reviewAll(t)?.kind).toBe('STAGE');
    expect(getStageEntrants(t, t.stages[1])).toEqual([chosen]);
    expect(buildSwissStandings(t, t.stages[0])[0].name).toBe(chosen);
    expect(getSwissCutoffHistory(t, t.stages[0])?.mode).toBe('LOT');
    expect(getSwissCutoffHistory(t, t.stages[0])?.winners).toEqual([chosen]);
  });

  it('behandelt mehr als zwei gleichplatzierte Spieler mit mehreren Entscheidungssätzen', () => {
    const t = create(6, 2);
    completeRound(t);
    const pending = getPendingSwissCutoff(t)!;
    expect(pending.tie).toMatchObject({ slots: 2 });
    expect(pending.tie.players).toHaveLength(3);
    expect(recordSwissCutoffSet(t, 11, 7)).toBeNull();
    expect(reviewAll(t)?.kind).toBe('STAGE');
    expect(isStageCompleted(t, t.stages[0])).toBe(true);
    expect(getStageEntrants(t, t.stages[1])).toHaveLength(2);
  });

  it('kann einen laufenden Stichentscheid zurücksetzen und anschließend auslosen', () => {
    const t = create(8, 1);
    completeRound(t);
    const initial = getPendingSwissCutoff(t)!;
    expect(recordSwissCutoffSet(t, 11, 7)).toBeNull();
    expect(getPendingSwissCutoff(t)?.decision?.sets).toHaveLength(1);
    expect(isStageCompleted(t, t.stages[0])).toBe(false);
    resetSwissCutoffSets(t);
    expect(getPendingSwissCutoff(t)?.decision).toBeNull();
    expect(recordSwissCutoffLot(t, [initial.tie.players[initial.tie.players.length - 1]])).toBeNull();
    expect(reviewAll(t)?.kind).toBe('STAGE');
    expect(isStageCompleted(t, t.stages[0])).toBe(true);
  });

  it('eröffnet eine echte zusätzliche Schweizer Runde für sämtliche verbleibenden Spieler', () => {
    const t = create(6, 2);
    completeRound(t);
    const oldStandings = buildSwissStandings(t, t.stages[0]);
    expect(getPendingSwissCutoff(t)?.tie.players).toHaveLength(3);
    expect(beginSwissCutoffPlayoff(t, 'ROUND')).toContain('Abschlusskontrolle');
    reviewAll(t);
    expect(beginSwissCutoffPlayoff(t, 'ROUND')).toBeNull();
    const round2 = getMockStageMatches(t, t.stages[0]).filter((match) => match.round === 'Runde 2');
    expect(round2).toHaveLength(3);
    expect(new Set(round2.flatMap((match) => [match.sideA, match.sideB]))).toEqual(
      new Set(Array.from({ length: 6 }, (_, index) => `Spieler ${index + 1}`)),
    );
    expect(getPendingSwissCutoff(t)).toBeNull();
    expect(isStageCompleted(t, t.stages[0])).toBe(false);
    const first = round2[0];
    completeMockMatch(first.id, [{ number: 1, sideAScore: 11, sideBScore: 7 }]);
    expect(isStageCompleted(t, t.stages[0])).toBe(false);
    const after = buildSwissStandings(t, t.stages[0]);
    expect(after.find((row) => row.name === first.sideA)!.wins)
      .toBe(oldStandings.find((row) => row.name === first.sideA)!.wins + 1);
    expect(after.find((row) => row.name === first.sideA)!.played)
      .toBe(oldStandings.find((row) => row.name === first.sideA)!.played + 1);
    expect(after.find((row) => row.name === first.sideB)!.played)
      .toBe(oldStandings.find((row) => row.name === first.sideB)!.played + 1);
  });

  it('spielt Jeder-gegen-Jeden und schließt erst nach sämtlichen Ergebnissen ab', () => {
    const t = create(6, 2);
    completeRound(t);
    expect(beginSwissCutoffPlayoff(t, 'ROUND_ROBIN')).toBeNull();
    let current = getPendingSwissCutoff(t)!;
    expect(current.decision?.extraRounds?.[0].matches).toHaveLength(3);
    const fixtures = current.decision!.extraRounds![0].matches;
    const favorite = current.tie.players[0];
    const second = current.tie.players[1];
    const points = (game: typeof fixtures[number]) => {
      const winner = game.sideA === favorite || game.sideB === favorite ? favorite : second;
      return game.sideA === winner ? [11, 7] : [7, 11];
    };
    const firstScore = points(fixtures[0]);
    expect(recordSwissCutoffPlayoffResult(t, 0, firstScore[0], firstScore[1])).toBeNull();
    expect(isStageCompleted(t, t.stages[0])).toBe(false);
    expect(recordSwissCutoffPlayoffResult(t, 0, firstScore[0], firstScore[1])).toContain('bereits');
    fixtures.slice(1).forEach((game, i) => {
      const [a, b] = points(game);
      expect(recordSwissCutoffPlayoffResult(t, i + 1, a, b)).toBeNull();
    });
    expect(reviewAll(t)?.kind).toBe('STAGE');
    expect(isStageCompleted(t, t.stages[0])).toBe(true);
    current = getPendingSwissCutoff(t)!;
    expect(current).toBeNull();
    expect(getStageEntrants(t, t.stages[1])).toHaveLength(2);
    const history = getSwissCutoffHistory(t, t.stages[0]);
    expect(history?.extraRounds?.filter((round) => round.kind === 'ROUND_ROBIN')).toHaveLength(1);
    expect(history?.winners).toHaveLength(2);
  });

  it('erzwingt bei einer 1:1-Dreier-Konstellation nach direktem Vergleich einen Losentscheid', () => {
    const t = create(6, 2);
    completeRound(t);
    expect(beginSwissCutoffPlayoff(t, 'ROUND_ROBIN')).toBeNull();
    const pending = getPendingSwissCutoff(t)!;
    const [a, b, c] = pending.tie.players;
    const preferredWinners = new Set([`${a}|${b}`, `${b}|${c}`, `${c}|${a}`]);
    const games = pending.decision!.extraRounds![0].matches;
    games.forEach((game, index) => {
      const sideAWins = preferredWinners.has(`${game.sideA}|${game.sideB}`);
      const result = sideAWins ? [11, 7] : [7, 11];
      expect(recordSwissCutoffPlayoffResult(t, index, result[0], result[1])).toBeNull();
    });
    expect(isStageCompleted(t, t.stages[0])).toBe(false);
    expect(getPendingSwissCutoff(t)?.decision?.winners).toBeUndefined();
    expect(recordSwissCutoffLot(t, [a])).toContain('genau 2');
    expect(recordSwissCutoffLot(t, [a, b])).toBeNull();
    expect(reviewAll(t)?.kind).toBe('STAGE');
    expect(isStageCompleted(t, t.stages[0])).toBe(true);
    expect(getStageEntrants(t, t.stages[1])).toEqual([a, b]);
    const history = getSwissCutoffHistory(t, t.stages[0]);
    expect(history?.mode).toBe('LOT');
    expect(history?.lotPlayers).toEqual(expect.arrayContaining([a, b, c]));
    expect(history?.lotWinners).toEqual([a, b]);
    expect(history?.extraRounds?.[0].matches).toHaveLength(3);
  });

  it('führt Phase 1.5 über normale Warteschlange, Tischzuweisung und Ergebniserfassung aus', () => {
    const t = create(6, 2);
    completeRound(t);
    expect(beginSwissCutoffPlayoff(t, 'ROUND_ROBIN')).toBeNull();
    const active = getMockRuntimeMatches(t);
    expect(active).toHaveLength(3);
    expect(active.every((match) => match.status === 'WAITING' && match.bestOf === 1
      && match.phase.includes('Phase 1.5'))).toBe(true);
    const first = active[0];
    expect(findMockRuntimeMatch(first.id)?.match.id).toBe(first.id);
    expect(assignMockMatchToTable(t, first.id, 'Tisch 1')).toBe(true);
    expect(getMockRuntimeMatches(t).find((match) => match.id === first.id)).toMatchObject({
      table: 'Tisch 1', status: 'LIVE',
    });
    expect(getMockStageMatches(t, t.stages[0]).some((match) => match.id === first.id)).toBe(false);
    const winnerOrder = [...new Set(active.flatMap((game) => [game.sideA, game.sideB]))];
    const target = (game: typeof active[number]) => {
      const aPreferred = winnerOrder.indexOf(game.sideA) < winnerOrder.indexOf(game.sideB);
      return { number: 1, sideAScore: aPreferred ? 11 : 7, sideBScore: aPreferred ? 7 : 11 };
    };
    const firstResult = target(first);
    completeMockMatch(first.id, [firstResult]);
    expect(getPendingSwissCutoff(t)?.decision?.extraRounds?.[0].matches[0].pointsA).toBe(firstResult.sideAScore);
    expect(getMockRuntimeMatches(t).find((match) => match.id === first.id)?.status).toBe('FINISHED');
    expect(isStageCompleted(t, t.stages[0])).toBe(false);
    active.slice(1).forEach((game) => completeMockMatch(game.id, [target(game)]));
    expect(reviewAll(t)?.kind).toBe('STAGE');
    expect(isStageCompleted(t, t.stages[0])).toBe(true);
    expect(getSwissRoundRobinMatches(t, t.stages[0])).toHaveLength(3);
    expect(getStageEntrants(t, t.stages[1])).toHaveLength(2);
    expect(buildSwissStandings(t, t.stages[0]).reduce((sum, row) => sum + row.played, 0)).toBe(6);
    // A correction from the ordinary match editor must update Phase 1.5's
    // separate table and historical results, never the original Swiss record.
    const corrected = { ...firstResult, sideAScore: firstResult.sideBScore, sideBScore: firstResult.sideAScore };
    completeMockMatch(first.id, [corrected], 'FINISHED', true);
    expect(getSwissCutoffHistory(t, t.stages[0])?.extraRounds?.[0].matches[0]).toMatchObject({
      pointsA: corrected.sideAScore, pointsB: corrected.sideBScore,
    });
    expect(getSwissRoundRobinMatches(t, t.stages[0]).find((game) => game.id === first.id)?.score)
      .toBe(firstResult.sideAScore > firstResult.sideBScore ? '0:1' : '1:0');
    expect(buildSwissStandings(t, t.stages[0]).reduce((sum, row) => sum + row.played, 0)).toBe(6);
  });


  it('includes newly scheduled extra Swiss rounds in remaining duration but not beforehand', () => {
    const t = create(6, 2);
    completeRound(t);
    const planned = estimateRemainingTournamentMinutes(t);
    expect(planned).not.toBeNull();
    expect(beginSwissCutoffPlayoff(t, 'ROUND')).toContain('Abschlusskontrolle');
    reviewAll(t);
    expect(beginSwissCutoffPlayoff(t, 'ROUND')).toBeNull();
    const scheduled = estimateRemainingTournamentMinutes(t);
    expect(scheduled).toBeGreaterThan(planned!);
    const added = getMockStageMatches(t, t.stages[0]).filter(m => m.round === 'Runde 2');
    expect(added).toHaveLength(3);
    added.forEach(m => completeMockMatch(m.id, [{ number: 1, sideAScore: 11, sideBScore: 7 }]));
    expect(estimateRemainingTournamentMinutes(t)).toBeLessThan(scheduled!);
  });

  it('keeps obsolete round-robin tie-break games visible without using their winners in current standings', () => {
    const t = create(6, 2);
    completeRound(t);
    expect(beginSwissCutoffPlayoff(t, 'ROUND_ROBIN')).toBeNull();
    const playoff = getPendingSwissCutoff(t)!.decision!.extraRounds![0].matches;
    const favorites = getPendingSwissCutoff(t)!.tie.players;
    playoff.forEach((match, i) => {
      const preferred = favorites.indexOf(match.sideA) < favorites.indexOf(match.sideB);
      expect(recordSwissCutoffPlayoffResult(t, i, preferred ? 11 : 7, preferred ? 7 : 11)).toBeNull();
    });
    expect(reviewAll(t)?.kind).toBe('STAGE');
    expect(getSwissCutoffHistory(t, t.stages[0])?.winners).toHaveLength(2);
    const game = getMockStageMatches(t, t.stages[0])[0];
    completeMockMatch(game.id, [{ number: 1, sideAScore: 11, sideBScore: 8 }], 'FINISHED', true);
    const history = getSwissCutoffHistory(t, t.stages[0]);
    expect(history?.extraRounds?.[0].matches).toHaveLength(3);
    expect(history?.winners).toBeUndefined();
  });

  it('gibt keine weitere Schweizer Runde frei, bevor alle angesetzten Spiele fertig sind', () => {
    const t = create(8, 1);
    completeRound(t);
    expect(beginSwissCutoffPlayoff(t, 'ROUND')).toContain('Abschlusskontrolle');
    reviewAll(t);
    expect(beginSwissCutoffPlayoff(t, 'ROUND')).toBeNull();
    const round2 = getMockStageMatches(t, t.stages[0]).filter((match) => match.round === 'Runde 2');
    expect(round2).toHaveLength(4);
    expect(new Set(round2.flatMap((match) => [match.sideA, match.sideB])).size).toBe(8);
    completeMockMatch(round2[0].id, [{ number: 1, sideAScore: 11, sideBScore: 7 }]);
    expect(isStageCompleted(t, t.stages[0])).toBe(false);
    expect(getPendingSwissCutoff(t)).toBeNull();
    expect(beginSwissCutoffPlayoff(t, 'ROUND')).toContain('Kein offener Stichentscheid');
  });

  it('fordert nach Ergebniskorrekturen einen neuen Entscheid, statt eine veraltete Auswahl zu übernehmen', () => {
    const t = create();
    completeRound(t);
    const old = getPendingSwissCutoff(t)!;
    expect(recordSwissCutoffLot(t, [old.tie.players[0]])).toBeNull();
    expect(reviewAll(t)?.kind).toBe('STAGE');
    expect(isStageCompleted(t, t.stages[0])).toBe(true);
    const fixtures = getMockStageMatches(t, t.stages[0]);
    // Erst entsteht eine klare Rangfolge. Danach besteht wieder sportlicher
    // Gleichstand, aber das ursprünglich dokumentierte Los ist nicht mehr gültig.
    completeMockMatch(fixtures[0].id, [{ number: 1, sideAScore: 11, sideBScore: 6 }], 'FINISHED', true);
    expect(refreshCompletedStageQualifiers(t, t.stages[0])).toBe(false);
    completeMockMatch(fixtures[1].id, [{ number: 1, sideAScore: 11, sideBScore: 6 }], 'FINISHED', true);
    expect(refreshCompletedStageQualifiers(t, t.stages[0])).toBe(false);
    expect(isStageCompleted(t, t.stages[0])).toBe(false);
    expect(isStageLockedWaiting(t, t.stages[1])).toBe(true);
    expect(getPendingSwissCutoff(t)?.decision).toBeNull();
    expect(getPendingSwissCutoff(t)?.signature).not.toBe(old.signature);
    expect(recordSwissCutoffLot(t, [getPendingSwissCutoff(t)!.tie.players[1]])).toBeNull();
    expect(reviewAll(t)?.kind).toBe('STAGE');
    expect(isStageCompleted(t, t.stages[0])).toBe(true);
  });

  it('lässt eine eindeutige sportliche Reihenfolge ohne Modal direkt weitergehen', () => {
    const t = create();
    completeRound(t, [6, 3]);
    expect(getPendingSwissCutoff(t)).toBeNull();
    expect(reviewAll(t)?.kind).toBe('STAGE');
    expect(isStageCompleted(t, t.stages[0])).toBe(true);
  });
  it('korrigiert einen bereits freigegebenen Entscheidungssatz samt Qualifikation und Undo', () => {
    const t = create();
    completeRound(t);
    const tie = getPendingSwissCutoff(t)!;
    const [a, b] = tie.tie.players;
    expect(beginSwissCutoffSetMatch(t)).toBeNull();
    const match = getMockRuntimeMatches(t)[0];
    completeMockMatch(match.id, [{ number: 1, sideAScore: 11, sideBScore: 7 }]);
    expect(reviewAll(t)?.kind).toBe('STAGE');
    expect(getStageEntrants(t, t.stages[1])).toEqual([a]);
    expect(canEditMockMatch(t, match.id)).toBe(true);

    completeMockMatch(match.id, [{ number: 1, sideAScore: 7, sideBScore: 11 }], 'FINISHED', true);
    expect(isStageCompleted(t, t.stages[0])).toBe(false);
    expect(getSwissCutoffHistory(t, t.stages[0])?.winners).toEqual([b]);
    expect(getPendingMockApproval(t)?.kind).toBe('STAGE');
    const correction = getMockAudit(t.id).find((entry) => entry.matchId === match.id && entry.action === 'RESULT_CORRECTED');
    expect(correction).toBeDefined();
    expect(restoreMockCorrectedResult(t, correction!.id)).toBe(true);
    expect(getSwissCutoffHistory(t, t.stages[0])?.winners).toEqual([a]);
    expect(reviewAll(t)?.kind).toBe('STAGE');
    expect(getStageEntrants(t, t.stages[1])).toEqual([a]);
  });

  it('sperrt den ersten Entscheidungssatz nach der Tischzuweisung eines Folgeentscheids', () => {
    const t = create(8, 1);
    completeRound(t);
    expect(beginSwissCutoffSetMatch(t)).toBeNull();
    const first = getMockRuntimeMatches(t)[0];
    completeMockMatch(first.id, [{ number: 1, sideAScore: 11, sideBScore: 7 }]);
    const second = getMockRuntimeMatches(t).find((match) => match.id !== first.id);
    expect(second).toBeDefined();
    expect(assignMockMatchToTable(t, second!.id, 'Tisch 1')).toBe(true);
    expect(canEditMockMatch(t, first.id)).toBe(false);
    expect(() => completeMockMatch(first.id, [{ number: 1, sideAScore: 7, sideBScore: 11 }], 'FINISHED', true)).toThrow('gesperrt');
  });
});

describe('Exakter sportlicher Gleichstand', () => {
  const ranking = (name: string): RankedParticipant => ({
    name, played: 5, wins: 3, losses: 2, draws: 0,
    setsWon: 8, setsLost: 5, ballsWon: 110, ballsLost: 90, buchholz: 12.5,
  });
  it('ignoriert ausschließlich den alphabetischen Fallback und erkennt die ganze Cut-Gruppe', () => {
    const a = ranking('Anna');
    const b = ranking('Bernd');
    const c = ranking('Chris');
    expect(equalSwissSportingRank(a, b, 'table_tennis')).toBe(true);
    expect(findSwissCutoffTie([a, b, c], 'table_tennis', 1)).toEqual({
      players: ['Anna', 'Bernd', 'Chris'], slots: 1, firstRank: 1,
    });
    expect(findSwissCutoffTie([a, b, c], 'table_tennis', 3)).toBeNull();
    expect(findSwissCutoffTie([a, b, { ...c, ballsWon: 91 }], 'table_tennis', 2)).toBeNull();
  });
});
