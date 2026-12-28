import {reviewAll} from './reviewAll';
import { canExtendSwiss, getTotalSwissRoundCount, beginSwissCutoffPlayoff, recordSwissCutoffLot, getPendingSwissCutoff, approveMockProgress, getPendingGroupCutoff, resolveGroupCutoff } from '@/services/mockRuntime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockTournament, updateMockTournamentStatus } from '@/services/mockTournamentStore';
import { startFirstStage, startStage, getStageEntrants, isStageCompleted } from '@/services/mockPhaseLifecycle';
import { completeMockMatch, getMockStageMatches } from '@/services/mockRuntime';
import { buildRoundRobinStandings } from '@/services/mockCompetitionViews';
import { getMockConfirmedFinalStandings, getMockFinalStandings } from '@/services/mockParticipantProgress';

const data = new Map<string, string>();
beforeEach(() => {
  data.clear();
  vi.stubGlobal('window', Object.assign(new EventTarget(), { localStorage: {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, String(value)); },
    removeItem: (key: string) => { data.delete(key); },
  } }));
  vi.stubGlobal('CustomEvent', class<T> extends Event {
    detail: T;
    constructor(type: string, init?: CustomEventInit<T>) { super(type); this.detail = init?.detail as T; }
  });
});
afterEach(() => vi.unstubAllGlobals());

const score = (sideAScore: number, sideBScore: number) => [{ number: 1, sideAScore, sideBScore }];
function tournament(type: 'SWISS' | 'ROUND_ROBIN', count: number, next: boolean) {
  const t = createMockTournament({
    name: 'Punkte und Ranggleichheit', sport: 'football', discipline: 'SINGLES', tables: 5,
    minimumMatches: 1, estimatedDurationMinutes: 120,
    participantNames: Array.from({ length: count }, (_, i) => `Spieler ${String(i+1).padStart(2, '0')}`),
    phases: [
      { type, label: 'Erste Phase', entrantCount: count, groupCount: 1, swissRounds: 2, bestOf: 1, knockoutBestOf: [] },
      ...(next ? [{ type: 'KNOCKOUT' as const, label: 'KO', entrantCount: 2, groupCount: 1, swissRounds: 1, bestOf: 1, knockoutBestOf: [1] }] : []),
    ],
  });
  expect(startFirstStage(t)).toBe(true);
  updateMockTournamentStatus(t.id, 'RUNNING');
  return t;
}

describe('3/1/0-Paarungsgruppen für Ergebnissportarten', () => {
  it('zählt echte Zusatzrunden ins Schweizer Limit und lässt den Losentscheid am Limit zu', () => {
    const t = tournament('SWISS', 4, true);
    const stage = t.stages[0];
    const play = () => {
      const open = getMockStageMatches(t, stage).filter(m => m.status !== 'FINISHED');
      expect(open).toHaveLength(2);
      open.forEach(m => completeMockMatch(m.id, score(1, 1)));
      reviewAll(t);
    };
    play();
    play();
    expect(canExtendSwiss(t, stage.id)).toBe(true);
    expect(beginSwissCutoffPlayoff(t, 'ROUND')).toBeNull();
    play();
    expect(canExtendSwiss(t, stage.id)).toBe(false);
    expect(beginSwissCutoffPlayoff(t, 'ROUND')).toContain('Rundenlimit');
    expect(getTotalSwissRoundCount(t, stage)).toBe(3);
    const chosen = getPendingSwissCutoff(t)!.tie.players.slice(-2);
    expect(recordSwissCutoffLot(t, chosen)).toBeNull();
    reviewAll(t);
    expect(getStageEntrants(t, t.stages[1])).toEqual(chosen);
  });

  it('gruppiert Sieger mit 3, Remis-Spieler mit 1 und Verlierer mit 0 Punkten', () => {
    const t = tournament('SWISS', 8, false);
    const first = getMockStageMatches(t, t.stages[0]).filter((m) => m.round === 'Runde 1');
    expect(first).toHaveLength(4);
    completeMockMatch(first[0].id, score(2, 1));
    completeMockMatch(first[1].id, score(3, 0));
    completeMockMatch(first[2].id, score(1, 1));
    completeMockMatch(first[3].id, score(2, 2));
    const winners = new Set([first[0].sideA, first[1].sideA]);
    const losers = new Set([first[0].sideB, first[1].sideB]);
    const drawn = new Set([first[2].sideA, first[2].sideB, first[3].sideA, first[3].sideB]);
    expect(reviewAll(t)?.kind).toBe('ROUND');
    const second = getMockStageMatches(t, t.stages[0]).filter((m) => m.round === 'Runde 2');
    expect(second).toHaveLength(4);
    const scoreGroup = (name: string) => winners.has(name) ? 3 : drawn.has(name) ? 1 : losers.has(name) ? 0 : -1;
    expect(second.every((m) => scoreGroup(m.sideA) === scoreGroup(m.sideB))).toBe(true);
    expect(second.some((m) => winners.has(m.sideA) && winners.has(m.sideB))).toBe(true);
    expect(second.some((m) => losers.has(m.sideA) && losers.has(m.sideB))).toBe(true);
  });
});

describe('Geteilte Endplatzierung und ausdrücklich entschiedene Qualifikation', () => {
  it('fordert einen Stichentscheid statt alphabetischer Qualifikation und teilt die Endplätze der Ausgeschiedenen', () => {
    const t = tournament('ROUND_ROBIN', 4, true);
    const stage = t.stages[0];
    getMockStageMatches(t, stage).forEach((m) => completeMockMatch(m.id, score(1, 1)));
    expect(approveMockProgress(t)).toBeNull();
    const decision = getPendingGroupCutoff(t)!;
    expect(decision.scope).toBe('round-robin');
    expect(decision.tie.players).toHaveLength(4);
    const picked = decision.tie.players.slice(-2);
    expect(resolveGroupCutoff(t, picked, 'PLAYOFF', 'Entscheidungsspiele 2:1 und 3:0')).toBeNull();
    expect(reviewAll(t)?.kind).toBe('STAGE');
    expect(isStageCompleted(t, stage)).toBe(true);
    const names = getStageEntrants(t, stage).sort((a, b) => a.localeCompare(b, 'de'));
    expect(getStageEntrants(t, t.stages[1])).toEqual(picked);
    expect(buildRoundRobinStandings(t, stage).map((row) => row.rank)).toEqual([1, 1, 1, 1]);
    expect(getMockConfirmedFinalStandings(t)).toEqual([]);
    expect(startStage(t, t.stages[1])).toBe(true);
    const eliminated = getMockConfirmedFinalStandings(t);
    expect(eliminated).toHaveLength(2);
    expect(eliminated.every((row) => row.placement === 'Platz 3–4')).toBe(true);
    expect(eliminated.map((row) => row.name).sort()).toEqual(names.filter((name) => !picked.includes(name)).sort());
  });

  it('verlangt ein Siegerlos und teilt die übrigen Plätze bei vollständigem Gleichstand', () => {
    const t = tournament('ROUND_ROBIN', 4, false);
    getMockStageMatches(t, t.stages[0]).forEach((m) => completeMockMatch(m.id, score(1, 1)));
    expect(reviewAll(t)).toBeNull();
    const title = getPendingGroupCutoff(t)!;
    expect(title.scope).toBe('title');
    const chosen = title.tie.players.at(-1)!;
    expect(resolveGroupCutoff(t, [chosen], 'LOT', 'Los gezogen')).toBeNull();
    expect(reviewAll(t)?.kind).toBe('STAGE');
    expect(isStageCompleted(t, t.stages[0])).toBe(true);
    const final = getMockFinalStandings(t);
    expect(final).toHaveLength(4);
    expect(final[0]).toMatchObject({ name: chosen, placement: 'Platz 1', placementNumber: 1 });
    expect(final.slice(1).every((row) => row.placement === 'Platz 2–4' && row.placementNumber === 2)).toBe(true);
  });
});

import {pendingDecision,startTieRound,getTieMatches,tieOptions} from '@/services/mockRuntime';
describe('EP3.1 · Punktesport',()=>{
  it.each(['SWISS','ROUND_ROBIN'] as const)('vergibt bei %s zwei Plätze ohne Einfluss auf die Phasentabelle',type=>{
    const t=tournament(type,4,true);
    const stage=t.stages[0];
    for(let i=0;i<(type==='SWISS'?2:1);i++){
      getMockStageMatches(t,stage).filter(m=>m.status!=='FINISHED').forEach(m=>completeMockMatch(m.id,score(1,1)));
      if(type==='SWISS')reviewAll(t);
    }
    const request=pendingDecision(t)!;
    expect(request.tie.slots).toBe(2);
    const normal=getMockStageMatches(t,stage);
    expect(startTieRound(t,request,'LEAGUE',3)).toBeTruthy();
    expect(startTieRound(t,request,'LEAGUE',1)).toBeNull();
    if(type==='SWISS')expect(beginSwissCutoffPlayoff(t,'ROUND')).toBeTruthy();
    const [first,...rest]=request.tie.players;
    const games=getTieMatches(t,stage);
    expect(games).toHaveLength(6);
    expect(()=>completeMockMatch(games[0].id,score(1,1))).toThrow();
    for(const m of games){
      const aWins=m.sideA===first||(m.sideB!==first && rest[(rest.indexOf(m.sideA)+1)%3]===m.sideB);
      completeMockMatch(m.id,aWins?score(1,0):score(0,1));
    }
    if(type==='SWISS')reviewAll(t);
    expect(tieOptions(t,request)).toMatchObject({secured:[first],slots:1});
    expect(getMockStageMatches(t,stage)).toEqual(normal);
    expect(resolveGroupCutoff(t,[first],'LOT','Ungültiges Los')).toBeTruthy();
    expect(resolveGroupCutoff(t,[rest[2]],'LOT','Papierlos durch TL')).toBeNull();
    expect(reviewAll(t)?.kind).toBe('STAGE');
    expect(getStageEntrants(t,t.stages[1]).sort()).toEqual([first,rest[2]].sort());
  });
  it('erlaubt bei zwei Fußballern ein echtes Spiel mit Sieger und keinen Satz',()=>{
    const t=tournament('ROUND_ROBIN',2,false);
    const stage=t.stages[0];
    completeMockMatch(getMockStageMatches(t,stage)[0].id,score(0,0));
    const request=pendingDecision(t)!;
    expect(startTieRound(t,request,'SET',1)).toBeTruthy();
    expect(startTieRound(t,request,'MATCH',1)).toBeNull();
    const [m]=getTieMatches(t,stage);
    expect(()=>completeMockMatch(m.id,score(2,2))).toThrow();
    completeMockMatch(m.id,score(0,1));
    expect(reviewAll(t)?.kind).toBe('STAGE');
    expect(getMockFinalStandings(t)[0].name).toBe(m.sideB);
  });
});
