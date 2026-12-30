import {reviewAll} from './reviewAll';
import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { createMockTournament, updateMockTournamentStatus, getMockTournament, updateMockParticipantName } from '@/services/mockTournamentStore';
import { getPhaseLifecycle, confirmSwissReduction, swissReduction, startFirstStage, startStage, isStageCompleted, getStageEntrants, getStageStartIssue } from '@/services/mockPhaseLifecycle';
import { reconcileWithdrawalsForTournament, getMockStageBaseMatches, getPendingGroupCutoff, resolveGroupCutoff, getPendingMockApproval, getMockStageMatches, canEditMockMatch, completeMockMatch, assignMockMatchToTable, getMockStoredResult, withdrawMockParticipant, restoreMockParticipant, canRestoreMockParticipant, saveMockMatchSets, abortMockTournament, canWithdrawMockParticipant } from '@/services/mockRuntime';
import { getGroupAssignments, setParticipantGroup, toggleBracketPin, getPinnedBracketSlots, getBracketSlots, randomizeSwissOrder, getSwissOrder } from '@/services/mockDrawStore';
import { getMockConfirmedFinalStandings, getMockFinalStandings, getMockParticipantProgress } from '@/services/mockParticipantProgress';
import { summarizeParticipantStatuses } from '@/domain/participantStatistics';
import { getMockAudit } from '@/services/mockAudit';
import { setMockTableBlocked } from '@/services/mockTableLocks';
import type { MockPhaseInput } from '@/services/mockTournamentStore';

const values = new Map<string, string>();
beforeEach(() => {
  values.clear();
  vi.stubGlobal('window', Object.assign(new EventTarget(), { localStorage: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, String(value)); },
    removeItem: (key: string) => { values.delete(key); },
  }}));
  vi.stubGlobal('CustomEvent', class<T> extends Event {
    detail: T;
    constructor(type: string, init?: CustomEventInit<T>) { super(type); this.detail = init?.detail as T; }
  });
});
afterEach(() => vi.unstubAllGlobals());
const win = [{ number: 1, sideAScore: 11, sideBScore: 7 }];
const lose = [{ number: 1, sideAScore: 7, sideBScore: 11 }];
function phase(type: MockPhaseInput['type'], n: number): MockPhaseInput {
  return { type, label: type, entrantCount: n, bestOf: 1, swissRounds: 2, groupCount: 2,
    knockoutBestOf: [1, 1, 1], breakKind: 'minutes', breakMinutes: 30 };
}
function create(types: MockPhaseInput[], prefix = 'P', count = 4) {
  return createMockTournament({ name: prefix, sport: 'table_tennis', discipline: 'SINGLES',
    tables: 3, minimumMatches: 1, estimatedDurationMinutes: 90,
    participantNames: Array.from({ length: count }, (_, i) => `${prefix} Spieler${i}`), phases: types });
}
function approveWithGroupTie(t: ReturnType<typeof create>) {
  const cutoff = getPendingGroupCutoff(t);
  if (cutoff) {
    expect(resolveGroupCutoff(t, cutoff.tie.players.slice(0, cutoff.tie.slots),
      'PLAYOFF', 'Separat ausgetragener Stichentscheid 11:7')).toBeNull();
  }
  return reviewAll(t);
}
function start(t: ReturnType<typeof create>) {
  expect(startFirstStage(t)).toBe(true);
  updateMockTournamentStatus(t.id, 'RUNNING');
}

describe('local director integrity', () => {
  it('never uses another tournament to lock or clear future rounds', () => {
    const a = create([phase('KNOCKOUT', 8)], 'A', 8);
    const b = create([phase('KNOCKOUT', 8)], 'B', 8);
    start(a); start(b);
    const quartersA = getMockStageMatches(a, a.stages[0]);
    const quartersB = getMockStageMatches(b, b.stages[0]);
    quartersA.forEach(m => completeMockMatch(m.id, win));
    quartersB.forEach(m => completeMockMatch(m.id, win));
    const semifinalB = getMockStageMatches(b, b.stages[0]).find(m => m.round === 'Halbfinale')!;
    expect(assignMockMatchToTable(b, semifinalB.id, 'Tisch 1')).toBe(true);
    expect(canEditMockMatch(a, quartersA[0].id)).toBe(true);
    completeMockMatch(quartersA[0].id, lose, 'FINISHED', true);
    expect(getMockStoredResult(quartersB[0].id)?.sets).toEqual(win);
    expect(getMockStageMatches(b, b.stages[0]).find(m => m.id === semifinalB.id)?.table).toBe('Tisch 1');
  });

  it('isolates Swiss pairing approval from another tournament already in its next round', () => {
    const a = create([phase('SWISS', 4)], 'SwissA');
    const b = create([phase('SWISS', 4)], 'SwissB');
    start(a); start(b);
    const firstA = getMockStageMatches(a, a.stages[0]);
    const firstB = getMockStageMatches(b, b.stages[0]);
    firstA.forEach(m => completeMockMatch(m.id, win));
    firstB.forEach(m => completeMockMatch(m.id, win));
    expect(reviewAll(a)?.kind).toBe('ROUND');
    expect(reviewAll(b)?.kind).toBe('ROUND');
    const bNext = getMockStageMatches(b, b.stages[0]).find(m => m.round === 'Runde 2')!;
    expect(assignMockMatchToTable(b, bNext.id, 'Tisch 2')).toBe(true);
    expect(canEditMockMatch(a, firstA[0].id)).toBe(true);
    completeMockMatch(firstA[0].id, lose, 'FINISHED', true);
    expect(getMockStageMatches(b, b.stages[0]).find(m => m.id === bNext.id)?.table).toBe('Tisch 2');
  });

  it('reapproves a correction during a break and updates next phase entrants', () => {
    const t = create([phase('GROUPS', 4), phase('BREAK', 2), phase('KNOCKOUT', 2)]);
    start(t);
    const [group, pause, ko] = t.stages;
    const games = getMockStageMatches(t, group);
    games.forEach(m => completeMockMatch(m.id, win));
    expect(approveWithGroupTie(t)?.kind).toBe('STAGE');
    expect(startStage(t, pause)).toBe(true);
    updateMockTournamentStatus(t.id, 'PAUSED');
    completeMockMatch(games[0].id, lose, 'FINISHED', true);
    expect(isStageCompleted(t, group)).toBe(false);
    expect(getMockTournament(t.id).status).toBe('PAUSED');
    expect(getPendingMockApproval(t)?.stageId).toBe(group.id);
    expect(approveWithGroupTie(t)?.kind).toBe('STAGE');
    expect(getStageEntrants(t, ko)).toContain(games[0].sideB);
    expect(getStageEntrants(t, ko)).not.toContain(games[0].sideA);
    expect(getStageEntrants(t, pause)).toEqual(getStageEntrants(t, ko));
  });

  it('replaces and restores withdrawn qualifiers during a scheduled break', () => {
    const t = create([phase('GROUPS', 4), phase('BREAK', 2), phase('KNOCKOUT', 2)]);
    start(t);
    getMockStageMatches(t, t.stages[0]).forEach(m => completeMockMatch(m.id, win));
    expect(approveWithGroupTie(t)).not.toBeNull();
    expect(startStage(t, t.stages[1])).toBe(true);
    const selected = getStageEntrants(t, t.stages[2])[0];
    expect(withdrawMockParticipant(t, selected)).toBe(true);
    if (getPendingGroupCutoff(t)) expect(approveWithGroupTie(t)?.kind).toBe('STAGE');
    expect(getStageEntrants(t, t.stages[2])).toHaveLength(2);
    expect(getStageEntrants(t, t.stages[2])).not.toContain(selected);
    expect(canRestoreMockParticipant(t, selected)).toBe(true);
    expect(restoreMockParticipant(t, selected)).toBe(true);
    expect(getStageEntrants(t, t.stages[2])).toContain(selected);
  });

  it('approves bye-only Swiss rounds without fabricating a normal match', () => {
    const t = create([phase('SWISS', 3)], 'S', 3);
    start(t);
    const match = getMockStageMatches(t, t.stages[0])[0];
    expect(match).toBeDefined();
    const remaining = match.sideA;
    for (const p of t.participantNames!.filter(p => p !== remaining)) {
      expect(withdrawMockParticipant(t, p)).toBe(true);
    }
    expect(approveWithGroupTie(t)?.kind).toBe('ROUND');
    expect(getMockStageMatches(t, t.stages[0]).filter(m => m.round === 'Runde 2')).toHaveLength(0);
    expect(getPendingMockApproval(t)).toMatchObject({ kind: 'STAGE', round: 2 });
  });

  it('audits table locks and in-progress corrections and rejects unknown IDs', () => {
    const t = create([phase('ROUND_ROBIN', 4)]);
    start(t);
    setMockTableBlocked(t, 'Tisch 1', true);
    setMockTableBlocked(t, 'Tisch 1', false);
    const m = getMockStageMatches(t, t.stages[0])[0];
    saveMockMatchSets(m.id, win); saveMockMatchSets(m.id, lose);
    const audit = getMockAudit(t.id);
    expect(audit.filter(e => e.action === 'SET_SAVED')).toHaveLength(2);
    expect(audit.some(e => e.action === 'TABLE_BLOCKED')).toBe(true);
    expect(audit.some(e => e.action === 'TABLE_UNBLOCKED')).toBe(true);
    expect(getMockTournament('absent').stages).toHaveLength(0);
  });

  it('allows empty groups but rejects singleton groups until moved', () => {
    const t = create([phase('GROUPS', 4)]);
    const stage = t.stages[0];
    const assignments = getGroupAssignments(t, stage);
    const membersB = t.participantNames!.filter(name => assignments[name] === 1);
    expect(membersB).toHaveLength(2);
    expect(setParticipantGroup(t, stage, membersB[0], 0)).toBe(true);
    expect(getStageStartIssue(t, stage)).toContain('nur einen Teilnehmer');
    expect(startFirstStage(t)).toBe(false);
    expect(setParticipantGroup(t, stage, membersB[1], 0)).toBe(true);
    expect(getStageStartIssue(t, stage)).toBeNull();
    expect(startFirstStage(t)).toBe(true);
  });

  it('rejects a next phase when only one eligible participant remains', () => {
    const t = create([phase('ROUND_ROBIN', 2), phase('KNOCKOUT', 2)], 'Small', 2);
    start(t);
    getMockStageMatches(t, t.stages[0]).forEach(m => completeMockMatch(m.id, win));
    expect(approveWithGroupTie(t)?.kind).toBe('STAGE');
    const qualified = getStageEntrants(t, t.stages[1])[0];
    expect(withdrawMockParticipant(t, qualified)).toBe(true);
    expect(getStageEntrants(t, t.stages[1])).toHaveLength(1);
    expect(getStageStartIssue(t, t.stages[1])).toContain('mindestens zwei');
    expect(startStage(t, t.stages[1])).toBe(false);
  });

  it('prevents withdrawals after abort without changing completed group results', () => {
    const t = create([phase('GROUPS', 4)]);
    start(t);
    const match = getMockStageMatches(t, t.stages[0])[0];
    completeMockMatch(match.id, win);
    expect(abortMockTournament(t, 'Test')).toBe(true);
    const snapshot = getMockStoredResult(match.id);
    expect(canWithdrawMockParticipant(t, match.sideA)).toBe(false);
    expect(withdrawMockParticipant(t, match.sideA)).toBe(false);
    expect(getMockStoredResult(match.id)).toEqual(snapshot);
  });

  it('rebuilds a pinned knockout draw when a qualifier withdraws', () => {
    const t = create([phase('GROUPS', 4), phase('KNOCKOUT', 2)]);
    start(t);
    getMockStageMatches(t, t.stages[0]).forEach(m => completeMockMatch(m.id, win));
    expect(approveWithGroupTie(t)?.kind).toBe('STAGE');
    const ko = t.stages[1];
    const originallyQualified = getStageEntrants(t, ko);
    expect(toggleBracketPin(t, ko, 0)).toBe(true);
    expect(getPinnedBracketSlots(t, ko)).toEqual([0]);
    expect(withdrawMockParticipant(t, originallyQualified[0])).toBe(true);
    // A new exact tie on the reserve boundary requires a director decision.
    if (getPendingGroupCutoff(t)) expect(approveWithGroupTie(t)?.kind).toBe('STAGE');
    expect(getStageEntrants(t, ko)).not.toContain(originallyQualified[0]);
    expect(getPinnedBracketSlots(t, ko)).toEqual([]);
    expect(getBracketSlots(t, ko)).toEqual(expect.arrayContaining(getStageEntrants(t, ko)));
    expect(getMockAudit(t.id).some(e => e.action === 'KNOCKOUT_DRAW_REBUILT')).toBe(true);
  });

  it('rechecks pinned knockout positions after a corrected phase is reapproved', () => {
    const t = create([phase('GROUPS', 4), phase('KNOCKOUT', 2)]);
    start(t);
    const matches = getMockStageMatches(t, t.stages[0]);
    matches.forEach(m => completeMockMatch(m.id, win));
    expect(approveWithGroupTie(t)?.kind).toBe('STAGE');
    expect(toggleBracketPin(t, t.stages[1], 0)).toBe(true);
    expect(getPinnedBracketSlots(t, t.stages[1])).toEqual([0]);
    const previous = getStageEntrants(t, t.stages[1]);
    completeMockMatch(matches[0].id, lose, 'FINISHED', true);
    expect(approveWithGroupTie(t)?.kind).toBe('STAGE');
    expect(getStageEntrants(t, t.stages[1])).not.toEqual(previous);
    expect(getPinnedBracketSlots(t, t.stages[1])).toEqual([]);
    expect(getMockAudit(t.id).some(e => e.action === 'KNOCKOUT_DRAW_REBUILT')).toBe(true);
  });

  it('keeps a manually paused tournament paused after correcting an approved stage', () => {
    const t = create([phase('ROUND_ROBIN', 4), phase('KNOCKOUT', 2)]);
    start(t);
    const first = getMockStageMatches(t, t.stages[0])[0];
    getMockStageMatches(t, t.stages[0]).forEach(m => completeMockMatch(m.id, win));
    expect(approveWithGroupTie(t)?.kind).toBe('STAGE');
    updateMockTournamentStatus(t.id, 'RUNNING');
    updateMockTournamentStatus(t.id, 'PAUSED');
    completeMockMatch(first.id, lose, 'FINISHED', true);
    expect(getMockTournament(t.id).status).toBe('PAUSED');
    expect(isStageCompleted(t, t.stages[0])).toBe(false);
  });


  it('marks non-qualifiers as reserves and promotes them after a qualifier withdraws', () => {
    const t = create([phase('GROUPS', 4), phase('KNOCKOUT', 2)]);
    start(t);
    getMockStageMatches(t, t.stages[0]).forEach(m => completeMockMatch(m.id, win));
    expect(approveWithGroupTie(t)?.kind).toBe('STAGE');
    const firstQualifiers = getStageEntrants(t, t.stages[1]);
    const reserves = t.participantNames!.filter(n => !firstQualifiers.includes(n));
    expect(reserves).toHaveLength(2);
    const upcoming = t.stages[1].name;
    reserves.forEach(name => {
      expect(getMockParticipantProgress(t, name).status).toBe(`Nicht für Phase ${upcoming} qualifiziert`);
      expect(canWithdrawMockParticipant(t, name)).toBe(false);
    });
    firstQualifiers.forEach(name => expect(getMockParticipantProgress(t, name).status).toBe('Aktiv'));
    const statistics = summarizeParticipantStatuses(t.participantNames!.map(name => getMockParticipantProgress(t, name).status));
    expect(statistics).toMatchObject({ remaining: 2, eliminated: 0, reserves: 2 });

    expect(withdrawMockParticipant(t, firstQualifiers[0])).toBe(true);
    if (getPendingGroupCutoff(t)) expect(approveWithGroupTie(t)?.kind).toBe('STAGE');
    const promoted = getStageEntrants(t, t.stages[1]).find(name => reserves.includes(name));
    expect(promoted).toBeDefined();
    expect(getMockParticipantProgress(t, promoted!).status).toBe('Aktiv');
    expect(startStage(t, t.stages[1])).toBe(true);
    expect(getMockParticipantProgress(t, reserves.find(name => name !== promoted)!).status).toBe('Ausgeschieden');
  });

  it('keeps the reserve status visible during a planned break', () => {
    const t = create([phase('GROUPS', 4), phase('BREAK', 4), phase('KNOCKOUT', 2)]);
    start(t);
    getMockStageMatches(t, t.stages[0]).forEach(m => completeMockMatch(m.id, win));
    expect(approveWithGroupTie(t)?.kind).toBe('STAGE');
    expect(startStage(t, t.stages[1])).toBe(true);
    const finalists = getStageEntrants(t, t.stages[2]);
    const reserve = t.participantNames!.find(name => !finalists.includes(name))!;
    expect(getMockParticipantProgress(t, reserve).status).toBe('Nicht für Phase KNOCKOUT qualifiziert');
    expect(getMockParticipantProgress(t, finalists[0]).status).toBe('Aktiv');
  });

  it('preserves a prepared Swiss ordering but adapts entrants after a correction', () => {
    const t = create([phase('GROUPS', 6), phase('SWISS', 3)], 'Swiss', 6);
    start(t);
    const games = getMockStageMatches(t, t.stages[0]);
    games.forEach(m => completeMockMatch(m.id, win));
    expect(approveWithGroupTie(t)?.kind).toBe('STAGE');
    const previous = getStageEntrants(t, t.stages[1]);
    expect(randomizeSwissOrder(t, t.stages[1])).toBe(true);
    expect(getMockAudit(t.id).some(e => e.action === 'DRAW_CHANGED')).toBe(true);
    completeMockMatch(games[0].id, lose, 'FINISHED', true);
    expect(approveWithGroupTie(t)?.kind).toBe('STAGE');
    const next = getStageEntrants(t, t.stages[1]);
    expect(next).not.toEqual(previous);
    expect(new Set(getSwissOrder(t, t.stages[1]))).toEqual(new Set(next));
    expect(getMockAudit(t.id).some(e => e.action === 'FOLLOWUP_DRAW_ADJUSTED')).toBe(true);
  });

  it('audits manual group moves independently from match results', () => {
    const t = create([phase('GROUPS', 4)]);
    const stage = t.stages[0];
    const participant = t.participantNames![0];
    const original = getGroupAssignments(t, stage)[participant];
    expect(setParticipantGroup(t, stage, participant, original === 0 ? 1 : 0)).toBe(true);
    expect(getMockAudit(t.id).some(e => e.action === 'DRAW_CHANGED' && e.description.includes(participant))).toBe(true);
  });

  it('updates Swiss decisions and walkover references after a participant rename', () => {
    const t = create([phase('SWISS', 4)]);
    const old = t.participantNames![0];
    const key = `${t.id}:${t.stages[0].id}`;
    values.set('online-tournament:swiss-cutoff-decisions:v1',
      JSON.stringify({ [key]: { signature: JSON.stringify({ names: [old] }), winners: [old] } }));
    const matchId = `${t.stages[0].id}-sw-r1-m1`;
    values.set('online-tournament:mock-match-results:v2',
      JSON.stringify([{ matchId, status: 'FINISHED', sets: [], forcedWinner: old }]));
    expect(updateMockParticipantName(t.id, old, 'Neu', 'Spieler', '4567')).toBe(true);
    const saved = JSON.parse(values.get('online-tournament:swiss-cutoff-decisions:v1')!)[key];
    expect(saved.winners).toEqual(['Neu Spieler']);
    expect(JSON.parse(saved.signature).names).toEqual(['Neu Spieler']);
    expect(getMockStoredResult(matchId)?.forcedWinner).toBe('Neu Spieler');
    expect(getMockAudit(t.id)[0].action).toBe('PARTICIPANT_UPDATED');
  });
});

describe('EP3 – vollständiger Plan und sportliche Übergänge', () => {
  it('blockiert unvollständige oder überlappende Doppel vor dem Einfrieren', () => {
    const t = create([phase('ROUND_ROBIN', 4)]);
    t.discipline = 'DOUBLES';
    expect(startFirstStage(t)).toBe(false);
    t.participantNames = ['A / B', 'C / D', 'E / F', 'G / b'];
    expect(getStageStartIssue(t, t.stages[0])).toContain('Doppelpartner');
    expect(getPhaseLifecycle(t).startedStageIds).toEqual([]);
  });

  it('EP7-F002: sperrt gleichnamige Partner ohne bestätigte getrennte Identitäten', () => {
    const t = create([phase('ROUND_ROBIN', 4)]);
    t.discipline = 'DOUBLES';
    t.participantNames = ['A / A', 'C / D', 'E / F', 'G / H'];
    expect(getStageStartIssue(t, t.stages[0])).toContain('Doppelpartner');
    expect(getPhaseLifecycle(t).startedStageIds).toEqual([]);
  });

  it('sperrt einen unmöglichen Übergang auch hinter einer Pause und lässt den Startzustand unangetastet', () => {
    const t = create([phase('ROUND_ROBIN', 4), phase('BREAK', 3), { ...phase('SWISS', 3), swissRounds: 3 }]);
    expect(getStageStartIssue(t, t.stages[0])).toContain('Phase 3');
    expect(startFirstStage(t)).toBe(false);
    expect(startStage(t, t.stages[0])).toBe(false);
    expect(getPhaseLifecycle(t).startedStageIds).toEqual([]);
  });

  it('behält beim Wechsel vom Achtel- zum Viertelfinale das BO des Finales und des Halbfinales', () => {
    const t = create([{ ...phase('KNOCKOUT', 9), knockoutBestOf: [1, 3, 5, 7] }], 'K', 9);
    expect(withdrawMockParticipant(t, t.participantNames![0])).toBe(true);
    const preview = getMockStageBaseMatches(t, t.stages[0]);
    expect(preview.map(m => m.bestOf)).toEqual([3,3,3,3,5,5,7,7]);
    start(t);
    const fresh = getMockTournament(t.id);
    expect(getMockStageBaseMatches(fresh, fresh.stages[0]).map(m => m.id)).toEqual(preview.map(m => m.id));
    expect(fresh.stages[0].settings.roundBestOf).toBe('3,5,7');
    expect(getMockStageBaseMatches(fresh, fresh.stages[0]).map(m => m.bestOf)).toEqual([3,3,3,3,5,5,7,7]);
  });

  it('schützt bei späterem Rückzug historische Gruppenspiele auch nach Wiederöffnung', () => {
    const t = create([phase('GROUPS', 4), phase('KNOCKOUT', 2)]);
    start(t);
    const games = getMockStageMatches(t, t.stages[0]);
    games.forEach(m => completeMockMatch(m.id, win));
    expect(approveWithGroupTie(t)?.kind).toBe('STAGE');
    expect(withdrawMockParticipant(t, games[0].sideA)).toBe(true);
    expect(canEditMockMatch(t, games[0].id)).toBe(true);
    completeMockMatch(games[0].id, lose, 'FINISHED', true);
    reconcileWithdrawalsForTournament(t);
    expect(getMockStoredResult(games[0].id)?.sets).toEqual(lose);
    expect(getMockStoredResult(games[0].id)?.forcedWinner).toBeUndefined();
  });

  it('teilt die letzten Plätze über Gruppen hinweg und gibt belegte Tische frei', () => {
    const t = create([phase('GROUPS', 7), phase('KNOCKOUT', 2)], 'G', 7);
    start(t);
    const games = getMockStageMatches(t, t.stages[0]);
    const a = games[0], b = games.find(m => m.round !== a.round)!;
    expect(assignMockMatchToTable(getMockTournament(t.id), a.id, 'Tisch 1')).toBe(true);
    for (const m of [a,b]) expect(withdrawMockParticipant(t, m.sideA)).toBe(true);
    expect(canEditMockMatch(t, a.id)).toBe(false);
    expect(getMockStageMatches(t, t.stages[0]).find(m => m.id === a.id)?.table).toBe('Noch offen');
    getMockStageMatches(t, t.stages[0]).filter(m => m.status !== 'FINISHED').forEach(m => completeMockMatch(m.id, win));
    expect(approveWithGroupTie(t)?.kind).toBe('STAGE');
    expect(startStage(t, t.stages[1])).toBe(true);
    for (const rows of [getMockFinalStandings(t), getMockConfirmedFinalStandings(t)]) {
      expect(rows.filter(row => row.status === 'Zurückgezogen').map(row => row.placement)).toEqual(['Platz 6–7', 'Platz 6–7']);
    }
  });

  it('propagiert einen leeren KO-Zweig und sperrt automatische Siege nach Neustart', () => {
    const t = create([phase('KNOCKOUT', 4)]);
    start(t);
    const [left, right] = getMockStageMatches(t, t.stages[0]);
    expect(withdrawMockParticipant(t, left.sideA)).toBe(true);
    expect(canEditMockMatch(t, left.id)).toBe(false);
    expect(() => completeMockMatch(left.id, win, 'FINISHED', true)).toThrow('gesperrt');
    expect(withdrawMockParticipant(t, left.sideB)).toBe(true);
    completeMockMatch(right.id, win);
    const fresh = getMockTournament(t.id);
    reconcileWithdrawalsForTournament(fresh);
    expect(getMockStageBaseMatches(fresh, fresh.stages[0]).find(m => m.round === 'Finale')?.autoWinner).toBe(right.sideA);
    expect(reviewAll(fresh)?.kind).toBe('STAGE');
    expect(getMockFinalStandings(getMockTournament(t.id))[0].name).toBe(right.sideA);
  });

  it('verhindert einen erfundenen Sieger nach Rückzug beider Finalisten', () => {
    const t = create([phase('KNOCKOUT', 2)], 'Finale', 2);
    start(t);
    for (const name of t.participantNames!) expect(withdrawMockParticipant(t, name)).toBe(true);
    expect(getPendingMockApproval(t)).toBeNull();
    expect(reviewAll(t)).toBeNull();
    expect(getMockTournament(t.id).status).toBe('RUNNING');
  });

  it.each([false, true])('reduziert nur nach Bestätigung und respektiert Pausenkonflikte (%s)', (pause) => {
    const t = create([phase('ROUND_ROBIN', 4), { ...phase('SWISS', 4), swissRounds: 3, inlineBreakAfterRound: pause ? 2 : 0 }]);
    start(t);
    getMockStageMatches(t, t.stages[0]).forEach(m => completeMockMatch(m.id, win));
    expect(reviewAll(t)?.kind).toBe('STAGE');
    expect(withdrawMockParticipant(t, t.participantNames![0])).toBe(true);
    const fresh = getMockTournament(t.id), stage = fresh.stages[1];
    expect(startStage(fresh, stage)).toBe(false);
    expect(swissReduction(fresh, stage)?.rounds).toBe(2);
    expect(confirmSwissReduction(t.id, stage.id, 4, 2)).toBe(false);
    expect(confirmSwissReduction(t.id, stage.id, 3, 2)).toBe(!pause);
    const restored = getMockTournament(t.id);
    expect(restored.stages[1].settings.rounds).toBe(pause ? 3 : 2);
    expect(startStage(restored, restored.stages[1])).toBe(!pause);
    expect(isStageCompleted(restored, restored.stages[0])).toBe(true);
    expect(confirmSwissReduction(t.id, stage.id, 3, 2)).toBe(false);
  });

  it('verlangt ein Siegerlos im Schweizer Abschluss und verwirft es bei geänderter Wertung', () => {
    const t = create([phase('SWISS', 8)], 'S', 8);
    start(t);
    getMockStageMatches(t, t.stages[0]).forEach(m => completeMockMatch(m.id, win));
    expect(reviewAll(t)?.kind).toBe('ROUND');
    const games = getMockStageMatches(t, t.stages[0]).filter(m => m.status !== 'FINISHED');
    games.forEach(m => completeMockMatch(m.id, win));
    const title = getPendingGroupCutoff(t)!;
    expect(title.scope).toBe('title');
    const chosen = title.tie.players.slice(-1);
    expect(resolveGroupCutoff(t, chosen, 'PLAYOFF', 'Spiel')).toContain('Losentscheid');
    expect(resolveGroupCutoff(t, chosen, 'LOT', 'Los gezogen')).toBeNull();
    expect(getPendingGroupCutoff(getMockTournament(t.id))).toBeNull();
    completeMockMatch(games.at(-1)!.id, [{ number: 1, sideAScore: 11, sideBScore: 5 }], 'FINISHED', true);
    expect(getPendingGroupCutoff(t)?.scope).toBe('title');
  });
});

import { getMockRuntimeMatches, getTieMatches, startTieRound, resetTieRound, tieOptions } from '@/services/mockRuntime';
import { buildMockBracket, buildMockGroups, getPreviousStageFinishLabels } from '@/services/mockCompetitionViews';
import { captureTournamentBackup } from '@/services/localTournamentStorage';

describe('EP3.1', () => {
  function championship(groups = 2) {
    const n = groups * 2;
    const t = create([{ ...phase('GROUPS', n), groupCount:groups }], 'Los', n);
    start(t);
    const stage = t.stages[0];
    getMockStageMatches(t, stage).forEach(m => completeMockMatch(m.id, win));
    const current = getMockTournament(t.id);
    const title = getPendingGroupCutoff(current)!;
    expect(title.scope).toBe('title');
    expect(title.tie.players).toHaveLength(groups);
    return {t:current,stage,title};
  }

  it.each([true,false])('entscheidet das verbleibende Halbfinale um Platz 1 und 2, Rückzug zuerst %s', before => {
    const t = create([phase('ROUND_ROBIN', 4), phase('KNOCKOUT',4)]);
    start(t);
    for(const m of getMockStageMatches(t,t.stages[0])) completeMockMatch(m.id,m.sideA<m.sideB?win:lose);
    expect(reviewAll(t)?.kind).toBe('STAGE');
    const stage=t.stages[1];
    expect(startStage(t,stage)).toBe(true);
    const [left,right]=getMockStageMatches(t,stage);
    expect(getPreviousStageFinishLabels(t,stage)[left.sideA]).toContain('ROUND_ROBIN · Platz');
    if(!before) completeMockMatch(right.id,win);
    for(const n of [left.sideA,left.sideB]) expect(withdrawMockParticipant(t,n)).toBe(true);
    if(before) completeMockMatch(right.id,win);
    const tree=buildMockBracket(t,stage).flatMap(r=>r.matches);
    expect(tree.filter(m=>m.omitted)).toHaveLength(2);
    expect(tree.find(m=>m.decidesTitle)?.id).toBe(right.id);
    expect(tree.find(m=>m.id===left.id)?.bothWithdrawn).toBe(true);
    expect(getMockParticipantProgress(t,right.sideB).placement).toBe('Platz 2');
    expect(reviewAll(t)?.kind).toBe('STAGE');
    const final=getMockTournament(t.id);
    const rows=getMockConfirmedFinalStandings(final);
    expect(rows.map(r=>r.placement)).toEqual(['Platz 1','Platz 2','Platz 3–4','Platz 3–4']);
    for(const r of rows) expect(getMockParticipantProgress(final,r.name).placement).toBe(r.placement);
  });

  it('bewahrt BO, IDs und Gruppenergebnisse und prüft das Entscheidungsspiel', async () => {
    const {t,stage,title}=championship();
    const standings=buildMockGroups(t,stage);
    expect(startTieRound(t,title,'MATCH',4)).toBeTruthy();
    expect(startTieRound(t,title,'MATCH',3)).toBeNull();
    expect(startTieRound(t,title,'MATCH',3)).toBeTruthy();
    const [m]=getMockRuntimeMatches(t);
    expect(m.bestOf).toBe(3);
    expect(assignMockMatchToTable(t,m.id,'Tisch 1')).toBe(true);
    const restored=getMockTournament(t.id);
    expect(getMockRuntimeMatches(restored)[0]).toMatchObject({id:m.id,table:'Tisch 1'});
    expect((await captureTournamentBackup(t.id)).entries['online-tournament:group-cutoff-decisions:v1']).toContain(m.id);
    expect(resolveGroupCutoff(t,[m.sideB],'LOT','Los gezogen')).toBeTruthy();
    expect(resetTieRound(t,tieOptions(t,title).last!.id)).toBeTruthy();
    expect(canEditMockMatch(t,getMockStageMatches(t,stage)[0].id)).toBe(false);
    expect(()=>completeMockMatch(m.id,win)).toThrow();
    completeMockMatch(m.id,[...win,{...win[0],number:2}]);
    expect(buildMockGroups(t,stage)).toEqual(standings);
    expect(getPendingGroupCutoff(t)).toBeNull();
    expect(getPendingMockApproval(t)?.completedMatches).toBe(3);
    completeMockMatch(m.id,[...lose,{...lose[0],number:2}],'FINISHED',true);
    expect(reviewAll(t)?.kind).toBe('STAGE');
    expect(getMockConfirmedFinalStandings(getMockTournament(t.id))[0].name).toBe(m.sideB);
  });

  it('erlaubt Zurücksetzen nur vor Spielbeginn und archiviert entwertete Entscheidungen',()=>{
    const {t,title,stage}=championship();
    expect(startTieRound(t,title,'SET',1)).toBeNull();
    const first=getTieMatches(t,stage)[0];
    expect(resetTieRound(t,tieOptions(t,title).last!.id)).toBeNull();
    expect(canEditMockMatch(t,first.id)).toBe(false);
    expect(startTieRound(t,title,'SET',1)).toBeNull();
    const [game]=getTieMatches(t,stage);
    expect(game.id).not.toBe(first.id);
    completeMockMatch(game.id,win);
    const source=getMockStageMatches(t,stage)[0];
    completeMockMatch(source.id,lose,'FINISHED',true);
    expect(getPendingGroupCutoff(t)?.signature).not.toBe(title.signature);
    expect(getMockStoredResult(game.id)?.sets).toEqual(win);
    expect(canEditMockMatch(t,game.id)).toBe(false);
    expect(getTieMatches(t,stage)).toEqual([]);
  });

  it('wertet eine Dreiergruppe separat und lässt bei Kreisgleichstand nur eine bewusste neue Wahl zu',()=>{
    const {t,stage,title}=championship(3);
    expect(startTieRound(t,title,'SET',1)).toBeTruthy();
    expect(startTieRound(t,title,'LEAGUE',1)).toBeNull();
    const games=getTieMatches(t,stage);
    expect(games).toHaveLength(3);
    const all=title.tie.players;
    expect(assignMockMatchToTable(t,games[0].id,'Tisch 1')).toBe(true);
    expect(assignMockMatchToTable(t,games[1].id,'Tisch 2')).toBe(false);
    for(const m of games) completeMockMatch(m.id,all[(all.indexOf(m.sideA)+1)%3]===m.sideB?win:lose);
    expect(getPendingMockApproval(t)).toBeNull();
    expect(tieOptions(t,title).players).toHaveLength(3);
    expect(startTieRound(t,title,'LEAGUE',1)).toBeNull();
    const extra=getTieMatches(t,stage).slice(3);
    expect(assignMockMatchToTable(t,extra[0].id,'Tisch 2')).toBe(true);
    expect(canEditMockMatch(t,games[0].id)).toBe(false);
    for(const m of extra) completeMockMatch(m.id,m.sideA<m.sideB?win:lose);
    expect(reviewAll(t)?.kind).toBe('STAGE');
    expect(getMockConfirmedFinalStandings(getMockTournament(t.id))[0].name).toBe([...all].sort()[0]);
  });

  it('erklärt den nicht mehr erreichbaren Vierer-K.-o. vor dem Turnierstart',()=>{
    const t=create([phase('ROUND_ROBIN',6),phase('KNOCKOUT',4)],'A',6);
    for(const n of t.participantNames!.slice(0,3)) expect(withdrawMockParticipant(t,n)).toBe(true);
    const fresh=getMockTournament(t.id);
    expect(getStageStartIssue(fresh,fresh.stages[0])).toMatch(/Phase 2.*4 Teilnehmer.*nur 3.*anpassen/);
    expect(startFirstStage(fresh)).toBe(false);
    expect(restoreMockParticipant(fresh,t.participantNames![0])).toBe(true);
    expect(startFirstStage(getMockTournament(t.id))).toBe(true);
  });
});

describe('EP3.1 · K.-o.-Grenzfälle',()=>{
  it('behält nach einem einzelnen Rückzug ein echtes Finale und ein kampfloses Bronze',()=>{
    const t=create([phase('KNOCKOUT',4)]);
    start(t);
    const stage=t.stages[0], [a,b]=getMockStageMatches(t,stage);
    expect(withdrawMockParticipant(t,a.sideA)).toBe(true);
    completeMockMatch(b.id,win);
    const final=getMockStageMatches(t,stage).find(m=>m.round==='Finale')!;
    expect(final.status).toBe('WAITING');
    expect(getMockStoredResult(stage.id+'-third-place')?.forcedWinner).toBe(b.sideB);
    completeMockMatch(final.id,win);
    expect(reviewAll(t)?.kind).toBe('STAGE');
    expect(getMockFinalStandings(getMockTournament(t.id)).map(x=>x.name)).toEqual([a.sideB,b.sideA,b.sideB,a.sideA]);
  });
  it('vererbt einen leeren Viertelfinalzweig als Freilos ohne das Finale zu streichen',()=>{
    const t=create([phase('KNOCKOUT',8)],'VF',8);
    start(t);
    const stage=t.stages[0], [a,b,c,d]=getMockStageMatches(t,stage);
    for(const n of [a.sideA,a.sideB])expect(withdrawMockParticipant(t,n)).toBe(true);
    for(const game of [b,c,d]) completeMockMatch(game.id,win);
    expect(getMockStageBaseMatches(t,stage).find(m=>m.round==='Halbfinale')?.autoWinner).toBe(b.sideA);
    const [semi]=getMockStageMatches(t,stage).filter(m=>m.status==='WAITING');
    completeMockMatch(semi.id,win);
    const [final]=getMockStageMatches(t,stage).filter(m=>m.status==='WAITING');
    expect(final.round).toBe('Finale');
    expect(final.sideA).toBe(b.sideA);
    expect(getMockStageBaseMatches(t,stage).some(m=>m.omitted)).toBe(false);
  });
  it('ordnet zwei zurückgezogene Bronzeteilnehmer gleich ein und behält das Finalergebnis',()=>{
    const t=create([phase('KNOCKOUT',4)]);
    start(t);
    const stage=t.stages[0], [a,b]=getMockStageMatches(t,stage);
    for(const m of [a,b])completeMockMatch(m.id,win);
    const final=getMockStageMatches(t,stage).find(m=>m.round==='Finale')!;
    completeMockMatch(final.id,lose);
    for(const n of [a.sideB,b.sideB])expect(withdrawMockParticipant(t,n)).toBe(true);
    expect(reviewAll(t)?.kind).toBe('STAGE');
    const standings=getMockConfirmedFinalStandings(getMockTournament(t.id));
    expect(standings[0].name).toBe(final.sideB);
    expect(standings.slice(2).map(r=>r.placement)).toEqual(['Platz 3–4','Platz 3–4']);
  });
  it('lässt vier Rückzüge ohne Sieger und ohne offene Spielanforderung',()=>{
    const t=create([phase('KNOCKOUT',4)]);
    start(t);
    for(const m of getMockStageMatches(t,t.stages[0]))
      for(const name of [m.sideA,m.sideB]) expect(withdrawMockParticipant(t,name)).toBe(true);
    expect(getMockRuntimeMatches(t).filter(m=>m.status==='WAITING')).toHaveLength(0);
    expect(getPendingMockApproval(t)).toBeNull();
    expect(getMockConfirmedFinalStandings(t)).toEqual([]);
  });
  it('verwendet im entscheidenden Halbfinale das ursprüngliche BO und korrigiert beide Plätze',()=>{
    const t=create([{...phase('KNOCKOUT',4),knockoutBestOf:[3,5]}]);
    start(t);
    const stage=t.stages[0], [a,b]=getMockStageMatches(t,stage);
    for(const n of [b.sideA,b.sideB])expect(withdrawMockParticipant(t,n)).toBe(true);
    const [m]=getMockRuntimeMatches(t).filter(m=>m.status==='WAITING');
    expect(m).toMatchObject({id:a.id,bestOf:3});
    completeMockMatch(m.id,[...win,{...win[0],number:2}]);
    completeMockMatch(m.id,[...lose,{...lose[0],number:2}],'FINISHED',true);
    expect(reviewAll(t)?.kind).toBe('STAGE');
    expect(getMockConfirmedFinalStandings(getMockTournament(t.id)).slice(0,2).map(x=>x.name)).toEqual([a.sideB,a.sideA]);
  });
});

describe('EP3.1 · Gruppenqualifikation',()=>{
  it('löst den gruppenübergreifenden Gleichstand vor KO, erhält die Zuordnung nach Namenskorrektur und sperrt ab Phasenstart',()=>{
    const t=create([phase('GROUPS',6),phase('KNOCKOUT',3)],'Feld',6);
    start(t);
    const [stage,ko]=t.stages;
    for(const m of getMockStageMatches(t,stage))completeMockMatch(m.id,m.sideA<m.sideB?win:lose);
    const request=getPendingGroupCutoff(t)!;
    expect(request.scope).toBe('cross');
    expect(startTieRound(t,request,'SET',1)).toBeNull();
    const [game]=getTieMatches(t,stage);
    expect(startStage(t,ko)).toBe(false);
    expect(updateMockParticipantName(t.id,game.sideA,'Zora','Neu','4567')).toBe(true);
    const fresh=getMockTournament(t.id);
    expect(getTieMatches(fresh,stage)[0]).toMatchObject({id:game.id,sideA:'Zora Neu'});
    completeMockMatch(game.id,win);
    expect(reviewAll(fresh)?.kind).toBe('STAGE');
    expect(getStageEntrants(fresh,ko)).toContain('Zora Neu');
    expect(getStageEntrants(fresh,ko)).not.toContain(game.sideB);
    expect(startStage(fresh,ko)).toBe(true);
    expect(canEditMockMatch(fresh,game.id)).toBe(false);
  });
  it('trägt die verbleibende Gruppengrenze mit drei Spielern am Tisch aus',()=>{
    const t=create([{...phase('GROUPS',6),groupCount:3},phase('KNOCKOUT',2)],'Gruppe',6);
    start(t);
    const [stage,ko]=t.stages;
    for(const m of getMockStageMatches(t,stage))completeMockMatch(m.id,win);
    const request=getPendingGroupCutoff(t)!;
    expect(request.tie.slots).toBe(2);
    expect(startTieRound(t,request,'LEAGUE',1)).toBeNull();
    const games=getTieMatches(t,stage);
    expect(games).toHaveLength(3);
    for(const m of games)completeMockMatch(m.id,m.sideA>m.sideB?win:lose);
    expect(reviewAll(t)?.kind).toBe('STAGE');
    expect(getStageEntrants(t,ko).sort()).toEqual([...request.tie.players].sort().slice(1));
  });
});
