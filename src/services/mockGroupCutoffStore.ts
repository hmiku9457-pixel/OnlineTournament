import { rankStandings, type RankingMatch } from '@/domain/standingRankings';
import { compareRankingRows } from '@/domain/sportScoring';
import { getAllMockTournaments } from '@/services/mockTournamentStore';
import { participantId, participantName } from '@/domain/participantIdentity';
import type { DemoTournament } from '@/data/demoTournaments';
import { localTournamentStorage } from '@/services/localTournamentStorage';
/** Decisions for a championship or a qualifying boundary.
 * A choice is valid only for the exact completed results/draw signature.
 * No alphabetic ordering may silently break a sporting tie at the cutoff. */
export const GROUP_CUTOFF_KEY = 'online-tournament:group-cutoff-decisions:v1';

export interface TieRound {
  id: string;
  kind: 'SET' | 'MATCH' | 'LEAGUE';
  bestOf: number;
  title: boolean;
  players: string[];
  slots: number;
  secured: string[];
  games: { id: string; sideA: string; sideB: string }[];
  retired?: boolean;
}

export interface GroupCutoffDecision {
  rounds?: TieRound[];
  tournamentId: string;
  stageId: string;
  signature: string;
  winners: string[];
  method: 'PLAYOFF' | 'LOT';
  explanation: string;
}

/** Persist fingerprints under technical identities so renaming does not
 * invalidate a certified qualification decision. */
function tournamentForDecision(tournamentId: string): DemoTournament | undefined {
  return getAllMockTournaments().find((item) => item.id === tournamentId);
}
/** Stored signatures already contain IDs. Only live signatures need name resolution. */
export function canonicalCutoffSignature(signature: string, tournament?: DemoTournament): string {
  try {
    const walk = (value: unknown): unknown => {
      if (typeof value === 'string') return tournament ? participantId(tournament, value) : value;
      if (Array.isArray(value)) return value.map(walk);
      if (value && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v)]));
      }
      return value;
    };
    const parsed: unknown = JSON.parse(signature);
    const canonical = (tournament ? walk(parsed) : parsed) as {
      tie?: { players?: string[] };
      groups?: unknown[][];
    };
    // Sporting ties are displayed alphabetically. A name correction can
    // reorder equal-ranked rows/participants without changing any result.
    // Their identity fingerprint must therefore use a stable ID order.
    if (canonical.tie?.players) canonical.tie.players.sort();
    if ('ranked' in canonical && Array.isArray(canonical.ranked)) {
      canonical.ranked.sort((a,b)=>String(a[0]).localeCompare(String(b[0])));
    }
    if (Array.isArray(canonical.groups)) {
      canonical.groups = canonical.groups.map((group) => [
        group[0],
        ...group.slice(1).sort((a, b) => {
          const left = Array.isArray(a) ? String(a[0]) : String(a);
          const right = Array.isArray(b) ? String(b[0]) : String(b);
          return left.localeCompare(right);
        }),
      ]);
    }
    return JSON.stringify(canonical);
  } catch { return signature; }
}

// Older independent copies may still have the original ID order. Accept only
// equivalent ordering, without rewriting the saved results or decision.
function matchesSignature(stored: string, expected: string) {
  return stored === expected || canonicalCutoffSignature(stored) === expected;
}

function readAll(): GroupCutoffDecision[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = JSON.parse(localTournamentStorage.getItem(GROUP_CUTOFF_KEY) || '[]') as unknown;
    return Array.isArray(raw) ? raw.filter((x): x is GroupCutoffDecision =>
      Boolean(x && typeof x === 'object' && typeof (x as GroupCutoffDecision).stageId === 'string')) : [];
  } catch { return []; }
}

function mapPeople(row: GroupCutoffDecision, convert: (name: string) => string) {
  return { ...row, winners: row.winners.map(convert), rounds: row.rounds?.map(r => ({
    ...r, players: r.players.map(convert), secured: r.secured.map(convert),
    games: r.games.map(g => ({ ...g, sideA: convert(g.sideA), sideB: convert(g.sideB) })),
  })) };
}

export function tieRecords(t: DemoTournament, stageId: string): GroupCutoffDecision[] {
  return readAll().filter(row => row.tournamentId === t.id && row.stageId === stageId && row.rounds?.length)
    .map(row => mapPeople(row, id => participantName(t, id)));
}

export function tieRecord(t: DemoTournament, stageId: string, signature: string) {
  const key = canonicalCutoffSignature(signature, t);
  return tieRecords(t, stageId).find(row => matchesSignature(row.signature, key));
}

export function activeRounds(row?: GroupCutoffDecision | null) {
  return row?.rounds?.filter(round => !round.retired) ?? [];
}

/** Independent sporting table. Only a tie spanning the last open slot needs another decision. */
export function decisionTable(t: DemoTournament, round: TieRound) {
  const scores = JSON.parse(localTournamentStorage.getItem('online-tournament:mock-match-results:v2') ?? '[]') as
    Array<Omit<RankingMatch,'sideA'|'sideB'> & { matchId: string }>;
  const byId = new Map(scores.map(score => [score.matchId, score]));
  const games = round.games.map(game => ({ ...byId.get(game.id), ...game }));
  return { games, rows: rankStandings(round.players, games, t.sport) };
}

export function roundOutcome(t: DemoTournament, round: TieRound, table = decisionTable(t,round)) {
  const {games, rows} = table;
  if (games.some(game => game.status !== 'FINISHED')) return null;
  const equal = (i: number, j: number) => !compareRankingRows(t.sport, { ...rows[i], name: '' }, { ...rows[j], name: '' });
  let first = round.slots;
  let end = first;
  if (equal(first - 1, first)) {
    while (first > 0 && equal(first - 1, round.slots)) first--;
    while (end < rows.length && equal(end, round.slots)) end++;
  }
  return { secured: [...round.secured, ...rows.slice(0, first).map(r => r.name)],
    players: rows.slice(first, end).map(r => r.name), slots: round.slots - first, rows };
}

export function getGroupCutoffDecision(tournamentId: string, stageId: string, signature: string): GroupCutoffDecision | null {
  const tournament = tournamentForDecision(tournamentId);
  const key = canonicalCutoffSignature(signature, tournament);
  const stored = readAll().find(x => x.tournamentId === tournamentId && x.stageId === stageId && matchesSignature(x.signature, key));
  if (!stored) return null;
  const row = tournament ? mapPeople(stored, id => participantName(tournament, id)) : stored;
  const last = activeRounds(row).at(-1);
  if (last && tournament) {
    const outcome = roundOutcome(tournament, last);
    if (!outcome) return null;
    if (!outcome.slots) return { ...row, signature, winners: outcome.secured, method: 'PLAYOFF' };
    if (row.method !== 'LOT' || !outcome.secured.every(name => row.winners.includes(name))
      || row.winners.some(name => !outcome.secured.includes(name) && !outcome.players.includes(name))) return null;
  }
  return row.winners.length ? { ...row, signature } : null;
}

export function saveGroupCutoffDecision(decision: GroupCutoffDecision): void {
  const tournament = tournamentForDecision(decision.tournamentId);
  const stored = tournament ? mapPeople(decision, name => participantId(tournament, name)) : decision;
  stored.signature = canonicalCutoffSignature(decision.signature, tournament);
  const all = readAll();
  const same = (x: GroupCutoffDecision) => x.tournamentId === stored.tournamentId && x.stageId === stored.stageId && matchesSignature(x.signature, stored.signature);
  stored.rounds ??= all.find(same)?.rounds;
  if (typeof window === 'undefined') throw new Error('Eine Speicherung ist nur im Turnierbrowser möglich.');
  localTournamentStorage.setItem(GROUP_CUTOFF_KEY, JSON.stringify([...all.filter(x => !same(x)), stored]));
  window.dispatchEvent(new CustomEvent('mock-runtime-change'));
}
