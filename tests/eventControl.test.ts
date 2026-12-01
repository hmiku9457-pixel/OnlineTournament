import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {createMockTournament,updateMockTournamentStatus} from '@/services/mockTournamentStore';
import {startFirstStage} from '@/services/mockPhaseLifecycle';
import {assignMockEventMatch,assignMockMatchToTable,completeMockMatch,getEventRuntimeSnapshot,getMockRuntimeMatches,unassignMockMatch} from '@/services/mockRuntime';
import {createEventVenue} from '@/domain/eventVenue';
import {eventPeople,eventPersonConflict,linkEventPeople} from '@/domain/eventPeople';
import {saveEventControlState,eventControlState,type EventControlState} from '@/services/eventControlState';

const storage=new Map<string,string>();
beforeEach(()=>{
 storage.clear();
 vi.stubGlobal('window',Object.assign(new EventTarget(),{localStorage:{getItem:(key:string)=>storage.get(key)??null,setItem:(key:string,value:string)=>storage.set(key,String(value)),removeItem:(key:string)=>storage.delete(key)}}));
 vi.stubGlobal('CustomEvent',class<T> extends Event{detail:T;constructor(type:string,init?:CustomEventInit<T>){super(type);this.detail=init?.detail as T;}});
});
afterEach(()=>vi.unstubAllGlobals());
function running(name:string,names:string[],discipline:'SINGLES'|'DOUBLES'='SINGLES'){
 const t=createMockTournament({name,sport:'table_tennis',discipline,tables:2,minimumMatches:1,participantNames:names,estimatedDurationMinutes:45,phases:[{type:'ROUND_ROBIN',label:'Liga',bestOf:1,entrantCount:names.length,groupCount:1,swissRounds:1,knockoutBestOf:[]}]});
 expect(startFirstStage(t)).toBe(true);
 return updateMockTournamentStatus(t.id,'RUNNING');
}
function setup(){
 const a=running('Einzel',['Anna A','Berta B','Cora C','Dora D']);
 const b=running('Doppel',['Anna A / Edda E','Frieda F / Greta G'],'DOUBLES');
 const venue=createEventVenue(4);venue.tables[0].reservedFor=a.id;venue.tables[2].blocked=true;venue.limits[a.id]=1;
 const people=eventPeople([a,b]);
 const left=people.find(p=>p.tournamentId===a.id&&p.name==='Anna A')!,right=people.find(p=>p.tournamentId===b.id&&p.name==='Anna A')!;
 const state:EventControlState={eventId:'event',eventRevision:1,members:[a.id,b.id],venue,links:linkEventPeople(people,{},left.key,right.key),priorities:{}};
 saveEventControlState(state);
 return {a,b,state,left,right,people};
}
describe('central event allocator',()=>{
 it('enforces physical occupancy, reserved tables, quota, linked double partners and final release',()=>{
  const {a,b,state}=setup();
  const matchA=getMockRuntimeMatches(a).find(m=>[m.sideA,m.sideB].includes('Anna A'))!;
  const matchB=getMockRuntimeMatches(b)[0];
  expect(assignMockMatchToTable(a,matchA.id,'Tisch 1')).toBe(false);
  expect(assignMockEventMatch(state.eventId,matchB.id,1)).toMatch(/reserviert/);
  expect(assignMockEventMatch(state.eventId,matchB.id,3)).toMatch(/gesperrt/);
  expect(assignMockEventMatch(state.eventId,matchA.id,1)).toBeNull();
  expect(assignMockEventMatch(state.eventId,matchB.id,1)).not.toBeNull();
  expect(assignMockEventMatch(state.eventId,matchB.id,2)).toMatch(/anderen Spiel/);
  const disjoint=getMockRuntimeMatches(a).find(m=>m.id!==matchA.id&&![m.sideA,m.sideB].some(n=>[matchA.sideA,matchA.sideB].includes(n)))!;
  expect(assignMockEventMatch(state.eventId,disjoint.id,4)).toMatch(/kontingent/);
  let snapshot=getEventRuntimeSnapshot(eventControlState(state.eventId)!);
  expect(snapshot.issues).toEqual([]);expect(snapshot.active.map(e=>e.match.physicalTable)).toEqual([1]);
  completeMockMatch(matchA.id,[{number:1,sideAScore:11,sideBScore:5}],'FINISHED',true);
  expect(assignMockEventMatch(state.eventId,matchB.id,4)).toBeNull();
  snapshot=getEventRuntimeSnapshot(eventControlState(state.eventId)!);
  expect(snapshot.active.map(e=>e.match.physicalTable)).toEqual([4]);
  expect(snapshot.active[0].match.table).toBe('Tisch 1');
  expect(unassignMockMatch(b,matchB.id)).toBe(true);
  expect(getEventRuntimeSnapshot(state).active).toEqual([]);
 });
 it('never merges names automatically and allows confirmed distinct namesakes',()=>{
  const {left,right,people}=setup();
  expect(eventPersonConflict(left,right,{})).toMatch(/Namensgleichheit/);
  const distinct=linkEventPeople(people,{},left.key,right.key,true);
  expect(eventPersonConflict(left,right,distinct)).toBeNull();
  const linked=linkEventPeople(people,{},left.key,right.key);
  expect(eventPersonConflict(left,right,linked)).toMatch(/anderen Spiel/);
 });
});
