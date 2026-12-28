import { BYE_SLOT } from '@/domain/matchSlots';
import { effectiveKnockoutRounds } from './mockPhaseLifecycle';
import type { DemoTournament } from '@/data/demoTournaments';
import type { TournamentStage } from '@/domain/types';
import { planningMinutesPerSet } from '@/domain/sports';
import { getBreakResumeAt, getStageEntrants, isStageCompleted, isStageStarted } from '@/services/mockPhaseLifecycle';
import { getTieMatches, getMockStageBaseMatches, getMockStoredResult, getTotalSwissRoundCount, getSwissRoundRobinMatches, getSwissCutoffSetMatches } from '@/services/mockRuntime';
import { isParticipantWithdrawn } from '@/services/mockWithdrawals';

import { getBlockedMockTables } from '@/services/mockTableLocks';
import { sportScoring } from '@/domain/sportScoring';

const MINUTES_PER_SET = 15;

interface DurationJob {
  round: number;
  remainingMinutes: number;
}

function expectedSetCount(bestOf: number) {
  const needed = Math.floor(bestOf / 2) + 1;
  return (needed + bestOf) / 2;
}

function remainingMinutesForMatch(bestOf: number, playedSets: number, minutesPerSet = MINUTES_PER_SET) {
  return minutesPerSet * Math.max(1, expectedSetCount(bestOf) - playedSets);
}

// Even when many games can run in parallel, a round has preparation/turnover
// overhead. The work component is proportional to the actual remaining games,
// so the estimate reacts to every completed game instead of staying static.
export function estimateRoundRemainingMinutes(remainingMatchMinutes: number[], tableCount: number) {
  if (!remainingMatchMinutes.length) return 0;
  const capacity = Math.max(1, Math.trunc(tableCount));
  const typicalMatch = Math.max(...remainingMatchMinutes);
  return Math.round(remainingMatchMinutes.reduce((total, value) => total + value, 0) / capacity + typicalMatch * 0.4);
}

function configuredEntrants(stage: TournamentStage, tournament: DemoTournament) {
  // Auch vor dem Start die effektive Teilnehmerliste verwenden, damit
  // Nachmeldungen/Rückzüge die Dauerprognose sofort verändern.
  return Math.max(2, getStageEntrants(tournament, stage).length);
}

function remainingStageJobs(tournament: DemoTournament, stage: TournamentStage): DurationJob[] {
  if (isStageCompleted(tournament, stage)) return [];
  const entrants = configuredEntrants(stage, tournament);
  const started = isStageStarted(tournament, stage);

  const tieGames = started ? getTieMatches(tournament, stage).filter(m => m.status !== 'FINISHED' && m.status !== 'CANCELLED') : [];
  if (tieGames.length) return tieGames.map(m => ({ round: 1, remainingMinutes: remainingMinutesForMatch(m.bestOf,m.sets?.length ?? 0,planningMinutesPerSet(tournament.sport)) }));
  if (stage.type === 'SWISS') {
    // Hypothetical extra rounds remain excluded; explicitly scheduled
    // extra rounds count from the moment the director adds them.
    const rounds = getTotalSwissRoundCount(tournament, stage);
    const activeCount = started
      ? getStageEntrants(tournament, stage).filter((name) => !isParticipantWithdrawn(tournament, name)).length
      : entrants;
    const perRound = Math.floor(Math.max(0, activeCount) / 2);
    const fixtures = started ? getMockStageBaseMatches(tournament, stage) : [];
    const jobs: DurationJob[] = [];
    for (let round = 1; round <= rounds; round += 1) {
      const scheduled = fixtures.filter((match) => match.round === `Runde ${round}` && !match.autoWinner);
      const roundCount = scheduled.length ? scheduled.length : perRound;
      for (let game = 1; game <= roundCount; game += 1) {
        const result = started ? getMockStoredResult(`${stage.id}-sw-r${round}-m${game}`) : undefined;
        if (result?.status === 'FINISHED') continue;
        jobs.push({ round, remainingMinutes: remainingMinutesForMatch(stage.bestOf, result?.sets.length ?? 0, planningMinutesPerSet(tournament.sport)) });
      }
    }
    if (started) {
      const extra = [...getSwissRoundRobinMatches(tournament, stage), ...getSwissCutoffSetMatches(tournament, stage)];
      extra.filter((match) => match.status !== 'FINISHED' && match.status !== 'CANCELLED')
        .forEach((match) => jobs.push({ round: rounds + 1, remainingMinutes: remainingMinutesForMatch(1, match.sets?.length ?? 0, planningMinutesPerSet(tournament.sport)) }));
    }
    return jobs;
  }

  if ((stage.type === 'KNOCKOUT' || stage.type === 'DOUBLE_ELIMINATION' || stage.type === 'PLACEMENT') && !started) {
    const bracket = 2 ** Math.ceil(Math.log2(entrants));
    const jobs: DurationJob[] = [];
    let matches = Math.max(0, entrants - bracket / 2);
    for (let round = 1; matches >= 1; round += 1) {
      for (let index = 0; index < matches; index += 1) {
        jobs.push({ round, remainingMinutes: remainingMinutesForMatch(effectiveKnockoutRounds(stage, entrants)[round - 1], 0, planningMinutesPerSet(tournament.sport)) });
      }
      matches = round === 1 ? bracket / 4 : matches / 2;
    }
    if (stage.type === 'KNOCKOUT' && entrants >= 4) {
      // Bronze kann parallel zum Finale stattfinden, zählt aber als zusätzliche Partie.
      jobs.push({ round: Math.ceil(Math.log2(bracket)), remainingMinutes: remainingMinutesForMatch(effectiveKnockoutRounds(stage, entrants).at(-1) ?? stage.bestOf, 0, planningMinutesPerSet(tournament.sport)) });
    }
    return jobs;
  }

  // GROUPS, ROUND_ROBIN and started knockout stages: use the real fixture IDs.
  // K.-o. includes future matches with TBD sides, but excludes automatic byes.
  return getMockStageBaseMatches(tournament, stage)
    .filter((match) => !match.omitted && !match.autoWinner && match.sideA !== BYE_SLOT && match.sideB !== BYE_SLOT)
    .flatMap((match) => {
      const result = started ? getMockStoredResult(match.id) : undefined;
      if (result?.status === 'FINISHED') return [];
      const round = (stage.type === 'KNOCKOUT' || stage.type === 'DOUBLE_ELIMINATION' || stage.type === 'PLACEMENT')
        ? Number(/-r(\d+)-/.exec(match.id)?.[1] ?? 1)
        : 1;
      return [{ round, remainingMinutes: remainingMinutesForMatch(match.bestOf ?? stage.bestOf, result?.sets.length ?? 0, planningMinutesPerSet(tournament.sport)) }];
    });
}

/** Table-dependent durations for the same remaining fixtures used by the
 * individual director. Compute the jobs once, not once per candidate table. */
export function estimateEventStageDurations(tournament:DemoTournament,stage:TournamentStage,maxTables:number):number[]{
 const timed=sportScoring(tournament.sport).mode==='score';
 const gameMinutes=Math.max(1,tournament.matchDurationMinutes??15)+Math.max(0,tournament.venueTurnoverMinutes??0);
 const jobs=remainingStageJobs(tournament,stage);
 const rounds=new Map<number,number[]>();
 for(const job of jobs){const values=rounds.get(job.round)??[];values.push(timed?gameMinutes:job.remainingMinutes);rounds.set(job.round,values);}
 return Array.from({length:maxTables+1},(_,capacity)=>capacity===0?0:[...rounds.values()].reduce((sum,values)=>sum+estimateRoundRemainingMinutes(values,capacity),0));
}

export function estimateRemainingTournamentMinutes(tournament: DemoTournament): number | null {
  const pauseMinutes = tournament.stages
    .filter((stage) => stage.type === 'BREAK' && !isStageCompleted(tournament, stage) && stage.settings.breakKind !== 'overnight')
    .reduce((sum, stage) => {
      // A clock-target break has no fixed duration before its actual start.
      const configured = stage.settings.breakKind === 'until' ? 0 : Math.max(0, Number(stage.settings.breakMinutes) || 0);
      if (!isStageStarted(tournament, stage)) return sum + configured;
      const resume = getBreakResumeAt(tournament, stage);
      return sum + (resume ? Math.max(0, Math.ceil((resume.getTime() - Date.now()) / 60000)) : configured);
    }, 0);
  const availableTables = tournament.tables - getBlockedMockTables(tournament).length;
  const timedSport = sportScoring(tournament.sport).mode === 'score';
  const gameMinutes = Math.max(1, tournament.matchDurationMinutes ?? 15) + Math.max(0, tournament.venueTurnoverMinutes ?? 0);
  const stageJobs = tournament.stages.map((stage) => ({ stage, jobs: remainingStageJobs(tournament, stage).map((job) => ({
    ...job, remainingMinutes: timedSport ? gameMinutes : job.remainingMinutes,
  })) }));
  if (stageJobs.every(({ jobs }) => jobs.length === 0)) return pauseMinutes;
  if (availableTables <= 0) return null;

  // Round dependencies in Swiss and knockout phases prevent using every
  // table on every round; group matches can be scheduled more freely.
  const duration = new Map<string, number[]>();
  for (const { stage, jobs } of stageJobs) {
    for (const job of jobs) {
      const key = `${stage.id}:${job.round}`;
      duration.set(key, [...(duration.get(key) ?? []), job.remainingMinutes]);
    }
  }
  return pauseMinutes + [...duration.values()].reduce((total, round) => total + estimateRoundRemainingMinutes(round, availableTables), 0);
}

export function formatRemainingTournamentDuration(minutes: number | null, venuePlural = 'Tische') {
  if (minutes === null) return `Keine ${venuePlural} verfügbar`;
  if (minutes <= 0) return '0 min';
  const rounded = Math.max(1, Math.ceil(minutes));
  const hours = Math.floor(rounded / 60);
  const rest = rounded % 60;
  if (hours === 0) return `ca. ${rest} min`;
  return rest === 0 ? `ca. ${hours} h` : `ca. ${hours} h ${rest} min`;
}
