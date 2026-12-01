import {describe,it,expect} from 'vitest';
import {eventPlanFromTournament,eventDays,plansOnDay,tableDemand,rescheduleEventTournament,type EventPlan} from '@/domain/eventSchedule';
import {parseLocalDateTime} from '@/domain/tournamentSchedule';
import {buildNewTournament} from '@/services/mockTournamentStore';
const day='2027-01-16';
const at=(t:string)=>parseLocalDateTime(day+'T'+t)!.getTime();
function plan(key:string,start:string,end:string,tables:number):EventPlan{
 return {key,id:key,source:'local',name:key,sport:'Tischtennis',discipline:'SINGLES',participants:8,tables,date:day,start:at(start),end:at(end),segments:[{label:'Gruppen',start:at(start),end:at(end),kind:'competition'}],ceremony:null,warnings:[]};
}
describe('event day overview',()=>{
 it('adds overlapping quotas and excludes consecutive boundaries and breaks',()=>{
  const a=plan('A','09:00','11:00',6),b=plan('B','10:00','12:00',4),c=plan('C','11:00','12:00',3);
  a.segments=[{label:'Spiel',start:at('09:00'),end:at('10:30'),kind:'competition'},{label:'Pause',start:at('10:30'),end:at('11:00'),kind:'break'}];
  expect(tableDemand([a,b,c],day).map(x=>[x.start,x.end,x.demand])).toEqual([[at('09:00'),at('10:00'),6],[at('10:00'),at('10:30'),10],[at('10:30'),at('11:00'),4],[at('11:00'),at('12:00'),7]]);
 });
 it('shows schedules continuing onto the following day',()=>{
  const a=plan('A','23:00','23:30',2);a.end=parseLocalDateTime('2027-01-17T01:00')!.getTime();a.segments[0].end=a.end;
  expect(eventDays([a])).toEqual([day,'2027-01-17']);expect(plansOnDay([a],'2027-01-17')).toHaveLength(1);
  expect(tableDemand([a],'2027-01-17')[0].demand).toBe(2);
 });
 it('calculates from an existing tournament without modifying it',()=>{
  const t=buildNewTournament({name:'Ortsturnier Jugend',sport:'table_tennis',discipline:'SINGLES',tables:6,minimumMatches:4,estimatedDurationMinutes:103,scheduledStart:day+'T09:00',participantNames:Array.from({length:8},(_,i)=>'Spieler '+(i+1)),phases:[{type:'SWISS',label:'Schweizer System',entrantCount:8,groupCount:1,swissRounds:5,bestOf:3,knockoutBestOf:[]},{type:'KNOCKOUT',label:'K.-o.-Phase',entrantCount:4,groupCount:1,swissRounds:1,bestOf:5,knockoutBestOf:[5,5]}]});
  const old=JSON.stringify(t),p=eventPlanFromTournament(t,'local');
  expect(p.segments.map(s=>s.label)).toEqual(['Schweizer System','K.-o.-Phase']);expect(p.start).toBe(at('09:00'));expect(p.end).toBeGreaterThan(p.start!);expect(JSON.stringify(t)).toBe(old);
  const moved=rescheduleEventTournament(t,day+'T11:00');
  expect(moved.scheduledStart).toBe(day+'T11:00');expect(moved.plannedSchedule?.[0].at).toBe(day+'T11:00');
  expect(moved.stages).toEqual(t.stages);expect(moved.participantIds).toEqual(t.participantIds);expect(JSON.stringify(t)).toBe(old);
  expect(eventPlanFromTournament(moved,'local').end! - p.end!).toBe(120*60000);
  expect(()=>rescheduleEventTournament({...t,hasStarted:true},day+'T11:00')).toThrow(/gestartet/);
  expect(()=>rescheduleEventTournament({...t,plannedSchedule:[{id:'award-ceremony',at:day+'T11:00',title:'Siegerehrung',type:'other',autoTime:false}]},day+'T11:00')).toThrow(/Siegerehrung/);
  expect(()=>rescheduleEventTournament(t,'2027-01-17T11:00')).toThrow(/Starttag/);
 });
});
