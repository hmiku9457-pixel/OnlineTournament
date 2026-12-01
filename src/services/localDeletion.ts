import {listEvents,deleteEvent,type TournamentEvent} from '@/domain/eventStore';
import {eventControlForTournament,eventControlState} from '@/services/eventControlState';
import {getAllMockTournaments} from '@/services/mockTournamentStore';
import {deleteLocalTournamentRecords,flushPendingLocalTournamentWrites,isRemoteTournamentStorage,getTournamentStorageError} from '@/services/localTournamentStorage';

export async function deleteSingleLocalTournament(id:string){
 await flushPendingLocalTournamentWrites();
 if(eventControlForTournament(id))throw new Error('Bitte zuerst die zentrale Veranstaltungsleitung beenden.');
 const linked=(await listEvents(null)).filter(e=>e.source==='local'&&e.members.includes(id));
 if(linked.length)throw new Error('Das Turnier gehört zu '+linked.map(e=>e.name).join(', ')+'. Bitte zuerst die Zuordnung entfernen oder die Veranstaltung mit ihren Turnieren löschen.');
 await deleteLocalTournamentRecords([id]);
}
export async function deleteStoredEvent(event:TournamentEvent,ownerId:string|null,includeTournaments:boolean){
 await flushPendingLocalTournamentWrites();
 if(eventControlState(event.id))throw new Error('Bitte zuerst die zentrale Leitung beenden.');
 if(includeTournaments){
  if(event.source!=='local'||isRemoteTournamentStorage()||getTournamentStorageError())throw new Error('Nur intakte lokale Turnierdaten können zusammen gelöscht werden.');
  const ids=new Set(event.members);
  const all=getAllMockTournaments();
  if(event.members.some(id=>!all.some(t=>t.id===id)||eventControlForTournament(id)))throw new Error('Mindestens ein Turnier fehlt oder wird zentral gesteuert.');
  const others=(await listEvents(null)).filter(e=>e.source==='local'&&e.id!==event.id&&e.members.some(id=>ids.has(id)));
  if(others.length)throw new Error('Turniere sind noch anderen Veranstaltungen zugeordnet: '+others.map(e=>e.name).join(', ')+'.');
 }
 await deleteEvent(event,ownerId);
 if(includeTournaments){
  try{
   const linked=(await listEvents(null)).filter(e=>e.source==='local'&&e.members.some(id=>event.members.includes(id)));
   if(linked.length||event.members.some(id=>eventControlForTournament(id)))throw new Error('Turnierzuordnungen haben sich geändert.');
   await deleteLocalTournamentRecords(event.members);
  }catch(e){throw new Error('Die Veranstaltung wurde gelöscht. Die Turniere konnten nicht vollständig gelöscht werden; bitte unter Lokale Turniere prüfen. '+(e instanceof Error?e.message:''));}
 }
}
