import { BYE_SLOT } from '@/domain/matchSlots';
import { effectiveKnockoutRounds } from './mockPhaseLifecycle';
import type { DemoTournament } from '@/data/demoTournaments';
import type { TournamentStage } from '@/domain/types';
import {getMockAudit} from './mockAudit';
import {operatingRate} from '@/domain/operationalTime';
import { configuredSetMinutes,findSportOption } from '@/domain/sports';
import { getBreakResumeAt, getStageEntrants, isStageCompleted, isStageStarted } from '@/services/mockPhaseLifecycle';
import { getTieMatches, getMockStageBaseMatches, storedResultIndex, getTotalSwissRoundCount, getSwissRoundRobinMatches, getSwissCutoffSetMatches } from '@/services/mockRuntime';
import { isParticipantWithdrawn } from '@/services/mockWithdrawals';

import { getBlockedMockTables } from '@/services/mockTableLocks';
import { sportScoring } from '@/domain/sportScoring';

const MINUTES_PER_SET = 15;

interface DurationJob {
  round: number;
  id?:string;
  sides?:string[];
  matchDay?:number;
  remainingMinutes: number;
}

function expectedSetCount(bestOf: number) {
  const needed = Math.floor(bestOf / 2) + 1;
  return (needed + bestOf) / 2;
}

function remainingMinutesForMatch(bestOf: number, playedSets: number, minutesPerSet = MINUTES_PER_SET) {
  return minutesPerSet * Math.max(1, expectedSetCount(bestOf) - playedSets);
}

// A single outstanding match cannot be split across multiple tables.
export function estimateRoundRemainingMinutes(remainingMatchMinutes: number[], tableCount: number) {
  if (!remainingMatchMinutes.length) return 0;
  const capacity = Math.max(1, Math.trunc(tableCount));
  const typicalMatch = Math.max(...remainingMatchMinutes);
  return Math.max(Math.ceil(typicalMatch), Math.round(remainingMatchMinutes.reduce((total, value) => total + value, 0) / capacity));
}

function configuredEntrants(stage: TournamentStage, tournament: DemoTournament) {
  // Auch vor dem Start die effektive Teilnehmerliste verwenden, damit
  // Nachmeldungen/Rückzüge die Dauerprognose sofort verändern.
  return Math.max(2, getStageEntrants(tournament, stage).length);
}

function matchTiming(tournament:DemoTournament){
  const results=storedResultIndex()
  const starts=new Map<string,number>(), interrupted=new Set<string>()
  const samples=new Map<number,number[]>()
  const plan=configuredSetMinutes(tournament.sport,tournament.matchDurationMinutes)
  for(const entry of getMockAudit(tournament.id).reverse()){
    const id=entry.matchId
    if(!id)continue
    if(entry.action==='MATCH_ASSIGNED') starts.set(id,entry.at)
    if(entry.action==='MATCH_MOVED'||entry.action==='MATCH_UNASSIGNED')interrupted.add(id)
    if(entry.action==='MATCH_UNASSIGNED')starts.delete(id)
    if(entry.action==='RESULT_RECORDED'){
      const at=starts.get(id)
      starts.delete(id)
      const result=results.get(id)
      if(!at||interrupted.has(id)||!result?.finishedAt||result.finishedAt>Date.now()||result.finishedAt<=at||!result.sets.length||result.status!=='FINISHED'||result.forcedWinner||result.thirdPlaceSkipped)continue
      const stage=tournament.stages.find(s=>id.startsWith(s.id+'-'))
      if(!stage)continue
      const ko=/-r(\d+)-/.exec(id)
      const format=stage.type==='KNOCKOUT'&&ko?effectiveKnockoutRounds(stage,configuredEntrants(stage,tournament))[Number(ko[1])-1]??stage.bestOf:stage.bestOf
      const values=samples.get(format)??[]
      values.push((result.finishedAt-at)/60000/result.sets.length)
      samples.set(format,values)
    }
  }
  return {starts,results,rate:(bo:number)=>findSportOption(tournament.sport)?.id==='table_tennis'?operatingRate(plan,samples.get(bo)??[]):plan}
}

function remainingStageJobs(tournament: DemoTournament, stage: TournamentStage, timing=matchTiming(tournament)): DurationJob[] {
  if (isStageCompleted(tournament, stage)) return [];
  const rate=timing.rate(stage.bestOf)
  const remaining=(id:string,bestOf:number,played:number)=>{
    const start=timing.starts.get(id)
    const rate=timing.rate(bestOf)
    const bySets=remainingMinutesForMatch(bestOf,played,rate)
    if(!start||start>Date.now())return bySets
    return Math.max(1,Math.min(bySets,expectedSetCount(bestOf)*rate-(Date.now()-start)/60000))
  }
  const entrants = configuredEntrants(stage, tournament);
  const started = isStageStarted(tournament, stage);

  const tieGames = started ? getTieMatches(tournament, stage).filter(m => m.status !== 'FINISHED' && m.status !== 'CANCELLED') : [];
  if (tieGames.length) return tieGames.map(m => ({id:m.id,sides:[m.sideA,m.sideB], round: 1, remainingMinutes: remaining(m.id,m.bestOf,m.sets?.length ?? 0) }));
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
        const fixture=scheduled[game-1]
        const id=fixture?.id??(stage.id+'-sw-r'+round+'-m'+game)
        const result=started?timing.results.get(id):undefined
        if(result?.status==='FINISHED'||result?.status==='CANCELLED')continue
        jobs.push({id,sides:fixture?[fixture.sideA,fixture.sideB]:[],round,remainingMinutes:remaining(id,stage.bestOf,result?.sets.length??0)})
      }
    }
    if (started) {
      const extra = [...getSwissRoundRobinMatches(tournament, stage), ...getSwissCutoffSetMatches(tournament, stage)];
      extra.filter((match) => match.status !== 'FINISHED' && match.status !== 'CANCELLED')
        .forEach((match) => jobs.push({id:match.id,sides:[match.sideA,match.sideB], round: rounds + 1, remainingMinutes: remainingMinutesForMatch(1, match.sets?.length ?? 0, rate) }));
    }
    return jobs;
  }

  if ((stage.type === 'KNOCKOUT' || stage.type === 'DOUBLE_ELIMINATION' || stage.type === 'PLACEMENT') && !started) {
    const bracket = 2 ** Math.ceil(Math.log2(entrants));
    const jobs: DurationJob[] = [];
    let matches = Math.max(0, entrants - bracket / 2);
    for (let round = 1; matches >= 1; round += 1) {
      for (let index = 0; index < matches; index += 1) {
        jobs.push({ round, remainingMinutes: remainingMinutesForMatch(effectiveKnockoutRounds(stage, entrants)[round - 1], 0, rate) });
      }
      matches = round === 1 ? bracket / 4 : matches / 2;
    }
    if (stage.type === 'KNOCKOUT' && entrants >= 4) {
      // Bronze kann parallel zum Finale stattfinden, zählt aber als zusätzliche Partie.
      jobs.push({ round: Math.ceil(Math.log2(bracket)), remainingMinutes: remainingMinutesForMatch(effectiveKnockoutRounds(stage, entrants).at(-1) ?? stage.bestOf, 0, rate) });
    }
    return jobs;
  }

  // GROUPS, ROUND_ROBIN and started knockout stages: use the real fixture IDs.
  // K.-o. includes future matches with TBD sides, but excludes automatic byes.
  return getMockStageBaseMatches(tournament, stage)
    .filter((match) => !match.omitted && !match.autoWinner && match.sideA !== BYE_SLOT && match.sideB !== BYE_SLOT)
    .flatMap((match) => {
      const result = started ? timing.results.get(match.id) : undefined;
      if (result?.status === 'FINISHED'||result?.status==='CANCELLED') return [];
      const round = (stage.type === 'KNOCKOUT' || stage.type === 'DOUBLE_ELIMINATION' || stage.type === 'PLACEMENT')
        ? Number(/-r(\d+)-/.exec(match.id)?.[1] ?? 1)
        : 1;
      return [{id:match.id,sides:[match.sideA,match.sideB],matchDay:match.matchDay,round,remainingMinutes: remaining(match.id,match.bestOf ?? stage.bestOf,result?.sets.length??0) }];
    });
}

export function eventJobs(tournament:DemoTournament){
 const timing=matchTiming(tournament)
 const timed=sportScoring(tournament.sport).mode==='score'
 const minutes=Math.max(1,tournament.matchDurationMinutes??15)+Math.max(0,tournament.venueTurnoverMinutes??0)
 return (stage:TournamentStage)=>remainingStageJobs(tournament,stage,timing).map(job=>{
   const start=job.id&&timing.starts.get(job.id)
   const elapsed=start?Math.max(0,(Date.now()-start)/60000):0
   return {...job,remainingMinutes:timed?Math.max(1,minutes-elapsed):job.remainingMinutes}
 })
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
  const timing=matchTiming(tournament);
  const stageJobs = tournament.stages.map((stage) => ({ stage, jobs: remainingStageJobs(tournament, stage,timing).map((job) => ({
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
