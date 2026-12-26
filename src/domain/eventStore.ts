import {getEventRuntimeSnapshot,getMockRuntimeMatches} from '@/services/mockRuntime'
import {getAllMockTournaments} from '@/services/mockTournamentStore'
import {eventPeople,type EventPersonLinks} from './eventPeople'
import {saveEventControlState} from '@/services/eventControlState'
import {localTournamentStorage as store,flushPendingLocalTournamentWrites,runLocalEventBatch} from '@/services/localTournamentStorage'
import {events,books,EVENTS,INDEX} from '@/services/workspaceState'
import {arrangeBooks} from './matchNumbering'
import {validEventRoster,type EventRosterPerson} from '@/domain/eventRoster';
import { eventControlState } from '@/services/eventControlState';
import {reconcileEventVenue,validateEventVenue,type EventVenue} from '@/domain/eventVenue';
export interface TournamentEvent {
 id:string;revision:number;name:string;source:'local'|'online';ownerId:string|null;members:string[];capacity:number|null;venue?:EventVenue;cloud?:true;roster?:EventRosterPerson[];links?:EventPersonLinks;
}
export type EventDraft=Pick<TournamentEvent,'name'|'source'|'members'|'capacity'>&Partial<Pick<TournamentEvent,'id'|'revision'|'venue'|'cloud'|'roster'>>;
/** Existing memberships remain editable, including legacy shared memberships.
 * New memberships must be unique within the local or account-specific online catalog. */
export function occupiedEventMembers(events:TournamentEvent[],scope:Pick<TournamentEvent,'source'|'ownerId'> & {id?:string}):Set<string>{
 const own=new Set(events.find(e=>e.id===scope.id&&e.source===scope.source&&e.ownerId===scope.ownerId)?.members??[]);
 return new Set(events.filter(e=>e.id!==scope.id&&e.source===scope.source&&e.ownerId===scope.ownerId).flatMap(e=>e.members).filter(id=>!own.has(id)));
}
export function isValidTournamentEvent(value:unknown):value is TournamentEvent{
 if(!value||typeof value!=='object')return false;
 const e=value as TournamentEvent;
 return typeof e.id==='string'&&Number.isInteger(e.revision)&&e.revision>0&&typeof e.name==='string'&&e.name.trim().length>0&&e.name.length<=100
  &&(e.source==='local'?e.ownerId===null:e.source==='online'&&typeof e.ownerId==='string'&&!!e.ownerId)
  &&(e.cloud===undefined||e.cloud===true&&e.source==='online')
  &&Array.isArray(e.members)&&e.members.length<=500&&new Set(e.members).size===e.members.length&&e.members.every(id=>typeof id==='string'&&/^local-[a-zA-Z0-9-]{1,140}$/.test(id))
  &&(e.capacity===null||Number.isInteger(e.capacity)&&e.capacity>0&&e.capacity<=9999)
  &&(e.roster===undefined||e.source==='local'&&validEventRoster(e.roster))
  &&(e.venue===undefined||e.capacity===e.venue.tableCount&&validateEventVenue(e.venue,e.members).length===0);
}

export async function listEvents(ownerId:string|null){
 return events().filter(e=>e.source==='local'||e.ownerId===ownerId).sort((a,b)=>a.name.localeCompare(b.name,'de-DE'))
}
export function putEvents(rows:TournamentEvent[]){
 if(!rows.every(isValidTournamentEvent))throw Error('Ungültige Veranstaltung.')
 arrangeBooks(books(),rows.filter(e=>e.source==='local'),JSON.parse(store.getItem(INDEX)??'[]'))
 store.setItem(EVENTS,JSON.stringify(rows))
}
export function saveEventInTransaction(draft:EventDraft,ownerId:string|null){
 if(draft.cloud)throw new Error('Online-Veranstaltung muss in der Cloud gespeichert werden.');
 const live=draft.id?eventControlState(draft.id):undefined
 const candidate:TournamentEvent={id:draft.id??crypto.randomUUID(),revision:(draft.revision??0)+1,name:draft.name.trim(),source:draft.source,ownerId:draft.source==='online'?ownerId:null,members:[...draft.members],capacity:draft.capacity,...(draft.roster===undefined?{}:{roster:structuredClone(draft.roster)})};
 if(draft.venue!==undefined){
  const errors=validateEventVenue(draft.venue,[...new Set([...draft.members,...draft.venue.tables.map(t=>t.reservedFor).filter((id):id is string=>id!==null),...Object.keys(draft.venue.limits)])]);
  if(errors.length)throw new Error(errors[0]);
  candidate.venue=reconcileEventVenue(draft.venue,draft.members);candidate.capacity=candidate.venue.tableCount;
 }
 if(!isValidTournamentEvent(candidate))throw new Error('Bitte Name und gültige Spielflächenzahl prüfen.');

 const all=events(),old=all.find(e=>e.id===candidate.id)
 if(draft.id?(!old||old.revision!==draft.revision||old.ownerId!==candidate.ownerId||old.source!==candidate.source):!!old)throw Error('Veranstaltung wurde geändert. Bitte neu öffnen.')
 const occupied=occupiedEventMembers(all,candidate)
 if(candidate.members.some(id=>occupied.has(id)))throw Error('Mindestens ein Turnier gehört bereits zu einer anderen Veranstaltung.')
 const records=getAllMockTournaments().filter(t=>candidate.members.includes(t.id))
 const detached=books().find(b=>b.id===candidate.id)?.active.filter(id=>!candidate.members.includes(id))??[]
 if(detached.length){
   const names=getAllMockTournaments().filter(t=>detached.includes(t.id)).map(t=>t.name)
   throw Error('„'+names.join('“, „')+'“ kann wegen bereits vergebener Spielnummern nicht aus „'+candidate.name+'“ entfernt werden.')
 }
 const active=books().filter(b=>b.numberingActive&&(b.id===candidate.id||b.active.some(id=>candidate.members.includes(id))))
 if(active.length>1){
   const ids=active.flatMap(b=>b.active)
   const affected=records.filter(t=>ids.includes(t.id)&&!old?.members.includes(t.id)).map(t=>t.name)
   throw Error('Zuordnung zu „'+candidate.name+'“ nicht möglich. „'+affected.join('“, „')+'“ hat bereits verbindliche Spielnummern. Zwei aktive Nummernkreise dürfen nicht zusammengeführt werden.')
 }
 const links=live?.links??old?.links
 if(links){
  const keys=new Set(eventPeople(records).map(p=>p.key))
  candidate.links=Object.fromEntries(Object.entries(links).filter(([key])=>keys.has(key)))
 }
 if(live){
  if(!candidate.venue||!candidate.members.length)throw Error('Eine laufende Leitung benötigt Hallenplan und mindestens ein Turnier.')
  if(records.some(t=>!live.members.includes(t.id)&&getMockRuntimeMatches(t).some(m=>['LIVE','READY','CONFIRMATION'].includes(m.status)&&m.table.startsWith('Tisch '))))throw Error('Vor der Aufnahme bestehende Tischzuweisungen im Einzelturnier aufheben.')
  const next={...live,eventRevision:candidate.revision,members:candidate.members,venue:candidate.venue,links:candidate.links??{},priorities:Object.fromEntries(Object.entries(live.priorities).filter(([id])=>candidate.members.includes(id)))}
  const before=getEventRuntimeSnapshot(live),after=getEventRuntimeSnapshot(next)
  if(after.issues.length||before.active.some(a=>!after.active.some(b=>a.match.id===b.match.id&&a.match.physicalTable===b.match.physicalTable)))throw Error(after.issues[0]??'Belegte Tische und laufende Spiele müssen erhalten bleiben.')
  saveEventControlState(next)
 }
 putEvents([...all.filter(e=>e.id!==candidate.id),candidate])
 return candidate
}
export async function saveEvent(draft:EventDraft,ownerId:string|null){
 await flushPendingLocalTournamentWrites()
 const candidate=runLocalEventBatch(()=>saveEventInTransaction(draft,ownerId))
 await notifyEvents()
 return candidate
}
export async function notifyEvents(){
 await flushPendingLocalTournamentWrites()
 window.dispatchEvent(new Event('tournament-events-change'))
}
export function removeEventInTransaction(expected:TournamentEvent,ownerId:string|null){
 const all=events(),old=all.find(e=>e.id===expected.id)
 if(!old||old.cloud||old.revision!==expected.revision||old.source!==expected.source||old.ownerId!==expected.ownerId||(old.source==='online'&&old.ownerId!==ownerId)||eventControlState(old.id))throw Error('Veranstaltung geändert oder Leitung aktiv.')
 putEvents(all.filter(e=>e.id!==expected.id))
}
export async function deleteEvent(expected:TournamentEvent,ownerId:string|null){
 await flushPendingLocalTournamentWrites()
 runLocalEventBatch(()=>removeEventInTransaction(expected,ownerId))
 await notifyEvents()
}
export async function moveMember(id:string,from:TournamentEvent,to:TournamentEvent){
 await flushPendingLocalTournamentWrites()
 runLocalEventBatch(()=>{
   if(from.id===to.id||!from.members.includes(id)||from.source!=='local'||to.source!=='local')throw Error('Ungültige Zuordnung.')
   saveEventInTransaction({...from,members:from.members.filter(t=>t!==id)},null)
   saveEventInTransaction({...to,members:[...to.members,id]},null)
 })
 await notifyEvents()
}
