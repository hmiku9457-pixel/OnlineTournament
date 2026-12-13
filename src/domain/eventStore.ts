import {validEventRoster,type EventRosterPerson} from '@/domain/eventRoster';
import { eventControlState } from '@/services/eventControlState';
import {reconcileEventVenue,validateEventVenue,type EventVenue} from '@/domain/eventVenue';
export interface TournamentEvent {
 id:string;revision:number;name:string;source:'local'|'online';ownerId:string|null;members:string[];capacity:number|null;venue?:EventVenue;cloud?:true;roster?:EventRosterPerson[];
}
export type EventDraft=Pick<TournamentEvent,'name'|'source'|'members'|'capacity'>&Partial<Pick<TournamentEvent,'id'|'revision'|'venue'|'cloud'|'roster'>>;
/** Existing memberships remain editable, including legacy shared memberships.
 * New memberships must be unique within the local or account-specific online catalog. */
export function occupiedEventMembers(events:TournamentEvent[],scope:Pick<TournamentEvent,'source'|'ownerId'> & {id?:string}):Set<string>{
 const own=new Set(events.find(e=>e.id===scope.id&&e.source===scope.source&&e.ownerId===scope.ownerId)?.members??[]);
 return new Set(events.filter(e=>e.id!==scope.id&&e.source===scope.source&&e.ownerId===scope.ownerId).flatMap(e=>e.members).filter(id=>!own.has(id)));
}
const DB='online-tournament:events:v1',STORE='events';
function open():Promise<IDBDatabase>{
 return new Promise((resolve,reject)=>{
  const req=indexedDB.open(DB,1);req.onupgradeneeded=()=>req.result.createObjectStore(STORE,{keyPath:'id'});
  req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);req.onblocked=()=>reject(new Error('Veranstaltungsspeicher blockiert.'));
 });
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
export async function listEvents(ownerId:string|null):Promise<TournamentEvent[]>{
 const db=await open();
 try{return await new Promise((resolve,reject)=>{
  const tx=db.transaction(STORE,'readonly'),req=tx.objectStore(STORE).getAll();let rows:TournamentEvent[]=[];
  req.onsuccess=()=>{rows=req.result.filter(isValidTournamentEvent).filter(e=>e.source==='local'||e.ownerId===ownerId).sort((a,b)=>a.name.localeCompare(b.name,'de-DE'));};
  tx.oncomplete=()=>resolve(rows);tx.onerror=tx.onabort=()=>reject(tx.error??new Error('Veranstaltungen konnten nicht geladen werden.'));
 });}finally{db.close();}
}
export async function saveEvent(draft:EventDraft,ownerId:string|null):Promise<TournamentEvent>{
 if(draft.cloud)throw new Error('Online-Veranstaltung muss in der Cloud gespeichert werden.');
 if(draft.id&&eventControlState(draft.id))throw new Error('Zentrale Leitung zuerst beenden, bevor die Veranstaltung oder der Hallenplan geändert wird.');
 const candidate:TournamentEvent={id:draft.id??crypto.randomUUID(),revision:(draft.revision??0)+1,name:draft.name.trim(),source:draft.source,ownerId:draft.source==='online'?ownerId:null,members:[...draft.members],capacity:draft.capacity,...(draft.roster===undefined?{}:{roster:structuredClone(draft.roster)})};
 if(draft.venue!==undefined){
  const errors=validateEventVenue(draft.venue,[...new Set([...draft.members,...draft.venue.tables.map(t=>t.reservedFor).filter((id):id is string=>id!==null),...Object.keys(draft.venue.limits)])]);
  if(errors.length)throw new Error(errors[0]);
  candidate.venue=reconcileEventVenue(draft.venue,draft.members);candidate.capacity=candidate.venue.tableCount;
 }
 if(!isValidTournamentEvent(candidate))throw new Error('Bitte Name und gültige Spielflächenzahl prüfen.');
 const db=await open();
 try{return await new Promise((resolve,reject)=>{
  const tx=db.transaction(STORE,'readwrite'),store=tx.objectStore(STORE),req=store.getAll();
  let conflict='';
  req.onsuccess=()=>{
   const old=req.result.find((row:unknown)=>!!row&&typeof row==='object'&&'id' in row&&row.id===candidate.id);
   if(draft.id?(!isValidTournamentEvent(old)||old.revision!==draft.revision||old.ownerId!==candidate.ownerId||old.source!==candidate.source):!!old){conflict='Veranstaltung wurde geändert. Bitte neu öffnen.';tx.abort();return;}
   const occupied=occupiedEventMembers(req.result.filter(isValidTournamentEvent),candidate);
   if(candidate.members.some(id=>occupied.has(id))){conflict='Mindestens ein Turnier gehört bereits zu einer anderen Veranstaltung. Bitte die Zuordnung prüfen.';tx.abort();return;}
   store.put(candidate);
  };
  tx.oncomplete=()=>{resolve(candidate);if(typeof window!=='undefined')window.dispatchEvent(new Event('tournament-events-change'));};tx.onerror=tx.onabort=()=>reject(conflict?new Error(conflict):tx.error??new Error('Veranstaltung konnte nicht gespeichert werden.'));
 });}finally{db.close();}
}

/** Revision-checked removal of a browser-local event record. The caller
 * decides separately whether to remove its tournaments. */
export async function deleteEvent(expected:TournamentEvent,ownerId:string|null):Promise<void>{
 if(expected.cloud)throw new Error('Online-Veranstaltung muss in der Cloud gelöscht werden.');
 if(eventControlState(expected.id))throw new Error('Bitte zuerst die zentrale Leitung beenden.');
 const db=await open();
 try{await new Promise<void>((resolve,reject)=>{
  const tx=db.transaction(STORE,'readwrite'),store=tx.objectStore(STORE),req=store.get(expected.id);
  let conflict='';
  req.onsuccess=()=>{
   const old:unknown=req.result;
   if(!isValidTournamentEvent(old)||old.revision!==expected.revision||old.source!==expected.source||old.ownerId!==expected.ownerId||(old.source==='online'&&old.ownerId!==ownerId)||eventControlState(expected.id)){
    conflict='Veranstaltung wurde geändert oder wird zentral gesteuert. Bitte neu öffnen.';tx.abort();return;
   }
   store.delete(expected.id);
  };
  tx.oncomplete=()=>{resolve();window.dispatchEvent(new Event('tournament-events-change'));};
  tx.onerror=tx.onabort=()=>reject(new Error(conflict||'Veranstaltung konnte nicht gelöscht werden.'));
 });}finally{db.close();}
}

/** Restore the exact event identity/revision without overwriting existing
 * records. An identical record permits an idempotent retry of the journal. */
export async function restoreExactLocalEvent(event:TournamentEvent):Promise<void>{
 if(!isValidTournamentEvent(event)||event.source!=='local')throw new Error('Ungültige lokale Veranstaltungssicherung.');
 const db=await open();
 try{await new Promise<void>((resolve,reject)=>{
  const tx=db.transaction(STORE,'readwrite'),store=tx.objectStore(STORE),req=store.getAll();let failure='';
  req.onsuccess=()=>{
   const all=req.result.filter(isValidTournamentEvent),old=all.find(e=>e.id===event.id);
   if(old){if(JSON.stringify(old)===JSON.stringify(event))return;failure='Veranstaltungs-ID bereits vergeben; keine Daten überschrieben.';tx.abort();return;}
   if(all.some(e=>e.source==='local'&&e.members.some(id=>event.members.includes(id)))){failure='Ein gesichertes Turnier ist bereits einer anderen Veranstaltung zugeordnet.';tx.abort();return;}
   store.put(event);
  };
  tx.oncomplete=()=>{resolve();window.dispatchEvent(new Event('tournament-events-change'));};
  tx.onabort=tx.onerror=()=>reject(new Error(failure||'Veranstaltung konnte nicht wiederhergestellt werden.'));
 });}finally{db.close();}
}
