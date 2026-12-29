import {eventPreview,projectionData} from '@/services/projectionData';
import {displayTable} from '@/domain/displayTable';
import {reviewAll} from './reviewAll';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {createMockTournament,updateMockTournamentStatus,getAllMockTournaments} from '@/services/mockTournamentStore';
import {startFirstStage,getPhaseLifecycle} from '@/services/mockPhaseLifecycle';
import {assignMockEventMatch,assignMockMatchToTable,completeMockMatch,getEventRuntimeSnapshot,getMockRuntimeMatches,unassignMockMatch,getMockQueueAssignableTables,moveMockMatchToTable,getPendingMockApproval,withdrawMockParticipant} from '@/services/mockRuntime';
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
  expect(getMockQueueAssignableTables(a).get(matchA.id)).toEqual(['Tisch 1','Tisch 2','Tisch 4']);
  expect(assignMockMatchToTable(b,matchB.id,'Tisch 1')).toBe(false);
  expect(assignMockEventMatch(state.eventId,matchB.id,1)).toMatch(/reserviert/);
  expect(assignMockEventMatch(state.eventId,matchB.id,3)).toMatch(/gesperrt/);
  expect(assignMockMatchToTable(a,matchA.id,'Tisch 1')).toBe(true);
  expect(assignMockEventMatch(state.eventId,matchB.id,1)).not.toBeNull();
  expect(assignMockEventMatch(state.eventId,matchB.id,2)).toMatch(/anderen Spiel/);
  expect(assignMockMatchToTable(b,matchB.id,'Tisch 2')).toBe(false);
  expect(moveMockMatchToTable(a,matchA.id,'Tisch 3')).toBe(false);
  expect(moveMockMatchToTable(a,matchA.id,'Tisch 4')).toBe(true);
  expect(moveMockMatchToTable(a,matchA.id,'Tisch 1')).toBe(true);
  const disjoint=getMockRuntimeMatches(a).find(m=>m.id!==matchA.id&&![m.sideA,m.sideB].some(n=>[matchA.sideA,matchA.sideB].includes(n)))!;
  expect(assignMockEventMatch(state.eventId,disjoint.id,4)).toMatch(/kontingent/);
  let snapshot=getEventRuntimeSnapshot(eventControlState(state.eventId)!);
  expect(snapshot.issues).toEqual([]);expect(snapshot.active.map(e=>e.match.physicalTable)).toEqual([1]);
  completeMockMatch(matchA.id,[{number:1,sideAScore:11,sideBScore:5}],'FINISHED',true);
  expect(assignMockMatchToTable(b,matchB.id,'Tisch 4')).toBe(true);
  snapshot=getEventRuntimeSnapshot(eventControlState(state.eventId)!);
  expect(snapshot.active.map(e=>e.match.physicalTable)).toEqual([4]);
  expect(snapshot.active[0].match.table).toBe('Tisch 1');
  expect(displayTable(snapshot.active[0].match)).toBe('Tisch 4');
  expect(moveMockMatchToTable(b,matchB.id,'Tisch 2')).toBe(true);
  expect(displayTable(getMockRuntimeMatches(b)[0])).toBe('Tisch 2');
  expect(displayTable({eventId:'test',table:'Tisch 1'})).toBe('Spielort ungeklärt');
  expect(displayTable({table:'Tisch 1'})).toBe('Tisch 1');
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

describe('six-competition local event rehearsal',()=>{
 it('runs six parallel competitions through the shared queue and explicit approvals',()=>{
  const competitions=Array.from({length:6},(_,i)=>running('Wettbewerb '+(i+1),Array.from({length:4},(_,j)=>'Test '+(i+1)+' Spieler '+(j+1))));
  const venue=createEventVenue(6);
  venue.tables[0].reservedFor=competitions[0].id;
  venue.tables[5].blocked=true;
  competitions.forEach(t=>venue.limits[t.id]=1);
  const state:EventControlState={eventId:'rehearsal',eventRevision:1,members:competitions.map(t=>t.id),venue,links:{},priorities:{}};
  saveEventControlState(state);
  let played=0,peak=0;
  // Paused competitions must not obtain a new table; resume explicitly.
  updateMockTournamentStatus(competitions[5].id,'PAUSED');
  expect(getMockQueueAssignableTables(competitions[5]).values().next().value??[]).toEqual([]);
  updateMockTournamentStatus(competitions[5].id,'RUNNING');
  // Exercise an actual withdrawal, including its already scheduled walkovers.
  expect(withdrawMockParticipant(competitions[4],competitions[4].participantNames![3])).toBe(true);
  for(let turn=0;turn<100;turn++){
   const snapshot=getEventRuntimeSnapshot(state);
   expect(snapshot.issues).toEqual([]);
   for(const e of snapshot.waiting){
    const tables=getMockQueueAssignableTables(e.tournament).get(e.match.id)??[];
    if(tables.length)expect(assignMockMatchToTable(e.tournament,e.match.id,tables[0])).toBe(true);
   }
   const active=getEventRuntimeSnapshot(state).active;
   peak=Math.max(peak,active.length);
   expect(active.length).toBeLessThanOrEqual(5);
   expect(new Set(active.map(e=>e.match.physicalTable)).size).toBe(active.length);
   expect(new Set(active.map(e=>e.tournament.id)).size).toBe(active.length);
   expect(active.every(e=>e.match.physicalTable!==6&&(e.match.physicalTable!==1||e.tournament.id===competitions[0].id))).toBe(true);
   for(const e of active){completeMockMatch(e.match.id,[{number:1,sideAScore:11,sideBScore:5}],'FINISHED',true);played++;}
   for(const competition of getAllMockTournaments().filter(t=>state.members.includes(t.id))){
    if(getPendingMockApproval(competition))expect(reviewAll(competition)).not.toBeNull();
   }
   if(getAllMockTournaments().filter(t=>state.members.includes(t.id)).every(t=>t.status==='FINISHED'))break;
   expect(active.length).toBeGreaterThan(0);
  }
  expect(peak).toBe(5);
  expect(played).toBe(33);
  for(const competition of getAllMockTournaments().filter(t=>state.members.includes(t.id))){
   expect(competition.status).toBe('FINISHED');
   expect(getPhaseLifecycle(competition).stageCompletedAt?.[competition.stages[0].id]).toBeTruthy();
  }
  expect(getEventRuntimeSnapshot(state).active).toEqual([]);
 });
});

describe('EP6.3 – Projektion der nächsten Spiele',()=>{
 it('berücksichtigt Reihenfolge, Kontingent, Doppelpartner und gesperrte Tische',()=>{
   const {a,b,state}=setup();
   state.priorities[b.id]=2;
   const pending=eventPreview(state);
   expect(pending[0].id).toBe(b.id);
   const one=pending.find(e=>e.id===a.id&&[e.match.sideA,e.match.sideB].includes('Anna A'))!;
   expect(assignMockEventMatch(state.eventId,one.match.id,1)).toBeNull();
   expect(eventPreview(state)).toEqual([]);
   expect(eventPreview({...state,venue:{...state.venue,tables:state.venue.tables.map(t=>({...t,blocked:true}))}})).toEqual([]);
 });
 it('zeigt bei widersprüchlichem Hallenstand keine Zuweisung und keine Vorschau',()=>{
   const {a,b,state}=setup();
   const upcoming=eventPreview(state);
   expect(upcoming.length).toBeGreaterThan(0);
   const model=projectionData({name:'Test',ids:state.members,competitions:[a,b],layout:state.venue.layout,entries:new Map([[1,upcoming[0]]]),blocked:new Set(),valid:false,upcoming});
   expect(model.upcoming).toHaveLength(0);
   expect(model.hall?.some(cell=>'game' in cell&&cell.game)).toBe(false);
   expect(model.tables).toHaveLength(2);
   expect(model.tables[0].players.map(p=>p.rank)).toEqual([1,1,1,1]);
 });
});
