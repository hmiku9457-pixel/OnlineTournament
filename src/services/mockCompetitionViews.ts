import { BYE_SLOT, PENDING_SLOT, UNCLAIMED_WINNER } from '@/domain/matchSlots';
import { groupLetter } from '@/domain/groupLabels';
import type { DemoTournament } from '@/data/demoTournaments';
import type { MatchSet, TournamentStage } from '@/domain/types';
import { compareRankingRows, resultScore, resultWinnerSide, type ExtraTimeProgress, type ScoreDecision } from '@/domain/sportScoring';
import { rankStandings } from '@/domain/standingRankings';
import { getStageEntrants, getPreviousCompetitionStage } from '@/services/mockPhaseLifecycle';
import { getGroupAssignments, getSwissOrder } from '@/services/mockDrawStore';
import {
  getMockStageBaseMatches,
  getMockStageMatches,
  getMockStoredResult,
  applyResolvedSwissCutoffOrder, getValidSwissCutoffWinners, getTotalSwissRoundCount,
} from '@/services/mockRuntime';

export interface MockStanding {
  rank: number;
  name: string;
  played: number;
  wins: number;
  losses: number;
  draws: number;
  points: number;
  buchholz: number;
  sets: string;
  setDifference: number;
  balls: string;
  ballDifference: number;
}

/** Compare only the sporting criteria, never the alphabetical fallback.
 * Displayed places are shared for truly identical results. */
export function sameSportingStanding(a: MockStanding, b: MockStanding, sport: string, swiss = false): boolean {
  const asRanked = (row: MockStanding) => {
    const [setsWon, setsLost] = row.sets.split(':').map(Number);
    const [ballsWon, ballsLost] = row.balls.split(':').map(Number);
    return {
      name: '', wins: row.wins, draws: row.draws, setsWon, setsLost,
      ballsWon, ballsLost, buchholz: row.buchholz,
    };
  };
  return compareRankingRows(sport, asRanked(a), asRanked(b), swiss) === 0;
}

export interface MockGroupMatch {
  id: string;
  sideA: string;
  sideB: string;
  score: string;
  status: 'played' | 'live' | 'open' | 'cancelled';
  matchDay?: number;
  sets?: MatchSet[];
}

export interface MockGroupView {
  id: string;
  label: string;
  standings: MockStanding[];
  matches: MockGroupMatch[];
}

export interface MockBracketMatch {
  court?:string;
  omitted?: boolean;
  decidesTitle?: boolean;
  bothWithdrawn?: boolean;
  id: string;
  sideA: string;
  sideB: string;
  score?: string;
  winner?: string;
  autoWinner?: string;
  sets?: MatchSet[];
  decision?: ScoreDecision;
  extraTimeProgress?: ExtraTimeProgress;
  live?: boolean;
  status?: string;
}

export interface MockBracketRound {
  label: string;
  matches: MockBracketMatch[];
}

function computeStandings(members: string[], matches: ReturnType<typeof getMockStageMatches>, sport: string, automaticWins: string[] = [], swiss = false, plannedRounds?: number): MockStanding[] {
  const rankingMatches = matches.map((match) => {
    const result = getMockStoredResult(match.id);
    return {
      sideA: match.sideA, sideB: match.sideB, status: match.status,
      sets: match.sets, forcedWinner: result?.forcedWinner, decisionSide: result?.decisionSide,
    };
  });
  const ranked = rankStandings(members, rankingMatches, sport, automaticWins, swiss, plannedRounds);
  const places: number[] = [];
  return ranked.map((row, index) => {
    const previous = ranked[index - 1];
    const sameRank = previous && compareRankingRows(sport, { ...row, name: '' }, { ...previous, name: '' }, swiss) === 0;
    const rank = sameRank ? places[index - 1] : index + 1;
    places.push(rank);
    return {
      rank,
      name: row.name,
      played: row.played,
      wins: row.wins,
      losses: row.losses,
      draws: row.draws,
      points: 3 * row.wins + row.draws,
      buchholz: row.buchholz,
      sets: `${row.setsWon}:${row.setsLost}`,
      setDifference: row.setsWon - row.setsLost,
      balls: `${row.ballsWon}:${row.ballsLost}`,
      ballDifference: row.ballsWon - row.ballsLost,
    };
  });
}

/** The regular all-player round-robin uses the same sport-specific standings
 * calculation as a group, without Sonneborn-Berger. */
export function buildRoundRobinStandings(tournament: DemoTournament, stage: TournamentStage): MockStanding[] {
  return computeStandings(getStageEntrants(tournament, stage), getMockStageMatches(tournament, stage), tournament.sport);
}

export function buildMockGroups(tournament: DemoTournament, stage: TournamentStage): MockGroupView[] {
  const participants = getStageEntrants(tournament, stage);
  const groupCount = Math.max(1, Number(stage.settings.groups) || 1);
  const assignments = getGroupAssignments(tournament, stage);
  const groups: string[][] = Array.from({ length: groupCount }, () => []);
  participants.forEach((name, index) => {
    const groupIndex = assignments[name] ?? index % groupCount;
    groups[Math.max(0, Math.min(groupCount - 1, groupIndex))].push(name);
  });
  const stageMatches = getMockStageMatches(tournament, stage);

  return groups.map((members, groupIndex) => {
    const label = `Gruppe ${groupLetter(groupIndex)}`;
    const groupMatches = stageMatches.filter((match) => match.round === label);
    const standings = computeStandings(members, groupMatches, tournament.sport);
    const matches: MockGroupMatch[] = groupMatches.map((match) => {
      const status: MockGroupMatch['status'] = match.status === 'FINISHED' ? 'played'
        : match.status === 'CANCELLED' ? 'cancelled'
        : ['LIVE', 'READY', 'CONFIRMATION'].includes(match.status) ? 'live' : 'open';
      return {
        id: match.id,
        sideA: match.sideA,
        sideB: match.sideB,
        score: match.status === 'FINISHED' ? match.score.replace(/\s/g, '')
          : status === 'live' ? (match.sets?.length ? resultScore(tournament.sport, match.sets) : '0:0') : '–',
        status,
        matchDay: match.matchDay,
        sets: match.sets,
      };
    }).sort((a, b) => (a.matchDay ?? 0) - (b.matchDay ?? 0) || a.id.localeCompare(b.id));
    return { id: `${stage.id}-group-${groupIndex + 1}`, label, standings, matches };
  });
}

export function buildMockBracket(tournament: DemoTournament, stage: TournamentStage): MockBracketRound[] {
  const matches = getMockStageBaseMatches(tournament, stage);
  const runtimeById = new Map(getMockStageMatches(tournament, stage).map((match) => [match.id, match]));
  const byRound = new Map<string, MockBracketMatch[]>();

  matches.forEach((match) => {
    const stored = getMockStoredResult(match.id);
    let winner = match.autoWinner;
    let score: string | undefined;
    if (stored?.thirdPlaceSkipped) {
      score = 'Beide Platz 3';
    } else if (stored?.forcedWinner) {
      winner = stored.forcedWinner === UNCLAIMED_WINNER ? undefined : stored.forcedWinner;
      score = 'W.O.';
    } else if (stored?.sets.length) {
      score = resultScore(tournament.sport, stored.sets);
      if (stored.status === 'FINISHED') {
        const winningSide = resultWinnerSide(tournament.sport, stored.sets, stored.decisionSide);
        winner = winningSide === 'A' ? match.sideA : winningSide === 'B' ? match.sideB : undefined;
      }
    } else if (match.autoWinner) {
      score = 'Freilos';
    }
    const list = byRound.get(match.round) ?? [];
    const runtime = runtimeById.get(match.id);
    const status = stored?.thirdPlaceSkipped || stored?.status === 'FINISHED' || Boolean(match.autoWinner)
      ? 'FINISHED' : runtime?.status ?? stored?.status ?? 'WAITING';
    list.push({ court:runtime?.physicalTable?'Tisch '+runtime.physicalTable:runtime?.table.startsWith('Tisch ')?runtime.table:undefined, omitted: match.omitted, decidesTitle: match.decidesTitle, bothWithdrawn: stored?.forcedWinner === UNCLAIMED_WINNER,
      id: match.id, sideA: match.sideA, sideB: match.sideB, score, winner, autoWinner: match.autoWinner, sets: stored?.sets, decision: stored?.decision, extraTimeProgress: stored?.status === 'FINISHED' ? undefined : stored?.extraTimeProgress, status, live: ['LIVE', 'READY', 'CONFIRMATION'].includes(status) });
    byRound.set(match.round, list);
  });

  return [...byRound.entries()].map(([label, roundMatches]) => ({ label, matches: roundMatches }));
}

/** Namen der Spieler, die in dieser Schweizer Phase einen Sieg durch Freilos erhalten haben.
 *  Ein Name kann mehrfach vorkommen, wenn ein Spieler mehr als ein Freilos erhalten hat. */
export function getSwissByeWinners(tournament: DemoTournament, stage: TournamentStage): string[] {
  return getMockStageBaseMatches(tournament, stage)
    .filter((match) => match.autoWinner && match.sideB === BYE_SLOT)
    .map((match) => match.autoWinner!);
}

/** Schweizer Siege ohne tatsächlichen Spielgewinn: Freilos oder kampflose Wertung. */
export function getSwissUnplayedWinWinners(tournament: DemoTournament, stage: TournamentStage): string[] {
  const byes = getSwissByeWinners(tournament, stage);
  const forfeits = getMockStageMatches(tournament, stage).flatMap((match) => {
    if (match.status !== 'FINISHED') return [];
    const winner = getMockStoredResult(match.id)?.forcedWinner;
    return winner === match.sideA || winner === match.sideB ? [winner] : [];
  });
  return [...byes, ...forfeits];
}

export function buildSwissStandings(tournament: DemoTournament, stage: TournamentStage): MockStanding[] {
  const order = getSwissOrder(tournament, stage);
  const sorted = applyResolvedSwissCutoffOrder(tournament, stage, computeStandings(order,
    getMockStageMatches(tournament, stage), tournament.sport, getSwissByeWinners(tournament, stage),
    true, getTotalSwissRoundCount(tournament, stage)));
  // The historical archive is for display only. Resolve visible shared
  // places solely from the cutoff decision with a current valid signature.
  const winners = new Set(getValidSwissCutoffWinners(tournament, stage));
  const places: number[] = [];
  return sorted.map((row, index) => {
    const previous = sorted[index - 1];
    // Only a manual sporting decision at the cutoff separates exact ties.
    const shared = previous && sameSportingStanding(previous, row, tournament.sport, true)
      && winners.has(previous.name) === winners.has(row.name);
    const rank = shared ? places[index - 1] : index + 1;
    places.push(rank);
    return { ...row, rank };
  });
}


export function getPreviousStageFinishLabels(tournament: DemoTournament, stage: TournamentStage) {
  const stageIndex = tournament.stages.findIndex((item) => item.id === stage.id);
  if (stageIndex <= 0) return {} as Record<string, string>;
  const previous = getPreviousCompetitionStage(tournament, stage);
  if (!previous) return {} as Record<string, string>;
  const labels: Record<string, string> = {};

  if (previous.type === 'GROUPS') {
    buildMockGroups(tournament, previous).forEach((group) => {
      group.standings.forEach((row) => { labels[row.name] = `${group.label} · Platz ${row.rank}`; });
    });
    return labels;
  }

  if (previous.type === 'SWISS') {
    buildSwissStandings(tournament, previous).forEach((row) => { labels[row.name] = `${previous.name || "Vorrunde"} · Platz ${row.rank}`; });
    return labels;
  }

  if (previous.type === 'ROUND_ROBIN') {
    const standings = computeStandings(getStageEntrants(tournament, previous), getMockStageMatches(tournament, previous), tournament.sport);
    standings.forEach((row) => { labels[row.name] = `${previous.name || "Vorrunde"} · Platz ${row.rank}`; });
    return labels;
  }

  if (previous.type === 'KNOCKOUT' || previous.type === 'DOUBLE_ELIMINATION' || previous.type === 'PLACEMENT') {
    const rounds = buildMockBracket(tournament, previous);
    const final = rounds.flatMap(round => round.matches).find(match => match.decidesTitle)
      ?? rounds.find(round=>round.label==='Finale')?.matches[0];
    if (final?.winner) labels[final.winner] = 'Sieger';
    if (final?.winner) {
      const finalist = final.sideA === final.winner ? final.sideB : final.sideA;
      if (finalist && finalist !== PENDING_SLOT && finalist !== BYE_SLOT) labels[finalist] = 'Finalist';
    }
    const semifinal = rounds.find((round) => round.label === 'Halbfinale');
    semifinal?.matches.forEach((match) => {
      [match.sideA, match.sideB].forEach((name) => {
        if (name !== PENDING_SLOT && name !== BYE_SLOT && !labels[name]) labels[name] = 'Halbfinale';
      });
    });
  }

  return labels;
}
