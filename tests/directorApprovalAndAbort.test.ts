import {reviewAll} from './reviewAll';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMockAudit } from '@/services/mockAudit';
import { compareRankingRows } from '@/domain/sportScoring';
import { createMockTournament, getMockTournament, updateMockTournamentStatus } from '@/services/mockTournamentStore';
import { isStageCompleted, startFirstStage } from '@/services/mockPhaseLifecycle';
import {
  getPendingGroupCutoff, resolveGroupCutoff, abortMockTournament, adminConfirmMockMatch, approveMockProgress, confirmMockApprovalReviewMatch, confirmAllMockApprovalReviewMatches, getMockApprovalReviewSnapshot,
  completeMockMatch, getMockStageMatches, getMockStoredResult, getPendingMockApproval, getMockApprovalReviewMatches, withdrawMockParticipant,
  getMockAssignmentBlockReason,
} from '@/services/mockRuntime';
import type { MockPhaseInput } from '@/services/mockTournamentStore';

const data = new Map<string, string>();
beforeEach(() => {
  data.clear();
  vi.stubGlobal('window', Object.assign(new EventTarget(), {
    localStorage: {
      getItem(key: string) { return data.get(key) ?? null; },
      setItem(key: string, value: string) { data.set(key, String(value)); },
      removeItem(key: string) { data.delete(key); },
    },
  }));
  vi.stubGlobal('CustomEvent', class<T> extends Event {
    detail: T;
    constructor(type: string, options?: CustomEventInit<T>) {
      super(type);
      this.detail = options?.detail as T;
    }
  });
});
afterEach(() => vi.unstubAllGlobals());

function create(type: MockPhaseInput['type'] = 'SWISS', sport = 'table_tennis', rounds = 2) {
  const tournament = createMockTournament({
    name: 'Abnahmetest Turnierleitung', sport, discipline: 'SINGLES', tables: 2,
    minimumMatches: 1, participantNames: ['Anna', 'Bernd', 'Clara', 'Dieter'],
    estimatedDurationMinutes: 90,
    phases: [{ type, label: 'Phase 1', entrantCount: 4, groupCount: 1,
      swissRounds: rounds, bestOf: 1, knockoutBestOf: [1, 1] }],
  });
  expect(startFirstStage(tournament)).toBe(true);
  updateMockTournamentStatus(tournament.id, 'RUNNING');
  return tournament;
}
const set = [{ number: 1, sideAScore: 11, sideBScore: 7 }];

describe('Verbindliche Kontrollen der Turnierleitung', () => {
  it('sperrt die naechste Schweizer Runde bis zur manuellen Freigabe', () => {
    const t = create();
    const first = getMockStageMatches(t, t.stages[0]);
    expect(first).toHaveLength(2);
    first.forEach((match) => completeMockMatch(match.id, set));
    expect(getMockStageMatches(t, t.stages[0]).filter((m) => m.round === 'Runde 2')).toHaveLength(0);
    expect(getPendingMockApproval(t)).toMatchObject({ kind: 'ROUND', round: 1 });
    expect(reviewAll(t)?.kind).toBe('ROUND');
    expect(getMockStageMatches(t, t.stages[0]).filter((m) => m.round === 'Runde 2')).toHaveLength(2);
    expect(isStageCompleted(t, t.stages[0])).toBe(false);
  });

  it('merkt sich einzelne Abschlusskontrollen und gibt die nächste Runde automatisch nach dem letzten Haken frei', () => {
    const t = create();
    const first = getMockStageMatches(t, t.stages[0]);
    first.forEach((match) => completeMockMatch(match.id, set, 'FINISHED', true));
    expect(getMockApprovalReviewMatches(t).map((match) => match.id)).toEqual(first.map((match) => match.id));
    // Die normale administrative Ergebniseingabe ist KEINE Abschlusskontrolle.
    expect(getMockStoredResult(first[0].id)?.adminConfirmed).toBe(true);
    expect(getMockStoredResult(first[0].id)?.reviewConfirmed).not.toBe(true);
    expect(confirmMockApprovalReviewMatch(t, first[0].id)).toEqual({ advanced: null });
    expect(getMockStoredResult(first[0].id)?.reviewConfirmed).toBe(true);
    expect(approveMockProgress(t)).toBeNull();
    expect(getPendingMockApproval(t)).toMatchObject({ kind: 'ROUND', round: 1 });
    expect(getMockStageMatches(t, t.stages[0]).some((match) => match.round === 'Runde 2')).toBe(false);
    expect(confirmMockApprovalReviewMatch(t, first[1].id)?.advanced).toMatchObject({ kind: 'ROUND', round: 1 });
    expect(getMockStageMatches(t, t.stages[0]).filter((match) => match.round === 'Runde 2')).toHaveLength(2);
    expect(getPendingMockApproval(t)).toBeNull();
  });

  it('bestätigt alle übrigen Begegnungen genau einmal und gibt die Runde frei', () => {
    const t = create();
    const matches = getMockStageMatches(t, t.stages[0]);
    matches.forEach(match => completeMockMatch(match.id, set));
    confirmMockApprovalReviewMatch(t, matches[0].id);
    const snapshot = getMockApprovalReviewSnapshot(t)!;
    expect(snapshot.remaining).toBe(1);
    expect(confirmAllMockApprovalReviewMatches(t.id, snapshot.token).advanced).toMatchObject({ kind: 'ROUND', round: 1 });
    for (const match of matches) {
      expect(getMockStoredResult(match.id)).toMatchObject({ reviewConfirmed: true, adminConfirmed: true });
      expect(getMockAudit(t.id).filter(a => a.action === 'RESULT_CONFIRMED' && a.matchId === match.id)).toHaveLength(1);
    }
    expect(() => confirmAllMockApprovalReviewMatches(t.id, snapshot.token)).toThrow('inzwischen geändert');
    expect(getMockStageMatches(t, t.stages[0]).filter(m => m.round === 'Runde 2')).toHaveLength(2);
  });

  it('lehnt einen veralteten Dialog nach Korrektur oder Einzelbestätigung ohne Teiländerung ab', () => {
    const t = create();
    const matches = getMockStageMatches(t, t.stages[0]);
    matches.forEach(m => completeMockMatch(m.id, set));
    const before = getMockApprovalReviewSnapshot(t)!;
    completeMockMatch(matches[0].id, [{ number: 1, sideAScore: 7, sideBScore: 11 }], 'FINISHED', true);
    expect(() => confirmAllMockApprovalReviewMatches(t.id, before.token)).toThrow('inzwischen geändert');
    expect(matches.every(m => !getMockStoredResult(m.id)?.reviewConfirmed)).toBe(true);
    const after = getMockApprovalReviewSnapshot(t)!;
    confirmMockApprovalReviewMatch(t, matches[0].id);
    expect(() => confirmAllMockApprovalReviewMatches(t.id, after.token)).toThrow('inzwischen geändert');
    expect(getMockStoredResult(matches[1].id)?.reviewConfirmed).not.toBe(true);
    expect(approveMockProgress(t)).toBeNull();
  });

  it('lehnt fehlende, offene und ungültige Ergebnisse vollständig ab', () => {
    const t = create();
    const matches = getMockStageMatches(t, t.stages[0]);
    completeMockMatch(matches[0].id, set);
    expect(getMockApprovalReviewSnapshot(t)).toBeNull();
    completeMockMatch(matches[1].id, set);
    const key = 'online-tournament:mock-match-results:v2';
    const original = JSON.parse(data.get(key)!);
    data.set(key, JSON.stringify(original.map((r: {matchId: string}) => r.matchId === matches[1].id ? { ...r, sets: [] } : r)));
    const invalid = getMockApprovalReviewSnapshot(t)!;
    expect(() => confirmAllMockApprovalReviewMatches(t.id, invalid.token)).toThrow('ungültig');
    expect(matches.every(m => !getMockStoredResult(m.id)?.reviewConfirmed)).toBe(true);
    expect(getMockAudit(t.id).filter(a => a.action === 'RESULT_CONFIRMED')).toHaveLength(0);
    data.set(key, JSON.stringify(original.filter((r: {matchId: string}) => r.matchId !== matches[1].id)));
    expect(getMockApprovalReviewSnapshot(t)).toBeNull();
    expect(() => confirmAllMockApprovalReviewMatches(t.id, invalid.token)).toThrow('inzwischen geändert');
  });

  it('schließt nur das ausgewählte Turnier ab und akzeptiert gültige kampflose Ergebnisse', () => {
    const t = create('ROUND_ROBIN');
    const other = create();
    const match = getMockStageMatches(t, t.stages[0])[0];
    withdrawMockParticipant(t, match.sideA);
    getMockStageMatches(t, t.stages[0]).filter(m => m.status !== 'FINISHED').forEach(m => completeMockMatch(m.id, set));
    const otherMatches = getMockStageMatches(other, other.stages[0]);
    otherMatches.forEach(m => completeMockMatch(m.id, set));
    const title = getPendingGroupCutoff(t)!;
    expect(resolveGroupCutoff(t, [title.tie.players[0]], 'LOT', 'Los gezogen')).toBeNull();
    const snapshot = getMockApprovalReviewSnapshot(t)!;
    expect(() => confirmAllMockApprovalReviewMatches(other.id, snapshot.token)).toThrow('inzwischen geändert');
    expect(confirmAllMockApprovalReviewMatches(t.id, snapshot.token).advanced).toMatchObject({ kind: 'STAGE', isLastStage: true });
    expect(getMockTournament(t.id).status).toBe('FINISHED');
    expect(getMockTournament(other.id).status).toBe('RUNNING');
    expect(otherMatches.every(m => !getMockStoredResult(m.id)?.reviewConfirmed)).toBe(true);
  });

  it('setzt einen individuellen Prüfhaken nach einer Ergebniskorrektur zurück', () => {
    const t = create();
    const first = getMockStageMatches(t, t.stages[0]);
    first.forEach((match) => completeMockMatch(match.id, set));
    expect(confirmMockApprovalReviewMatch(t, first[0].id)).toEqual({ advanced: null });
    completeMockMatch(first[0].id, [{ number: 1, sideAScore: 7, sideBScore: 11 }], 'FINISHED', true);
    expect(getMockStoredResult(first[0].id)?.reviewConfirmed).toBe(false);
    expect(getPendingMockApproval(t)).toMatchObject({ kind: 'ROUND', round: 1 });
    expect(confirmMockApprovalReviewMatch(t, first[1].id)).toEqual({ advanced: null });
    expect(confirmMockApprovalReviewMatch(t, first[0].id)?.advanced).toMatchObject({ kind: 'ROUND', round: 1 });
  });

  it('lässt auch kampflos gewertete Spiele ohne Sätze abhaken', () => {
    const t = create();
    const first = getMockStageMatches(t, t.stages[0]);
    expect(withdrawMockParticipant(t, first[0].sideA)).toBe(true);
    const afterWithdrawal = getMockStageMatches(t, t.stages[0]);
    const walkover = afterWithdrawal.find((match) => match.score === 'W.O.');
    expect(walkover?.status).toBe('FINISHED');
    expect(walkover?.sets).toEqual([]);
    afterWithdrawal.filter((match) => match.status !== 'FINISHED')
      .forEach((match) => completeMockMatch(match.id, set));
    expect(getPendingMockApproval(t)).toMatchObject({ kind: 'ROUND', round: 1 });
    expect(confirmMockApprovalReviewMatch(t, walkover!.id)).toEqual({ advanced: null });
    expect(getMockStoredResult(walkover!.id)?.reviewConfirmed).toBe(true);
    const other = getMockApprovalReviewMatches(t).find((match) => match.id !== walkover!.id)!;
    expect(confirmMockApprovalReviewMatch(t, other.id)?.advanced?.kind).toBe('ROUND');
  });

  it('zieht nach einer Korrektur die Rundenfreigabe vor Beginn der Folgerunde zurueck', () => {
    const t = create();
    const first = getMockStageMatches(t, t.stages[0]);
    first.forEach((match) => completeMockMatch(match.id, set));
    expect(reviewAll(t)?.kind).toBe('ROUND');
    completeMockMatch(first[0].id, [{ number: 1, sideAScore: 7, sideBScore: 11 }], 'FINISHED', true);
    expect(getMockStageMatches(t, t.stages[0]).filter((m) => m.round === 'Runde 2')).toHaveLength(0);
    expect(getPendingMockApproval(t)).toMatchObject({ kind: 'ROUND', round: 1 });
  });

  it('beendet ein Turnier erst nach Phasenfreigabe', () => {
    const t = create('ROUND_ROBIN');
    getMockStageMatches(t, t.stages[0]).forEach((match) => completeMockMatch(match.id, set));
    expect(isStageCompleted(t, t.stages[0])).toBe(false);
    expect(getMockTournament(t.id).status).toBe('RUNNING');
    expect(getPendingMockApproval(t)?.kind).toBe('STAGE');
    expect(reviewAll(t)?.isLastStage).toBe(true);
    expect(isStageCompleted(t, t.stages[0])).toBe(true);
    expect(getMockTournament(t.id).status).toBe('FINISHED');
  });

  it('gibt der Turnierleitung Vorrang ohne vorgetaeuschte Spielerbestaetigungen', () => {
    const t = create('ROUND_ROBIN');
    const match = getMockStageMatches(t, t.stages[0])[0];
    completeMockMatch(match.id, set);
    expect(getMockStoredResult(match.id)?.confirmedA).toBeUndefined();
    expect(adminConfirmMockMatch(t, match.id)).toBe(true);
    expect(getMockStoredResult(match.id)).toMatchObject({ adminConfirmed: true });
    expect(getMockStoredResult(match.id)?.confirmedB).toBeUndefined();
    expect(() => completeMockMatch(match.id, [{ number: 1, sideAScore: 7, sideBScore: 11 }]))
      .toThrow('Turnierleitung');
    expect(getMockStoredResult(match.id)?.sets).toEqual(set);
  });

  it('bricht ein Turnier ohne kuenstlichen Sieger ab und erhaelt Resultate', () => {
    const t = create('ROUND_ROBIN');
    const matches = getMockStageMatches(t, t.stages[0]);
    completeMockMatch(matches[0].id, set);
    expect(abortMockTournament(t, 'Halle gesperrt')).toBe(true);
    expect(getMockTournament(t.id).status).toBe('ABORTED');
    expect(getMockStoredResult(matches[0].id)?.status).toBe('FINISHED');
    expect(getMockStageMatches(t, t.stages[0]).find((match) => match.id === matches[1].id)?.status).toBe('CANCELLED');
    expect(getMockAssignmentBlockReason(t, matches[1].id, 'Tisch 1')).not.toBeNull();
    expect(getPendingMockApproval(t)).toBeNull();
    expect(abortMockTournament(t, 'nochmal')).toBe(false);
  });

  it('ordnet Schweizer Ergebnissportarten nach angezeigten 3/1/0-Punkten vor SB', () => {
    const winner = { name: 'A', wins: 1, draws: 0, setsWon: 1, setsLost: 0, ballsWon: 2, ballsLost: 1, buchholz: 0 };
    const drawn = { name: 'B', wins: 0, draws: 2, setsWon: 0, setsLost: 0, ballsWon: 2, ballsLost: 2, buchholz: 100 };
    expect(compareRankingRows('football', winner, drawn, true)).toBeLessThan(0);
    const tied = { ...winner, name: 'C', buchholz: 2 };
    expect(compareRankingRows('football', winner, tied, true)).toBeGreaterThan(0);
  });
});
