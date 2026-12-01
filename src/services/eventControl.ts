import {listEvents,type TournamentEvent} from '@/domain/eventStore';
import {validateEventVenue} from '@/domain/eventVenue';
import {eventControlForTournament,eventControlState,saveEventControlState,removeEventControlState,type EventControlState} from '@/services/eventControlState';
import {getAllMockTournaments,fillLocalEventPlaceholders,type EventPlaceholderRow} from '@/services/mockTournamentStore';
import {getMockRuntimeMatches,getEventRuntimeSnapshot,assignMockEventMatch,eventAssignmentReason} from '@/services/mockRuntime';
import {flushPendingLocalTournamentWrites,isRemoteTournamentStorage,getTournamentStorageError,runLocalEventBatch} from '@/services/localTournamentStorage';

export async function activateEventControl(event:TournamentEvent){
 await flushPendingLocalTournamentWrites();
 if(isRemoteTournamentStorage()||event.source!=='local'||!event.venue||validateEventVenue(event.venue,event.members).length)throw new Error('Ein gültiger lokaler Hallenplan ist erforderlich.');
 if(getTournamentStorageError())throw new Error(getTournamentStorageError());
 const persisted=(await listEvents(null)).find(e=>e.id===event.id);
 if(!persisted||persisted.revision!==event.revision)throw new Error('Veranstaltung wurde geändert. Bitte neu öffnen.');
 if(eventControlState(event.id))return;
 const tournaments=getAllMockTournaments().filter(t=>event.members.includes(t.id));
 if(tournaments.length!==event.members.length||tournaments.some(t=>eventControlForTournament(t.id)))throw new Error('Turnier fehlt oder wird bereits zentral gesteuert.');
 if(tournaments.some(t=>getMockRuntimeMatches(t).some(m=>['LIVE','READY','CONFIRMATION'].includes(m.status)&&m.table.startsWith('Tisch '))))throw new Error('Alle bisherigen Tischzuweisungen müssen zuerst aufgehoben oder beendet werden.');
 saveEventControlState({eventId:event.id,eventRevision:event.revision,members:[...event.members],venue:structuredClone(event.venue),links:{},priorities:{}});
 await flushPendingLocalTournamentWrites();
}
export async function deactivateEventControl(id:string){
 await flushPendingLocalTournamentWrites();
 const state=eventControlState(id);if(!state)return;
 if(getEventRuntimeSnapshot(state).active.length)throw new Error('Zuerst alle laufenden Tischzuweisungen beenden oder aufheben.');
 removeEventControlState(id);await flushPendingLocalTournamentWrites();
}
export async function updateEventControl(state:EventControlState){
 saveEventControlState(state);await flushPendingLocalTournamentWrites();
}
/** Re-evaluate the authoritative working snapshot after every assignment.
 * Priority first; prefer dedicated tables before flexible tables. */
export async function autoAssignEvent(eventId:string){
 await flushPendingLocalTournamentWrites();
 let count=0;
 const initial=eventControlState(eventId);if(!initial)throw new Error('Zentrale Leitung nicht aktiv.');
 runLocalEventBatch(()=>{for(let i=0;i<initial.venue.tableCount;i++){
  const state=eventControlState(eventId)!;
  const snap=getEventRuntimeSnapshot(state);
  if(snap.issues.length)throw new Error(snap.issues[0]);
  const queue=[...snap.waiting].sort((a,b)=>(state.priorities[b.tournament.id]??0)-(state.priorities[a.tournament.id]??0)||Number(!!b.match.startedAt)-Number(!!a.match.startedAt));
  let assigned=false;
  for(const entry of queue){
   const tables=[...state.venue.tables].sort((a,b)=>Number(b.reservedFor===entry.tournament.id)-Number(a.reservedFor===entry.tournament.id)||a.number-b.number);
   const target=tables.find(t=>!eventAssignmentReason(state,snap,entry,t.number));
   if(target&&!assignMockEventMatch(eventId,entry.match.id,target.number)){count++;assigned=true;break;}
  }
  if(!assigned)break;
 }});
 await flushPendingLocalTournamentWrites();
 return count;
}

export async function fillEventPlaceholders(event:TournamentEvent,target:number,expected:readonly EventPlaceholderRow[]){
 if(event.source!=='local')throw new Error('Platzhalter sind nur für lokale Veranstaltungen verfügbar.');
 const latest=(await listEvents(null)).find(e=>e.id===event.id);
 if(!latest||latest.revision!==event.revision)throw new Error('Veranstaltung wurde geändert. Bitte neu öffnen.');
 return fillLocalEventPlaceholders(latest.members,target,expected);
}
