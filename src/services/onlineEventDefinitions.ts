import { supabase } from '@/lib/supabase';
import { isValidTournamentEvent,type TournamentEvent,type EventDraft } from '@/domain/eventStore';
import { reconcileEventVenue } from '@/domain/eventVenue';

async function account(ownerId:string|null){
 if(!supabase||!ownerId)throw new Error('Bitte zuerst anmelden.');
 const {data,error}=await supabase.auth.getUser();
 if(error||data.user?.id!==ownerId||data.user.is_anonymous)throw new Error('Anmeldung nicht bestätigt.');
 return supabase;
}
function checked(value:unknown,ownerId:string|null):TournamentEvent{
 if(!isValidTournamentEvent(value)||value.cloud!==true||value.source!=='online'||value.ownerId!==ownerId)throw new Error('Ungültiger Online-Veranstaltungsstand.');
 return value;
}
function errorMessage(error:{code?:string;message:string}){
 return error.code==='40001'?'Veranstaltung wurde geändert. Bitte neu öffnen.':error.code==='23505'?'Mindestens ein Turnier gehört bereits zu einer anderen Online-Veranstaltung.':error.code==='42501'?'Veranstaltung oder zugeordnetes Turnier nicht verfügbar.':error.message;
}
export async function listOnlineEventDefinitions(ownerId:string):Promise<TournamentEvent[]>{
 const client=await account(ownerId);
 const {data,error}=await client.rpc('list_online_event_definitions').abortSignal(AbortSignal.timeout(12000));
 if(error)throw new Error(errorMessage(error));
 await account(ownerId);
 if(!Array.isArray(data))throw new Error('Online-Veranstaltungen konnten nicht geladen werden.');
 return data.map(value=>checked(value,ownerId));
}
export async function saveOnlineEventDefinition(draft:EventDraft,ownerId:string|null,newId:string):Promise<TournamentEvent>{
 const client=await account(ownerId);
 if(draft.source!=='online')throw new Error('Nur Online-Veranstaltungen können in der Cloud gespeichert werden.');
 const id=draft.id??newId,expected=draft.cloud?draft.revision??0:0,venue=draft.venue?reconcileEventVenue(draft.venue,draft.members):undefined;
 const candidate:TournamentEvent={id,revision:expected+1,name:draft.name.trim(),source:'online',ownerId,members:[...draft.members],capacity:venue?.tableCount??draft.capacity,cloud:true,...(venue?{venue}:{})};
 checked(candidate,ownerId);
 const args={p_id:id,p_expected_revision:expected,p_name:candidate.name,p_members:candidate.members,p_capacity:candidate.capacity,p_venue:venue??null};
 for(let attempt=0;attempt<2;attempt++){
  const {data,error,status}=await client.rpc('save_online_event_definition',args).abortSignal(AbortSignal.timeout(12000));
  if(!error){await account(ownerId);const saved=checked(data,ownerId);if(saved.id!==id||saved.revision!==expected+1)throw new Error('Speicherbestätigung ungültig. Bitte neu öffnen.');return saved;}
  if(attempt===0&&(status===0||status>=500))continue;
  throw new Error(errorMessage(error));
 }
 throw new Error('Speicherung nicht bestätigt.');
}
export async function deleteOnlineEventDefinition(event:TournamentEvent,ownerId:string|null):Promise<void>{
 checked(event,ownerId);
 const client=await account(ownerId);
 const {data,error}=await client.rpc('delete_online_event_definition',{p_id:event.id,p_revision:event.revision}).abortSignal(AbortSignal.timeout(12000));
 if(error||data!==true)throw new Error(error?errorMessage(error):'Löschung nicht bestätigt.');
 await account(ownerId);
}
