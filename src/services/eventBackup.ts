import {isValidTournamentEvent,type TournamentEvent} from '@/domain/eventStore';
import {type EventControlState} from './eventControlState';
import {eventPeople,eventPersonConflict,eventSidePeople} from '@/domain/eventPeople';
import {validateTournamentBackup,backupTournamentRecord,flushPendingLocalTournamentWrites as flush,localTournamentStorage as store,workspaceSnapshot,runLocalEventBatch,type TournamentBackup} from './localTournamentStorage';
import {getEventRuntimeSnapshot} from './mockRuntime';
import {canonicalCutoffSignature, GROUP_CUTOFF_KEY} from './mockGroupCutoffStore';
import {replaceScope,canonical,hash,documents,closure,validateDocuments,checkpoint,toValues,uuid,type Document,type Journal} from './workspaceJournal'
import {exportLog,recoverCloud,cloud,synchronize} from './syncEngine'
import {prepareNumbers,BOOKS} from './workspaceState'
import {version} from '../../package.json'
export interface EventBackup {format:'online-tournament-event';version:1;exportedAt:string;event:TournamentEvent;control:EventControlState|null;tournaments:TournamentBackup[]}
function object(v:unknown):v is Record<string,unknown>{return !!v&&typeof v==='object'&&!Array.isArray(v);}
function validateLinks(links:unknown,tournaments:TournamentBackup[]){
 if(!object(links))throw Error('Ungültige Teilnehmerverknüpfungen.')
 const people=new Set(eventPeople(tournaments.map(backupTournamentRecord)).map(p=>p.key));
 for(const [key,link] of Object.entries(links)){
  if(!people.has(key)||!object(link)||typeof link.identity!=='string'||!link.identity||typeof link.nameKey!=='string'||(link.distinctIdentities!==undefined&&(!Array.isArray(link.distinctIdentities)||!link.distinctIdentities.every(x=>typeof x==='string'))))throw new Error('Ungültige Teilnehmerverknüpfungen.');
 }
}
function validateControl(value:unknown,event:TournamentEvent,tournaments:TournamentBackup[]):EventControlState|null{
 if(value===null)return null;
 if(!object(value)||value.eventId!==event.id||value.eventRevision!==event.revision||!Array.isArray(value.members)||JSON.stringify(value.members)!==JSON.stringify(event.members)||!event.venue||canonical(value.venue)!==canonical(event.venue)||!object(value.links)||!object(value.priorities))throw new Error('Veranstaltungsleitung passt nicht zum Hallenplan.');
 validateLinks(value.links,tournaments)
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
type Payload={rootEventIds:string[],documents:Document[],sync:Journal}
export type Portable={format:'online-tournament-workspace',formatVersion:2,applicationVersion:string,backupId:string,createdAt:string,payload:Payload,integrity:{algorithm:'SHA-256',canonicalization:'RFC8785',checksum:string}}
function select<T>(source:Record<string,T>,ids:string[]){
 return Object.fromEntries(Object.entries(source).filter(([id])=>ids.includes(id)))
}
// A deleted event has no live document but its outstanding operation is recoverable.
function backupRoots(docs:Document[],log:Journal){
 return [...new Set([...docs.map(d=>d.book.id),...log.pending.flatMap(op=>op.changes.map(c=>c.id))])]
}
export async function pack(docs:Document[],log:Journal,root:string[]=backupRoots(docs,log)){
 if(!root.length)throw Error('Keine Veranstaltungsdaten verfügbar.')
 const ids=closure(root,log.pending)
 const sync={...log,base:select(log.base,ids),revision:select(log.revision,ids),modified:select(log.modified,ids),attempted:select(log.attempted,ids),pending:log.pending.filter(o=>o.changes.some(c=>ids.includes(c.id)))}
 const payload={rootEventIds:root,documents:docs.filter(d=>ids.includes(d.book.id)),sync}
 const body={format:'online-tournament-workspace' as const,formatVersion:2 as const,applicationVersion:version,backupId:crypto.randomUUID(),createdAt:new Date().toISOString(),payload}
 return {...body,integrity:{algorithm:'SHA-256' as const,canonicalization:'RFC8785' as const,checksum:await hash(body)}}
}
export async function captureEventBackup(id?:string){
 await flush()
 const docs=documents(workspaceSnapshot()),log=exportLog()
 const root=id?docs.filter(d=>d.book.id===id||d.book.members.includes(id)).map(d=>d.book.id):undefined
 return pack(docs,log,root)
}
export async function validatePortable(value:unknown){
 const backup=value as Portable
 if(!object(backup)||backup.format!=='online-tournament-workspace'||backup.formatVersion!==2||!uuid(backup.backupId)||!Number.isFinite(Date.parse(backup.createdAt)))throw Error('Erwartet wird eine Veranstaltungssicherung der Version 2.')
 const {integrity,...body}=backup
 if(integrity?.algorithm!=='SHA-256'||integrity.canonicalization!=='RFC8785'||integrity.checksum!==await hash(body))throw Error('Prüfsumme ungültig. Datei wurde verändert oder beschädigt.')
 const {rootEventIds,documents:docs,sync}=body.payload
 validateDocuments(docs)
 if(!Array.isArray(rootEventIds)||!rootEventIds.length||!rootEventIds.every(uuid)||!Array.isArray(sync.pending)||sync.owner!==null&&!uuid(sync.owner))throw Error('Ungültige Sicherungsdaten.')
 const all=closure(rootEventIds,sync.pending)
 if(new Set(rootEventIds).size!==rootEventIds.length||!all.every(uuid)||[sync.revision,sync.modified,sync.attempted].some(map=>!object(map)||Object.keys(map).some(id=>!all.includes(id))))throw Error('Ungültiger Umfang der Sicherung.')
 for(const d of docs){
  if(d.event?.links!==undefined)validateLinks(d.event.links,d.tournaments)
  if(d.event&&d.control)validateControl(d.control,d.event,d.tournaments)
 }
 const known=new Map<string,Document|null>()
 const revision=new Map<string,number>()
 for(const [id,h] of Object.entries(sync.base)){
  if(!all.includes(id)||!Number.isInteger(h.revision)||h.revision<1||h.document&&h.document.book.id!==id)throw Error('Ungültiger Ausgangsstand.')
  if(h.document)validateDocuments([h.document])
  known.set(id,h.document);revision.set(id,h.revision)
 }
 const seen=new Set<string>()
 for(const op of sync.pending){
  if(!uuid(op.operationId)||seen.has(op.operationId)||!op.changes.length||new Set(op.changes.map(c=>c.id)).size!==op.changes.length)throw Error('Ungültiges Änderungsjournal.')
  seen.add(op.operationId)
  for(const c of op.changes){
   if(!all.includes(c.id)||c.expected!==(revision.get(c.id)??0)||c.document&&c.document.book.id!==c.id)throw Error('Unvollständige Änderungskette.')
   revision.set(c.id,c.expected+1);known.set(c.id,c.document)
  }
  validateDocuments([...known.values()].flatMap(d=>d?[d]:[]))
 }
 if(sync.owner&&([...known].some(([id,d])=>canonical(d)!==canonical(docs.find(x=>x.book.id===id)??null)||revision.get(id)!==sync.revision[id])||docs.some(d=>!known.has(d.book.id))))throw Error('Sicherung stimmt nicht mit Änderungsjournal überein.')
 if(!sync.owner&&sync.pending.length||docs.some(d=>!all.includes(d.book.id)))throw Error('Fremde Daten in Sicherung.')
 for(const id of all){
  const present=docs.some(d=>d.book.id===id)
  const deleted=sync.owner&&known.get(id)===null&&sync.pending.some(op=>op.changes.some(c=>c.id===id&&c.document===null))
  if(!present&&!deleted)throw Error('Unvollständige Sicherung. Eine Veranstaltung fehlt.')
 }
 return backup
}
export function independentCopy(docs:Document[]){
 const ids=new Map<string,string>()
 for(const d of docs){
  ids.set(d.book.id,crypto.randomUUID())
  for(const b of d.tournaments){
   ids.set(b.tournamentId,'local-'+crypto.randomUUID())
   for(const id of Object.values(backupTournamentRecord(b).participantIds??{}))ids.set(id,crypto.randomUUID())
   for(const entry of JSON.parse(b.entries['online-tournament:mock-audit:v1']))if(entry.id)ids.set(entry.id,crypto.randomUUID())
  }
  for(const p of d.event?.roster??[])ids.set(p.id,crypto.randomUUID())
  for(const l of Object.values({...d.event?.links,...d.control?.links}))if(!ids.has(l.identity))ids.set(l.identity,crypto.randomUUID())
 }
 const escaped=[...ids.keys()].sort((a,b)=>b.length-a.length).map(s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'))
 const pattern=new RegExp(escaped.join('|'),'g')
 const replace=(s:string)=>s.replace(pattern,key=>ids.get(key)??key)
 function convert(v:unknown):unknown{
  if(typeof v==='string')return replace(v)
  if(Array.isArray(v))return v.map(convert)
  if(object(v))return Object.fromEntries(Object.entries(v).map(([k,x])=>[replace(k),convert(x)]))
  return v
 }
 function copyEntry([key, raw]: [string, string]) {
  const value = convert(JSON.parse(raw));
  // New participant IDs can reverse the sort order in a decision key.
  // Keep the original order of games, winners and playoff rounds.
  if (key === GROUP_CUTOFF_KEY && Array.isArray(value)) {
   for (const row of value) {
    if (object(row) && typeof row.signature === 'string') {
     row.signature = canonicalCutoffSignature(row.signature);
    }
   }
  }
  return [replace(key), JSON.stringify(value)];
 }
 const result = docs.map(d => ({
  ...convert({...d, tournaments: []}) as Document,
  tournaments: d.tournaments.map(b => ({
   ...b, tournamentId: replace(b.tournamentId),
   entries: Object.fromEntries(Object.entries(b.entries).map(copyEntry)),
  })),
 }));
 validateDocuments(result);return result
}
function validateLive(d:Document){
 if(!d.control||!d.event)return
 validateControl(d.control,d.event,d.tournaments)
 const snapshot=getEventRuntimeSnapshot(d.control)
 if(snapshot.issues.length)throw Error(snapshot.issues[0])
 const seen:ReturnType<typeof eventSidePeople>=[]
 for(const m of snapshot.active){
   const people=[...eventSidePeople(m.tournament,m.match.sideA),...eventSidePeople(m.tournament,m.match.sideB)]
   if(people.some(x=>seen.some(y=>eventPersonConflict(x,y,d.control!.links))))throw Error('Teilnehmerkonflikt in der Live-Belegung.')
   seen.push(...people)
 }
}
// Stored in the same IndexedDB transaction as the adopted records, never exported.
export function deviceLink(id:string){return 'online-tournament:device-import:'+id}
export async function restoreEventBackup(input:unknown,mode:'identity'|'copy'|'resume'|'emergency'|'device'='identity'){
 const {payload}=await validatePortable(input)
 await flush()
 const old=documents(workspaceSnapshot()),log=exportLog()
 const incoming=mode==='copy'||mode==='device'?independentCopy(payload.documents):payload.documents
 const first=incoming.find(d=>d.book.id===payload.rootEventIds[0])??incoming[0]
 function verify(){
    for(const d of incoming)validateLive(d)
    const booksSorted=()=>JSON.parse(store.getItem(BOOKS)??"[]").sort((a:{id:string},b:{id:string})=>a.id.localeCompare(b.id))
    const expected=canonical(booksSorted())
    prepareNumbers()
    if(canonical(booksSorted())!==expected)throw Error('Nummernkreis und verbindliche Paarungen stimmen nicht überein.')
 }
 if(mode==='resume'||mode==='emergency'){
   const src=payload.sync
   if(!cloud||!src.owner||log.owner!==src.owner)throw Error('Im ursprünglichen Online-Konto öffnen und ausstehende Änderungen zuerst sichern oder synchronisieren.')
   const scope=closure(payload.rootEventIds,src.pending)
   if(log.pending.some(op=>op.changes.some(c=>scope.includes(c.id))))throw Error('Lokale Änderungen zuerst sichern oder synchronisieren.');
   for(const id of scope){
     const current=log.base[id],base=src.base[id];
     if(mode==='emergency'&&current&&(!base||current.revision>base.revision||current.revision===base.revision&&current.hash!==base.hash))
       throw Error('Abweichender lokaler Stand. Vor dem Wechsel online abgleichen.');
   }
   const keep=old.filter(d=>!scope.includes(d.book.id))
   const merged=replaceScope(log,scope,src)
   await recoverCloud([...keep,...incoming],merged,verify,mode==='emergency')
   if(mode==='resume')await synchronize()
 }else{
   if(mode==='device'&&(!cloud||payload.sync.owner!==null||incoming.length!==1))throw Error('Ungültige Geräteübernahme.')
   if(cloud&&mode==='identity')throw Error('Für eine identische Wiederherstellung ohne Konto bitte zuerst abmelden.')
   if(!first)throw Error('Die Sicherung enthält nur Löschinformationen.')
   if(incoming.some(d=>log.revision[d.book.id]||old.some(o=>o.book.id===d.book.id)))throw Error('Veranstaltung bereits vorhanden. Als Kopie importieren.')
   const merged=toValues([...old,...incoming])
   if(mode==='device'){
     // Fresh internal IDs keep uploads from a shared PC independent across accounts.
     const source=payload.documents[0].book
     for(const id of [source.id,...source.members]){
       const existing=store.getItem(deviceLink(id))
       if(existing&&log.revision[existing])throw Error('Bereits in dieses Konto übernommen.')
       merged.set(deviceLink(id),first.book.id)
     }
   }
   runLocalEventBatch(()=>{
    checkpoint('Vor Wiederherstellung',old,log)
    for(const [k,v] of merged)store.setItem(k,v)
    verify()
   })
   await flush()
 }
 for(const name of ['tournament-events-change','tournament-canonical-refresh','mock-runtime-change','mock-phase-change'])window.dispatchEvent(new Event(name))
 return first?.event?'/events/schedule?event='+first.book.id+'&view=control':first?'/tournaments/'+first.book.members[0]+'/control':'/'
}
export function downloadBackup(file:Portable){
 const url=URL.createObjectURL(new Blob([JSON.stringify(file)],{type:'application/json'}))
 const a=document.createElement('a');a.href=url;a.download='turnier-'+file.createdAt.slice(0,10)+'-'+file.backupId.slice(0,8)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)
}
