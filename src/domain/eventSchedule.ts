import type { DemoTournament } from '@/data/demoTournaments';
import type { SavedCreationDraft } from '@/domain/creationDraft';
import type { Discipline } from '@/domain/types';
import { initialPrestartPhases, hasStartedAnyStage } from '@/domain/prestartPhasePlanning';
import { estimatePhaseMetrics, estimateKnockoutRoundMinutes, estimateRoundRobinRoundMinutes, type TournamentDurationPhaseInput } from '@/domain/tournamentCreation';
import { sportScoring } from '@/domain/sportScoring';
import { configuredSetMinutes } from '@/domain/sports';
import { buildPlannedTimeline, parseLocalDateTime, toLocalDateTime, validatePlannedSchedule, plannedTimelineConflicts, playingDayOverflowWarnings, plannedActiveBreakMinutes, type SchedulePhaseProposal } from '@/domain/tournamentSchedule';
import { nextTournamentCalendarDate } from '@/domain/tournamentLocalTime';
import { playingRounds } from '@/domain/playingDays';

export type EventSource = 'local'|'online'|'draft';
type Phase = TournamentDurationPhaseInput & Omit<SchedulePhaseProposal,'estimatedMinutes'|'roundCount'|'roundDurationsMinutes'>;
export interface EventSegment { label:string; start:number; end:number; kind:'competition'|'break' }
export interface EventPlan {
 key:string; id:string; source:EventSource; name:string; sport:string; discipline:Discipline;
 participants:number; tables:number; date:string; start:number|null; end:number|null;
 segments:EventSegment[]; ceremony:string|null; warnings:string[];
}
interface PlanInput {
 id:string;source:EventSource;name:string;sport:string;discipline:Discipline;participants:number;tables:number;
 scheduledStart:string;phases:Phase[];matchMinutes:number;turnover:number;ceremony:string|null;autoCeremony?:boolean;warnings?:string[];
}
/** Same estimators and time-zone handling as the creation wizard. The
 * result is planning-only, never a live timetable or a resource reservation. */
function timelineFor(input:PlanInput){
 const timing=sportScoring(input.sport).mode==='score'
  ?{matchDurationMinutes:input.matchMinutes,venueTurnoverMinutes:input.turnover}
  :{minutesPerSet:configuredSetMinutes(input.sport,input.matchMinutes)};
 return buildPlannedTimeline(input.scheduledStart,input.phases.map(p=>({
  ...p,estimatedMinutes:estimatePhaseMetrics(p,input.tables,timing).estimatedDurationMinutes,
  roundCount:playingRounds(p)||undefined,
  roundDurationsMinutes:p.type==='KNOCKOUT'?estimateKnockoutRoundMinutes(p.entrantCount,input.tables,p.bestOf,p.knockoutBestOf??[],timing)
   :p.type==='GROUPS'||p.type==='ROUND_ROBIN'?estimateRoundRobinRoundMinutes(p.type,p.entrantCount,p.groupCount??1,input.tables,p.bestOf,timing):undefined,
 })));
}
function makePlan(input:PlanInput):EventPlan {
 const start=parseLocalDateTime(input.scheduledStart)?.getTime()??null;
 const warnings=[...(input.warnings??[])];
 const base={key:input.source+':'+input.id,id:input.id,source:input.source,name:input.name||'Unbenannter Entwurf',sport:input.sport,discipline:input.discipline,participants:input.participants,tables:input.tables,date:start===null?'':input.scheduledStart.slice(0,10),start,warnings,ceremony:input.ceremony};
 if(start===null||!input.phases.some(p=>p.type!=='BREAK')||input.participants<2){
  warnings.push('Kein vollständiger Zeitplan verfügbar.');
  return {...base,end:null,segments:[]};
 }
 const timeline=timelineFor(input);
 warnings.push(...timeline.warnings.map(w=>w.message));
 const end=parseLocalDateTime(timeline.estimatedEnd)?.getTime()??null;
 const segments:EventSegment[]=[];
 if(end!==null){
  timeline.items.forEach((item,index)=>{
   const a=parseLocalDateTime(item.at)?.getTime();
   const b=index+1<timeline.items.length?parseLocalDateTime(timeline.items[index+1].at)?.getTime():end;
   if(a!==undefined&&b!==undefined&&b>a&&(item.type==='competition'||item.type==='break'))segments.push({label:item.title,start:a,end:b,kind:item.type});
  });
 }
 return {...base,end,segments,ceremony:input.autoCeremony?timeline.estimatedEnd:input.ceremony};
}
function tournamentInput(t:DemoTournament,source:'local'|'online'):PlanInput{
 const ceremony=t.plannedSchedule?.find(x=>x.id==='award-ceremony');
 return {id:t.id,source,name:t.name,sport:t.sport,discipline:t.discipline,participants:t.participants,tables:t.tables,
  scheduledStart:t.scheduledStart??'',phases:initialPrestartPhases(t),matchMinutes:t.matchDurationMinutes??(sportScoring(t.sport).mode==='score'?15:configuredSetMinutes(t.sport)),turnover:t.venueTurnoverMinutes??0,
  ceremony:ceremony?.at??null,autoCeremony:ceremony?.autoTime===true,
  warnings:t.hasStarted?['Bereits gestartet: nur rechnerischer Plan, keine Live-Prognose.']:[]};
}
export function eventPlanFromTournament(t:DemoTournament,source:'local'|'online'):EventPlan{return makePlan(tournamentInput(t,source));}
export function eventPlanFromDraft(item:SavedCreationDraft):EventPlan{
 const d=item.draft;
 return makePlan({id:item.id,source:'draft',name:d.name,sport:d.sport,discipline:d.discipline,participants:d.participants.length,tables:d.tables,
  scheduledStart:d.scheduledDate+'T'+d.scheduledTime,phases:d.phaseDrafts,matchMinutes:sportScoring(d.sport).mode==='score'?Number(d.timedMatchMinutes)||15:configuredSetMinutes(d.sport,Number(d.ttMinutes)),turnover:Number(d.venueTurnoverMinutes)||0,
  ceremony:d.awardsEnabled?d.awardsAtOverride:null,autoCeremony:d.awardsEnabled&&!d.awardsAtOverride,
  warnings:['Gespeicherter Entwurf – noch kein steuerbares Turnier.',...(d.step<4||d.pendingDependentChange||d.rosterReviewRequired||d.reviewRequiredPhaseIds?.length?['Planung noch nicht vollständig geprüft.']:[])]});
}
export function eventDayBounds(day:string):[number,number]|null{
 const a=parseLocalDateTime(day+'T00:00')?.getTime(),b=parseLocalDateTime(nextTournamentCalendarDate(day)+'T00:00')?.getTime();
 return a!==undefined&&b!==undefined&&b>a?[a,b]:null;
}
export function eventDays(plans:EventPlan[]):string[]{
 const days=new Set<string>();
 for(const p of plans){
  if(!p.date)continue;
  const last=p.end===null?p.date:toLocalDateTime(new Date(Math.max(p.start??0,p.end-1))).slice(0,10);
  let date=p.date;
  for(let i=0;i<16&&date&&date<=last;i++){days.add(date);date=nextTournamentCalendarDate(date);}
 }
 return [...days].sort();
}
export function plansOnDay(plans:EventPlan[],day:string):EventPlan[]{
 const bounds=eventDayBounds(day);
 if(!bounds)return [];
 return plans.filter(p=>p.start!==null&&p.start<bounds[1]&&(p.end===null?p.date===day:p.end>bounds[0]))
 .sort((a,b)=>(a.start??0)-(b.start??0)||a.name.localeCompare(b.name,'de-DE'));
}
export interface DemandSlice {start:number;end:number;demand:number;keys:string[]}
export function tableDemand(plans:EventPlan[],day:string):DemandSlice[]{
 const bounds=eventDayBounds(day);if(!bounds)return [];
 const changes=new Map<number,Array<{key:string;tables:number;delta:number}>>();
 for(const p of plans)for(const s of p.segments){
  if(s.kind!=='competition')continue;
  const a=Math.max(s.start,bounds[0]),b=Math.min(s.end,bounds[1]);if(b<=a)continue;
  for(const [at,delta] of [[a,1],[b,-1]]){
   const list=changes.get(at)??[];list.push({key:p.key,tables:p.tables,delta});changes.set(at,list);
  }
 }
 const times=[...changes.keys()].sort((a,b)=>a-b),active=new Map<string,{count:number;tables:number}>(),result:DemandSlice[]=[];
 for(let i=0;i<times.length-1;i++){
  const t=times[i];for(const c of changes.get(t)??[]){
   const count=(active.get(c.key)?.count??0)+c.delta;
   if(count<=0)active.delete(c.key);else active.set(c.key,{count,tables:c.tables});
  }
  if(active.size)result.push({start:t,end:times[i+1],demand:[...active.values()].reduce((sum,p)=>sum+p.tables,0),keys:[...active.keys()].sort()});
 }
 return result;
}

/** Edit only the original itinerary, without changing sporting identities. */
export function rescheduleEventTournament(t:DemoTournament,newStart:string,startedIds:string[]=[]):DemoTournament{
 if(hasStartedAnyStage(t,startedIds))throw new Error('Das Turnier wurde bereits gestartet oder beendet.');
 if(!t.scheduledStart||!parseLocalDateTime(newStart)||newStart.slice(0,10)!==t.scheduledStart.slice(0,10))throw new Error('Bitte eine gültige Uhrzeit am bisherigen Starttag wählen.');
 if(!t.stages.some(p=>p.type!=='BREAK')||t.participants<2)throw new Error('Kein vollständiger Turnierplan vorhanden.');
 const phases=initialPrestartPhases(t);
 if(phases.some(p=>(p.type==='BREAK'&&p.breakKind==='until'&&!p.breakUntilDate)
  ||(p.inlineBreakAfterRound>0&&p.inlineBreakKind==='until'&&!p.inlineBreakUntilDate)
  ||p.extraInlineBreaks?.some(x=>x.kind==='until'&&!x.untilDate)))throw new Error('Bitte zuerst die festen Pausendaten in der Turnierplanung bestätigen.');
 const input={...tournamentInput(t,'local'),scheduledStart:newStart,phases};
 const timeline=timelineFor(input);
 const warnings=[...timeline.warnings.map(x=>x.message),...plannedTimelineConflicts(timeline),...playingDayOverflowWarnings(timeline,t.tournamentMode!=='multi')];
 const other=(t.plannedSchedule??[]).filter(x=>x.type==='other').map(x=>({...x}));
 const awards=other.find(x=>x.id==='award-ceremony');
 if(awards?.autoTime)awards.at=timeline.estimatedEnd;
 else if(awards&&awards.at<timeline.estimatedEnd)warnings.push('Die manuell geplante Siegerehrung liegt vor dem neuen Turnierende.');
 const plannedSchedule=[...timeline.items,...other].sort((a,b)=>a.at.localeCompare(b.at));
 warnings.push(...validatePlannedSchedule(plannedSchedule));
 if(warnings.length)throw new Error(warnings[0]);
 const timing=sportScoring(t.sport).mode==='score'?{matchDurationMinutes:t.matchDurationMinutes??15,venueTurnoverMinutes:t.venueTurnoverMinutes??0}:{minutesPerSet:configuredSetMinutes(t.sport,t.matchDurationMinutes)};
 const mins=phases.reduce((sum,p)=>sum+(p.type==='BREAK'?0:estimatePhaseMetrics(p,t.tables,timing).estimatedDurationMinutes),0)+plannedActiveBreakMinutes(timeline);
 const h=Math.floor(mins/60),m=mins%60;
 return {...t,scheduledStart:newStart,plannedSchedule,estimatedDuration:'ca. '+(h?h+'h'+(m?' '+m+'min':''):m+'min')};
}
