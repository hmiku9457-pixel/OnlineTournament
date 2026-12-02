import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {createMockTournament} from '@/services/mockTournamentStore';
import {captureLocalTournamentBatch,mergeLocalTournamentBackups} from '@/services/localTournamentStorage';
import {validateEventBackup} from '@/services/eventBackup';
import {createEventVenue} from '@/domain/eventVenue';
const data=new Map<string,string>();
beforeEach(()=>{data.clear();vi.stubGlobal('window',Object.assign(new EventTarget(),{localStorage:{get length(){return data.size;},key:(i:number)=>[...data.keys()][i]??null,getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>data.set(k,String(v)),removeItem:(k:string)=>data.delete(k)}}));vi.stubGlobal('CustomEvent',class<T> extends Event{detail:T;constructor(type:string,init?:CustomEventInit<T>){super(type);this.detail=init?.detail as T;}});});
afterEach(()=>vi.unstubAllGlobals());
function make(name:string){return createMockTournament({name,sport:'table_tennis',discipline:'SINGLES',tables:2,minimumMatches:1,estimatedDurationMinutes:45,participantNames:['A Eins','B Zwei','C Drei','D Vier'],phases:[{type:'ROUND_ROBIN',label:'Liga',bestOf:1,entrantCount:4,groupCount:1,swissRounds:1,knockoutBestOf:[]}]});}
function fixture(){
 const a=make('A'),b=make('B'),members=[a.id,b.id],venue=createEventVenue(4);
 const event={id:'event-backup',revision:2,name:'Veranstaltung',source:'local' as const,ownerId:null,members,capacity:4,venue};
 const control={eventId:event.id,eventRevision:2,members,venue,links:{},priorities:{[a.id]:1}};
 return {format:'online-tournament-event',version:1,exportedAt:new Date().toISOString(),event,control,tournaments:captureLocalTournamentBatch(members)};
}
describe('event backup envelope and atomic tournament merge',()=>{
 it('validates complete scope and rejects missing or duplicate members',()=>{
  const backup=fixture();
  expect(validateEventBackup(backup).tournaments).toHaveLength(2);
  expect(()=>validateEventBackup({...backup,tournaments:[backup.tournaments[0],backup.tournaments[0]]})).toThrow(/überein/);
  expect(()=>validateEventBackup({...backup,control:{...backup.control,eventRevision:99}})).toThrow(/Hallenplan/);
 });
 it('restores all records together and rejects existing IDs without a write',()=>{
  const backup=validateEventBackup(fixture()),before=[...data];
  expect(()=>mergeLocalTournamentBackups(backup.tournaments)).toThrow(/bereits lokal/);
  expect([...data]).toEqual(before);
  data.clear();
  expect(mergeLocalTournamentBackups(backup.tournaments)).toEqual(backup.event.members);
  const restored=captureLocalTournamentBatch(backup.event.members);
  expect(restored.map(t=>t.entries)).toEqual(backup.tournaments.map(t=>t.entries));
 });
});
