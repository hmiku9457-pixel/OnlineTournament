import {displayTable} from '@/domain/displayTable';
import {events,numberOf} from './workspaceState';
import {isPreparingWorkspace,workspaceConfigured} from './localTournamentStorage';
import { eventControlForTournament,eventControlState,type EventControlState } from '@/services/eventControlState';
import { eventSidePeople,eventPersonConflict } from '@/domain/eventPeople';
import { eligibleEventTables,eventTableLimit } from '@/domain/eventVenue';
import { participantId, participantName } from '@/domain/participantIdentity';
import { notifyTournament, localTournamentStorage, isRemoteTournamentStorage, runLocalEventBatch, runRemoteTournamentBatch } from '@/services/localTournamentStorage';
import { groupLetter } from '@/domain/groupLabels';
import { withdrewDuring, isParticipantWithdrawn, saveParticipantWithdrawal, removeParticipantWithdrawal, markWithdrawalRestoreEligibility, getWithdrawalRestoreEligibility, saveWithdrawalTiming, type WithdrawalTiming } from '@/services/mockWithdrawals';
import { reconcilePrestartDraws, reconcileQualifiedDraw } from '@/services/mockDrawStore';
import type { DemoTournament } from '@/data/demoTournaments';
import type { MatchSet, TournamentStage } from '@/domain/types';
import { generateScoreGroupedSwissPairings, type SwissScorePlayer } from '@/engine/swissScoreGroups';
import { getAllMockTournaments, updateMockTournamentStatus, refreshPrestartSchedule } from '@/services/mockTournamentStore';
import { blocksInlineBreakRound, isScheduledInlineBreakPending } from '@/services/mockInlineBreak';
import { effectiveKnockoutRounds, completeStage, getActiveStage, getStageEntrants, getNextStartableStage, getNextCompetitionStage, getPreviousCompetitionStage, isStageCompleted, isStageStarted, setStageEntrants, reopenStageForQualification, isSwissRoundApproved, approveSwissRound, revokeSwissRoundApprovals, reopenStageAfterCorrection } from '@/services/mockPhaseLifecycle';
import { getRuntimeParticipantNames } from '@/services/mockParticipants';
import { BYE_SLOT, PENDING_SLOT, UNCLAIMED_WINNER } from '@/domain/matchSlots';
import { getBracketSlots, getGroupAssignments, getSwissOrder } from '@/services/mockDrawStore';
import { getBlockedMockTables, isMockTableBlocked } from '@/services/mockTableLocks';
import { getMockAudit, recordMockAudit } from '@/services/mockAudit';
import { rankStandings, type RankedParticipant } from '@/domain/standingRankings';
import { discardedGroupOpponents, needsGroupStreichungsregel } from '@/domain/groupQualification';
import { activeRounds, roundOutcome, tieRecord, tieRecords, type TieRound, getGroupCutoffDecision, saveGroupCutoffDecision, type GroupCutoffDecision } from '@/services/mockGroupCutoffStore';
import { compareRankingRows, resultScore, resultWinnerSide, scoreWithDecision, sportScoring, validateCompleteResult, validateScoreDecision, type ExtraTimeProgress, type ScoreDecision, type WinnerSide } from '@/domain/sportScoring';
import { getWithdrawalAwardSets } from '@/domain/withdrawalScoring';
import { newPlayoffRound, playoffBoundaryTie, playoffQualified, playoffRoundFinished, type PlayoffMode } from '@/domain/swissCutoffPlayoff';
import { addSwissExtraRound, getSwissExtraRoundCount } from '@/services/mockSwissExtendedRounds';
import { applySwissCutoffDecision, findSwissCutoffTie, type SwissCutoffTie } from '@/domain/swissCutoffTie';
import { clearSwissCutoffDecision, readSwissCutoffDecision, readSwissRoundRobinHistory, saveSwissCutoffDecision, type StoredSwissCutoffDecision } from '@/services/mockSwissCutoffStore';
import { isValidSportSet } from '@/domain/sportScoring';

export { getRuntimeParticipantNames } from '@/services/mockParticipants';

export type MockMatchState = 'LIVE' | 'READY' | 'WAITING' | 'CONFIRMATION' | 'FINISHED' | 'CANCELLED';

export interface MockRuntimeMatch {
  matchNumber?:string;
  id: string;
  table: string;
  sideA: string;
  sideB: string;
  score: string;
  status: MockMatchState;
  phase: string;
  stageId: string;
  round: string;
  matchDay?: number;
  bestOf: number;
  sport: string;
  decisionSide?: WinnerSide;
  decision?: ScoreDecision;
  extraTimeProgress?: ExtraTimeProgress;
  requiresWinner: boolean;
  pauseA: number | null;
  pauseB: number | null;
  eventId?:string;
  physicalTable?:number;
  /** True pause before this match started, not the current elapsed time. */
  startedAt?: number;
  sets?: MatchSet[];
  note?: string;
}

interface StoredMatchResult {
  matchId: string;
  sets: MatchSet[];
  status: MockMatchState;
  confirmedA?: boolean;
  confirmedB?: boolean;
  adminConfirmed?: boolean;
  /** Separate, explicit checkmark in the round/stage approval review. */
  reviewConfirmed?: boolean;
  forcedWinner?: string;
  decisionSide?: WinnerSide;
  decision?: ScoreDecision;
  extraTimeProgress?: ExtraTimeProgress;
  /** Beide Halbfinalverlierer erhalten Platz 3, ohne eine Partie auszutragen. */
  thirdPlaceSkipped?: boolean;
  /** Tatsächlicher Abschlusszeitpunkt; bei kampflosen Partien wird keine Pause ausgelöst. */
  finishedAt?: number;
}

interface StoredMatchRuntime {
  matchId: string;
  table?: string;
  status?: MockMatchState;
  startedAt?: number;
  eventId?:string;
  physicalTable?:number;
  pauseAtStartA?: number | null;
  pauseAtStartB?: number | null;
}

interface BaseStageMatch {
  omitted?: boolean;
  decidesTitle?: boolean;
  id: string;
  sideA: string;
  sideB: string;
  round: string;
  matchDay?: number;
  autoWinner?: string;
  bestOf?: number;
}

const RESULT_KEY = 'online-tournament:mock-match-results:v2';
const RUNTIME_KEY = 'online-tournament:mock-match-runtime:v1';
const SWISS_FIXTURE_KEY = 'online-tournament:swiss-round-fixtures:v1';

interface SwissFixture { tournamentId: string; stageId: string; round: number; pairs: [string, string][] }

function readSwissFixtures(): SwissFixture[] {
  if (typeof window === 'undefined') return [];
  try {
    const persisted = JSON.parse(localTournamentStorage.getItem(SWISS_FIXTURE_KEY) ?? '[]') as SwissFixture[];
    if (!Array.isArray(persisted)) return [];
    const tournaments = new Map(getAllMockTournaments().map((item) => [item.id, item]));
    return persisted.map((entry) => {
      const tournament = tournaments.get(entry.tournamentId);
      return tournament ? { ...entry, pairs: entry.pairs.map(([a, b]) =>
        [participantName(tournament, a), participantName(tournament, b)]) } : entry;
    });
  } catch { return []; }
}
function writeSwissFixtures(fixtures: SwissFixture[]) {
  const tournaments = new Map(getAllMockTournaments().map((item) => [item.id, item]));
  const persisted = fixtures.map((entry) => {
    const tournament = tournaments.get(entry.tournamentId);
    return tournament ? { ...entry, pairs: entry.pairs.map(([a, b]) =>
      [participantId(tournament, a), participantId(tournament, b)]) } : entry;
  });
  localTournamentStorage.setItem(SWISS_FIXTURE_KEY, JSON.stringify(persisted));
}

export function isMockParticipantWithdrawn(tournament: DemoTournament, name: string) {
  return isParticipantWithdrawn(tournament, name);
}

export function canEditFinishedResults(tournament: DemoTournament, stage: TournamentStage) {
  const next = getNextCompetitionStage(tournament, stage);
  return !next || !isStageStarted(tournament, next);
}

/** Preserve scheduled breaks when an earlier competition needs reapproval. */
function statusAfterReopening(tournament: DemoTournament): 'PAUSED' | 'RUNNING' {
  // Preserve an explicitly requested pause during administrative corrections.
  const latest = getAllMockTournaments().find((item) => item.id === tournament.id);
  if ((latest?.status ?? tournament.status) === 'PAUSED') return 'PAUSED';
  return tournament.stages.some((stage) => stage.type === 'BREAK'
    && isStageStarted(tournament, stage) && !isStageCompleted(tournament, stage))
    ? 'PAUSED' : 'RUNNING';
}

/** Real KO / Swiss round index, excluding separate cutoff fixtures.
 * The bronze match is in the same round as the final. */
function competitionRoundIndex(tournament: DemoTournament, stage: TournamentStage, matchId: string): number | null {
  // Results and runtime storage are shared by all local tournaments.
  if (!matchId.startsWith(`${stage.id}-`)) return null;
  if (stage.type === 'SWISS') {
    const swiss = matchId.match(/-sw-r(\d+)-m\d+$/);
    return swiss ? Number(swiss[1]) : null;
  }
  if (!['KNOCKOUT', 'DOUBLE_ELIMINATION', 'PLACEMENT'].includes(stage.type)) return null;
  if (matchId.endsWith('-third-place')) return Math.log2(getBracketSlots(tournament, stage).length);
  const knockout = matchId.match(/-r(\d+)-m\d+$/);
  return knockout ? Number(knockout[1]) : null;
}

/** As soon as ANY later-round game was assigned, completed results in previous rounds are frozen.
 * startedAt persists after unassignment, so clearing the table cannot unlock
 * an earlier round. Completed later matches are protected as well. */
function nextRoundAlreadyStarted(tournament: DemoTournament, stage: TournamentStage, round: number): boolean {
  const runtime = readRuntime();
  const results = readResults();
  return runtime.some((entry) => {
    const index = competitionRoundIndex(tournament, stage, entry.matchId);
    return index !== null && index > round && Boolean(entry.startedAt);
  }) || results.some((entry) => {
    const index = competitionRoundIndex(tournament, stage, entry.matchId);
    return index !== null && index > round && (entry.status === 'FINISHED' || entry.sets.length > 0);
  });
}

/** After editing an earlier completed match, not-yet-started later-round
 * fixtures are invalidated and rebuilt using the corrected sporting results. */
function invalidateUnstartedLaterRounds(tournament: DemoTournament, stage: TournamentStage, correctedMatchId: string) {
  const round = competitionRoundIndex(tournament, stage, correctedMatchId);
  if (round === null || nextRoundAlreadyStarted(tournament, stage, round)) return;
  const isLater = (id: string) => {
    const index = competitionRoundIndex(tournament, stage, id);
    return index !== null && index > round;
  };
  const oldResults = readResults();
  if (oldResults.some((result) => isLater(result.matchId))) {
    writeResults(oldResults.filter((result) => !isLater(result.matchId)));
  }
  const oldRuntime = readRuntime();
  if (oldRuntime.some((runtime) => isLater(runtime.matchId))) {
    writeRuntime(oldRuntime.filter((runtime) => !isLater(runtime.matchId)));
  }
  if (stage.type === 'SWISS' && typeof window !== 'undefined') {
    const fixtures = readSwissFixtures();
    if (fixtures.some((entry) => entry.tournamentId === tournament.id && entry.stageId === stage.id && entry.round > round)) {
      writeSwissFixtures(fixtures.filter((entry) =>
        entry.tournamentId !== tournament.id || entry.stageId !== stage.id || entry.round <= round));
    }
  }
}

// Zurückgezogene Gruppen-Teilnehmer verlieren ausnahmslos alle Partien 0:11.
// Die automatisch gewerteten Begegnungen dürfen daher nicht korrigiert werden.
export function canEditMockMatch(tournament: DemoTournament, matchId: string) {
  const stage = tournament.stages.find((item) => matchId.startsWith(`${item.id}-`));
  const latestTournament = getAllMockTournaments().find((item) => item.id === tournament.id) ?? tournament;
  if (latestTournament.status === 'ABORTED' || latestTournament.status === 'FINISHED' || !stage || !isStageStarted(latestTournament, stage)
    || !canEditFinishedResults(latestTournament, stage)) return false;
  // A future KO result cannot be entered through direct score APIs while
  // the round-boundary break is still pending or running.
  if (blocksInlineBreakRound(latestTournament, stage, matchId)) return false;
  if (!canChangeTieSource(latestTournament,stage,matchId)) return false;
  if (matchId.startsWith(stage.id+'-tie-')) return true;
  const stored = getMockStoredResult(matchId);
  if (stage.type === 'KNOCKOUT') {
    // Byes can make another branch playable before this match is finished.
    // Only an actual, undecided fixture may still accept its first result.
    const fixture = getMockStageBaseMatches(latestTournament, stage).find(m => m.id === matchId);
    if (!fixture || fixture.omitted || fixture.autoWinner ||
        [fixture.sideA, fixture.sideB].some(side => side === BYE_SLOT || side === PENDING_SLOT)) return false;
  }
  const cutoffIndex = Number(matchId.match(/-sw-cutoff-set-m(\d+)$/)?.[1] ?? 0);
  if (stage.type === 'SWISS' && cutoffIndex > 0) {
    const prefix = `${stage.id}-sw-cutoff-set-m`;
    const future = (id: string) => id.startsWith(prefix) && Number(id.slice(prefix.length)) > cutoffIndex;
    // Later decision games depend on this winner, so the original result
    // becomes immutable as soon as a subsequent game was assigned.
    if (readRuntime().some((item) => future(item.matchId) && item.startedAt)
      || readResults().some((item) => future(item.matchId) && (item.status === 'FINISHED' || item.sets.length))) return false;
  }
  const round = competitionRoundIndex(tournament, stage, matchId);
  if (round !== null && (stage.type !== 'KNOCKOUT' || stored?.status === 'FINISHED')
    && nextRoundAlreadyStarted(tournament, stage, round)) return false;
  if (stored?.thirdPlaceSkipped || stored?.forcedWinner) return false;
  if (stage.type === 'GROUPS' || stage.type === 'ROUND_ROBIN') {
    const match = getMockStageBaseMatches(tournament, stage).find((item) => item.id === matchId);
    if (!match || withdrewDuring(tournament, stage.id, match.sideA) || withdrewDuring(tournament, stage.id, match.sideB)) return false;
  }
  return true;
}


function readResults(): StoredMatchResult[] {
  if (typeof window === 'undefined') return [];
  try {
    const parsed = JSON.parse(localTournamentStorage.getItem(RESULT_KEY) ?? '[]') as StoredMatchResult[];
    if (!Array.isArray(parsed)) return [];
    const tournaments = getAllMockTournaments();
    return parsed.map((entry) => {
      if (!entry.forcedWinner) return entry;
      const tournament = tournaments.find((item) => item.stages.some((stage) => entry.matchId.startsWith(`${stage.id}-`)));
      return tournament ? { ...entry, forcedWinner: participantName(tournament, entry.forcedWinner) } : entry;
    });
  } catch {
    return [];
  }
}

function writeResults(results: StoredMatchResult[]) {
  if (typeof window === 'undefined') return;
  const tournaments = getAllMockTournaments();
  const persisted = results.map((entry) => {
    if (!entry.forcedWinner) return entry;
    const tournament = tournaments.find((item) => item.stages.some((stage) => entry.matchId.startsWith(`${stage.id}-`)));
    return tournament ? { ...entry, forcedWinner: participantId(tournament, entry.forcedWinner) } : entry;
  });
  localTournamentStorage.setItem(RESULT_KEY, JSON.stringify(persisted));
  notifyTournament(new CustomEvent('mock-runtime-change'));
}

function readRuntime(): StoredMatchRuntime[] {
  if (typeof window === 'undefined') return [];
  try {
    const parsed = JSON.parse(localTournamentStorage.getItem(RUNTIME_KEY) ?? '[]') as StoredMatchRuntime[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeRuntime(states: StoredMatchRuntime[]) {
  if (typeof window === 'undefined') return;
  localTournamentStorage.setItem(RUNTIME_KEY, JSON.stringify(states));
  notifyTournament(new CustomEvent('mock-runtime-change'));
}

function updateRuntime(matchId: string, update: Omit<StoredMatchRuntime, 'matchId'>) {
  const current = readRuntime();
  const previous = current.find((item) => item.matchId === matchId) ?? { matchId };
  const next = { ...previous, ...update, matchId };
  writeRuntime([next, ...current.filter((item) => item.matchId !== matchId)]);
  return next;
}

function resultWinner(result: StoredMatchResult | undefined, sideA: string, sideB: string, sport: string) {
  if (!result || result.status !== 'FINISHED') return undefined;
  if (result.forcedWinner) return result.forcedWinner === UNCLAIMED_WINNER ? undefined : result.forcedWinner;
  const side = resultWinnerSide(sport, result.sets, result.decisionSide);
  return side === 'A' ? sideA : side === 'B' ? sideB : undefined;
}

function groupMembers(tournament: DemoTournament, stage: TournamentStage) {
  const participants = getStageEntrants(tournament, stage);
  const groupCount = Math.max(1, Number(stage.settings.groups) || 1);
  const assignments = getGroupAssignments(tournament, stage);
  const groups: string[][] = Array.from({ length: groupCount }, () => []);
  participants.forEach((name, index) => {
    const groupIndex = assignments[name] ?? index % groupCount;
    groups[Math.max(0, Math.min(groupCount - 1, groupIndex))].push(name);
  });
  return groups;
}

function roundRobinSchedule(participants: string[]) {
  const rotation: Array<string | null> = [...participants];
  if (rotation.length % 2 === 1) rotation.push(null);
  if (rotation.length < 2) return [] as Array<Array<[string, string]>>;
  const rounds: Array<Array<[string, string]>> = [];

  for (let roundIndex = 0; roundIndex < rotation.length - 1; roundIndex += 1) {
    const pairings: Array<[string, string]> = [];
    for (let index = 0; index < rotation.length / 2; index += 1) {
      const sideA = rotation[index];
      const sideB = rotation[rotation.length - 1 - index];
      if (sideA && sideB) pairings.push([sideA, sideB]);
    }
    rounds.push(pairings);
    const fixed = rotation[0];
    const rest = rotation.slice(1);
    rest.unshift(rest.pop() ?? null);
    rotation.splice(0, rotation.length, fixed, ...rest);
  }
  return rounds;
}

function groupMatches(tournament: DemoTournament, stage: TournamentStage): BaseStageMatch[] {
  const groups = groupMembers(tournament, stage);
  const schedules = groups.map((members) => roundRobinSchedule(members));
  const maxDays = Math.max(0, ...schedules.map((schedule) => schedule.length));
  const matches: BaseStageMatch[] = [];

  for (let dayIndex = 0; dayIndex < maxDays; dayIndex += 1) {
    schedules.forEach((schedule, groupIndex) => {
      const groupLabel = `Gruppe ${groupLetter(groupIndex)}`;
      (schedule[dayIndex] ?? []).forEach(([sideA, sideB], matchIndex) => {
        matches.push({
          id: `${stage.id}-g${groupIndex + 1}-d${dayIndex + 1}-m${matchIndex + 1}`,
          sideA,
          sideB,
          round: groupLabel,
          matchDay: dayIndex + 1,
        });
      });
    });
  }
  return matches;
}

function roundRobinMatches(tournament: DemoTournament, stage: TournamentStage): BaseStageMatch[] {
  const participants = getStageEntrants(tournament, stage);
  return roundRobinSchedule(participants).flatMap((pairings, dayIndex) => pairings.map(([sideA, sideB], matchIndex) => ({
    id: `${stage.id}-rr-d${dayIndex + 1}-m${matchIndex + 1}`,
    sideA,
    sideB,
    round: `Spieltag ${dayIndex + 1}`,
    matchDay: dayIndex + 1,
  })));
}

function knockoutMatches(tournament: DemoTournament, stage: TournamentStage, results: StoredMatchResult[]): BaseStageMatch[] {
  const slots = getBracketSlots(tournament, stage);
  const formats = effectiveKnockoutRounds(stage, slots.length);
  const rounds: BaseStageMatch[] = [];
  let currentSides = [...slots];
  let matchesInRound = slots.length / 2;
  let roundIndex = 0;

  while (matchesInRound >= 1) {
    const label = matchesInRound === 1
      ? 'Finale'
      : matchesInRound === 2
        ? 'Halbfinale'
        : matchesInRound === 4
          ? 'Viertelfinale'
          : matchesInRound === 8
            ? 'Achtelfinale'
            : `Runde ${roundIndex + 1}`;
    const nextSides: string[] = [];

    for (let index = 0; index < matchesInRound; index += 1) {
      const sideA = currentSides[index * 2] ?? PENDING_SLOT;
      const sideB = currentSides[index * 2 + 1] ?? PENDING_SLOT;
      const id = `${stage.id}-r${roundIndex + 1}-m${index + 1}`;
      let autoWinner: string | undefined;
      if (sideA === BYE_SLOT && sideB !== BYE_SLOT && sideB !== PENDING_SLOT) autoWinner = sideB;
      if (sideB === BYE_SLOT && sideA !== BYE_SLOT && sideA !== PENDING_SLOT) autoWinner = sideA;
      const winner = autoWinner ?? resultWinner(results.find((item) => item.matchId === id), sideA, sideB, tournament.sport);
      rounds.push({ id, sideA, sideB, round: label, autoWinner, bestOf: formats[roundIndex] });
      const empty = (sideA === BYE_SLOT && sideB === BYE_SLOT)
        || results.some(item => item.matchId === id && item.status === 'FINISHED' && item.forcedWinner === UNCLAIMED_WINNER);
      nextSides.push(empty ? BYE_SLOT : winner ?? PENDING_SLOT);
    }

    currentSides = nextSides;
    matchesInRound /= 2;
    roundIndex += 1;
  }

  if (stage.type === 'KNOCKOUT' && slots.filter((name) => name !== BYE_SLOT).length >= 4) {
    const semiFinals = rounds.filter((match) => match.round === 'Halbfinale');
    if (semiFinals.length === 2) {
      // A vacant semifinal leaves only one playable path to the title.
      // Keep the bracket and its original match IDs for history and online validation.
      const emptySemis = semiFinals.filter(m => results.some(r => r.matchId === m.id && r.forcedWinner === UNCLAIMED_WINNER)
        || (m.sideA === BYE_SLOT && m.sideB === BYE_SLOT));
      if (emptySemis.length) {
        const remaining = semiFinals.find(m => !emptySemis.includes(m));
        if (remaining && remaining.sideA !== BYE_SLOT && remaining.sideB !== BYE_SLOT) remaining.decidesTitle = true;
        rounds.find(m => m.round === 'Finale')!.omitted = true;
      }
      const losers = semiFinals.map((match) => {
        const winner = match.autoWinner ?? resultWinner(results.find((item) => item.matchId === match.id), match.sideA, match.sideB, tournament.sport);
        if (!winner) return results.some(item => item.matchId === match.id && item.forcedWinner === UNCLAIMED_WINNER)
          || (match.sideA === BYE_SLOT && match.sideB === BYE_SLOT) ? BYE_SLOT : PENDING_SLOT;
        return winner === match.sideA ? match.sideB : match.sideA;
      });
      rounds.push({
        id: `${stage.id}-third-place`,
        omitted: emptySemis.length > 0,
        sideA: losers[0],
        sideB: losers[1],
        autoWinner: losers.includes(BYE_SLOT) ? losers.find(side => side !== BYE_SLOT && side !== PENDING_SLOT) : undefined,
        round: 'Spiel um Platz 3',
        // The bronze match has the same Best-of as the final round.
        bestOf: formats[roundIndex - 1],
      });
    }
  }

  return rounds;
}

export function isMockThirdPlaceMatch(matchId: string) {
  return matchId.endsWith('-third-place');
}

function swissScoreState(participants: string[], matches: BaseStageMatch[], results: StoredMatchResult[], sport: string) {
  const state = new Map(participants.map((name, index) => [name, {
    name,
    wins: 0,
    losses: 0,
    draws: 0,
    byes: 0,
    order: index,
    opponents: new Set<string>(),
  }]));

  matches.forEach((match) => {
    const a = state.get(match.sideA);
    if (!a) return;
    if (match.autoWinner === match.sideA && match.sideB === BYE_SLOT) {
      a.wins += 1;
      a.byes += 1;
      return;
    }
    const b = state.get(match.sideB);
    if (!b) return;
    const result = results.find((item) => item.matchId === match.id && item.status === 'FINISHED');
    if (!result) return;
    a.opponents.add(match.sideB);
    b.opponents.add(match.sideA);
    const winner = resultWinner(result, match.sideA, match.sideB, sport);
    if (winner === match.sideA) {
      a.wins += 1;
      b.losses += 1;
    } else if (winner === match.sideB) {
      b.wins += 1;
      a.losses += 1;
    } else {
      a.draws += 1;
      b.draws += 1;
    }
  });

  return state;
}


function swissRoundPairings(
  participants: string[],
  previousMatches: BaseStageMatch[],
  results: StoredMatchResult[],
  sport: string,
) {
  const state = swissScoreState(participants, previousMatches, results, sport);
  const players: SwissScorePlayer[] = participants.map((name) => {
    const row = state.get(name)!;
    return {
      name,
      wins: row.wins,
      pairingPoints: sportScoring(sport).mode === 'score' ? 3 * row.wins + row.draws : row.wins,
      losses: row.losses,
      byes: row.byes,
      order: row.order,
      opponents: row.opponents,
    };
  });
  return generateScoreGroupedSwissPairings(players, BYE_SLOT);
}

export function canExtendSwiss(tournament: DemoTournament, id: string) {
  const stage = tournament.stages.find(item => item.id === id);
  if (!stage || stage.type !== 'SWISS') return false;
  const field = getStageEntrants(tournament, stage);
  return getTotalSwissRoundCount(tournament, stage) < field.length - 1
    && field.filter(name => !isParticipantWithdrawn(tournament, name)).length >= 3;
}

export function getTotalSwissRoundCount(tournament: DemoTournament, stage: TournamentStage): number {
  return Math.max(1, Number(stage.settings.rounds) || 4) + getSwissExtraRoundCount(tournament.id, stage.id);
}

function swissMatches(tournament: DemoTournament, stage: TournamentStage, results: StoredMatchResult[]): BaseStageMatch[] {
  const participants = getSwissOrder(tournament, stage);
  const totalRounds = getTotalSwissRoundCount(tournament, stage);
  const matches: BaseStageMatch[] = [];

  for (let round = 1; round <= totalRounds; round += 1) {
    if (round > 1) {
      const previous = matches.filter((match) => match.round === `Runde ${round - 1}` && !match.autoWinner);
      const previousDone = previous.every((match) => results.find((item) => item.matchId === match.id)?.status === 'FINISHED');
      if (!previousDone || !isSwissRoundApproved(tournament, stage, round - 1)) break;
      // An approved Swiss round may require a director-controlled break before
      // any next-round fixtures are generated or assigned.
      if (isScheduledInlineBreakPending(tournament, stage, round - 1)) break;
    }

    const savedRound = readSwissFixtures().find((item) => item.tournamentId === tournament.id && item.stageId === stage.id && item.round === round);
    const eligible = participants.filter((name) => !isMockParticipantWithdrawn(tournament, name));
    const pairings = savedRound?.pairs ?? (round === 1
      ? swissRoundPairings(eligible, [], results, tournament.sport)
      : swissRoundPairings(eligible, matches, results, tournament.sport));
    if ((!workspaceConfigured()||isPreparingWorkspace()) && !savedRound && isStageStarted(tournament, stage) && typeof window !== 'undefined') {
      writeSwissFixtures([
        ...readSwissFixtures().filter((item) => !(item.tournamentId === tournament.id && item.stageId === stage.id && item.round === round)),
        { tournamentId: tournament.id, stageId: stage.id, round, pairs: pairings },
      ]);
    }

    pairings.forEach(([sideA, sideB], index) => {
      matches.push({
        id: `${stage.id}-sw-r${round}-m${index + 1}`,
        sideA,
        sideB,
        round: `Runde ${round}`,
        autoWinner: sideB === BYE_SLOT ? sideA : undefined,
      });
    });
  }
  return matches;
}

function baseStageMatches(tournament: DemoTournament, stage: TournamentStage, results: StoredMatchResult[]) {
  switch (stage.type) {
    case 'GROUPS': return groupMatches(tournament, stage);
    case 'ROUND_ROBIN': return roundRobinMatches(tournament, stage);
    case 'KNOCKOUT':
    case 'DOUBLE_ELIMINATION':
    case 'PLACEMENT': return knockoutMatches(tournament, stage, results);
    case 'SWISS': return swissMatches(tournament, stage, results);
    default: return [];
  }
}

/** Erfasst die letzte tatsächlich gespielte Partie pro Teilnehmer, auch aus vorherigen Phasen. */
function getLatestFinishedTimes(tournament: DemoTournament, results: StoredMatchResult[]) {
  const timestamps = new Map<string, number>();
  const finalResults = new Map(results.filter((item) => item.status === 'FINISHED' && item.finishedAt).map((item) => [item.matchId, item]));
  if (!finalResults.size) return timestamps;
  for (const stage of tournament.stages) {
    const extra = tieRecords(tournament,stage.id).flatMap(row => row.rounds?.flatMap(r => r.games) ?? []);
    for (const match of [...baseStageMatches(tournament, stage, results), ...extra]) {
      const result = finalResults.get(match.id);
      if (!result?.finishedAt || result.forcedWinner) continue;
      for (const participant of [match.sideA, match.sideB]) {
        timestamps.set(participant, Math.max(timestamps.get(participant) ?? 0, result.finishedAt));
      }
    }
  }
  return timestamps;
}

export function getMockRecordedFinishTimes():Map<string,number> {
 return new Map(readResults().filter(r=>r.status==='FINISHED'&&Number.isSafeInteger(r.finishedAt)&&r.finishedAt!>0&&!r.forcedWinner&&!r.thirdPlaceSkipped).map(r=>[r.matchId,r.finishedAt!]));
}

export function getMockPlayedFinishTimes(matches:readonly Pick<MockRuntimeMatch,'id'|'sideA'|'sideB'|'status'>[]):Map<string,number> {
 const stored=getMockRecordedFinishTimes();
 const times=new Map<string,number>();
 for(const match of matches){
  const finished=stored.get(match.id);
  if(match.status!=='FINISHED'||finished===undefined)continue;
  for(const name of [match.sideA,match.sideB])times.set(name,Math.max(times.get(name)??0,finished));
 }
 return times;
}

export function getElapsedRestMinutes(finishedAt: number | undefined, now = Date.now()): number | null {
  if (finishedAt === undefined || !Number.isFinite(finishedAt)) return null;
  return Math.max(0, Math.floor((now - finishedAt) / 60000));
}

export function formatMockMatchRest(match: MockRuntimeMatch, side: 'A' | 'B') {
  if (match.status === 'FINISHED' && !match.startedAt) return 'Nicht erfasst';
  return formatPlayerRest(side === 'A' ? match.pauseA : match.pauseB);
}

export function formatPlayerRest(minutes: number | null): string {
  if (minutes === null) return 'Noch kein Spiel';
  if (minutes < 60) return `${minutes} Min. Pause`;
  return `${Math.floor(minutes / 60)} Std. ${String(minutes % 60).padStart(2, '0')} Min. Pause`;
}

function applyStoredState(match: MockRuntimeMatch, storedResults: ReadonlyMap<string,StoredMatchResult>, storedRuntime: ReadonlyMap<string,StoredMatchRuntime>) {
  const savedResult = storedResults.get(match.id);
  const savedRuntime = storedRuntime.get(match.id);
  const status = savedResult?.status === 'FINISHED' ? 'FINISHED' : savedRuntime?.status ?? savedResult?.status ?? match.status;
  return {
    ...match,
    matchNumber:numberOf(match.id),
    table: savedRuntime?.table ?? match.table,
    status,
    startedAt: savedRuntime?.startedAt,
    eventId: savedRuntime?.eventId,
    physicalTable: savedRuntime?.physicalTable,
    pauseA: savedRuntime?.startedAt ? (savedRuntime.pauseAtStartA ?? null) : status === 'FINISHED' ? null : match.pauseA,
    pauseB: savedRuntime?.startedAt ? (savedRuntime.pauseAtStartB ?? null) : status === 'FINISHED' ? null : match.pauseB,
    score: savedResult?.thirdPlaceSkipped ? 'Beide Platz 3' : savedResult?.forcedWinner && !savedResult.sets.length ? 'W.O.' : savedResult ? resultScore(match.sport, savedResult.sets) : match.score,
    sets: savedResult?.sets ?? match.sets,
    decisionSide: savedResult?.decisionSide,
    decision: savedResult?.decision,
    extraTimeProgress: status === 'FINISHED' ? undefined : savedResult?.extraTimeProgress,
    note: status === 'WAITING' ? 'Wartet auf Tischzuweisung' : undefined,
  };
}

export function getMockStageMatches(tournament: DemoTournament, stage: TournamentStage): MockRuntimeMatch[] {
  const results = readResults();
  const runtime = readRuntime();
  const resultIndex=new Map(results.map(item=>[item.matchId,item]));
  const runtimeIndex=new Map(runtime.map(item=>[item.matchId,item]));
  const started = isStageStarted(tournament, stage);
  const lastFinishByParticipant = getLatestFinishedTimes(tournament, results);
  const now = Date.now();
  return baseStageMatches(tournament, stage, results)
    .filter((match) => match.sideA !== PENDING_SLOT && match.sideB !== PENDING_SLOT && match.sideA !== BYE_SLOT && match.sideB !== BYE_SLOT)
    .map((match) => applyStoredState({
      id: match.id,
      table: 'Noch offen',
      sideA: match.sideA,
      sideB: match.sideB,
      score: '–',
      status: started ? 'WAITING' : 'WAITING',
      phase: stage.name,
      stageId: stage.id,
      round: match.round,
      matchDay: match.matchDay,
      bestOf: match.bestOf ?? stage.bestOf,
      sport: tournament.sport,
      requiresWinner: stage.type === 'SWISS'
        ? !sportScoring(tournament.sport).allowsDraw
        : ['KNOCKOUT', 'DOUBLE_ELIMINATION', 'PLACEMENT'].includes(stage.type),
      pauseA: getElapsedRestMinutes(lastFinishByParticipant.get(match.sideA), now),
      pauseB: getElapsedRestMinutes(lastFinishByParticipant.get(match.sideB), now),
      note: 'Wartet auf Tischzuweisung',
    }, resultIndex, runtimeIndex))
    .map((match) => tournament.status === 'ABORTED' && match.status !== 'FINISHED' ? { ...match, status: 'CANCELLED' as const, table: 'Noch offen' } : match);
}

/** Phase 1.5 fixtures share the regular table-assignment and result-entry
 * runtime. Their IDs live under the parent Swiss stage but never enter its
 * ranking matches, so Sonneborn-Berger and original Swiss results are unaffected. */
export function getSwissRoundRobinMatches(tournament: DemoTournament, stage: TournamentStage): MockRuntimeMatch[] {
  const history = getSwissCutoffHistory(tournament, stage);
  if (!history) return [];
  const results = readResults();
  const runtime = readRuntime();
  const resultIndex=new Map(results.map(item=>[item.matchId,item]));
  const runtimeIndex=new Map(runtime.map(item=>[item.matchId,item]));
  const times = getLatestFinishedTimes(tournament, results);
  const rounds = history.extraRounds ?? [];
  return rounds.flatMap((round, roundIndex) => {
    if (round.kind !== 'ROUND_ROBIN') return [];
    return round.matches.map((match) => {
      return applyStoredState({
        id: `${stage.id}-sw-playoff-r${roundIndex + 1}-m${round.matches.indexOf(match) + 1}`,
        table: 'Noch offen',
        sideA: match.sideA,
        sideB: match.sideB,
        score: '–',
        status: 'WAITING',
        phase: `Phase ${tournament.stages.indexOf(stage) + 1}.5 · Jeder gegen Jeden`,
        stageId: stage.id,
        round: `Spieltag ${match.matchDay ?? (roundIndex + 1)}`,
        matchDay: match.matchDay,
        bestOf: 1,
        sport: tournament.sport,
        requiresWinner: true,
        pauseA: getElapsedRestMinutes(times.get(match.sideA)),
        pauseB: getElapsedRestMinutes(times.get(match.sideB)),
        note: 'Wartet auf Tischzuweisung',
      }, resultIndex, runtimeIndex);
    });
  });
}

/** A Swiss qualification tiebreak is a real table fixture, not an editable
 * score in the warning dialog. Completed tiebreaks remain available as history. */
export function getSwissCutoffSetMatches(tournament: DemoTournament, stage: TournamentStage): MockRuntimeMatch[] {
  const decision = getSwissCutoffHistory(tournament, stage);
  if (!decision || decision.mode !== 'SET') return [];
  const current = getPendingSwissCutoff(tournament);
  const savedResults = readResults();
  const savedRuntime = readRuntime();
  const resultIndex=new Map(savedResults.map(item=>[item.matchId,item]));
  const runtimeIndex=new Map(savedRuntime.map(item=>[item.matchId,item]));
  const times = getLatestFinishedTimes(tournament, savedResults);
  const complete = decision.sets.map((set) => [set.sideA, set.sideB] as const);
  const next = current?.stageId === stage.id ? getSwissCutoffPair(current) : null;
  const pairs = [...complete, ...(next?.[0] && next?.[1] ? [[next[0], next[1]] as const] : [])];
  return pairs.map(([sideA, sideB], index) => applyStoredState({
    id: `${stage.id}-sw-cutoff-set-m${index + 1}`,
    table: 'Noch offen',
    sideA, sideB,
    score: '–',
    status: 'WAITING',
    phase: `Phase ${tournament.stages.indexOf(stage) + 1} · Stichentscheid`,
    stageId: stage.id,
    round: `Entscheidungssatz ${index + 1}`,
    bestOf: 1,
    sport: tournament.sport,
    requiresWinner: true,
    pauseA: getElapsedRestMinutes(times.get(sideA)),
    pauseB: getElapsedRestMinutes(times.get(sideB)),
    note: 'Wartet auf Tischzuweisung',
  }, resultIndex, runtimeIndex));
}

/** Schedule the deciding set. The standard tournament overview assigns the
 * free table and displays the normal, compact game-entry card. */
export function beginSwissCutoffSetMatch(tournament: DemoTournament): string | null {
  const current = getPendingSwissCutoff(tournament);
  if (current && tieOptions(tournament,current).last) return 'Eine sportliche Entscheidung läuft bereits.';
  if (!current) return 'Kein offener Stichentscheid vorhanden.';
  if (current.decision?.mode && current.decision.mode !== 'SET') return 'Ein anderes Entscheidungsverfahren wurde bereits begonnen.';
  if (current.decision?.mode === 'SET') return null;
  const [sideA, sideB] = getSwissCutoffPair(current);
  if (!sideA || !sideB) return 'Für den Stichentscheid fehlen Teilnehmer.';
  saveSwissCutoffDecision(tournament.id, current.stageId, {
    signature: current.signature, mode: 'SET', eliminated: [], sets: [],
  });
  recordMockAudit({ tournamentId: tournament.id, actor: 'Turnierleitung (lokal)', action: 'SWISS_TIE_SET',
    description: `Entscheidungssatz ${sideA} gegen ${sideB} zur Tischzuweisung freigegeben.` });
  return null;
}

export type TieRequest = Pick<GroupCutoffStatus, 'stageId'|'signature'|'tie'|'scope'>;

export function tieOptions(t: DemoTournament, request: TieRequest) {
  const record = tieRecord(t, request.stageId, request.signature);
  const last = activeRounds(record).at(-1);
  const outcome = last && roundOutcome(t, last);
  return { last, pending: Boolean(last && !outcome), secured: outcome?.secured ?? [],
    players: outcome?.players ?? request.tie.players, slots: outcome?.slots ?? request.tie.slots };
}

export function pendingDecision(t: DemoTournament): GroupCutoffStatus | null {
  const group = getPendingGroupCutoff(t);
  if (group) return group;
  const swiss = getPendingSwissCutoff(t);
  if (!swiss || swiss.decision || getPendingMockApproval(t)?.awaitingCutoff) return null;
  return {...swiss, scope:'swiss', stageName:t.stages.find(s=>s.id===swiss.stageId)!.name, decision:null};
}

function openTie(t: DemoTournament) {
  return getPendingGroupCutoff(t) ?? getPendingSwissCutoff(t);
}

function auditTie(t: DemoTournament, description: string) {
  recordMockAudit({ tournamentId: t.id, actor: 'Turnierleitung', action: 'TIE_ROUND', description });
}

export function startTieRound(tournament: DemoTournament, request: TieRequest, kind: TieRound['kind'], bestOf: number) {
  const t = getAllMockTournaments().find(x => x.id === tournament.id);
  if (!t || t.status !== 'RUNNING') return 'Bitte das Turnier zuerst fortsetzen.';
  const current = openTie(t);
  if (!current || current.signature !== request.signature || current.stageId !== request.stageId)
    return 'Die Entscheidungsgrundlage hat sich geändert. Bitte erneut prüfen.';
  if (getPendingMockApproval(t)?.awaitingCutoff || current.decision) return 'Bitte die bisherige Entscheidung oder Abschlusskontrolle zuerst abschließen.';
  const {pending, players, slots, secured} = tieOptions(t, current);
  if (pending || slots < 1 || slots >= players.length) return 'Es läuft bereits eine Entscheidung.';
  if (!['SET','MATCH','LEAGUE'].includes(kind) || (kind === 'LEAGUE') !== (players.length > 2))
    return 'Ungeeignetes Verfahren für diese Teilnehmerzahl.';
  const score = sportScoring(t.sport).mode === 'score';
  if ((kind === 'SET' && score) || ((score || kind === 'SET') && bestOf !== 1)
    || ![1,3,5,7].includes(bestOf)) return 'Bitte ein gültiges Spielformat wählen.';
  const id = current.stageId + '-tie-' + crypto.randomUUID();
  const games = roundRobinSchedule(players).flat().map(([sideA,sideB],i) => ({id:id+'-m'+(i+1),sideA,sideB}));
  const title = 'scope' in current && current.scope === 'title';
  const round = {id,kind,players,slots,secured,bestOf,title,games};
  const record = tieRecord(t, current.stageId, current.signature);
  const explanation = tieLabel(round) + ' · BO' + bestOf;
  saveGroupCutoffDecision({tournamentId:t.id,stageId:current.stageId,signature:current.signature,
    winners:[],method:'PLAYOFF',explanation,rounds:[...record?.rounds ?? [],round]});
  auditTie(t, explanation + ' angesetzt für ' + players.join(', '));
  return null;
}

export function tieLabel(r: TieRound) {
  const label = r.kind === 'SET' ? 'Entscheidungssatz' : r.kind === 'MATCH' ? 'Entscheidungsspiel' : 'Entscheidungsrunde';
  return label + (r.title ? ' um den Turniersieg' : ' um die Qualifikation');
}

export function roundStarted(r: TieRound) {
  const ids = new Set(r.games.map(g => g.id));
  return readRuntime().some(row => ids.has(row.matchId) && row.startedAt)
    || readResults().some(row => ids.has(row.matchId) && (row.status === 'FINISHED' || row.sets.length > 0));
}

export function resetTieRound(tournament: DemoTournament, id: string) {
  const t = getAllMockTournaments().find(x => x.id === tournament.id);
  const request = t && openTie(t);
  if (!t || t.status !== 'RUNNING' || !request) return 'Keine laufende Entscheidung.';
  const row = tieRecord(t,request.stageId,request.signature);
  const last = activeRounds(row).at(-1);
  if (!row || !last || last.id !== id || roundStarted(last)) return 'Begonnene Entscheidungen können nicht zurückgesetzt werden.';
  last.retired = true;
  saveGroupCutoffDecision({...row,winners:[]});
  auditTie(t,tieLabel(last)+' vor der ersten Zuweisung zurückgesetzt');
  return null;
}

export function getTieMatches(t: DemoTournament, stage: TournamentStage): MockRuntimeMatch[] {
  const rounds = tieRecords(t,stage.id).flatMap(activeRounds);
  if (!rounds.length) return [];
  const results = readResults();
  const scores = new Map(results.map(r => [r.matchId,r]));
  const runtime = new Map(readRuntime().map(r => [r.matchId,r]));
  const times = getLatestFinishedTimes(t,results);
  return rounds.flatMap(round => round.games.map(game => {
    const label = tieLabel(round);
    const match = applyStoredState({...game, stageId:stage.id, phase:stage.name, round:label, bestOf:round.bestOf,
      sport:t.sport, requiresWinner:true, status:'WAITING', table:'Noch offen', score:'–',
      pauseA:getElapsedRestMinutes(times.get(game.sideA),Date.now()), pauseB:getElapsedRestMinutes(times.get(game.sideB),Date.now())},scores,runtime);
    return t.status === 'ABORTED' && match.status !== 'FINISHED' ? {...match,status:'CANCELLED' as const} : match;
  }));
}

// A correction invalidates dependent selections, while archived rounds retain IDs and results.
function invalidateTieRounds(t: DemoTournament, stage: TournamentStage, corrected?: string) {
  let dependent = !corrected?.startsWith(stage.id+'-tie-');
  for (const row of tieRecords(t,stage.id)) {
    const rounds = activeRounds(row);
    if (!rounds.length) continue;
    const index = rounds.findIndex(r => r.games.some(g => g.id === corrected));
    if (index >= 0) dependent = true;
    if (!dependent) continue;
    for (const r of rounds.slice(index+1)) r.retired = true;
    saveGroupCutoffDecision({...row,winners:[],method:'PLAYOFF'});
    auditTie(t,'Entscheidung nach Änderung der Grundlage neu geprüft. Bisherige Spielergebnisse bleiben im Verlauf erhalten.');
  }
}

function canChangeTieSource(t: DemoTournament, stage: TournamentStage, matchId: string) {
  const rounds = tieRecords(t,stage.id).flatMap(activeRounds);
  if (!matchId.startsWith(stage.id+'-tie-')) {
    return !rounds.some(r => !roundOutcome(t,r) && roundStarted(r));
  }
  const i = rounds.findIndex(r => r.games.some(g => g.id === matchId));
  return i >= 0 && !rounds.slice(i+1).some(roundStarted);
}

export function getMockRuntimeMatches(tournament: DemoTournament): MockRuntimeMatch[] {
  const currentStage = getActiveStage(tournament);
  if (!currentStage) return [];
  const playoffs = getTieMatches(tournament,currentStage);
  if (playoffs.some(m => m.status !== 'FINISHED')) return playoffs;
  if (currentStage.type === 'SWISS') {
    const pending = getPendingSwissCutoff(tournament);
    const decision = pending?.decision;
    if (decision?.mode === 'SET') return getSwissCutoffSetMatches(tournament, currentStage);
    if (decision?.extraRounds?.some((round) => round.kind === 'ROUND_ROBIN' && !playoffRoundFinished(round))) {
      return getSwissRoundRobinMatches(tournament, currentStage);
    }
  }
  return getMockStageMatches(tournament, currentStage).concat(playoffs);
}

export function storedResultIndex(){
  return new Map(readResults().map(r=>[r.matchId,r]))
}

export function getMockStoredResult(matchId: string) {
  return readResults().find((item) => item.matchId === matchId);
}

export function getMockStageBaseMatches(tournament: DemoTournament, stage: TournamentStage) {
  return baseStageMatches(tournament, stage, readResults());
}

export function isActiveTableMatch(match: MockRuntimeMatch) {
  return ['LIVE', 'READY', 'CONFIRMATION'].includes(match.status) && match.table.startsWith('Tisch ');
}

/** Sichtbarer Zuweisungskonflikt und serverunabhängige Schutzprüfung nutzen dieselbe Regel. */
export function getMockParticipantTableConflicts(
  target: Pick<MockRuntimeMatch, 'id' | 'sideA' | 'sideB'>,
  matches: readonly MockRuntimeMatch[],
): Array<{ participant: string; table: string }> {
  return [target.sideA, target.sideB].flatMap((participant) => {
    const other = matches.find((match) => match.id !== target.id && isActiveTableMatch(match) && (match.sideA === participant || match.sideB === participant));
    return other ? [{ participant, table: displayTable(other) }] : [];
  });
}

function getAssignmentBlockReasonForSnapshot(
  tournament: DemoTournament,
  matchId: string,
  table: string,
  matches: MockRuntimeMatch[],
  blockedTables: ReadonlySet<string>,
  tournamentStatus: string,
) {
  if (tournamentStatus !== 'RUNNING') return 'Pause aktiv oder Turnier nicht gestartet: Neue Tischzuweisungen sind gesperrt.';
  if (!/^Tisch [1-9]\d*$/.test(table) || Number(table.slice(6)) > tournament.tables) return 'Ungültiger Tisch.';
  if (blockedTables.has(table)) return `${table} ist für dieses Turnier gesperrt.`;
  // Die Wechselzeit ist eine unverbindliche Planungsgröße (Dauerprognose),
  // kein Sperrgrund. Nur gesperrte oder belegte Tische und Spielerkonflikte
  // verhindern eine neue Zuweisung.
  const target = matches.find((match) => match.id === matchId);
  if (!target) return 'Spiel wurde nicht gefunden.';
  const targetStage = tournament.stages.find((stage) => stage.id === target.stageId);
  if (targetStage && blocksInlineBreakRound(tournament, targetStage, matchId)) {
    return 'Vor der nächsten Runde muss die eingeplante Zwischenpause freigegeben werden.';
  }
  if (target.status !== 'WAITING') return 'Dieses Spiel ist nicht mehr in der Warteschlange.';

  const tableOccupied = matches.some((match) => match.id !== matchId && match.table === table && isActiveTableMatch(match));
  if (tableOccupied) return `${table} ist bereits belegt.`;

  const [playerConflict] = getMockParticipantTableConflicts(target, matches);
  if (playerConflict) {
    return `${playerConflict.participant} ist bereits ${playerConflict.table} zugewiesen.`;
  }

  return null;
}

// Display the event geometry even between control sessions. Individual
// tournament slots remain an additional capacity constraint in that case.
export function linkedHall(tournament:DemoTournament) {
  if(typeof window==='undefined'||isRemoteTournamentStorage())return;
  const event=events().find(e=>e.source==='local'&&e.venue&&e.members.includes(tournament.id));
  if(!event?.venue)return;
  const occupied=new Map<number,string>();
  for(const other of getAllMockTournaments()){
    if(other.id===tournament.id||!event.members.includes(other.id))continue;
    for(const m of getMockRuntimeMatches(other))if(isActiveTableMatch(m)){
      occupied.set(m.physicalTable??Number(m.table.slice(6)),other.name);
    }
  }
  const eligible=new Set(eligibleEventTables(event.venue,tournament.id));
  const blocked=event.venue.tables.filter(t=>!eligible.has(t.number)||occupied.has(t.number)||t.number>tournament.tables).map(t=>'Tisch '+t.number);
  return {eventId:event.id,venue:event.venue,occupied,blocked,limit:eventTableLimit(event.venue,tournament.id,tournament.tables)};
}

export function getMockAssignmentBlockReason(tournament: DemoTournament, matchId: string, table: string) {
  const event=eventControlForTournament(tournament.id);
  if(event){
    const snapshot=getEventRuntimeSnapshot(event);
    const entry=snapshot.waiting.find(e=>e.tournament.id===tournament.id&&e.match.id===matchId);
    if(!entry)return 'Dieses Spiel ist nicht mehr in der Warteschlange.';
    if(!/^Tisch [1-9]\d*$/.test(table))return 'Ungültiger Tisch.';
    return eventAssignmentReason(event,snapshot,entry,Number(table.slice(6)));
  }
  // Immer den aktuellen gespeicherten Zustand verwenden, auch bei alten React-Snapshots.
  const currentTournament = getAllMockTournaments().find((item) => item.id === tournament.id) ?? tournament;
  const matches = getMockRuntimeMatches(currentTournament);
  const hall=linkedHall(currentTournament);
  if(hall && (hall.blocked.includes(table)||Number(table.slice(6))>hall.venue.tableCount||matches.filter(isActiveTableMatch).length>=hall.limit))
    return 'Tisch im gemeinsamen Hallenplan nicht verfügbar oder Kontingent erreicht.';
  return getAssignmentBlockReasonForSnapshot(currentTournament, matchId, table, matches, new Set(getBlockedMockTables(currentTournament)), currentTournament.status);
}

/** Dieselbe Prüfung wie beim tatsächlichen Zuweisen, aber für die gesamte Warteschlange in einem Snapshot. */
export function getMockQueueAssignableTables(tournament: DemoTournament, eventReadOnly=false): Map<string, string[]> {
  const currentTournament = getAllMockTournaments().find((item) => item.id === tournament.id) ?? tournament;
  const matches = getMockRuntimeMatches(currentTournament);
  const waiting = matches.filter(match=>match.status==='WAITING');
  if(currentTournament.status!=='RUNNING')return new Map(waiting.map(match=>[match.id,[]]));
  const event=eventReadOnly?undefined:eventControlForTournament(tournament.id);
  if(event){
    const snapshot=getEventRuntimeSnapshot(event);
    return new Map(snapshot.waiting.filter(e=>e.tournament.id===tournament.id).map(entry=>[entry.match.id,
      eligibleEventTables(event.venue,tournament.id).filter(n=>!eventAssignmentReason(event,snapshot,entry,n)).map(n=>'Tisch '+n)]));
  }
  const hall=eventReadOnly?undefined:linkedHall(currentTournament);
  const blockedTables = new Set([...getBlockedMockTables(currentTournament),...hall?.blocked??[]]);
  const occupiedTables=new Set<string>();
  const occupiedParticipants=new Set<string>();
  for(const match of matches)if(isActiveTableMatch(match)){
    occupiedTables.add(match.table);occupiedParticipants.add(match.sideA);occupiedParticipants.add(match.sideB);
  }
  const freeTables = hall&&occupiedTables.size>=hall.limit?[]:Array.from({ length: Math.min(hall?.venue.tableCount??Infinity,currentTournament.tables) }, (_, index) => `Tisch ${index + 1}`)
    .filter(table => !blockedTables.has(table)&&!occupiedTables.has(table));
  const stages=new Map(currentTournament.stages.map(stage=>[stage.id,stage]));
  return new Map(waiting.map(match=>{
    const stage=stages.get(match.stageId);
    const allowed=freeTables.length>0&&!occupiedParticipants.has(match.sideA)&&!occupiedParticipants.has(match.sideB)
      &&(!stage||!blocksInlineBreakRound(currentTournament,stage,match.id));
    return [match.id,allowed?[...freeTables]:[]];
  }));
}

/** Zuweisung = Spielstart. Restzeit ist der Wert genau zum Startzeitpunkt. */
export function assignMockMatchToTable(tournament: DemoTournament, matchId: string, table: string) {
  if (getMockAssignmentBlockReason(tournament, matchId, table)) return false;
  const event=eventControlForTournament(tournament.id);
  if(event)return assignMockEventMatch(event.eventId,matchId,Number(table.slice(6)))===null;
  return assignValidatedMockMatch(tournament,matchId,table);
}
function assignValidatedMockMatch(tournament:DemoTournament,matchId:string,table:string,event?:{eventId:string;physicalTable:number}){
  const match = getMockRuntimeMatches(tournament).find((item) => item.id === matchId);
  if (!match) return false;
  const previous = readRuntime().find((item) => item.matchId === matchId);
  const now = Date.now();
  const lastFinish = getLatestFinishedTimes(tournament, readResults());
  updateRuntime(matchId, {
    table, eventId:event?.eventId,physicalTable:event?.physicalTable,status: 'LIVE', startedAt: previous?.startedAt ?? now,
    pauseAtStartA: previous?.startedAt ? previous.pauseAtStartA : getElapsedRestMinutes(lastFinish.get(match.sideA), now),
    pauseAtStartB: previous?.startedAt ? previous.pauseAtStartB : getElapsedRestMinutes(lastFinish.get(match.sideB), now),
  });
  recordMockAudit({ tournamentId: tournament.id, matchId, actor: 'Turnierleitung (lokal)', action: 'MATCH_ASSIGNED', description: `${match.sideA} – ${match.sideB}: Spiel an ${event?'Hallentisch '+event.physicalTable:table} gestartet`, after: event?'Hallentisch '+event.physicalTable:table });
  return true;
}

/** Hebt die Tischzuweisung auf, behält bereits eingetragene Sätze. */
export function unassignMockMatch(tournament: DemoTournament, matchId: string) {
  const match = getMockRuntimeMatches(tournament).find((item) => item.id === matchId);
  if (!match || !isActiveTableMatch(match)) return false;
  updateRuntime(matchId, { table: 'Noch offen', eventId:undefined,physicalTable:undefined,status: 'WAITING' });
  recordMockAudit({ tournamentId: tournament.id, matchId, actor: 'Turnierleitung (lokal)', action: 'MATCH_UNASSIGNED', description: `Zuweisung von ${match.sideA} – ${match.sideB} aufgehoben (Sätze bleiben erhalten)`, before: displayTable(match), after: 'Warteschlange' });
  return true;
}

/** Verlegt eine bereits gestartete Partie ohne Verlust von Sätzen oder Startzeit. */
export function moveMockMatchToTable(tournament: DemoTournament, matchId: string, table: string) {
  const event=eventControlForTournament(tournament.id);
  if(event){
    const snapshot=getEventRuntimeSnapshot(event),entry=snapshot.active.find(e=>e.tournament.id===tournament.id&&e.match.id===matchId);
    const target=Number(table.slice(6));
    if(!entry||snapshot.issues.length||!/^Tisch [1-9]\d*$/.test(table)||!eligibleEventTables(event.venue,tournament.id).includes(target)||snapshot.active.some(e=>e.match.physicalTable===target))return false;
    updateRuntime(matchId,{physicalTable:target});
    recordMockAudit({tournamentId:tournament.id,matchId,actor:'Turnierleitung (lokal)',action:'MATCH_MOVED',description:entry.match.sideA+' – '+entry.match.sideB+' an Hallentisch '+target+' verlegt',before:'Hallentisch '+entry.match.physicalTable,after:'Hallentisch '+target});
    return true;
  }
  const match = getMockRuntimeMatches(tournament).find((item) => item.id === matchId);
  if (!match || !isActiveTableMatch(match) || match.table === table) return false;
  if (!/^Tisch [1-9]\d*$/.test(table) || Number(table.slice(6)) > tournament.tables) return false;
  const hall=linkedHall(tournament);
  if(hall&&(hall.blocked.includes(table)||Number(table.slice(6))>hall.venue.tableCount))return false;
  if (isMockTableBlocked(tournament, table)) return false;
  if (getMockRuntimeMatches(tournament).some((item) => item.id !== matchId && item.table === table && isActiveTableMatch(item))) return false;
  updateRuntime(matchId, { table, status: 'LIVE' });
  recordMockAudit({ tournamentId: tournament.id, matchId, actor: 'Turnierleitung (lokal)', action: 'MATCH_MOVED', description: `${match.sideA} – ${match.sideB} an ${table} verlegt`, before: match.table, after: table });
  return true;
}

export interface EventRuntimeEntry { tournament:DemoTournament;match:MockRuntimeMatch }
export interface EventRuntimeSnapshot { tournaments:DemoTournament[];active:EventRuntimeEntry[];waiting:EventRuntimeEntry[];issues:string[];localSlots:Map<string,string[]> }
export function getEventRuntimeSnapshot(state:EventControlState):EventRuntimeSnapshot{
 const tournaments=getAllMockTournaments().filter(t=>state.members.includes(t.id));
 const active:EventRuntimeEntry[]=[],waiting:EventRuntimeEntry[]=[],issues:string[]=[],localSlots=new Map<string,string[]>();
 if(tournaments.length!==state.members.length)issues.push('Mindestens ein zugeordnetes Turnier fehlt.');
 for(const tournament of tournaments){
  for(const match of getMockRuntimeMatches(tournament)){
   if(isActiveTableMatch(match))active.push({tournament,match});
   else if(match.status==='WAITING')waiting.push({tournament,match});
  }
  for(const [id,tables] of getMockQueueAssignableTables(tournament,true))localSlots.set(id,tables);
 }
 const occupied=new Set<number>();
 const playing=new Map<string,{name:string;table:number;game:string}>();
 const seenPeople:ReturnType<typeof eventSidePeople>=[];
 for(const {tournament,match} of active){
  for(const person of [...eventSidePeople(tournament,match.sideA),...eventSidePeople(tournament,match.sideB)]){
    for(const other of seenPeople){
      if(!eventPersonConflict(person,other,state.links))continue;
      const prior=playing.get(other.key)!;
      issues.push(person.name+' · '+prior.name+' (Spiel '+prior.game+', Tisch '+prior.table+') und '+tournament.name+' (Spiel '+(match.matchNumber??match.round)+', Tisch '+match.physicalTable+'). Bitte die Zuweisungen prüfen.');
    }
    seenPeople.push(person);
    playing.set(person.key,{name:tournament.name,table:match.physicalTable??0,game:match.matchNumber??match.round});
  }
  const number=match.physicalTable;
  if(match.eventId!==state.eventId||!number||!eligibleEventTables(state.venue,tournament.id).includes(number)||occupied.has(number))
   issues.push('Unklare oder widersprüchliche Hallenbelegung: '+tournament.name+' / '+match.sideA+' – '+match.sideB);
  if(number)occupied.add(number);
 }
 for(const tournament of tournaments)if(active.filter(e=>e.tournament.id===tournament.id).length>eventTableLimit(state.venue,tournament.id,tournament.tables))issues.push('Tischkontingent überschritten: '+tournament.name);
 return {tournaments,active,waiting,issues,localSlots};
}
export function eventAssignmentReason(state:EventControlState,snapshot:EventRuntimeSnapshot,entry:EventRuntimeEntry,physicalTable:number):string|null{
 if(snapshot.issues.length)return snapshot.issues[0];
 const {tournament,match}=entry;
 if(!snapshot.waiting.some(e=>e.match.id===match.id)||!snapshot.localSlots.get(match.id)?.length)return 'Spiel ist sportlich noch nicht zuweisbar oder pausiert.';
 if(!eligibleEventTables(state.venue,tournament.id).includes(physicalTable))return 'Tisch gesperrt oder für einen anderen Wettbewerb reserviert.';
 if(snapshot.active.some(e=>e.match.physicalTable===physicalTable))return 'Physischer Tisch bereits belegt.';
 if(snapshot.active.filter(e=>e.tournament.id===tournament.id).length>=eventTableLimit(state.venue,tournament.id,tournament.tables))return 'Tischkontingent erreicht.';
 const target=[...eventSidePeople(tournament,match.sideA),...eventSidePeople(tournament,match.sideB)];
 for(const other of snapshot.active){
  const people=[...eventSidePeople(other.tournament,other.match.sideA),...eventSidePeople(other.tournament,other.match.sideB)];
  for(const a of target)for(const b of people){const reason=eventPersonConflict(a,b,state.links);if(reason)return reason;}
 }
 return null;
}
/** The physical mapping and engine start share the existing runtime write.
 * Local storage CAS commits this runtime and audit together. */
export function assignMockEventMatch(eventId:string,matchId:string,physicalTable:number):string|null{
 const state=eventControlState(eventId);if(!state)return 'Zentrale Leitung nicht aktiv.';
 const snapshot=getEventRuntimeSnapshot(state),entry=snapshot.waiting.find(e=>e.match.id===matchId);
 if(!entry)return 'Spiel nicht mehr in der Warteschlange.';
 const reason=eventAssignmentReason(state,snapshot,entry,physicalTable);if(reason)return reason;
 const slot=snapshot.localSlots.get(matchId)?.[0];if(!slot)return 'Kein turnierinterner Tischslot frei.';
 if(getAssignmentBlockReasonForSnapshot(entry.tournament,matchId,slot,getMockRuntimeMatches(entry.tournament),new Set(getBlockedMockTables(entry.tournament)),entry.tournament.status))return 'Spiel nicht mehr zuweisbar.';
 return assignValidatedMockMatch(entry.tournament,matchId,slot,{eventId,physicalTable})?null:'Spielstart fehlgeschlagen.';
}
export function startMockMatch(matchId: string) {
  updateRuntime(matchId, { status: 'LIVE' });
}

export function saveMockMatchSets(matchId: string, sets: MatchSet[], status: MockMatchState = 'LIVE', extraTimeProgress?: ExtraTimeProgress) {
  const current = readResults();
  const previous = current.find((item) => item.matchId === matchId);
  const tournament = getAllMockTournaments().find((item) => item.stages.some((stage) => matchId.startsWith(`${stage.id}-`)));
  if (previous?.adminConfirmed) throw new Error('Dieses Ergebnis wurde durch die Turnierleitung bestätigt und kann nur dort korrigiert werden.');
  if (tournament && !canEditMockMatch(tournament, matchId)) throw new Error('Dieses Ergebnis ist gesperrt und wurde nicht gespeichert.');
  const next: StoredMatchResult = { ...previous, matchId, sets, status, decisionSide: undefined, decision: undefined, extraTimeProgress, forcedWinner: undefined, thirdPlaceSkipped: undefined, reviewConfirmed: false, confirmedA: previous?.confirmedA, confirmedB: previous?.confirmedB, finishedAt: status === 'FINISHED' ? (previous?.finishedAt ?? Date.now()) : previous?.finishedAt };
  writeResults([next, ...current.filter((item) => item.matchId !== matchId)]);
  if (tournament && JSON.stringify(sets) !== JSON.stringify(previous?.sets ?? [])) {
    recordMockAudit({ tournamentId: tournament.id, matchId, actor: 'Ergebniseingabe (lokal)',
      action: 'SET_SAVED', description: sportScoring(tournament.sport).mode === 'score' ? 'Zwischenstand geändert' : 'Satzzwischenstand geändert',
      before: previous?.sets.map((set) => `${set.sideAScore}:${set.sideBScore}`).join(' · ') ?? '–',
      after: sets.map((set) => `${set.sideAScore}:${set.sideBScore}`).join(' · ') });
  }
  return next;
}

// Gruppen-/Jeder-gegen-jeden-Rückzug: alle Partien der laufenden Phase
// (auch bereits gespielte) werden sportabhängig kampflos gewertet.
// Außerhalb dieser Phasen bleiben abgeschlossene Partien unverändert.
function settleWithdrawnMatches(tournament: DemoTournament) {
  const active = getActiveStage(tournament);
  if (!active || ['FINISHED', 'ABORTED'].includes(tournament.status)) return;

  if (active.type === 'GROUPS' || active.type === 'ROUND_ROBIN') {
    const fixtures = baseStageMatches(tournament, active, readResults());
    const saved = readResults();
    const rewritten: StoredMatchResult[] = [];
    for (const match of fixtures) {
      const aWithdrawn = withdrewDuring(tournament, active.id, match.sideA);
      const bWithdrawn = withdrewDuring(tournament, active.id, match.sideB);
      if (!aWithdrawn && !bWithdrawn) continue;
      const existing = saved.find((result) => result.matchId === match.id);
      const sets = getWithdrawalAwardSets(
        tournament.sport,
        match.bestOf ?? active.bestOf,
        aWithdrawn && bWithdrawn ? 'BOTH' : aWithdrawn ? 'A' : 'B',
      );
      const forcedWinner = aWithdrawn && bWithdrawn ? UNCLAIMED_WINNER : aWithdrawn ? match.sideB : match.sideA;
      // Nicht bei jeder Ansicht erneut identische Resultate überschreiben.
      if (existing?.status === 'FINISHED' && existing.forcedWinner === forcedWinner
        && JSON.stringify(existing.sets) === JSON.stringify(sets)) continue;
      rewritten.push({ matchId: match.id, sets, status: 'FINISHED', forcedWinner });
    }
    if (rewritten.length) {
      const ids = new Set(rewritten.map((result) => result.matchId));
      writeResults([...rewritten, ...saved.filter((result) => !ids.has(result.matchId))]);
      releaseWalkoverTables(ids);
    }
    return;
  }

  // Re-evaluate only automatic wins when both opponents have since withdrawn.
  // Never rewrite played results or a pairing on which a later game depends.
  if (active.type === 'KNOCKOUT') {
    const saved = readResults();
    let changed = false;
    for (const match of getMockStageMatches(tournament, active)) {
      const row = saved.find(item => item.matchId === match.id);
      if (!row?.forcedWinner || row.forcedWinner === UNCLAIMED_WINNER
        || !isMockParticipantWithdrawn(tournament, match.sideA) || !isMockParticipantWithdrawn(tournament, match.sideB)) continue;
      const round = competitionRoundIndex(tournament, active, match.id);
      if (round !== null) {
        const later = (id: string) => (competitionRoundIndex(tournament,active,id) ?? 0) > round;
        if (readRuntime().some(x => later(x.matchId) && x.startedAt)
          || saved.some(x => later(x.matchId) && (!x.matchId.endsWith('-third-place') || !x.forcedWinner || x.sets.length || x.reviewConfirmed))) continue;
        // The first withdrawal can provisionally award bronze. With no
        // actual play or review downstream, rebuild those walkovers.
        for (let i=saved.length-1;i>=0;i--) if (later(saved[i].matchId)) saved.splice(i,1);
      }
      row.forcedWinner = UNCLAIMED_WINNER;
      row.reviewConfirmed = row.adminConfirmed = false;
      changed = true;
    }
    if (changed) writeResults(saved);
  }
  for (let pass = 0; pass < 24; pass += 1) {
    const pending = getMockStageMatches(tournament, active).filter((match) => (
      match.status !== 'FINISHED' &&
      (isMockParticipantWithdrawn(tournament, match.sideA) || isMockParticipantWithdrawn(tournament, match.sideB))
    ));
    if (!pending.length) break;
    const saved = readResults();
    let changed = false;
    for (const match of pending) {
      const aWithdrawn = isMockParticipantWithdrawn(tournament, match.sideA);
      const bWithdrawn = isMockParticipantWithdrawn(tournament, match.sideB);
      if (saved.some((item) => item.matchId === match.id && item.status === 'FINISHED')) continue;
      saved.unshift({ matchId: match.id, sets: [], status: 'FINISHED', forcedWinner: aWithdrawn && bWithdrawn ? UNCLAIMED_WINNER : aWithdrawn ? match.sideB : match.sideA });
      changed = true;
    }
    if (!changed) break;
    writeResults(saved);
    releaseWalkoverTables(new Set(pending.map(match => match.id)));
  }
}

function releaseWalkoverTables(ids: Set<string>) {
  const runtime = readRuntime();
  if (runtime.some(item => ids.has(item.matchId))) {
    writeRuntime(runtime.map(item => ids.has(item.matchId)
      ? { ...item, table: 'Noch offen', status: 'FINISHED', physicalTable: undefined, eventId: undefined } : item));
  }
}

export function reconcileWithdrawalsForTournament(tournament: DemoTournament) {
  settleWithdrawnMatches(tournament);
}

/** Ein sportlich ausgeschiedener K.-o.-Teilnehmer darf nicht nachträglich
 * als Rückzug behandelt werden. Halbfinalverlierer können noch am Spiel um
 * Platz 3 teilnehmen, bis dieses entschieden wurde. */
export function canWithdrawMockParticipant(tournament: DemoTournament, name: string): boolean {
  const currentTournament = getAllMockTournaments().find((item) => item.id === tournament.id);
  if (['ABORTED', 'FINISHED'].includes(currentTournament?.status ?? tournament.status)) return false;
  if (!getRuntimeParticipantNames(tournament).includes(name) || isMockParticipantWithdrawn(tournament, name)) return false;
  const liveStage = getActiveStage(tournament);
  if (liveStage && !canChangeTieSource(tournament,liveStage,'')) return false;
  const started = tournament.stages.filter((stage) => isStageStarted(tournament, stage));
  const latest = started[started.length - 1];
  const mostRecentCompleted = [...tournament.stages].reverse().find((stage) =>
    stage.type !== 'BREAK' && isStageCompleted(tournament, stage) && getStageEntrants(tournament, stage).includes(name));
  const upcoming = mostRecentCompleted && getNextCompetitionStage(tournament, mostRecentCompleted);
  if (upcoming && !isStageStarted(tournament, upcoming)
    && !getStageEntrants(tournament, upcoming).includes(name)) return false;
  // Bereits vor einer laufenden Folgephase ausgeschiedene Teilnehmer
  // können nicht im Nachhinein als freiwilliger Rückzug geführt werden.
  if (latest && !getStageEntrants(tournament, latest).includes(name)) return false;
  for (const stage of tournament.stages) {
    if (stage.type !== 'KNOCKOUT' || !isStageStarted(tournament, stage)) continue;
    const matches = getMockStageBaseMatches(tournament, stage);
    const bronze = matches.find((match) => match.round === 'Spiel um Platz 3');
    const bronzeResult = bronze && getMockStoredResult(bronze.id);
    const bronzePending = bronze && !bronze.omitted && (bronzeResult?.status !== 'FINISHED'
      || (bronzeResult.forcedWinner === name && !bronzeResult.reviewConfirmed));
    for (const match of matches) {
      if (match.sideA !== name && match.sideB !== name) continue;
      const result = getMockStoredResult(match.id);
      if (result?.status !== 'FINISHED') continue;
      const winner = match.autoWinner ?? result.forcedWinner ?? resultWinner(result, match.sideA, match.sideB, tournament.sport);
      if (winner && winner !== name) {
        // Nach Halbfinal-Niederlage ist der Spieler noch für Bronze aktiv.
        if (match.round === 'Halbfinale' && bronzePending) continue;
        return false;
      }
    }
    if (isStageCompleted(tournament, stage)) return false;
  }
  return true;
}

export function withdrawMockParticipant(tournament: DemoTournament, name: string) {
  if (!canWithdrawMockParticipant(tournament, name)) return false;
  const activeAtWithdrawal = getActiveStage(tournament);
  const isSchedulingBreak = activeAtWithdrawal?.type === 'BREAK';
  const next = isSchedulingBreak && activeAtWithdrawal
    ? getNextCompetitionStage(tournament, activeAtWithdrawal)
    : getNextStartableStage(tournament);
  const beforeFirstStart = !tournament.hasStarted && !tournament.stages.some((stage) => isStageStarted(tournament, stage));
  const qualifiedForUpcoming = Boolean((!activeAtWithdrawal || isSchedulingBreak) && next && getStageEntrants(tournament, next).includes(name));
  markWithdrawalRestoreEligibility(tournament.id, name,
    beforeFirstStart ? { kind: 'PRESTART', phaseId: tournament.stages[0]?.id ?? null }
      : qualifiedForUpcoming && next ? { kind: 'BETWEEN_PHASES', phaseId: next.id }
      : null);
  const latestCompleted = [...tournament.stages].reverse().find((stage) => stage.type !== 'BREAK' && isStageCompleted(tournament, stage));
  const withdrawalTiming: WithdrawalTiming = activeAtWithdrawal && !isSchedulingBreak
    ? { kind: 'DURING_PHASE', stageId: activeAtWithdrawal.id }
    : latestCompleted ? { kind: 'AFTER_PHASE', stageId: latestCompleted.id }
      : { kind: 'BEFORE_TOURNAMENT', stageId: null };
  saveWithdrawalTiming(tournament.id, name, withdrawalTiming);
  if (activeAtWithdrawal && !isSchedulingBreak) invalidateTieRounds(tournament, activeAtWithdrawal);
  saveParticipantWithdrawal(tournament, name);
  if (!tournament.hasStarted && !tournament.stages.some((stage) => isStageStarted(tournament, stage))) {
    // Eine zurückgezogene Person wird vor dem Turnierbeginn ersatzlos aus
    // der Auslosung entfernt; keine kampflosen Partien erzeugen.
    reconcilePrestartDraws(tournament);
    refreshPrestartSchedule(tournament.id);
  } else {
    settleWithdrawnMatches(tournament);
  }
  // Break stages are transparent to qualification: recompute the latest
  // completed competition until the following competition actually starts.
  for (let index = tournament.stages.length - 1; index >= 0; index -= 1) {
    const completed = tournament.stages[index];
    if (completed.type === 'BREAK' || !isStageCompleted(tournament, completed)) continue;
    const upcoming = getNextCompetitionStage(tournament, completed);
    if (upcoming && !isStageStarted(tournament, upcoming)) {
      refreshCompletedStageQualifiers(tournament, completed);
      break;
    }
  }
  const active = getActiveStage(tournament);
  if (active) {
    const unfinished = getMockStageMatches(tournament, active).some((match) => match.status !== 'FINISHED');
    if (!unfinished) reconcileCompletedPhase(`${active.id}-withdrawal`);
  }
  recordMockAudit({ tournamentId: tournament.id, actor: 'Turnierleitung (lokal)',
    action: 'PARTICIPANT_WITHDRAWN', description: `${name} zurückgezogen (${withdrawalTiming.kind}).`, after: name });
  notifyTournament(new CustomEvent('mock-runtime-change'));
  return true;
}

/** Undo is allowed only if withdrawal happened BEFORE a phase started, and
 * for later phases only when the participant had qualified at withdrawal time. */
export function canRestoreMockParticipant(tournament: DemoTournament, name: string) {
  const latest = getAllMockTournaments().find((item) => item.id === tournament.id);
  if (['ABORTED', 'FINISHED'].includes(latest?.status ?? tournament.status)) return false;
  if (!isMockParticipantWithdrawn(tournament, name)) return false;
  const record = getWithdrawalRestoreEligibility(tournament.id, name);
  if (!record) return false;
  if (record.kind === 'PRESTART') {
    return !tournament.hasStarted && !tournament.stages.some((stage) => isStageStarted(tournament, stage));
  }
  const stage = tournament.stages.find((item) => item.id === record.phaseId);
  const active = getActiveStage(tournament);
  const previous = stage ? getPreviousCompetitionStage(tournament, stage) : undefined;
  const reopenedForReplacement = Boolean(previous && isStageStarted(tournament, previous)
    && getPendingGroupCutoff(tournament)?.stageId === previous.id);
  if (!stage || isStageStarted(tournament, stage)
    || (active && active.type !== 'BREAK' && !reopenedForReplacement)) return false;
  return Boolean(previous && (isStageCompleted(tournament, previous) || reopenedForReplacement));
}

export function restoreMockParticipant(tournament: DemoTournament, name: string) {
  if (!canRestoreMockParticipant(tournament, name)) return false;
  const record = getWithdrawalRestoreEligibility(tournament.id, name)!;
  removeParticipantWithdrawal(tournament, name);
  if (record.kind === 'PRESTART') {
    reconcilePrestartDraws(tournament);
    refreshPrestartSchedule(tournament.id);
  } else {
    const upcoming = tournament.stages.find((stage) => stage.id === record.phaseId);
    if (upcoming) {
      const previous = getPreviousCompetitionStage(tournament, upcoming);
      if (previous) {
        if (isStageCompleted(tournament, previous)) refreshCompletedStageQualifiers(tournament, previous);
        else if (isStageStarted(tournament, previous) && !getPendingGroupCutoff(tournament)) {
          // Reversing the withdrawal restores the director's previously
          // approved results. The reopened qualification no longer needs
          // a new tie-break; reapply that existing approval automatically.
          approveMockProgress(tournament);
        }
      }
    }
  }
  recordMockAudit({ tournamentId: tournament.id, actor: 'Turnierleitung (lokal)', action: 'PARTICIPANT_RESTORED', description: `${name}: Rückzug vor Phasenstart rückgängig gemacht` });
  notifyTournament(new CustomEvent('mock-runtime-change'));
  return true;
}

type RankingRow = RankedParticipant;

function rankParticipants(participants: string[], matches: BaseStageMatch[], results: StoredMatchResult[], sport: string, swiss = false, plannedRounds?: number): RankingRow[] {
  const resultById = new Map(results.map((result) => [result.matchId, result]));
  const automaticWins = matches
    .filter((match) => match.sideB === BYE_SLOT && match.autoWinner)
    .map((match) => match.autoWinner!);
  const rankingMatches = matches.map((match) => {
    const result = resultById.get(match.id);
    return {
      sideA: match.sideA, sideB: match.sideB,
      status: result?.status, sets: result?.sets,
      forcedWinner: result?.forcedWinner, decisionSide: result?.decisionSide,
    };
  });
  return rankStandings(participants, rankingMatches, sport, automaticWins, swiss, plannedRounds);
}

function stageQualifierCount(tournament: DemoTournament, stage: TournamentStage) {
  const nextStage = getNextCompetitionStage(tournament, stage);
  if (!nextStage) return 0;
  if (stage.advancement.type === 'top_n' && stage.advancement.value > 0) return stage.advancement.value;
  return Math.max(1, Number(nextStage.settings.entrants) || 1);
}

/** Pending/recorded manual decision at the Swiss qualifying boundary. A regular Swiss
 *  fixture is never fabricated for this: its result must not affect Swiss/Sonneborn-Berger scores. */
export interface SwissCutoffStatus {
  stageId: string;
  tie: SwissCutoffTie;
  signature: string;
  decision: StoredSwissCutoffDecision | null;
}

function swissCutoffStatus(tournament: DemoTournament, stage: TournamentStage, results: StoredMatchResult[]): SwissCutoffStatus | null {
  if (stage.type !== 'SWISS' || !isStageStarted(tournament, stage)) return null;
  const nextStage = tournament.stages[tournament.stages.findIndex((item) => item.id === stage.id) + 1];
  if (!nextStage) return null;
  const base = baseStageMatches(tournament, stage, results);
  const roundCount = getTotalSwissRoundCount(tournament, stage);
  if (!base.some((match) => match.round === `Runde ${roundCount}`)) return null;
  const scheduled = base.filter((match) => !match.autoWinner && match.sideA !== PENDING_SLOT && match.sideB !== PENDING_SLOT);
  if (scheduled.length === 0 || scheduled.some((match) => results.find((result) => result.matchId === match.id)?.status !== 'FINISHED')) return null;
  const participants = getStageEntrants(tournament, stage);
  const ranked = rankParticipants(participants, base, results, tournament.sport, true, roundCount);
  const withdrawn = new Set(ranked.filter((row) => isMockParticipantWithdrawn(tournament, row.name)).map((row) => row.name));
  const tie = findSwissCutoffTie(ranked, tournament.sport, stageQualifierCount(tournament, stage), withdrawn);
  if (!tie) return null;
  // Invalidate old decisions after corrections / withdrawals / changed pairings.
  const signature = JSON.stringify({
    tie, ranked: ranked.map((row) => [row.name, row.played, row.wins, row.losses, row.draws,
      row.buchholz, row.setsWon, row.setsLost, row.ballsWon, row.ballsLost]),
    games: base.map((match) => {
      const result = results.find((item) => item.matchId === match.id);
      return [match.id, match.sideA, match.sideB, match.autoWinner, result?.status, result?.sets, result?.forcedWinner, result?.decisionSide];
    }),
  });
  const extra = getGroupCutoffDecision(tournament.id,stage.id,signature);
  const decision: StoredSwissCutoffDecision | null = extra && extra.winners.length === tie.slots
    ? {signature,mode:'SPORT',sets:[],winners:extra.winners,eliminated:tie.players.filter(p => !extra.winners.includes(p))}
    : readSwissCutoffDecision(tournament.id, stage.id, signature);
  return { stageId:stage.id,tie,signature,decision };
}

/** Available immediately after the last regular round; restored after page reload. */
export function getPendingSwissCutoff(tournament: DemoTournament): SwissCutoffStatus | null {
  const latest = getAllMockTournaments().find((item) => item.id === tournament.id);
  if (['ABORTED', 'FINISHED'].includes(latest?.status ?? tournament.status)) return null;
  const active = getActiveStage(tournament);
  if (!active || active.type !== 'SWISS') return null;
  const current = swissCutoffStatus(tournament, active, readResults());
  return current && current.decision?.winners?.length === current.tie.slots ? null : current;
}

/** Round-robin tie-break history remains viewable in the tournament timeline
 * after the Swiss phase was closed and the next phase has started. */
export function getSwissCutoffHistory(tournament: DemoTournament, stage: TournamentStage): StoredSwissCutoffDecision | null {
  const current = swissCutoffStatus(tournament, stage, readResults())?.decision;
  const archive = readSwissRoundRobinHistory(tournament.id, stage.id);
  if (!archive) return current ?? null;
  // If a later full-field Swiss round led to another tie, the archive stays
  // visible while the current decision (e.g. a draw) determines final qualifiers.
  // Preserve historical games, but an expired cutoff signature can never
  // count as a current decision or determine today's Swiss standings.
  return { ...archive, ...(current ?? {}), winners: current?.winners,
    extraRounds: current?.extraRounds?.some((round) => round.kind === 'ROUND_ROBIN')
      ? current.extraRounds : archive.extraRounds };
}

/** A saved historical decision is not necessarily valid for today's table. */
export function getValidSwissCutoffWinners(tournament: DemoTournament, stage: TournamentStage): string[] {
  return swissCutoffStatus(tournament, stage, readResults())?.decision?.winners ?? [];
}

/** Reflect the documented decision in the visible positions as well as qualification. */
export function applyResolvedSwissCutoffOrder<T extends { name: string }>(
  tournament: DemoTournament, stage: TournamentStage, rows: readonly T[],
): T[] {
  const current = swissCutoffStatus(tournament, stage, readResults());
  return applySwissCutoffDecision(rows, current?.tie ?? null, current?.decision?.winners ?? []);
}

function nextSwissCutoffPair(status: SwissCutoffStatus): [string, string] {
  const eliminated = new Set(status.decision?.eliminated ?? []);
  const played = new Map(status.tie.players.map((name) => [name, 0]));
  status.decision?.sets.forEach((match) => {
    played.set(match.sideA, (played.get(match.sideA) ?? 0) + 1);
    played.set(match.sideB, (played.get(match.sideB) ?? 0) + 1);
  });
  const remaining = status.tie.players.filter((name) => !eliminated.has(name));
  const ordered = remaining.sort((a, b) => (played.get(a) ?? 0) - (played.get(b) ?? 0)
    || status.tie.players.indexOf(a) - status.tie.players.indexOf(b));
  return [ordered[0], ordered[1]];
}

export function getSwissCutoffPair(status: SwissCutoffStatus): [string, string] {
  return nextSwissCutoffPair(status);
}

export function recordSwissCutoffSet(tournament: DemoTournament, sideAScore: number, sideBScore: number): string | null {
  const current = getPendingSwissCutoff(tournament);
  if (current && tieOptions(tournament,current).last) return 'Eine sportliche Entscheidung läuft bereits.';
  if (!current) return 'Kein offener Stichentscheid vorhanden.';
  if (current.decision?.mode === 'LOT') return 'Ein Losentscheid wurde bereits festgelegt.';
  const remaining = current.tie.players.filter((name) => !current.decision?.eliminated.includes(name));
  if (remaining.length <= current.tie.slots) return 'Alle Qualifikationsplätze sind bereits entschieden.';
  if (![sideAScore, sideBScore].every((value) => Number.isSafeInteger(value) && value >= 0) || sideAScore === sideBScore) {
    return 'Bitte ein eindeutiges, gültiges Satzergebnis eintragen.';
  }
  if (sportScoring(tournament.sport).mode === 'sets'
    && !isValidSportSet(tournament.sport, 1, 0, { number: 1, sideAScore, sideBScore })) {
    return 'Ungültiges Satzergebnis für diese Sportart.';
  }
  const [sideA, sideB] = nextSwissCutoffPair(current);
  if (!sideA || !sideB) return 'Für diesen Stichentscheid fehlen Teilnehmer.';
  const winner = sideAScore > sideBScore ? sideA : sideB;
  const loser = winner === sideA ? sideB : sideA;
  const eliminated = [...(current.decision?.eliminated ?? []), loser];
  const sets = [...(current.decision?.sets ?? []), { sideA, sideB, pointsA: sideAScore, pointsB: sideBScore, winner }];
  const winners = current.tie.players.filter((name) => !eliminated.includes(name));
  const done = winners.length === current.tie.slots;
  saveSwissCutoffDecision(tournament.id, current.stageId, {
    signature: current.signature, mode: 'SET', eliminated, sets, winners: done ? winners : undefined,
  });
  recordMockAudit({ tournamentId: tournament.id, actor: 'Turnierleitung (lokal)', action: 'SWISS_TIE_SET',
    description: `Stichentscheid: ${sideA} gegen ${sideB} ${sideAScore}:${sideBScore} – ${winner} gewinnt.` });
  if (done) reconcileCompletedPhase(`${current.stageId}-sw-cutoff-decision`);
  return null;
}

/** Start another independent tie-break round, or the full round robin.
 * A subsequent round is permitted only after all prior games were recorded
 * and the qualification cut is still tied. */
export function beginSwissCutoffPlayoff(tournament: DemoTournament, kind: PlayoffMode): string | null {
  const current = getPendingSwissCutoff(tournament);
  if (current && tieOptions(tournament,current).last) return 'Eine sportliche Entscheidung läuft bereits.';
  if (!current) return 'Kein offener Stichentscheid vorhanden.';
  if (current.tie.players.length < 3) return 'Bei zwei Spielern genügt ein Entscheidungssatz.';
  if (current.decision?.mode === 'LOT' || current.decision?.sets.length) return 'Ein anderer Stichentscheid wurde bereits begonnen.';
  if (kind === 'ROUND') {
    if(getPendingMockApproval(tournament)?.awaitingCutoff)return 'Vor der Zusatzrunde alle Begegnungen in der Abschlusskontrolle bestätigen.'
    // Unlike the separate qualifying playoff, a further Swiss round includes
    // the *whole eligible field* and counts fully toward Swiss standings/SB.
    if (!canExtendSwiss(tournament, current.stageId)) return 'Schweizer Rundenlimit erreicht. Bitte Stichentscheid oder Los wählen.';
    const stage = tournament.stages.find((item) => item.id === current.stageId)!;
    const count = addSwissExtraRound(tournament.id, stage.id, getStageEntrants(tournament, stage).length - 1 - Number(stage.settings.rounds));
    if (!count) return 'Es können keine weiteren Schweizer Runden angesetzt werden.';
    const round = getTotalSwissRoundCount(tournament, stage);
    // The preceding round was reviewed before the tie-break selection.
    approveSwissRound(tournament, stage, round - 1);
    recordMockAudit({ tournamentId: tournament.id, actor: 'Turnierleitung',
      action: 'SWISS_ROUND_APPROVED', description: `Schweizer Runde ${round - 1} fuer Zusatzrunde freigegeben` });
    const fixtures = getMockStageBaseMatches(tournament, stage);
    recordMockAudit({ tournamentId: tournament.id, actor: 'Turnierleitung (lokal)', action: 'SWISS_TIE_SET',
      description: `Zusätzliche Schweizer Runde ${round} mit allen verbleibenden Teilnehmenden eröffnet (${fixtures.filter((match) => match.round === `Runde ${round}`).length} Paarungen inklusive Freilosen).` });
    return null;
  }
  const previous = current.decision?.extraRounds ?? [];
  if (previous.some((round) => !playoffRoundFinished(round))) return 'Bitte zuerst alle angesetzten Entscheidungsspiele abschließen.';
  if (previous.some((round) => round.kind === 'ROUND_ROBIN')) {
    return 'Nach abgeschlossenem Jeder gegen Jeden und ergebnislosem direkten Vergleich ist ein physischer Losentscheid erforderlich.';
  }
  if (playoffQualified(current.tie.players, current.tie.slots, previous, tournament.sport)) return 'Die Qualifikanten stehen bereits fest.';
  const round = newPlayoffRound(current.tie.players, kind, previous);
  if (!round.matches.length) return 'Es konnten keine zusätzlichen Paarungen gebildet werden.';
  saveSwissCutoffDecision(tournament.id, current.stageId, {
    signature: current.signature, mode: kind, eliminated: [], sets: [],
    extraRounds: [...previous, round], qualificationSlots: current.tie.slots,
  });
  recordMockAudit({ tournamentId: tournament.id, actor: 'Turnierleitung (lokal)', action: 'SWISS_TIE_SET',
    description: 'Jeder-gegen-Jeden-Entscheidung angesetzt' });
  return null;
}

export function recordSwissCutoffPlayoffResult(
  tournament: DemoTournament, matchIndex: number, pointsA: number, pointsB: number,
): string | null {
  const current = getPendingSwissCutoff(tournament);
  if (!current) return 'Kein offener Stichentscheid vorhanden.';
  const rounds = current.decision?.extraRounds;
  if (!rounds?.length) return 'Zuerst den Modus der zusätzlichen Entscheidung auswählen.';
  const round = rounds[rounds.length - 1];
  if (!Number.isInteger(matchIndex) || matchIndex < 0 || matchIndex >= round.matches.length) return 'Ungültige Paarung.';
  const match = round.matches[matchIndex];
  if (match.pointsA !== undefined || match.pointsB !== undefined) return 'Dieses Ergebnis ist bereits bestätigt.';
  if (![pointsA, pointsB].every((value) => Number.isSafeInteger(value) && value >= 0)) return 'Bitte gültige, nichtnegative Punktzahlen eingeben.';
  if (sportScoring(tournament.sport).mode === 'sets'
    && !isValidSportSet(tournament.sport, 1, 0, { number: 1, sideAScore: pointsA, sideBScore: pointsB })) {
    return 'Ungültiges Satzergebnis für diese Sportart.';
  }
  const nextRounds = [...rounds.slice(0, -1), {
    ...round,
    matches: round.matches.map((item, index) => index === matchIndex ? { ...item, pointsA, pointsB } : item),
  }];
  const winners = playoffQualified(current.tie.players, current.tie.slots, nextRounds, tournament.sport) ?? undefined;
  saveSwissCutoffDecision(tournament.id, current.stageId, {
    signature: current.signature, mode: round.kind, eliminated: [], sets: [],
    extraRounds: nextRounds, winners,
  });
  recordMockAudit({ tournamentId: tournament.id, actor: 'Turnierleitung (lokal)', action: 'SWISS_TIE_SET',
    description: `Entscheidungsspiel: ${match.sideA} – ${match.sideB} ${pointsA}:${pointsB}` });
  if (winners) reconcileCompletedPhase(`${current.stageId}-sw-cutoff-decision`);
  return null;
}

/** Keep an intermediate phase's standings synchronized with the ordinary
 * result editor, including later corrections before the next phase starts. */
function syncSwissPlayoffFromStoredMatch(
  tournament: DemoTournament, stage: TournamentStage, roundIndex: number, matchIndex: number,
  pointsA: number, pointsB: number,
) {
  const current = swissCutoffStatus(tournament, stage, readResults());
  const decision = current?.decision;
  const oldRound = decision?.extraRounds?.[roundIndex];
  if (!current || !decision || !oldRound || oldRound.kind !== 'ROUND_ROBIN' || !oldRound.matches[matchIndex]) return;
  const rounds = decision.extraRounds!.map((round, index) => index === roundIndex ? {
    ...round,
    matches: round.matches.map((match, position) => position === matchIndex
      ? { ...match, pointsA, pointsB } : match),
  } : round);
  const winners = playoffQualified(current.tie.players, current.tie.slots, rounds, tournament.sport) ?? undefined;
  saveSwissCutoffDecision(tournament.id, stage.id, {
    ...decision, signature: current.signature, extraRounds: rounds, winners,
  });
  if (isStageCompleted(tournament, stage)) {
    // The parent phase may need reopening when a corrected score revives a tie.
    refreshCompletedStageQualifiers(tournament, stage);
  } else if (winners) {
    reconcileCompletedPhase(`${stage.id}-sw-cutoff-decision`);
  }
}

export function recordSwissCutoffLot(tournament: DemoTournament, winners: string[]): string | null {
  const current = getPendingSwissCutoff(tournament);
  if (current && tieOptions(tournament,current).last) return 'Eine sportliche Entscheidung läuft bereits.';
  if (!current) return 'Kein offener Losentscheid vorhanden.';
  if (current.decision?.sets.length) return 'Bereits erfasste Entscheidungssätze müssen zuerst zurückgesetzt werden.';
  if (current.decision?.extraRounds?.some((round) => !playoffRoundFinished(round))) {
    return 'Bitte zuerst alle begonnenen Entscheidungsspiele abschließen oder den Stichentscheid zurücksetzen.';
  }
  const previous = current.decision?.extraRounds ?? [];
  const hasRoundRobin = previous.some((round) => round.kind === 'ROUND_ROBIN');
  const boundary = hasRoundRobin
    ? playoffBoundaryTie(current.tie.players, current.tie.slots, previous, tournament.sport)
    : null;
  if (hasRoundRobin && !boundary) return 'Der direkte Vergleich hat die Qualifikationsplätze bereits eindeutig entschieden.';
  const candidates = boundary?.players ?? current.tie.players;
  const required = boundary?.slots ?? current.tie.slots;
  const selected = new Set(winners);
  if (selected.size !== required || winners.some((name) => !candidates.includes(name))) {
    return `Bitte genau ${required} ausgeloste Person(en) auswählen.`;
  }
  const qualifying = [...(boundary?.alreadyQualified ?? []), ...winners];
  saveSwissCutoffDecision(tournament.id, current.stageId, {
    signature: current.signature, mode: 'LOT',
    eliminated: current.tie.players.filter((name) => !qualifying.includes(name)), sets: [],
    extraRounds: current.decision?.extraRounds, qualificationSlots: current.tie.slots,
    lotPlayers: candidates, lotWinners: winners, winners: qualifying,
  });
  recordMockAudit({ tournamentId: tournament.id, actor: 'Turnierleitung (lokal)', action: 'SWISS_TIE_LOT',
    description: `Physischer Losentscheid. Qualifiziert: ${qualifying.join(', ')}` });
  reconcileCompletedPhase(`${current.stageId}-sw-cutoff-decision`);
  return null;
}

export function resetSwissCutoffSets(tournament: DemoTournament): void {
  const current = getPendingSwissCutoff(tournament);
  if (!current || !current.decision) return;
  // A restarted decision must not inherit completed or assigned games from
  // an earlier attempt with the same deterministic fixture identifiers.
  if (current.decision.extraRounds?.length || current.decision.mode === 'SET') {
    const prefixes = [`${current.stageId}-sw-playoff-`, `${current.stageId}-sw-cutoff-set-`];
    writeResults(readResults().filter((result) => !prefixes.some((prefix) => result.matchId.startsWith(prefix))));
    writeRuntime(readRuntime().filter((runtime) => !prefixes.some((prefix) => runtime.matchId.startsWith(prefix))));
  }
  clearSwissCutoffDecision(tournament.id, current.stageId);
}

export interface GroupCutoffStatus {
  stageId: string;
  stageName: string;
  tie: { players: string[]; slots: number; firstRank: number };
  signature: string;
  decision: GroupCutoffDecision | null;
  scope?: 'intra' | 'cross' | 'round-robin' | 'title' | 'swiss';
  groupLabel?: string;
}

/** Use final group placements for tier selection, but compare players within a
 * partially filled tier with the Streichungsregel's comparable match results.
 * Alphabetic order is presentation-only, never a sporting cutoff decision. */
function groupQualifierResult(tournament: DemoTournament, stage: TournamentStage, results: StoredMatchResult[]) {
  const targetCount = stageQualifierCount(tournament, stage);
  const matches = baseStageMatches(tournament, stage, results);
  // Empty groups are retired on start. Also ignore them in case a legacy draw
  // still contains empty slots; only groups with matches can be compared.
  const rankings = groupMembers(tournament, stage)
    .map((members, originalIndex) => ({ members, originalIndex }))
    .filter(({ members }) => members.length > 0)
    .map(({ members, originalIndex }) => ({
      originalIndex,
      rows: rankParticipants(members, matches.filter((match) => match.round === `Gruppe ${groupLetter(originalIndex)}`),
        results, tournament.sport),
    }));
  const groupSizes = rankings.map((ranking) => ranking.rows.length);
  const smallestSize = Math.min(...groupSizes);
  const applyStreichung = needsGroupStreichungsregel(
    groupSizes.reduce((sum, count) => sum + count, 0), rankings.length, targetCount, groupSizes);
  const comparableRows = new Map<string, RankingRow>();
  if (applyStreichung) {
    rankings.forEach(({ rows, originalIndex }) => {
      const ignored = discardedGroupOpponents(rows, smallestSize);
      const eligible = rows.filter((row) => !ignored.has(row.name)).map((row) => row.name);
      const groupMatches = matches.filter((match) => match.round === `Gruppe ${groupLetter(originalIndex)}`
        && !ignored.has(match.sideA) && !ignored.has(match.sideB));
      rankParticipants(eligible, groupMatches, results, tournament.sport)
        .forEach((row) => comparableRows.set(row.name, row));
    });
  }
  const rawSportingTie = (a: RankingRow, b: RankingRow) =>
    compareRankingRows(tournament.sport, { ...a, name: '' }, { ...b, name: '' }) === 0;
  const compare = (a: RankingRow, b: RankingRow) =>
    compareRankingRows(tournament.sport, comparableRows.get(a.name) ?? a, comparableRows.get(b.name) ?? b);
  const sportingTie = (a: RankingRow, b: RankingRow) => {
    const aScore = comparableRows.get(a.name) ?? a;
    const bScore = comparableRows.get(b.name) ?? b;
    return rawSportingTie(aScore, bScore);
  };
  const signatureBase = {
    targetCount, groupSizes, groups: rankings.map(({ originalIndex, rows }) => [
      originalIndex, ...rows.map((row) => [row.name, row.wins, row.losses, row.draws,
        row.setsWon, row.setsLost, row.ballsWon, row.ballsLost])]),
    games: matches.map((match) => {
      const result = results.find((row) => row.matchId === match.id);
      return [match.id, match.sideA, match.sideB, result?.status, result?.sets, result?.forcedWinner, result?.decisionSide];
    }),
  };
  const statusFor = (tie: GroupCutoffStatus['tie'], scope: GroupCutoffStatus['scope'], groupLabelName?: string) => {
    const signature = JSON.stringify({ ...signatureBase, scope, groupLabel: groupLabelName, tie });
    const decision = getGroupCutoffDecision(tournament.id, stage.id, signature);
    const valid = decision && decision.winners.length === tie.slots
      && new Set(decision.winners).size === tie.slots
      && decision.winners.every((name) => tie.players.includes(name));
    return {
      stageId: stage.id, stageName: stage.name, tie, signature,
      decision: valid ? decision : null, scope, groupLabel: groupLabelName,
    } as GroupCutoffStatus;
  };
  const calculate = () => {
    const qualified: string[] = [];
    let cutoff: GroupCutoffStatus | null = null;
    const maxRank = Math.max(0, ...rankings.map(({ rows }) => rows.length));
    for (let rankIndex = 0; rankIndex < maxRank && qualified.length < targetCount; rankIndex += 1) {
      const tier = rankings.map(({ rows }) => rows[rankIndex])
        .filter((row): row is RankingRow => Boolean(row) && !isMockParticipantWithdrawn(tournament, row.name));
      if (!tier.length) continue;
      tier.sort(compare);
      const slots = targetCount - qualified.length;
      if (tier.length <= slots) {
        qualified.push(...tier.map((row) => row.name));
        continue;
      }
      if (sportingTie(tier[slots - 1], tier[slots])) {
        let first = slots - 1;
        let last = slots;
        while (first > 0 && sportingTie(tier[first - 1], tier[slots - 1])) first -= 1;
        while (last + 1 < tier.length && sportingTie(tier[last + 1], tier[slots - 1])) last += 1;
        qualified.push(...tier.slice(0, first).map((row) => row.name));
        const tie = { players: tier.slice(first, last + 1).map((row) => row.name),
          slots: slots - first, firstRank: rankIndex + 1 };
        cutoff = statusFor(tie, 'cross');
        if (cutoff.decision) qualified.push(...cutoff.decision.winners);
      } else qualified.push(...tier.slice(0, slots).map((row) => row.name));
      break;
    }
    return { qualified, cutoff };
  };
  let latest = calculate();
  let firstResolved: GroupCutoffStatus | null = null;
  const resolvedStatuses: GroupCutoffStatus[] = [];
  // Resolve group-local ties *before* comparing the group's ranked
  // representatives with other groups. Only a tie that straddles an
  // actual qualification boundary needs a separate decision.
  for (const { rows, originalIndex } of rankings) {
    for (let start = 0; start < rows.length;) {
      let end = start + 1;
      while (end < rows.length && rawSportingTie(rows[start], rows[end])) end++;
      const block = rows.slice(start, end).filter((row) => !isMockParticipantWithdrawn(tournament, row.name));
      const possible = new Set([...latest.qualified, ...(latest.cutoff?.tie.players ?? [])]);
      const selected = block.filter((row) => possible.has(row.name)).length;
      if (block.length > 1 && selected > 0 && selected < block.length) {
        const tie = { players: block.map((row) => row.name), slots: selected, firstRank: start + 1 };
        const state = statusFor(tie, 'intra', `Gruppe ${groupLetter(originalIndex)}`);
        if (!state.decision) return { qualified: [], cutoff: state, resolved: firstResolved, resolvedAll: resolvedStatuses };
        firstResolved ??= state;
        resolvedStatuses.push(state);
        const winnerNames = new Set(state.decision.winners);
        const reordered = rows.slice(start, end).sort((a, b) => Number(winnerNames.has(b.name)) - Number(winnerNames.has(a.name)));
        rows.splice(start, end - start, ...reordered);
        latest = calculate();
      }
      start = end;
    }
  }
  return { ...latest, resolved: firstResolved ?? (latest.cutoff?.decision ? latest.cutoff : null),
    resolvedAll: [...resolvedStatuses, ...(latest.cutoff?.decision ? [latest.cutoff] : [])] };
}

function roundRobinQualifierResult(tournament: DemoTournament, stage: TournamentStage, results: StoredMatchResult[]) {
  const targetCount = stageQualifierCount(tournament, stage);
  const matches = baseStageMatches(tournament, stage, results);
  const rows = rankParticipants(getStageEntrants(tournament, stage), matches, results, tournament.sport)
    .filter((row) => !isMockParticipantWithdrawn(tournament, row.name));
  let qualified = rows.slice(0, targetCount).map((row) => row.name);
  if (targetCount <= 0 || targetCount >= rows.length) return { qualified, cutoff: null as GroupCutoffStatus | null, resolved: null as GroupCutoffStatus | null,
    resolvedAll: [] as GroupCutoffStatus[] };
  const same = (a: RankingRow, b: RankingRow) =>
    compareRankingRows(tournament.sport, { ...a, name: '' }, { ...b, name: '' }) === 0;
  if (!same(rows[targetCount - 1], rows[targetCount])) return { qualified, cutoff: null as GroupCutoffStatus | null, resolved: null as GroupCutoffStatus | null,
    resolvedAll: [] as GroupCutoffStatus[] };
  let first = targetCount - 1;
  let last = targetCount;
  while (first > 0 && same(rows[first - 1], rows[targetCount - 1])) first--;
  while (last + 1 < rows.length && same(rows[last + 1], rows[targetCount - 1])) last++;
  const tie = { players: rows.slice(first, last + 1).map((row) => row.name), slots: targetCount - first, firstRank: first + 1 };
  const signature = JSON.stringify({
    kind: 'round-robin', targetCount, tie,
    games: matches.map((match) => {
      const result = results.find((row) => row.matchId === match.id);
      return [match.id, match.sideA, match.sideB, result?.status, result?.sets, result?.forcedWinner, result?.decisionSide];
    }),
  });
  const stored = getGroupCutoffDecision(tournament.id, stage.id, signature);
  const decision = stored && stored.winners.length === tie.slots && new Set(stored.winners).size === tie.slots
    && stored.winners.every((name) => tie.players.includes(name)) ? stored : null;
  const cutoff: GroupCutoffStatus = { stageId: stage.id, stageName: stage.name, tie, signature, decision, scope: 'round-robin' };
  qualified = [...rows.slice(0, first).map((row) => row.name), ...(decision?.winners ?? [])];
  return { qualified, cutoff, resolved: decision ? cutoff : null,
    resolvedAll: decision ? [cutoff] : [] };
}

function qualificationCutoffResult(tournament: DemoTournament, stage: TournamentStage, results: StoredMatchResult[]) {
  return stage.type === 'GROUPS' ? groupQualifierResult(tournament, stage, results)
    : roundRobinQualifierResult(tournament, stage, results);
}

/** Stage results must be complete before displaying a binding cutoff decision. */
export function titleDecision(tournament: DemoTournament, stage: TournamentStage): GroupCutoffStatus | null {
  if (!['GROUPS', 'ROUND_ROBIN', 'SWISS'].includes(stage.type) || getNextCompetitionStage(tournament, stage)) return null;
  const results = readResults();
  const matches = baseStageMatches(tournament, stage, results);
  const swiss = stage.type === 'SWISS';
  const rounds = swiss ? getTotalSwissRoundCount(tournament, stage) : undefined;
  if (swiss && !matches.some(match => match.round === 'Runde ' + rounds)) return null;
  const byId = new Map(results.map(result => [result.matchId, result]));
  if (!matches.length || matches.some(m => !m.autoWinner && byId.get(m.id)?.status !== 'FINISHED')) return null;
  const fields = stage.type === 'GROUPS' ? groupMembers(tournament, stage) : [getStageEntrants(tournament, stage)];
  const players = fields.flatMap((field, index) => {
    const games = stage.type === 'GROUPS' ? matches.filter(m => m.round === 'Gruppe ' + groupLetter(index)) : matches;
    const ranked = rankParticipants(field, games, results, tournament.sport, swiss, rounds)
      .filter(row => !isParticipantWithdrawn(tournament, row.name));
    return ranked.filter(row => compareRankingRows(tournament.sport, { ...row, name: '' },
      { ...ranked[0], name: '' }, swiss) === 0).map(row => row.name);
  });
  if (players.length < 2) return null;
  const tie = { players, slots: 1, firstRank: 1 };
  const signature = JSON.stringify({ kind: 'title', tie, games: matches.map(m => {
    const r = byId.get(m.id);
    return [m.id, m.sideA, m.sideB, m.autoWinner, r?.sets, r?.forcedWinner, r?.decisionSide];
  }) });
  const saved = getGroupCutoffDecision(tournament.id, stage.id, signature);
  const decision = saved && (saved.method === 'LOT' || activeRounds(saved).length > 0) && saved.winners.length === 1 && players.includes(saved.winners[0]) ? saved : null;
  return { stageId: stage.id, stageName: stage.name, scope: 'title', signature, tie, decision };
}

export function getPendingGroupCutoff(tournament: DemoTournament): GroupCutoffStatus | null {
  if (['ABORTED', 'FINISHED'].includes(tournament.status)) return null;
  const active = getActiveStage(tournament);
  if (!active) return null;
  if (!getNextCompetitionStage(tournament, active)) {
    const title = titleDecision(tournament, active);
    return title?.decision ? null : title;
  }
  if (!['GROUPS', 'ROUND_ROBIN'].includes(active.type)) return null;
  const matches = getMockStageMatches(tournament, active);
  if (!matches.length || matches.some((match) => match.status !== 'FINISHED')) return null;
  const cutoff = qualificationCutoffResult(tournament, active, readResults()).cutoff;
  return cutoff && cutoff.decision?.winners.length !== cutoff.tie.slots ? cutoff : null;
}

export function getEditableGroupCutoffs(tournament: DemoTournament): GroupCutoffStatus[] {
  if (['ABORTED', 'FINISHED'].includes(tournament.status)) return [];
  const active = getActiveStage(tournament);
  const title = active && titleDecision(tournament, active);
  if (title?.decision) return [title];
  const stages = [...tournament.stages].reverse().filter((stage) =>
    ['GROUPS', 'ROUND_ROBIN'].includes(stage.type) && isStageStarted(tournament, stage)
    && Boolean(getNextCompetitionStage(tournament, stage))
    && !isStageStarted(tournament, getNextCompetitionStage(tournament, stage)!));
  return stages.flatMap((stage) =>
    qualificationCutoffResult(tournament, stage, readResults()).resolvedAll).filter((status) => Boolean(status.decision));
}

export function getEditableGroupCutoff(tournament: DemoTournament): GroupCutoffStatus | null {
  return getEditableGroupCutoffs(tournament)[0] ?? null;
}

/** Director records the outcome of a separately conducted tie-break or a lot.
 * The decision is attached to the exact group results and automatically expires
 * after any result correction that changes the qualification signature. */
export function resolveGroupCutoff(tournament: DemoTournament,
  winners: string[], method: 'PLAYOFF' | 'LOT', explanation: string,
  correctionSignature?: string): string | null {
  const current = pendingDecision(tournament)
    ?? (correctionSignature ? getEditableGroupCutoffs(tournament).find((item) => item.signature === correctionSignature) ?? null
      : getEditableGroupCutoff(tournament));
  if (!current) return 'Kein offener oder korrigierbarer Stichentscheid vorhanden.';
  const options = tieOptions(tournament,current);
  if (options.pending) return 'Bitte zuerst die Entscheidungsspiele beenden.';
  if (correctionSignature && correctionSignature !== current.signature) return 'Die Entscheidungsgrundlage hat sich geändert. Bitte erneut prüfen.';
  if (options.last && (!options.slots || method !== 'LOT')) return 'Bitte gespielte Ergebnisse direkt korrigieren.';
  if ((current.scope === 'title' || current.scope === 'swiss') && method !== 'LOT') return 'Bitte das Entscheidungsspiel ansetzen oder den Losentscheid dokumentieren.';
  if (options.last) {
    if (winners.length !== options.slots || winners.some(name => !options.players.includes(name))) return 'Ungültiges Los.';
    winners = [...options.secured,...winners];
  }
  if (new Set(winners).size !== current.tie.slots || winners.length !== current.tie.slots
    || winners.some((name) => !current.tie.players.includes(name))) {
    return `Bitte genau ${current.tie.slots} der betroffenen Teilnehmer auswählen.`;
  }
  if (explanation.trim().length < 3) return 'Bitte das Entscheidungsergebnis bzw. Losverfahren dokumentieren.';
  const priorDecision = current.decision;
  saveGroupCutoffDecision({
    tournamentId: tournament.id, stageId: current.stageId, signature: current.signature,
    winners, method, explanation: explanation.trim(),
  });
  recordMockAudit({ tournamentId: tournament.id, actor: 'Turnierleitung (lokal)', action: 'GROUP_TIE_RESOLVED',
    description: `${current.scope === 'title' ? 'Turniersieg' : 'Qualifikationsgleichstand'} durch ${method === 'PLAYOFF' ? 'Stichentscheid' : 'Losentscheid'} gelöst: ${winners.join(', ')}. ${explanation.trim()}` });
  if (priorDecision) {
    recordMockAudit({ tournamentId: tournament.id, actor: 'Turnierleitung (lokal)', action: 'GROUP_TIE_RESOLVED',
      description: 'Qualifikations-Stichentscheid korrigiert',
      before: priorDecision.winners.join(', ') + ' (' + priorDecision.method + '): ' + priorDecision.explanation,
      after: winners.join(', ') + ' (' + method + '): ' + explanation.trim() });
    const stage = tournament.stages.find((candidate) => candidate.id === current.stageId);
    if (stage && isStageCompleted(tournament, stage)) refreshCompletedStageQualifiers(tournament, stage);
  }
  return null;
}

function computeStageQualifiers(tournament: DemoTournament, stage: TournamentStage, results: StoredMatchResult[]) {
  const targetCount = stageQualifierCount(tournament, stage);
  if (targetCount <= 0) return [];
  const matches = baseStageMatches(tournament, stage, results);

  if (stage.type === 'GROUPS' || stage.type === 'ROUND_ROBIN') {
    return qualificationCutoffResult(tournament, stage, results).qualified;
  }

  if (stage.type === 'SWISS') {
    const ranked = rankParticipants(getStageEntrants(tournament, stage), matches, results, tournament.sport,
      stage.type === 'SWISS', stage.type === 'SWISS' ? getTotalSwissRoundCount(tournament, stage) : undefined);
    const cutoff = stage.type === 'SWISS' ? swissCutoffStatus(tournament, stage, results) : null;
    if (cutoff && cutoff.decision?.winners?.length !== cutoff.tie.slots) return [];
    const ordered = applySwissCutoffDecision(ranked, cutoff?.tie ?? null, cutoff?.decision?.winners ?? []);
    return ordered.filter((row) => !isMockParticipantWithdrawn(tournament, row.name)).slice(0, targetCount).map((row) => row.name);
  }

  return getStageEntrants(tournament, stage).filter((name) => !isMockParticipantWithdrawn(tournament, name)).slice(0, targetCount);
}

export function refreshCompletedStageQualifiers(tournament: DemoTournament, stage: TournamentStage) {
  if (!isStageCompleted(tournament, stage)) return false;
  const nextStage = getNextCompetitionStage(tournament, stage);
  if (!nextStage || isStageStarted(tournament, nextStage)) return false;
  const qualified = computeStageQualifiers(tournament, stage, readResults());
  if ((stage.type === 'SWISS' && swissCutoffStatus(tournament, stage, readResults()) && !qualified.length)
    || (['GROUPS', 'ROUND_ROBIN'].includes(stage.type) && qualificationCutoffResult(tournament, stage, readResults()).cutoff
      && qualified.length < stageQualifierCount(tournament, stage))) {
    // A result correction or a later withdrawal can change the qualification
    // boundary. Reopen for an explicit decision rather than silently selecting
    // the next person by their name.
    reopenStageForQualification(tournament, stage);
    return false;
  }
  const start = tournament.stages.indexOf(stage) + 1;
  const end = tournament.stages.indexOf(nextStage);
  for (const following of tournament.stages.slice(start, end + 1)) {
    setStageEntrants(tournament, following, qualified);
  }
  const adjustedDraw = reconcileQualifiedDraw(tournament, nextStage);
  if (adjustedDraw) {
    recordMockAudit({ tournamentId: tournament.id, actor: 'Turnierleitung (lokal)',
      action: adjustedDraw === 'KNOCKOUT' ? 'KNOCKOUT_DRAW_REBUILT' : 'FOLLOWUP_DRAW_ADJUSTED',
      description: `Teilnehmerfeld für ${nextStage.name} geändert: ${adjustedDraw === 'KNOCKOUT'
        ? 'KO-Auslosung neu aufgebaut und ungültige Fixierungen entfernt'
        : adjustedDraw === 'GROUPS' ? 'vorbereitete Gruppenauslosung an Nachrücker angepasst'
        : 'Schweizer Startreihenfolge an Nachrücker angepasst'}. Bitte die Auslosung kontrollieren.` });
  }
  return true;
}

/** Match completion records the score but never advances without director approval. */
function reconcileCompletedPhase(_matchId: string) {
  void _matchId;
  // Progression is deliberately controlled by approveMockProgress().
}

export interface MockProgressApproval {
  stageId: string;
  stageName: string;
  kind: 'ROUND' | 'STAGE';
  round: number | null;
  completedMatches: number;
  totalRounds: number;
  nextStageName?: string;
  isLastStage: boolean;
  awaitingCutoff?: boolean;
}

export function getPendingMockApproval(tournament: DemoTournament): MockProgressApproval | null {
  if (tournament.status === 'ABORTED' || tournament.status === 'FINISHED') return null;
  const stage = getActiveStage(tournament);
  if (!stage) return null;
  const matches = getMockStageMatches(tournament, stage).concat(getTieMatches(tournament,stage));
  if (matches.some((match) => match.status !== 'FINISHED')) return null;
  if (stage.type === 'KNOCKOUT') {
    const final = getMockStageBaseMatches(tournament, stage).find(match => match.round === 'Finale');
    const winner = final && (final.autoWinner ?? resultWinner(getMockStoredResult(final.id), final.sideA, final.sideB, tournament.sport));
    if (!winner || winner === BYE_SLOT || winner === PENDING_SLOT || isMockParticipantWithdrawn(tournament, winner)) return null;
  }
  const swissFixtures = stage.type === 'SWISS' ? getMockStageBaseMatches(tournament, stage) : [];
  const allBye = stage.type === 'SWISS' && swissFixtures.some((match) => match.autoWinner && match.sideB === BYE_SLOT);
  if (!matches.length && !allBye) return null;
  const totalRounds = stage.type === 'SWISS' ? getTotalSwissRoundCount(tournament, stage) : 0;
  const round = stage.type === 'SWISS'
    ? Math.max(0, ...swissFixtures.map((match) => Number(match.id.match(/-sw-r(\d+)-m\d+$/)?.[1] ?? 0)))
    : null;
  if (stage.type === 'SWISS' && (!round || (round < totalRounds && isSwissRoundApproved(tournament, stage, round)))) return null;
  const lastRound = stage.type !== 'SWISS' || round === totalRounds;
  let awaitingCutoff=false;
  if (lastRound) {
    const cutoff = swissCutoffStatus(tournament, stage, readResults());
    if (cutoff && cutoff.decision?.winners?.length !== cutoff.tie.slots) {
      const checked=new Set(readResults().filter(r=>r.reviewConfirmed).map(r=>r.matchId))
      if(matches.every(m=>checked.has(m.id)))return null
      awaitingCutoff=true
    }
    if (getPendingGroupCutoff(tournament)) return null;
    if (!getNextCompetitionStage(tournament, stage) && !getStageEntrants(tournament, stage).some(name => !isParticipantWithdrawn(tournament, name))) return null;
  }
  const index = tournament.stages.findIndex((entry) => entry.id === stage.id);
  return { stageId: stage.id, stageName: stage.name, kind: lastRound&&!awaitingCutoff ? 'STAGE' : 'ROUND', ...(awaitingCutoff?{awaitingCutoff}:{}),
    round, completedMatches: matches.length, totalRounds,
    nextStageName: tournament.stages[index + 1]?.name,
    isLastStage: index === tournament.stages.length - 1 };
}

/** The exact fixtures that must be checked before a Swiss round or stage can advance. */
export function getMockApprovalReviewMatches(tournament: DemoTournament): MockRuntimeMatch[] {
  const pending = getPendingMockApproval(tournament);
  if (!pending) return [];
  const stage = tournament.stages.find((item) => item.id === pending.stageId);
  if (!stage) return [];
  return getMockStageMatches(tournament, stage).concat(getTieMatches(tournament,stage)).filter((match) => pending.awaitingCutoff || pending.kind === 'STAGE'
    || Number(match.id.match(/-sw-r(\d+)-m\d+$/)?.[1] ?? 0) === pending.round);
}

/** Freeze the exact review scope and scores displayed before a bulk confirmation.
 * Clock and rest-time counters deliberately do not participate. */
export function getMockApprovalReviewSnapshot(tournament: DemoTournament) {
  const pending = getPendingMockApproval(tournament);
  if (!pending) return null;
  const matches = getMockApprovalReviewMatches(tournament);
  const results = readResults();
  const remaining = matches.filter(match => !results.find(r => r.matchId === match.id)?.reviewConfirmed).length;
  return {
    remaining,
    pending,
    token: JSON.stringify([tournament.id, pending, getEditableGroupCutoffs(tournament).map(cutoff => cutoff.decision), matches.map(match => [
      match.id, match.sideA, match.sideB, match.status, match.bestOf, match.sport, match.requiresWinner,
      results.find(r => r.matchId === match.id) ?? null,
    ])]),
  };
}

function validReviewResult(match: MockRuntimeMatch, result: StoredMatchResult | undefined): result is StoredMatchResult {
  return !!result && match.status === 'FINISHED' && result.status === 'FINISHED' &&
    (!!result.forcedWinner || !!result.thirdPlaceSkipped ||
      (!validateCompleteResult(match.sport, match.bestOf, result.sets, match.requiresWinner, result.decisionSide) &&
       !validateScoreDecision(match.sport, result.sets, result.decisionSide, result.decision)));
}

/** Both review paths record actual checks and use exactly the same progression guard. */
function confirmReviewMatches(latest: DemoTournament, reviewMatches: MockRuntimeMatch[], targets: MockRuntimeMatch[]) {
  const results = readResults();
  if (!targets.length || targets.some(match => !validReviewResult(match, results.find(r => r.matchId === match.id)))) return null;
  const newlyChecked = targets.filter(match => !results.find(r => r.matchId === match.id)?.reviewConfirmed);
  const ids = new Set(newlyChecked.map(match => match.id));
  if (ids.size) {
    writeResults(results.map(entry => ids.has(entry.matchId) ? { ...entry, adminConfirmed: true, reviewConfirmed: true } : entry));
    newlyChecked.forEach(match => recordMockAudit({ tournamentId: latest.id, matchId: match.id,
      actor: 'Turnierleitung (Abschlusskontrolle)', action: 'RESULT_CONFIRMED',
      description: `Begegnung ${match.sideA} – ${match.sideB} bei der Abschlusskontrolle geprüft` }));
  }
  const checked = new Set(readResults().filter(entry => entry.reviewConfirmed && entry.status === 'FINISHED').map(entry => entry.matchId));
  if (reviewMatches.some(entry => !checked.has(entry.id))) return { advanced: null };
  return { advanced: approveMockProgress(latest) };
}

/** Persistent individual review checks. The last check triggers audited progression. */
export function confirmMockApprovalReviewMatch(tournament: DemoTournament, matchId: string): {
  advanced: MockProgressApproval | null;
} | null {
  const latest = getAllMockTournaments().find(entry => entry.id === tournament.id);
  if (!latest || !getPendingMockApproval(latest)) return null;
  const reviewMatches = getMockApprovalReviewMatches(latest);
  const match = reviewMatches.find(entry => entry.id === matchId);
  return match ? confirmReviewMatches(latest, reviewMatches, [match]) : null;
}

/** All-or-nothing explicit checks for precisely the snapshot approved by the director.
 * Caller must flush pending writes before entering the synchronous batch. */
export function confirmAllMockApprovalReviewMatches(tournamentId: string, expectedToken: string): {
  advanced: MockProgressApproval | null;
} {
  const batch = isRemoteTournamentStorage() ? runRemoteTournamentBatch : runLocalEventBatch;
  return batch(() => {
    const latest = getAllMockTournaments().find(entry => entry.id === tournamentId);
    const snapshot = latest && getMockApprovalReviewSnapshot(latest);
    if (!latest || !snapshot || !snapshot.remaining || snapshot.token !== expectedToken) {
      throw new Error('Die Abschlusskontrolle wurde inzwischen geändert. Bitte alle aktuellen Ergebnisse erneut prüfen.');
    }
    const matches = getMockApprovalReviewMatches(latest);
    // Validate the entire scope before any mutation, including earlier individual checks.
    const results = readResults();
    if (matches.some(match => !validReviewResult(match, results.find(r => r.matchId === match.id)))) {
      throw new Error('Mindestens ein Ergebnis ist unvollständig oder ungültig. Bitte korrigieren.');
    }
    const outcome = confirmReviewMatches(latest, matches, matches);
    if (!outcome || (!outcome.advanced && !snapshot.pending.awaitingCutoff)) {
      throw new Error('Die verbindliche Freigabe ist nicht möglich. Bitte die Ergebnisse erneut prüfen.');
    }
    return outcome;
  });
}

export function approveMockProgress(tournament: DemoTournament): MockProgressApproval | null {
  const latest = getAllMockTournaments().find((entry) => entry.id === tournament.id) ?? tournament;
  const pending = getPendingMockApproval(latest);
  if (!pending||pending.awaitingCutoff) return null;
  const stage = latest.stages.find((entry) => entry.id === pending.stageId)!;
  const review = getMockApprovalReviewMatches(latest);
  const checked = new Set(readResults().filter(r=>r.status==='FINISHED'&&r.reviewConfirmed).map(r=>r.matchId));
  if(review.some(match=>!checked.has(match.id)))return null;
  const ids = new Set(review.map((match) => match.id));
  if (pending.kind === 'STAGE' && stage.type === 'SWISS') {
    const decision = swissCutoffStatus(latest, stage, readResults())?.decision;
    if (decision?.mode === 'SET') {
      getSwissCutoffSetMatches(latest, stage).forEach((match) => ids.add(match.id));
    }
    if (decision?.extraRounds?.length) {
      getSwissRoundRobinMatches(latest, stage).forEach((match) => ids.add(match.id));
    }
  }
  const newlyApproved = readResults().filter((entry) => ids.has(entry.matchId)
    && entry.status === 'FINISHED' && !entry.adminConfirmed);
  writeResults(readResults().map((entry) => ids.has(entry.matchId) && entry.status === 'FINISHED'
    ? { ...entry, adminConfirmed: true, reviewConfirmed: true } : entry));
  newlyApproved.filter((entry) => entry.matchId.includes('-sw-cutoff-set-') || entry.matchId.includes('-sw-playoff-'))
    .forEach((entry) => recordMockAudit({ tournamentId: latest.id, matchId: entry.matchId,
      actor: 'Turnierleitung (lokal)', action: 'RESULT_CONFIRMED',
      description: 'Ergebnis des Schweizer Stichentscheids bei der Phasenfreigabe bestätigt' }));
  if (pending.kind === 'ROUND') {
    if (!approveSwissRound(latest, stage, pending.round!)) return null;
    recordMockAudit({ tournamentId: latest.id, actor: 'Turnierleitung', action: 'SWISS_ROUND_APPROVED',
      description: `Schweizer Runde ${pending.round} von ${stage.name} nach Ergebniskontrolle freigegeben` });
  } else {
    const qualified = computeStageQualifiers(latest, stage, readResults());
    if (!completeStage(latest, stage, qualified)) return null;
    // Reapproval after a corrected group/Swiss result may replace qualifiers
    // just as a withdrawal does. Never attach old pins to their replacements.
    const followingCompetition = getNextCompetitionStage(latest, stage);
    const adjustedDraw = followingCompetition && reconcileQualifiedDraw(latest, followingCompetition);
    if (adjustedDraw) {
      recordMockAudit({ tournamentId: latest.id, actor: 'Turnierleitung (lokal)',
        action: adjustedDraw === 'KNOCKOUT' ? 'KNOCKOUT_DRAW_REBUILT' : 'FOLLOWUP_DRAW_ADJUSTED',
        description: `Qualifikanten nach Phasenfreigabe geändert: ${followingCompetition!.name} (${adjustedDraw}). Bitte die Auslosung kontrollieren.` });
    }
    updateMockTournamentStatus(latest.id, pending.isLastStage ? 'FINISHED' : 'PAUSED');
    recordMockAudit({ tournamentId: latest.id, actor: 'Turnierleitung', action: 'STAGE_APPROVED',
      description: `Phase ${stage.name} nach Ergebniskontrolle freigegeben`,
      after: pending.isLastStage ? 'Turnier beendet' : `Qualifiziert: ${qualified.join(', ')}` });
  }
  return pending;
}

export function abortMockTournament(tournament: DemoTournament, reason: string): boolean {
  const latest = getAllMockTournaments().find((entry) => entry.id === tournament.id) ?? tournament;
  if (latest.status === 'ABORTED' || latest.status === 'FINISHED') return false;
  const stages = latest.stages.filter((stage) => isStageStarted(latest, stage));
  const prefixes = stages.map((stage) => `${stage.id}-`);
  const results = readResults();
  const states = readRuntime();
  const ids = new Set(states.map((entry) => entry.matchId));
  const cancelled = stages.flatMap((stage) => getMockStageMatches(latest, stage).concat(getTieMatches(latest,stage)))
    .filter((match) => match.status !== 'FINISHED')
    .map((match) => ({ matchId: match.id, table: 'Noch offen', status: 'CANCELLED' as const }));
  writeRuntime([...states.map((entry) => prefixes.some((prefix) => entry.matchId.startsWith(prefix))
    && !results.some((result) => result.matchId === entry.matchId && result.status === 'FINISHED')
    ? { ...entry, status: 'CANCELLED' as const, table: 'Noch offen' } : entry),
    ...cancelled.filter((entry) => !ids.has(entry.matchId))]);
  updateMockTournamentStatus(latest.id, 'ABORTED');
  recordMockAudit({ tournamentId: latest.id, actor: 'Turnierleitung', action: 'TOURNAMENT_ABORTED',
    description: 'Turnier vorzeitig abgebrochen', after: reason.trim() || 'Keine Begründung angegeben' });
  return true;
}

/** Keep the recorded qualification decision in sync with director edits of
 * completed Swiss cutoff sets; the sporting Swiss table is unaffected. */
function syncCorrectedSwissCutoffSet(tournament: DemoTournament, stage: TournamentStage, matchId: string, sets: MatchSet[]): boolean {
  const index = Number(matchId.match(/-sw-cutoff-set-m(\d+)$/)?.[1] ?? 0) - 1;
  if (index < 0 || !sets[0]) return false;
  const current = swissCutoffStatus(tournament, stage, readResults());
  const decision = current?.decision;
  if (!current || decision?.mode !== 'SET' || !decision.sets[index]) return false;
  const earlier = decision.sets.slice(0, index);
  const original = decision.sets[index];
  const winner = sets[0].sideAScore > sets[0].sideBScore ? original.sideA : original.sideB;
  const corrected = {
    sideA: original.sideA, sideB: original.sideB,
    pointsA: sets[0].sideAScore, pointsB: sets[0].sideBScore, winner,
  };
  const updated = [...earlier, corrected];
  const eliminated = updated.map((item) => item.winner === item.sideA ? item.sideB : item.sideA);
  const remaining = current.tie.players.filter((name) => !eliminated.includes(name));
  saveSwissCutoffDecision(tournament.id, stage.id, {
    ...decision, signature: current.signature, mode: 'SET',
    sets: updated, eliminated, winners: remaining.length === current.tie.slots ? remaining : undefined,
  });
  const prefix = `${stage.id}-sw-cutoff-set-m`;
  const later = (id: string) => id.startsWith(prefix) && Number(id.slice(prefix.length)) > index + 1;
  const savedResults = readResults();
  const savedRuntime = readRuntime();
  if (savedResults.some((result) => later(result.matchId))) writeResults(savedResults.filter((result) => !later(result.matchId)));
  if (savedRuntime.some((item) => later(item.matchId))) writeRuntime(savedRuntime.filter((item) => !later(item.matchId)));
  return true;
}

export function completeMockMatch(matchId: string, sets: MatchSet[], status: MockMatchState = 'FINISHED', confirmedByAdmin = false, decisionSide?: WinnerSide, decision?: ScoreDecision) {
  const current = readResults();
  const previous = current.find((item) => item.matchId === matchId);
  const tournament = getAllMockTournaments().find((item) => item.stages.some((stage) => matchId.startsWith(`${stage.id}-`)));
  if (previous?.adminConfirmed && !confirmedByAdmin) {
    throw new Error('Dieses Ergebnis wurde durch die Turnierleitung bestätigt und darf nicht durch Spieler überschrieben werden.');
  }
  if (tournament && !canEditMockMatch(tournament, matchId)) throw new Error('Dieses Ergebnis ist gesperrt und wurde nicht gespeichert.');
  const previousFinal = previous?.status === 'FINISHED';
  if (previousFinal) {
    const tournament = getAllMockTournaments().find((item) => item.stages.some((stage) => matchId.startsWith(`${stage.id}-`)));
    const stage = tournament?.stages.find((item) => matchId.startsWith(`${item.id}-`));
    if (tournament && stage && !canEditFinishedResults(tournament, stage)) return previous;
  }
  const stage = tournament?.stages.find((item) => matchId.startsWith(`${item.id}-`));
  if (tournament && stage && status === 'FINISHED') {
    const tie = matchId.startsWith(stage.id+'-tie-') ? getTieMatches(tournament,stage).find(m => m.id === matchId) : undefined;
    const bestOf = tie ? tie.bestOf : matchId.includes('-sw-playoff-') || matchId.includes('-sw-cutoff-set-') ? 1
      : getMockStageMatches(tournament, stage).find((match) => match.id === matchId)?.bestOf ?? stage.bestOf;
    const isKnockout = Boolean(tie) || ['KNOCKOUT', 'DOUBLE_ELIMINATION', 'PLACEMENT'].includes(stage.type)
      || (stage.type === 'SWISS' && !sportScoring(tournament.sport).allowsDraw)
      || matchId.includes('-sw-cutoff-set-') || matchId.includes('-sw-playoff-');
    const validationError = validateCompleteResult(tournament.sport, bestOf, sets, isKnockout, decisionSide);
    if (validationError) throw new Error(validationError);
    const decisionError = validateScoreDecision(tournament.sport, sets, decisionSide, decision);
    if (decisionError) throw new Error(decisionError);
  }
  const adminPhaseConfirmation = status === 'FINISHED' && confirmedByAdmin;
  const next: StoredMatchResult = {
    ...previous, matchId, sets, status, decisionSide, decision, extraTimeProgress: undefined, forcedWinner: undefined, thirdPlaceSkipped: undefined,
    reviewConfirmed: false,
    confirmedA: previousFinal ? false : previous?.confirmedA,
    confirmedB: previousFinal ? false : previous?.confirmedB,
    adminConfirmed: adminPhaseConfirmation,
    finishedAt: status === 'FINISHED' ? (previous?.finishedAt ?? Date.now()) : previous?.finishedAt,
  };
  writeResults([next, ...current.filter((item) => item.matchId !== matchId)]);
  if (tournament && previousFinal && (
    JSON.stringify(previous?.sets) !== JSON.stringify(sets) ||
    previous?.decisionSide !== decisionSide || JSON.stringify(previous?.decision) !== JSON.stringify(decision)
  )) {
    const stageForCorrection = tournament.stages.find((item) => matchId.startsWith(`${item.id}-`));
    if (stageForCorrection) {
      invalidateTieRounds(tournament,stageForCorrection,matchId);
      invalidateUnstartedLaterRounds(tournament, stageForCorrection, matchId);
      if (stageForCorrection.type === 'SWISS' && matchId.includes('-sw-cutoff-set-')) {
        syncCorrectedSwissCutoffSet(tournament, stageForCorrection, matchId, sets);
      }
      const round = competitionRoundIndex(tournament, stageForCorrection, matchId);
      if (round !== null && stageForCorrection.type === 'SWISS'
        && revokeSwissRoundApprovals(tournament, stageForCorrection, round)) {
        recordMockAudit({ tournamentId: tournament.id, matchId, actor: 'Turnierleitung',
          action: 'APPROVAL_REVOKED', description: `Freigabe der Schweizer Runde ${round} wegen Ergebniskorrektur zurueckgenommen` });
      }
      if (reopenStageAfterCorrection(tournament, stageForCorrection)) {
        updateMockTournamentStatus(tournament.id, statusAfterReopening(tournament));
        recordMockAudit({ tournamentId: tournament.id, matchId, actor: 'Turnierleitung',
          action: 'APPROVAL_REVOKED', description: `Freigabe der Phase ${stageForCorrection.name} wegen Ergebniskorrektur zurueckgenommen` });
      }
    }
  }
  if (tournament && status === 'FINISHED') {
    const resultText = (value: StoredMatchResult | undefined) => {
      const scores = value?.sets.length
        ? sportScoring(tournament.sport).mode === 'score'
          ? scoreWithDecision(tournament.sport, value.sets, value.decision)
          : value.sets.map((set) => `${set.sideAScore}:${set.sideBScore}`).join(' · ')
        : '–';
      return value?.decisionSide ? `${scores} · Sieger ${value.decisionSide}` : scores;
    };
    recordMockAudit({ tournamentId: tournament.id, matchId, actor: previousFinal ? 'Turnierleitung (lokal)' : 'Ergebniseingabe (lokal)', action: previousFinal ? 'RESULT_CORRECTED' : 'RESULT_RECORDED', description: previousFinal ? 'Endergebnis nachträglich korrigiert' : 'Endergebnis eingetragen', before: resultText(previous), after: resultText(next), beforeSets: previousFinal ? previous?.sets : undefined, afterSets: previousFinal ? sets : undefined, beforeDecisionSide: previousFinal ? previous?.decisionSide : undefined, afterDecisionSide: previousFinal ? decisionSide : undefined, beforeDecision: previousFinal ? previous?.decision : undefined, afterDecision: previousFinal ? decision : undefined });
  }
  if (tournament && stage && status === 'FINISHED' && matchId.startsWith(stage.id+'-tie-')) {
    const round = tieRecords(tournament,stage.id).flatMap(activeRounds).find(r=>r.games.some(g=>g.id===matchId));
    const outcome = round && roundOutcome(tournament,round);
    if (round && outcome) auditTie(tournament,tieLabel(round) + (outcome.slots
      ? ' · Erneuter Gleichstand zwischen ' + outcome.players.join(', ')
      : ' · Entschieden für ' + outcome.secured.join(', ')));
  }
  if (tournament && adminPhaseConfirmation) {
    recordMockAudit({ tournamentId: tournament.id, matchId, actor: 'Turnierleitung (lokal)', action: 'RESULT_CONFIRMED', description: 'Phasen-Endergebnis ausdrücklich durch die Turnierleitung bestätigt' });
  }
  if (status === 'FINISHED') {
    const tournament = getAllMockTournaments().find((item) => item.stages.some((stage) => matchId.startsWith(`${stage.id}-`)));
    if (tournament) settleWithdrawnMatches(tournament);
    if (tournament && matchId.includes('-sw-cutoff-set-')) {
      // The standard table card has completed the deciding BO1 game. Only
      // its winner advances; the regular Swiss/SB results remain untouched.
      const match = matchId.match(/-sw-cutoff-set-m(\d+)$/);
      const stage = tournament.stages.find((item) => matchId.startsWith(`${item.id}-`));
      const pending = getPendingSwissCutoff(tournament);
      if (stage && match && pending?.stageId === stage.id
        && pending.decision?.mode === 'SET'
        && Number(match[1]) === pending.decision.sets.length + 1 && sets[0]) {
        recordSwissCutoffSet(tournament, sets[0].sideAScore, sets[0].sideBScore);
      }
    } else if (tournament && matchId.includes('-sw-playoff-')) {
      // Regular match controls have completed an intermediate-phase fixture.
      // Synchronize the independent qualification table and let it release the
      // next phase only after every fixture is finished.
      const stage = tournament.stages.find((item) => matchId.startsWith(`${item.id}-`));
      const roundMatch = matchId.match(/-sw-playoff-r(\d+)-m(\d+)$/);
      if (stage && roundMatch && sets[0]) {
        syncSwissPlayoffFromStoredMatch(tournament, stage,
          Number(roundMatch[1]) - 1, Number(roundMatch[2]) - 1,
          sets[0].sideAScore, sets[0].sideBScore);
      }
    } else reconcileCompletedPhase(matchId);
  }
  return next;
}

/** Wertet das Bronze-Spiel ohne Partie: beide Halbfinalverlierer werden Dritte. */
/** Undo only the most recent administrative correction, while the next phase is unlocked. */
export function restoreMockCorrectedResult(tournament: DemoTournament, auditId: string) {
  const events = getMockAudit(tournament.id);
  const event = events.find((item) => item.id === auditId);
  if (!event || event.action !== 'RESULT_CORRECTED' || !event.matchId || !event.beforeSets?.length || !event.afterSets?.length) return false;
  const lastResultChange = events.find((item) => item.matchId === event.matchId && ['RESULT_RECORDED', 'RESULT_CORRECTED', 'RESULT_RESTORED'].includes(item.action));
  if (lastResultChange?.id !== auditId || !canEditMockMatch(tournament, event.matchId)) return false;
  const current = readResults();
  const previous = current.find((item) => item.matchId === event.matchId);
  if (!previous || previous.status !== 'FINISHED' || JSON.stringify(previous.sets) !== JSON.stringify(event.afterSets)) return false;
  const restored: StoredMatchResult = { ...previous, sets: event.beforeSets, decisionSide: event.beforeDecisionSide, decision: event.beforeDecision, confirmedA: false, confirmedB: false, adminConfirmed: false, reviewConfirmed: false };
  writeResults([restored, ...current.filter((item) => item.matchId !== event.matchId)]);
  const stage = tournament.stages.find((item) => event.matchId!.startsWith(`${item.id}-`));
  if (stage) {
    invalidateTieRounds(tournament,stage,event.matchId);
    invalidateUnstartedLaterRounds(tournament, stage, event.matchId);
    if (stage.type === 'SWISS' && event.matchId.includes('-sw-cutoff-set-')) {
      syncCorrectedSwissCutoffSet(tournament, stage, event.matchId, event.beforeSets);
    }
    const round = competitionRoundIndex(tournament, stage, event.matchId);
    if (round !== null && stage.type === 'SWISS') revokeSwissRoundApprovals(tournament, stage, round);
    if (reopenStageAfterCorrection(tournament, stage)) updateMockTournamentStatus(tournament.id, statusAfterReopening(tournament));
    else refreshCompletedStageQualifiers(tournament, stage);
  }
  recordMockAudit({ tournamentId: tournament.id, matchId: event.matchId, actor: 'Turnierleitung (lokal)', action: 'RESULT_RESTORED', description: 'Letzte Ergebniskorrektur rückgängig gemacht', before: event.after, after: event.before });
  return true;
}

export function skipMockThirdPlaceMatch(tournament: DemoTournament, matchId: string) {
  const latest = getAllMockTournaments().find((item) => item.id === tournament.id);
  if (['ABORTED', 'FINISHED'].includes(latest?.status ?? tournament.status) || !isMockThirdPlaceMatch(matchId)) return false;
  const stage = tournament.stages.find((item) => `${item.id}-third-place` === matchId);
  if (!stage || stage.type !== 'KNOCKOUT' || !isStageStarted(tournament, stage)
    || blocksInlineBreakRound(latest ?? tournament, stage, matchId)) return false;
  const match = getMockStageMatches(tournament, stage).concat(getTieMatches(tournament,stage)).find((item) => item.id === matchId);
  if (!match || !['WAITING', 'LIVE', 'READY'].includes(match.status)) return false;
  const existing = readResults().find((item) => item.matchId === matchId);
  if (existing?.sets.length || existing?.status === 'FINISHED') return false;
  const current = readResults();
  const skipped: StoredMatchResult = { matchId, sets: [], status: 'FINISHED', thirdPlaceSkipped: true };
  writeResults([skipped, ...current.filter((item) => item.matchId !== matchId)]);
  updateRuntime(matchId, { table: 'Noch offen', status: 'FINISHED' });
  reconcileCompletedPhase(matchId);
  return true;
}

export function getMockParticipantCode(tournament: DemoTournament, player: string) {
  const index = getRuntimeParticipantNames(tournament).indexOf(player);
  if (index < 0) return null;
  return tournament.participantCodes?.[player] ?? String(4100 + index).slice(-4);
}

/** Predictable local-only preview code; never use this mechanism as production authentication. */
export function getMockMatchCode(matchId: string) {
  let hash = 2166136261;
  for (const char of matchId) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
  return hash.toString(36).toUpperCase().padStart(6, '0').slice(-6);
}

export function verifyMockMatchCode(matchId: string, code: string) {
  const current = findMockRuntimeMatch(matchId);
  return code.trim().toUpperCase() === getMockMatchCode(matchId) && Boolean(current && current.match.status === 'LIVE' && current.match.table.startsWith('Tisch '));
}

export function confirmMockMatchSide(matchId: string, side: 'A' | 'B', playerCode: string) {
  const found = findMockRuntimeMatch(matchId);
  if (!found || found.match.status !== 'FINISHED' || found.tournament.status === 'ABORTED') return false;
  const player = side === 'A' ? found.match.sideA : found.match.sideB;
  if (playerCode.trim() !== getMockParticipantCode(found.tournament, player)) return false;
  const current = readResults();
  const previous = current.find((item) => item.matchId === matchId);
  if (!previous || previous.status !== 'FINISHED') return false;
  const key = side === 'A' ? 'confirmedA' : 'confirmedB';
  if (previous[key] || previous.adminConfirmed) return true;
  const next = { ...previous, [key]: true };
  writeResults([next, ...current.filter((item) => item.matchId !== matchId)]);
  recordMockAudit({ tournamentId: found.tournament.id, matchId, actor: `Teilnehmerseite ${side} (lokaler Code)`, action: 'RESULT_CONFIRMED', description: `${player} hat das Endergebnis bestätigt` });
  return true;
}

export function adminConfirmMockMatch(tournament: DemoTournament, matchId: string) {
  const latest = getAllMockTournaments().find((item) => item.id === tournament.id);
  if (['ABORTED', 'FINISHED'].includes(latest?.status ?? tournament.status)) return false;
  const stage = tournament.stages.find((item) => matchId.startsWith(`${item.id}-`)) ?? tournament.stages[0];
  const found = getMockStageMatches(tournament, stage).concat(getTieMatches(tournament,stage)).find((item) => item.id === matchId)
    ?? (stage.type === 'SWISS' ? [
      ...getSwissRoundRobinMatches(tournament, stage),
      ...getSwissCutoffSetMatches(tournament, stage),
    ].find((item) => item.id === matchId) : undefined);
  if (!found || found.status !== 'FINISHED') return false;
  const current = readResults();
  const previous = current.find((item) => item.matchId === matchId);
  if (!previous || previous.thirdPlaceSkipped || previous.forcedWinner) return false;
  if (previous.adminConfirmed) return true;
  writeResults([{ ...previous, adminConfirmed: true }, ...current.filter((item) => item.matchId !== matchId)]);
  recordMockAudit({ tournamentId: tournament.id, matchId, actor: 'Turnierleitung (lokal)', action: 'RESULT_CONFIRMED', description: `Endergebnis von ${found.sideA} – ${found.sideB} durch Turnierleitung bestätigt` });
  return true;
}

export function countMockOpenConfirmations(tournament: DemoTournament) {
  const results = readResults();
  const stageIds = tournament.stages.map((stage) => `${stage.id}-`);
  return results.filter((result) => stageIds.some((prefix) => result.matchId.startsWith(prefix)) && result.status === 'FINISHED' && result.sets.length > 0 && !result.forcedWinner && !(result.adminConfirmed || (result.confirmedA && result.confirmedB))).length;
}

export function getMockMatchConfirmation(matchId: string) {
  return readResults().find((item) => item.matchId === matchId);
}

/** Swiss-Record des Gegners VOR dem jeweiligen Paarungsdurchgang. */
export function getSwissRecordBeforeRound(tournament: DemoTournament, stage: TournamentStage, name: string, roundNumber: number) {
  const results = readResults();
  let wins = 0;
  let losses = 0;
  const fixtures = baseStageMatches(tournament, stage, results);
  for (const match of fixtures) {
    if ((Number(match.round.match(/\d+/)?.[0]) || 0) >= roundNumber) continue;
    if (match.sideA !== name && match.sideB !== name) continue;
    const finished = results.find((result) => result.matchId === match.id);
    const winner = match.autoWinner ?? resultWinner(finished, match.sideA, match.sideB, tournament.sport);
    if (!winner) continue;
    if (winner === name) wins += 1;
    else losses += 1;
  }
  return `${wins}:${losses}`;
}

/** Current, completed Swiss record (including earlier-round byes). */
export function getSwissCurrentRecord(tournament: DemoTournament, stage: TournamentStage, name: string) {
  return getSwissRecordBeforeRound(tournament, stage, name, Number.POSITIVE_INFINITY);
}

export function getMockPlayerSnapshot(tournament: DemoTournament) {
  const participants = getRuntimeParticipantNames(tournament);
  const player = participants[0] ?? 'Max Mustermann';
  const matches = getMockRuntimeMatches(tournament);
  const ownLive = matches.find((match) => (match.status === 'LIVE' || match.status === 'CONFIRMATION') && (match.sideA === player || match.sideB === player));
  const next = matches.find((match) => match.status === 'WAITING' && (match.sideA === player || match.sideB === player))
    ?? matches.find((match) => match.status === 'WAITING');
  return {
    player,
    playerCode: getMockParticipantCode(tournament, player) ?? '–',
    matchCode: (ownLive || next) ? getMockMatchCode((ownLive || next)!.id) : '–',
    currentMatch: ownLive,
    nextMatch: next,
    standing: getActiveStage(tournament)?.type === 'GROUPS'
      ? 'Gruppenphase'
      : getActiveStage(tournament)?.type === 'SWISS'
        ? 'Schweizer System'
        : 'Noch im Turnier',
  };
}

export function findMockRuntimeMatch(matchId?: string) {
  if (!matchId) return undefined;
  for (const tournament of getAllMockTournaments()) {
    for (const stage of tournament.stages) {
      const match = getMockStageMatches(tournament, stage).concat(getTieMatches(tournament,stage)).find((item) => item.id === matchId)
        ?? (stage.type === 'SWISS' ? [
          ...getSwissRoundRobinMatches(tournament, stage),
          ...getSwissCutoffSetMatches(tournament, stage),
        ].find((item) => item.id === matchId) : undefined);
      if (match) return { tournament, match };
    }
  }
  return undefined;
}
