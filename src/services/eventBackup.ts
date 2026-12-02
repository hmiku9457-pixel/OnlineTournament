import {listEvents,isValidTournamentEvent,restoreExactLocalEvent,type TournamentEvent} from '@/domain/eventStore';
import {eventControlState,eventControlStates,eventConfigMatches,saveEventControlState,type EventControlState} from '@/services/eventControlState';
import {eventPeople,eventPersonConflict,eventSidePeople} from '@/domain/eventPeople';
import {captureLocalTournamentBatch,mergeLocalTournamentBackups,validateTournamentBackup,backupTournamentRecord,flushPendingLocalTournamentWrites,localTournamentStorage,isRemoteTournamentStorage,runLocalEventBatch,type TournamentBackup} from '@/services/localTournamentStorage';
import {getEventRuntimeSnapshot} from '@/services/mockRuntime';
import {getAllMockTournaments} from '@/services/mockTournamentStore';
const JOURNAL='online-tournament:event-restore:v1';
export interface EventBackup {format:'online-tournament-event';version:1;exportedAt:string;event:TournamentEvent;control:EventControlState|null;tournaments:TournamentBackup[]}
function object(v:unknown):v is Record<string,unknown>{return !!v&&typeof v==='object'&&!Array.isArray(v);}
function validateControl(value:unknown,event:TournamentEvent,tournaments:TournamentBackup[]):EventControlState|null{
 if(value===null)return null;
 if(!object(value)||value.eventId!==event.id||value.eventRevision!==event.revision||!Array.isArray(value.members)||JSON.stringify(value.members)!==JSON.stringify(event.members)||!event.venue||JSON.stringify(value.venue)!==JSON.stringify(event.venue)||!object(value.links)||!object(value.priorities))throw new Error('Veranstaltungsleitung passt nicht zum Hallenplan.');
 const people=new Set(eventPeople(tournaments.map(backupTournamentRecord)).map(p=>p.key));
 for(const [key,link] of Object.entries(value.links)){
  if(!people.has(key)||!object(link)||typeof link.identity!=='string'||!link.identity||typeof link.nameKey!=='string'||(link.distinctIdentities!==undefined&&(!Array.isArray(link.distinctIdentities)||!link.distinctIdentities.every(x=>typeof x==='string'))))throw new Error('Ungültige Teilnehmerverknüpfungen.');
 }
 if(Object.entries(value.priorities).some(([id,n])=>!event.members.includes(id)||![-1,0,1].includes(n as number)))throw new Error('Ungültige Wettbewerbspriorität.');
 return value as unknown as EventControlState;
}
export function validateEventBackup(input:unknown):EventBackup{
 if(!object(input)||input.format!=='online-tournament-event'||input.version!==1||typeof input.exportedAt!=='string'||!Number.isFinite(Date.parse(input.exportedAt))||!isValidTournamentEvent(input.event)||input.event.source!=='local'||!Array.isArray(input.tournaments)||input.tournaments.length!==input.event.members.length)throw new Error('Ungültiges oder unvollständiges Veranstaltungs-Sicherungsformat.');
 const event=input.event,tournaments=input.tournaments.map(validateTournamentBackup);
 const ids=tournaments.map(b=>b.tournamentId);
 if(new Set(ids).size!==ids.length||event.members.some(id=>!ids.includes(id)))throw new Error('Veranstaltung und Turniersicherungen stimmen nicht überein.');
 return {format:'online-tournament-event',version:1,exportedAt:input.exportedAt,event,control:validateControl(input.control,event,tournaments),tournaments};
}
export async function captureEventBackup(id:string):Promise<EventBackup>{
 const event=(await listEvents(null)).find(e=>e.id===id&&e.source==='local');
 if(!event)throw new Error('Lokale Veranstaltung fehlt.');
 await flushPendingLocalTournamentWrites();
 const tournaments=captureLocalTournamentBatch(event.members);
 const control=eventControlState(id)??null;
 const result=validateEventBackup({format:'online-tournament-event',version:1,exportedAt:new Date().toISOString(),event,control,tournaments});
 const latest=(await listEvents(null)).find(e=>e.id===id);
 if(!latest||latest.revision!==event.revision)throw new Error('Veranstaltung wurde beim Sichern geändert. Bitte erneut versuchen.');
 return result;
}
export function pendingEventRestore():TournamentEvent|null{
 if(isRemoteTournamentStorage())return null;
 const raw=localTournamentStorage.getItem(JOURNAL);
 if(!raw)return null;
 const value:unknown=JSON.parse(raw);
 if(!isValidTournamentEvent(value)||value.source!=='local')throw new Error('Wiederherstellungsjournal beschädigt.');
 return value;
}
export async function finishPendingEventRestore():Promise<string>{
 await flushPendingLocalTournamentWrites();
 const event=pendingEventRestore();if(!event)throw new Error('Keine ausstehende Veranstaltungswiederherstellung.');
 if(event.members.some(id=>!getAllMockTournaments().some(t=>t.id===id)))throw new Error('Wiederhergestellte Turniere fehlen. Sicherungsdatei aufbewahren und Speicher prüfen.');
 const control=eventControlState(event.id);
 if(control&&!eventConfigMatches(event,control))throw new Error('Wiederhergestellter Leitungszustand stimmt nicht überein.');
 await restoreExactLocalEvent(event);
 await flushPendingLocalTournamentWrites();
 if(pendingEventRestore()?.id!==event.id)throw new Error('Wiederherstellung wurde zwischenzeitlich geändert.');
 localTournamentStorage.removeItem(JOURNAL);
 await flushPendingLocalTournamentWrites();
 window.dispatchEvent(new Event('tournament-canonical-refresh'));
 window.dispatchEvent(new Event('tournament-events-change'));
 return event.id;
}
export async function restoreEventBackup(input:unknown):Promise<string>{
 const backup=validateEventBackup(input),event=backup.event;
 await flushPendingLocalTournamentWrites();
 if(isRemoteTournamentStorage()||pendingEventRestore())throw new Error('Eine andere Wiederherstellung oder ein Online-Arbeitsbereich ist aktiv.');
 const events=await listEvents(null);
 if(events.some(e=>e.id===event.id||(e.source==='local'&&e.members.some(id=>event.members.includes(id)))))throw new Error('Veranstaltung oder Zuordnung bereits vorhanden. Nichts wird überschrieben.');
 await flushPendingLocalTournamentWrites();
 runLocalEventBatch(()=>{
  if(pendingEventRestore()||eventControlStates().some(s=>s.eventId===event.id||s.members.some(id=>event.members.includes(id))))throw new Error('Veranstaltungsleitung oder Wiederherstellung bereits vorhanden.');
  mergeLocalTournamentBackups(backup.tournaments);
  if(backup.control){
   saveEventControlState(backup.control);
   const snapshot=getEventRuntimeSnapshot(backup.control);
   if(snapshot.issues.length)throw new Error(snapshot.issues[0]);
   for(let i=0;i<snapshot.active.length;i++)for(let j=i+1;j<snapshot.active.length;j++){
    const a=snapshot.active[i],b=snapshot.active[j];
    for(const x of [...eventSidePeople(a.tournament,a.match.sideA),...eventSidePeople(a.tournament,a.match.sideB)])for(const y of [...eventSidePeople(b.tournament,b.match.sideA),...eventSidePeople(b.tournament,b.match.sideB)]){
     if(eventPersonConflict(x,y,backup.control.links))throw new Error('Teilnehmerkonflikt in gesicherter Live-Belegung.');
    }
   }
  }
  // Turniere, Leitungszustand und Journal committen gemeinsam. Die separate
  // Veranstaltungsdatenbank wird erst danach geschrieben; das Journal macht
  // den zweiten Schritt nach Reload wiederholbar.
  localTournamentStorage.setItem(JOURNAL,JSON.stringify(event));
 });
 await flushPendingLocalTournamentWrites();
 try{return await finishPendingEventRestore();}
 catch(error){throw new Error('Turnierdaten wurden wiederhergestellt. Veranstaltungszuordnung ausstehend – Wiederherstellung unter Turniersicherungen fortsetzen. '+(error instanceof Error?error.message:''));}
}
