import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {createMockTournament,updateMockTournamentStatus,getAllMockTournaments,localEventPlaceholderPlan,fillLocalEventPlaceholders} from '@/services/mockTournamentStore';
import {startFirstStage} from '@/services/mockPhaseLifecycle';
import {assignMockEventMatch,assignMockMatchToTable,completeMockMatch,getEventRuntimeSnapshot,getMockRuntimeMatches,unassignMockMatch} from '@/services/mockRuntime';
import {createEventVenue} from '@/domain/eventVenue';
import {eventPeople,eventPersonConflict,linkEventPeople,eventIdentityQuestions,eventPersonRelation,type EventPerson} from '@/domain/eventPeople';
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

describe('guided duplicate identity comparisons',()=>{
 const people:EventPerson[]=['a','b','c','d'].map(key=>({key,tournamentId:key,tournamentName:'Wettbewerb '+key,name:'Anna A'}));
 const [a,b,c,d]=people;
 it('discovers normalized name matches without merging anyone',()=>{
  const questions=eventIdentityQuestions([{...a,name:' ANNA  A '},b,{...c,name:'Andere Person'}],{});
  expect(questions).toHaveLength(1);
  expect(questions[0].a.key).toBe('a');
  expect(questions[0].b.key).toBe('b');
 });
 it('recognizes transitive confirmations and asks only remaining comparisons',()=>{
  let links=linkEventPeople(people,{},'a','b');
  expect(eventIdentityQuestions(people,links)).toHaveLength(3);
  links=linkEventPeople(people,links,'b','c');
  expect(eventPersonRelation(a,c,links)).toBe('same');
  expect(eventIdentityQuestions(people,links)).toHaveLength(1);
  links=linkEventPeople(people,links,'a','d',true);
  expect(eventIdentityQuestions(people,links)).toEqual([]);
  expect(eventPersonRelation(c,d,links)).toBe('different');
  expect(()=>linkEventPeople(people,links,'c','d')).toThrow();
 });
 it('does not infer differences from unrelated pair answers',()=>{
  let links=linkEventPeople(people,{},'a','b',true);
  links=linkEventPeople(people,links,'c','d',true);
  expect(eventIdentityQuestions(people,links)).toHaveLength(4);
  expect(eventPersonConflict(a,c,links)).toMatch(/Namensgleichheit/);
  links=linkEventPeople(people,links,'a','c');
  expect(eventPersonRelation(a,d,links)).toBe('different');
  expect(eventPersonRelation(b,c,links)).toBe('different');
  expect(eventPersonRelation(b,d,links)).toBe('unknown');
  expect(eventIdentityQuestions(people,links)).toHaveLength(1);
 });
 it('rechecks legacy unrelated identities rather than assuming different people',()=>{
  const legacy={a:{identity:'old-a',nameKey:'anna a'},b:{identity:'old-b',nameKey:'anna a'}};
  expect(eventIdentityQuestions([a,b],legacy)).toHaveLength(1);
  expect(eventPersonConflict(a,b,legacy)).toMatch(/Namensgleichheit/);
 });
 it('includes individual doubles partners in the guided questions',()=>{
  const {left,right,people:roster}=setup();
  const questions=eventIdentityQuestions(roster,{});
  expect(questions).toHaveLength(1);
  expect(new Set([questions[0].a.key,questions[0].b.key])).toEqual(new Set([left.key,right.key]));
  expect(right.entryName).toContain(' / ');
 });
});

describe('bulk event placeholder participants',()=>{
 function ready(name:string,names:string[],discipline:'SINGLES'|'DOUBLES'='SINGLES'){
  return createMockTournament({name,sport:'table_tennis',discipline,tables:2,minimumMatches:1,participantNames:names,estimatedDurationMinutes:45,phases:[{type:'ROUND_ROBIN',label:'Liga',bestOf:1,entrantCount:names.length,groupCount:1,swissRounds:1,knockoutBestOf:[]}]});
 }
 it('fills independent tournaments, preserves existing entrants and skips started tournaments',async()=>{
  const a=ready('Einzel Platzhalter',['Anna A','Testspieler 001']);
  const b=ready('Doppel Platzhalter',['Berta B / Cora C','Dora D / Edda E'],'DOUBLES');
  const c=running('Laufend',['Fritz F','Gustav G']);
  const other=ready('Nicht zugeordnet',['Hanna H','Ida I']);
  const ids=[a.id,b.id,c.id];
  const preview=localEventPlaceholderPlan(ids,4);
  expect(preview.map(r=>r.add)).toEqual([2,2,0]);
  expect(preview[2].reason).toMatch(/gestartet/);
  expect(await fillLocalEventPlaceholders(ids,4,preview)).toBe(4);
  const rows=getAllMockTournaments();
  const aa=rows.find(t=>t.id===a.id)!,bb=rows.find(t=>t.id===b.id)!;
  expect(aa.participantNames?.slice(0,2)).toEqual(a.participantNames);
  expect(bb.participantNames?.slice(0,2)).toEqual(b.participantNames);
  expect(aa.participants).toBe(4);expect(bb.participants).toBe(4);
  const generated=[...(aa.participantNames??[]).slice(2),...(bb.participantNames??[]).slice(2).flatMap(name=>name.split(' / '))];
  expect(generated).toHaveLength(6);expect(new Set(generated).size).toBe(6);
  expect(generated).not.toContain('Testspieler 001');
  expect((bb.participantNames??[]).slice(2).every(name=>name.split(' / ').length===2)).toBe(true);
  for(const name of a.participantNames??[]){expect(aa.participantIds?.[name]).toBe(a.participantIds?.[name]);expect(aa.participantCodes?.[name]).toBe(a.participantCodes?.[name]);}
  expect(rows.find(t=>t.id===c.id)).toEqual(c);expect(rows.find(t=>t.id===other.id)).toEqual(other);
  expect(await fillLocalEventPlaceholders(ids,4,localEventPlaceholderPlan(ids,4))).toBe(0);
  await expect(fillLocalEventPlaceholders(ids,4,preview)).rejects.toThrow(/Teilnehmerbestand/);
 });
});
