import type {TournamentEvent} from '@/domain/eventStore';
import {eventPlanFromTournament} from '@/domain/eventSchedule';
import {eventTableLimit} from '@/domain/eventVenue';
import {simulateEventForecast,type ForecastInput,type ForecastStep} from '@/domain/eventForecast';
import {eventPeople,eventPersonRelation,confirmedEventIdentity} from '@/domain/eventPeople';
import {participantNameKey} from '@/domain/participantNames';
import {parseLocalDateTime} from '@/domain/tournamentSchedule';
import {getAllMockTournaments} from '@/services/mockTournamentStore';
import {getPhaseLifecycle,getActiveStage,getBreakResumeAt,isStageCompleted} from '@/services/mockPhaseLifecycle';
import {getUnfinishedInlineBreaks} from '@/services/mockInlineBreak';
import {getMockRuntimeMatches,isMockParticipantWithdrawn} from '@/services/mockRuntime';
import {estimateEventStageDurations} from '@/services/mockDuration';
import {getBlockedMockTables} from '@/services/mockTableLocks';
import {eventControlState} from '@/services/eventControlState';

export interface EventForecastRow {id:string;name:string;plannedStart:number|null;plannedEnd:number|null;actualStart:number|null;actualEnd:number|null;forecastStart:number|null;forecastEnd:number|null;peakTables:number;status:string;reason?:string}
const stamp=(value?:string)=>value&&Number.isFinite(Date.parse(value))?Date.parse(value):null;
export function buildEventForecast(event:TournamentEvent,now=Date.now()){
 const tournaments=getAllMockTournaments().filter(t=>event.members.includes(t.id)),control=eventControlState(event.id);
 const venue=control?.venue??event.venue;
 const rows:EventForecastRow[]=[],inputs:ForecastInput[]=[],warnings:string[]=[];
 if(!venue)warnings.push('Kein gemeinsamer Hallenplan gespeichert. Prognose ohne gemeinsame Tischkapazität nicht verfügbar.');
 if(tournaments.length!==event.members.length)warnings.push('Nicht alle Wettbewerbe sind verfügbar.');
 const heldTables=new Set<number>();
 for(const t of tournaments){
  const plan=eventPlanFromTournament(t,'local'),life=getPhaseLifecycle(t),active=getActiveStage(t);
  const started=t.stages.map(s=>stamp(life.stageStartedAt?.[s.id])).filter((n):n is number=>n!==null);
  const actualStart=started.length?Math.min(...started):null;
  const last=t.stages[t.stages.length-1];
  const actualEnd=t.status==='FINISHED'&&last?stamp(life.stageCompletedAt?.[last.id]):null;
  const row:EventForecastRow={id:t.id,name:t.name,plannedStart:plan.start,plannedEnd:plan.end,actualStart,actualEnd,forecastStart:actualStart,forecastEnd:actualEnd,peakTables:0,status:t.status};
  rows.push(row);
  if(t.status==='FINISHED'||t.status==='ABORTED'){if(actualEnd===null)row.reason=t.status==='ABORTED'?'Abgebrochen':'Abschlusszeit früherer Version nicht erfasst';continue;}
  if(!venue||(!t.hasStarted&&plan.start===null)){row.reason='Planung unvollständig';continue;}
  const limit=Math.max(0,Math.min(eventTableLimit(venue,t.id,t.tables),t.tables-getBlockedMockTables(t).length));
  const reserved=venue.tables.filter(rule=>!rule.blocked&&rule.reservedFor===t.id).length;
  const steps:ForecastStep[]=[];
  const runningInline=active?getUnfinishedInlineBreaks(t,active).find(p=>p.resumeAt):undefined;
  const held=t.status==='PAUSED'&&active?.type!=='BREAK'&&!runningInline;
  if(held)for(const match of getMockRuntimeMatches(t))if(['LIVE','READY','CONFIRMATION'].includes(match.status)&&match.physicalTable)heldTables.add(match.physicalTable);
  for(const [index,stage] of t.stages.entries()){
   if(isStageCompleted(t,stage))continue;
   if(stage.type==='BREAK'){
    const resume=getBreakResumeAt(t,stage);
    const fixed=stage.settings.breakKind==='until'||stage.settings.breakKind==='overnight';
    const item=t.plannedSchedule?.find(x=>x.id==='phase-'+(index+1));
    const at=item?parseLocalDateTime(item.at)?.getTime():undefined;
    const plannedResume=at!==undefined?at+Math.max(0,item?.durationMinutes??0)*60000:undefined;
    steps.push({kind:'pause',minutes:Math.max(0,Number(stage.settings.breakMinutes)||0),until:resume?.getTime()??(fixed?plannedResume:undefined)});
    continue;
   }
   const pending=getUnfinishedInlineBreaks(t,stage);
   const underway=pending.filter(p=>p.resumeAt);
   for(const p of underway){const until=stamp(p.resumeAt);if(until!==null)steps.push({kind:'pause',minutes:0,until});}
   const durations=estimateEventStageDurations(t,stage,Math.max(1,limit));
   steps.push({kind:'play',minutesByTables:durations});
   // The workload estimator does not model exact future round pairings;
   // remaining inline pauses are represented once, after the stage work.
   for(const p of pending.filter(p=>!p.resumeAt)){
    const c=p.config;
    const item=t.plannedSchedule?.find(x=>x.id==='inline-resume-'+(index+1)+'-'+c.afterRound)??t.plannedSchedule?.find(x=>x.id==='inline-resume-'+(index+1));
    steps.push({kind:'pause',minutes:c.minutes,until:c.kind==='minutes'?undefined:item?parseLocalDateTime(item.at)?.getTime():undefined});
   }
   if(pending.length)warnings.push(t.name+': Zwischenpausen in der Prognose näherungsweise berücksichtigt; Freigabezeitpunkt bleibt offen.');
  }
  inputs.push({id:t.id,name:t.name,readyAt:t.hasStarted?now:Math.max(now,plan.start??now),limit,reserved,priority:control?.priorities[t.id]??0,steps,held});
 }
 if(venue){
  const shared=venue.tables.filter(t=>!t.blocked&&t.reservedFor===null&&!heldTables.has(t.number)).length;
  for(const output of simulateEventForecast(inputs,shared,now)){
   const row=rows.find(r=>r.id===output.id)!;
   row.forecastStart=row.actualStart??output.start;row.forecastEnd=output.end;row.peakTables=output.peakTables;row.reason=output.reason;
  }
 }
 // Potential roster overlaps, not a prediction of specific future matches.
 const roster=eventPeople(tournaments).filter(p=>{const t=tournaments.find(t=>t.id===p.tournamentId);return t&&!isMockParticipantWithdrawn(t,p.entryName??p.name);});
 const overlaps:string[]=[],byKey=new Map<string,typeof roster>(),rowsById=new Map(rows.map(r=>[r.id,r]));
 const links=control?.links??{};
 for(const p of roster){
  const identity=confirmedEventIdentity(p,links);
  for(const key of ['name:'+participantNameKey(p.name),...(identity?['identity:'+identity]:[])]){
   const group=byKey.get(key)??[];group.push(p);byKey.set(key,group);
  }
 }
 const pairs=new Map<string,Set<string>>();
 for(const group of byKey.values())for(let i=0;i<group.length;i++)for(let j=i+1;j<group.length;j++){
  const x=group[i],y=group[j];if(x.tournamentId===y.tournamentId||eventPersonRelation(x,y,links)==='different')continue;
  const ids=[x.tournamentId,y.tournamentId].sort(),a=rowsById.get(ids[0])!,b=rowsById.get(ids[1])!;
  if(a.forecastStart===null||a.forecastEnd===null||b.forecastStart===null||b.forecastEnd===null||Math.max(a.forecastStart,b.forecastStart)>=Math.min(a.forecastEnd,b.forecastEnd)||a.status==='FINISHED'||b.status==='FINISHED')continue;
  const key=JSON.stringify(ids),names=pairs.get(key)??new Set<string>();names.add(x.tournamentId===ids[0]?x.name:y.name);pairs.set(key,names);
 }
 for(const [key,names] of pairs){const [a,b]=JSON.parse(key) as string[];overlaps.push(rowsById.get(a)!.name+' / '+rowsById.get(b)!.name+': '+names.size+' mögliche gemeinsame Spieler ('+[...names].slice(0,4).join(', ')+(names.size>4?' …':'')+')');}
 return {rows,warnings:[...new Set(warnings)],overlaps,updatedAt:now};
}
