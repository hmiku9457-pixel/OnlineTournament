import {ProjectionPreference} from '@/components/ProjectionPreference';
import {updateVenuePlan,type VenueAction} from '@/domain/eventStore';
import {saveRoster} from '@/services/eventIdentity';
import {competitionPalette as palette} from '@/domain/eventDisplay'
import {ActionMenu} from '@/components/ActionMenu'
import {EventOverview} from '@/components/EventOverview'
import {Transfer} from '@/components/WorkspaceStatus'
import {DeviceEntries,SyncLabel} from '@/components/DeviceEntries'
import {cloud,legacyTest} from '@/services/syncEngine'
import {EventParticipantsPanel} from '@/components/EventParticipantsPanel';
import type {EventRosterPerson} from '@/domain/eventRoster';
import { EventForecastPanel } from '@/components/EventForecastPanel';
import { TypedDeleteDialog } from '@/components/TypedDeleteDialog';
import { deleteStoredEvent } from '@/services/localDeletion';
import { useEffect,useMemo,useRef,useState,Fragment,type ReactNode } from 'react';
import { Link,useSearchParams,useLocation,useNavigate } from 'react-router-dom';
import './EventSchedulePage.css';
import { ClockTimePicker,parseClockTime,formatClockTime } from '@/components/ClockTimePicker';
import { testEventDraft } from '@/domain/eventTestCopy';
import { EventLivePanel } from '@/components/EventLivePanel';
import { eventControlState } from '@/services/eventControlState';
import { EventVenuePanel } from '@/components/EventVenuePanel';
import type { EventVenue } from '@/domain/eventVenue';
import type { DemoTournament } from '@/data/demoTournaments';
import { listEvents,saveEvent,deleteEvent,occupiedEventMembers,type TournamentEvent,type EventDraft } from '@/domain/eventStore';
import { listOnlineEventDefinitions,saveOnlineEventDefinition,deleteOnlineEventDefinition } from '@/services/onlineEventDefinitions';
import { useAccount } from '@/lib/useAccount';
import { getAllMockTournaments,rescheduleLocalTournament,copyLocalEventTournaments,removeUnchangedEventCopies } from '@/services/mockTournamentStore';
import { listSavedCreationDraftsAtomic } from '@/domain/savedCreationDraftStore';
import { listOnlineCatalog,loadConfirmedOnlineBackup,onlineWorkspaceUrl,rescheduleOnlineTournament } from '@/services/onlineTournaments';
import { backupTournamentRecord } from '@/services/localTournamentStorage';
import { eventPlanFromTournament,eventPlanFromDraft,eventDays,plansOnDay,eventDayBounds,rescheduleEventTournament,type EventPlan,type EventSource } from '@/domain/eventSchedule';
import { toLocalDateTime } from '@/domain/tournamentSchedule';
import { disciplineLabel } from '@/domain/sports';

const sourceLabels:Record<EventSource,string>={local:legacyTest?'Lokal':'Turniere',online:'Online',draft:'Entwurf'};
const time=(n:number)=>toLocalDateTime(new Date(n)).slice(11);
const dateLabel=(d:string)=>d.split('-').reverse().join('.');
function PlanLink({plan}:{plan:EventPlan}){
 if(plan.source==='online')return <a href={onlineWorkspaceUrl(plan.id)}>{plan.name}</a>;
 return <Link to={plan.source==='draft'?'/tournaments/new?draft='+encodeURIComponent(plan.id):'/tournaments/'+plan.id+'/control'}>{plan.name}</Link>;
}
function EventActionDialog({title,locked,onClose,children}:{title:string;locked:boolean;onClose:()=>void;children:ReactNode}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const dialog=ref.current;if(dialog&&!dialog.open)dialog.showModal();return()=>{if(dialog?.open)dialog.close();};},[]);
 return <dialog ref={ref} className="event-action-dialog" aria-labelledby="event-action-title" onCancel={e=>{e.preventDefault();if(!locked)onClose();}}>
  <header><h2 id="event-action-title">{title}</h2><button className="btn small" type="button" aria-label="Schließen" disabled={locked} onClick={onClose}>×</button></header>
  {children}
 </dialog>;
}
export function EventSchedulePage(){
 const {session}=useAccount();
 return <EventScheduleWorkspace key={session?.user.id??'local'} ownerId={legacyTest&&session?.user.id&&!session.user.is_anonymous?session.user.id:null}/>;
}
function EventScheduleWorkspace({ownerId}:{ownerId:string|null}){
 const signedIn=!!ownerId;
 const [params]=useSearchParams();
 const location=useLocation(),navigate=useNavigate();
 const overview=location.pathname==='/events'||location.pathname==='/events/';
 const routeKey=location.pathname+location.search;
 const previousRoute=useRef(routeKey);
 const [events,setEvents]=useState<TournamentEvent[]>([]);
 const [eventsLoaded,setEventsLoaded]=useState(false);
 const [cloudError,setCloudError]=useState('');
 const eventSeq=useRef(0),newEventId=useRef('');
 const [eventError,setEventError]=useState('');
 const [editor,setEditor]=useState<EventDraft|null>(null);
 const [memberSearch,setMemberSearch]=useState('');
 const [memberFilter,setMemberFilter]=useState<'all'|'selected'|'available'>('all');
 function resetMemberFilter(){setMemberSearch('');setMemberFilter('all');}
 const [savingEvent,setSavingEvent]=useState(false);
 const [copyName,setCopyName]=useState<string|null>(null);
 const [copyError,setCopyError]=useState('');
 const routeView=(): 'schedule'|'hall'|'control'|'participants'|'overview'=>params.get('view')==='participants'?'participants':params.get('view')==='control'?'control':params.get('view')==='hall'?'hall':params.get('view')==='schedule'?'schedule':'overview';
 const [fullDay,setFullDay]=useState(false);
 const [view,setView]=useState<'schedule'|'hall'|'control'|'participants'|'overview'>(routeView);
 const [deleteOpen,setDeleteOpen]=useState(false);
 function changeView(next:'schedule'|'hall'|'control'|'participants'|'overview'){
  const query=new URLSearchParams(location.search);
  if(next==='overview')query.delete('view');else query.set('view',next);
  const target=location.pathname+(query.size?'?'+query.toString():'');
  previousRoute.current=target;setView(next);navigate(target,{replace:true});
 }
 const [hallEditing,setHallEditing]=useState(false);
 const [edit,setEdit]=useState<{key:string;time:string;original:DemoTournament;revision?:number}|null>(null);
 const [savingStart,setSavingStart]=useState(false);
 const [startError,setStartError]=useState('');
 const [message,setMessage]=useState('');
 const [localRecords,setLocalRecords]=useState<DemoTournament[]>(()=>getAllMockTournaments());
 const [drafts,setDrafts]=useState<EventPlan[]>([]);
 const [onlineRecords,setOnlineRecords]=useState<Array<{tournament:DemoTournament;revision:number}>>([]);
 const [draftError,setDraftError]=useState(false);
 const [onlineError,setOnlineError]=useState('');
 const [onlineLoaded,setOnlineLoaded]=useState(false);
 const [busy,setBusy]=useState(false);
 const alive=useRef(false),seq=useRef(0);
 const [date,setDate]=useState('');
 const [sources,setSources]=useState<Record<EventSource,boolean>>({local:true,online:true,draft:true});
 const [excluded,setExcluded]=useState<Set<string>>(new Set());
 const [expandedPlans,setExpandedPlans]=useState<Set<string>>(new Set());
 useEffect(()=>{
  alive.current=true;
  const refresh=()=>{
   setLocalRecords(getAllMockTournaments());
   const version=++seq.current;
   void listSavedCreationDraftsAtomic().then(items=>{if(alive.current&&version===seq.current){setDrafts(items.map(eventPlanFromDraft));setDraftError(false);}}).catch(()=>{if(alive.current&&version===seq.current){setDrafts([]);setDraftError(true);}});
  };
  refresh();
  const events=['focus','storage','mock-runtime-change','mock-phase-change','creation-drafts-change','mock-audit-change'];
  events.forEach(e=>window.addEventListener(e,refresh));
  return()=>{alive.current=false;seq.current++;events.forEach(e=>window.removeEventListener(e,refresh));};
 },[]);
 async function refreshOnline(){
  if(!signedIn||busy)return;
  setBusy(true);setOnlineError('');setOnlineLoaded(false);setOnlineRecords([]);
  try{
   const catalog=(await listOnlineCatalog()).filter(t=>!t.archived_at);
   const plans:Array<{tournament:DemoTournament;revision:number}>=[],failures:string[]=[];
   // Existing owner-scoped read API. Never mount another remote workspace or
   // write to its snapshot. Limit parallel downloads.
   for(let i=0;i<catalog.length;i+=3){
    const results=await Promise.allSettled(catalog.slice(i,i+3).map(async item=>{
     const {backup,revision}=await loadConfirmedOnlineBackup(item.id);
     return {tournament:backupTournamentRecord(backup),revision};
    }));
    if(!alive.current)return;
    results.forEach((r,j)=>r.status==='fulfilled'?plans.push(r.value):failures.push(catalog[i+j].name));
   }
   if(alive.current){setOnlineRecords(plans);setOnlineLoaded(true);if(failures.length)setOnlineError('Nicht alle Online-Turniere konnten geladen werden: '+failures.join(', ')+'. Die Übersicht ist daher möglicherweise unvollständig.');}
  }catch{if(alive.current)setOnlineError('Online-Turniere konnten nicht geladen werden.');}
  finally{if(alive.current)setBusy(false);}
 }
 useEffect(()=>{
  let active=true;
  const refresh=()=>{
   const generation=++eventSeq.current;
   void Promise.allSettled([listEvents(ownerId),ownerId?listOnlineEventDefinitions(ownerId):Promise.resolve([] as TournamentEvent[])]).then(([localResult,cloudResult])=>{
    if(!active||generation!==eventSeq.current)return;
    setEvents(old=>{
     const localRows=localResult.status==='fulfilled'?localResult.value:old.filter(e=>!e.cloud);
     const cloudRows=cloudResult.status==='fulfilled'?cloudResult.value:old.filter(e=>e.cloud);
     return [...new Map([...localRows,...cloudRows].map(e=>[e.id,e])).values()].sort((a,b)=>a.name.localeCompare(b.name,'de-DE'));
    });
    setCloudError(cloudResult.status==='rejected'?'Online-Veranstaltungen konnten nicht geladen werden. Lokale Veranstaltungen bleiben verfügbar.':'');
    if(localResult.status==='rejected')setEventError('Lokale Veranstaltungen konnten nicht geladen werden.');
    setEventsLoaded(true);
   });
  };
  refresh();window.addEventListener('focus',refresh);window.addEventListener('tournament-events-change',refresh);window.addEventListener('tournament-canonical-refresh',refresh);
  return()=>{active=false;window.removeEventListener('focus',refresh);window.removeEventListener('tournament-events-change',refresh);window.removeEventListener('tournament-canonical-refresh',refresh);};
 },[ownerId]);
 const requestedEvent=overview?null:params.get('event');
 const event=events.find(e=>e.id===requestedEvent);
 const liveControl=event?.source==='local'?eventControlState(event.id):undefined;
 const local=useMemo(()=>localRecords.map(t=>eventPlanFromTournament(t,'local')),[localRecords]);
 const online=useMemo(()=>onlineRecords.map(r=>eventPlanFromTournament(r.tournament,'online')),[onlineRecords]);
 const records=new Map<string,{tournament:DemoTournament;revision?:number}>([...localRecords.map(t=>['local:'+t.id,{tournament:t}] as const),...onlineRecords.map(r=>['online:'+r.tournament.id,r] as const)]);
 let preview:DemoTournament|null=null,previewError='';
 if(edit){try{preview=rescheduleEventTournament(edit.original,edit.original.scheduledStart!.slice(0,10)+'T'+edit.time);}catch(e){previewError=e instanceof Error?e.message:'Ungültige Uhrzeit.';}}
 const basePlans=requestedEvent&&!event?[]:event?[...local,...online].filter(p=>p.source===event.source&&event.members.includes(p.id)):[...local,...drafts,...online].filter(p=>sources[p.source]);
 const all=preview&&edit?basePlans.map(p=>p.key===edit.key?eventPlanFromTournament(preview!,p.source as 'local'|'online'):p):basePlans;
 const missingMembers=event?event.members.filter(id=>!basePlans.some(p=>p.id===id)):[];
 function selectEvent(id:string){
  const target=id?'/events/schedule?event='+encodeURIComponent(id):'/events';
  previousRoute.current=target;navigate(target);setView('schedule');setHallEditing(false);setEditor(null);setEdit(null);setDeleteOpen(false);setDate('');setExcluded(new Set());setMessage('');setEventError('');
 }
 useEffect(()=>{
  if(previousRoute.current===routeKey)return;
  previousRoute.current=routeKey;
  setView(routeView());setHallEditing(false);setEditor(null);setEdit(null);setCopyName(null);setDeleteOpen(false);setDate('');setExcluded(new Set());setMessage('');setStartError('');
 },[routeKey]);
 function openNew(){
  newEventId.current=crypto.randomUUID();resetMemberFilter();setView('schedule');setEdit(null);setEditor({name:'',source:'local',members:[],capacity:null});setEventError('');
 }
 async function persistEvent(){
  if(!editor||savingEvent)return;
  setSavingEvent(true);setEventError('');
  try{
   const useCloud=editor.source==='online'&&(!editor.id||editor.cloud);
   if(useCloud&&cloudError)throw new Error('Online-Veranstaltungen zuerst neu laden.');
   const saved=useCloud?await saveOnlineEventDefinition(editor,ownerId,newEventId.current):await saveEvent(editor,ownerId);
   eventSeq.current++;
   if(!alive.current)return;
   setEvents(old=>[...old.filter(e=>e.id!==saved.id),saved].sort((a,b)=>a.name.localeCompare(b.name,'de-DE')));
   selectEvent(saved.id);setMessage('Veranstaltung gespeichert.');
  }catch(e){if(alive.current)setEventError(e instanceof Error?e.message:'Veranstaltung konnte nicht gespeichert werden.');}
  finally{if(alive.current)setSavingEvent(false);}
 }
 async function publishLegacy(){
  if(!event||event.source!=='online'||event.cloud||savingEvent||cloudError)return;
  setSavingEvent(true);setEventError('');
  try{
   const saved=await saveOnlineEventDefinition(event,ownerId,event.id);
   eventSeq.current++;
   if(!alive.current)return;
   setEvents(old=>old.map(e=>e.id===saved.id?saved:e));
   try{await deleteEvent(event,ownerId);setMessage('Veranstaltung in die Cloud übernommen.');}
   catch{setEventError('Cloud-Speicherung bestätigt. Die alte Browserkopie konnte nicht entfernt werden.');}
  }catch(e){if(alive.current)setEventError(e instanceof Error?e.message:'Übernahme nicht bestätigt.');}
  finally{if(alive.current)setSavingEvent(false);}
 }
 async function removeEvent(event:TournamentEvent,cascade:boolean){
  if(event.cloud){
   // Remove any legacy shadow before deleting the confirmed cloud definition.
   // If cleanup fails, the cloud record remains intact.
   const legacy=(await listEvents(ownerId)).find(e=>e.id===event.id);
   if(legacy)await deleteEvent(legacy,ownerId);
   await deleteOnlineEventDefinition(event,ownerId);
  }else{
   try{await deleteStoredEvent(event,ownerId,cascade);}catch(e){
    const rows=await listEvents(ownerId);
    if(!rows.some(r=>r.id===event.id)){eventSeq.current++;setEvents(old=>old.filter(r=>r.id!==event.id));setDeleteOpen(false);selectEvent('');setEventError(e instanceof Error?e.message:'Teilweise gelöscht.');return;}
    throw e;
   }
  }
  eventSeq.current++;setEvents(old=>old.filter(r=>r.id!==event.id));setDeleteOpen(false);selectEvent('');setMessage('Veranstaltung gelöscht.');
 }
 async function copyEvent(){
  if(!event||event.source!=='local'||!copyName?.trim()||savingEvent)return;
  if(events.some(e=>e.name.toLocaleLowerCase('de-DE')===copyName.trim().toLocaleLowerCase('de-DE'))){setCopyError('Dieser Veranstaltungsname wird bereits verwendet.');return;}
  setSavingEvent(true);setCopyError('');
  let copies:DemoTournament[]=[],eventSaved=false;
  try{
   copies=await copyLocalEventTournaments(event.members);
   const idMap=new Map(event.members.map((id,i)=>[id,copies[i].id]));
   const saved=await saveEvent(testEventDraft(event,copyName.trim(),idMap),ownerId);
   eventSaved=true;
   if(alive.current){
    setLocalRecords(old=>[...copies,...old.filter(t=>!copies.some(c=>c.id===t.id))]);
    setEvents(old=>[...old.filter(e=>e.id!==saved.id),saved].sort((a,b)=>a.name.localeCompare(b.name,'de-DE')));
    setCopyName(null);selectEvent(saved.id);setMessage('Eigenständige Testkopie erstellt.');
   }
  }catch(e){
   let message=e instanceof Error?e.message:'Testkopie konnte nicht erstellt werden.';
   if(!eventSaved&&copies.length){try{await removeUnchangedEventCopies(copies);}catch{message+=' Die neu angelegten Testturniere können noch unter Alle Turniere vorhanden sein. Bitte dort prüfen.';}}
   if(alive.current)setCopyError(message);
  }finally{if(alive.current)setSavingEvent(false);}
 }
 function beginEdit(p:EventPlan){
  const r=records.get(p.key);if(!r?.tournament.scheduledStart)return;
  setExcluded(old=>{const next=new Set(old);next.delete(p.key);return next;});setDate(r.tournament.scheduledStart.slice(0,10));
  setStartError('');setMessage('');setEdit({key:p.key,time:r.tournament.scheduledStart.slice(11),original:r.tournament,revision:r.revision});
 }
 async function saveStart(){
  if(!edit||!preview||savingStart)return;
  const request=edit;setSavingStart(true);setStartError('');
  try{
   if(request.key.startsWith('online:')){
    const next=await rescheduleOnlineTournament(request.original.id,request.revision!,preview.scheduledStart!);
    if(alive.current)setOnlineRecords(old=>old.map(r=>r.tournament.id===next.tournament.id?next:r));
   }else{
    const next=await rescheduleLocalTournament(request.original.id,request.original,preview.scheduledStart!);
    if(alive.current)setLocalRecords(old=>old.map(t=>t.id===next.id?next:t));
   }
   if(alive.current){setEdit(null);setMessage('Startzeit und Zeitplan gespeichert.');}
  }catch(e){if(alive.current)setStartError(e instanceof Error?e.message:'Speicherung nicht bestätigt.');}
  finally{if(alive.current)setSavingStart(false);}
 }
 async function persistVenue(venue:EventVenue,action?:VenueAction){
  if(!event||savingEvent)throw new Error('Veranstaltung nicht verfügbar.');
  setSavingEvent(true);
  try{
   const draft={...event,venue,capacity:venue.tableCount};
   const saved=action?await updateVenuePlan(event,action):event.cloud?await saveOnlineEventDefinition(draft,ownerId,event.id):await saveEvent(draft,ownerId);
   eventSeq.current++;
   if(alive.current){setEvents(old=>old.map(e=>e.id===saved.id?saved:e));setMessage(action?.kind==='save'?'Entwurf gespeichert.':action?.kind==='discard'?'Entwurf verworfen.':action?.kind==='apply'?'Hallenplan übernommen.':'Hallenplan gespeichert.');}
  }finally{if(alive.current)setSavingEvent(false);}
 }
 async function persistRoster(roster:()=>EventRosterPerson[]){
   if(!event||event.source!=='local'||savingEvent)throw new Error('Veranstaltung nicht verfügbar.');
   setSavingEvent(true);try{const saved=await saveRoster(event,roster);eventSeq.current++;if(alive.current)setEvents(old=>old.map(e=>e.id===saved.id?saved:e));}finally{if(alive.current)setSavingEvent(false);}
  }
  const editorCatalog=editor?.source==='online'?online:local;
 const occupied=editor?occupiedEventMembers(events,{id:editor.id,source:editor.source,ownerId:editor.source==='online'?ownerId:null}):new Set<string>();
 const editorPlans=editorCatalog.filter(p=>!occupied.has(p.id));
 const memberQuery=memberSearch.trim().toLocaleLowerCase('de-DE');
 const memberMatches=(name:string,selected:boolean)=>(memberFilter==='all'||(memberFilter==='selected'?selected:!selected))&&name.toLocaleLowerCase('de-DE').includes(memberQuery);
 const visibleMemberPlans=editorPlans.filter(p=>memberMatches(p.name+' '+(p.date?dateLabel(p.date):''),!!editor?.members.includes(p.id)));
 const unknownMembers=editor?.members.filter(id=>!editorCatalog.some(p=>p.id===id)||occupied.has(id))??[];
 const visibleUnknownMembers=unknownMembers.filter(()=>memberMatches('Zuordnung derzeit nicht verfügbar',true));
 const days=eventDays(all);
 const chosen=days.includes(date)?date:days.slice().sort((a,b)=>plansOnDay(all,b).length-plansOnDay(all,a).length||a.localeCompare(b))[0]??'';
 const rows=plansOnDay(all,chosen).sort((a,b)=>(a.start??Infinity)-(b.start??Infinity));
 const selected=rows.filter(p=>!excluded.has(p.key));
 const bounds=eventDayBounds(chosen);
 const segments=selected.flatMap(p=>p.segments).filter(s=>bounds&&s.end>bounds[0]&&s.start<bounds[1]);
 const start=bounds&&segments.length?Math.max(bounds[0],Math.min(...segments.map(s=>s.start))):null;
 const end=bounds&&segments.length?Math.min(bounds[1],Math.max(...segments.map(s=>s.end))):null;
 const axisStart=fullDay&&bounds?bounds[0]:start===null?0:Math.max(bounds![0],Math.floor(start/3600000)*3600000);
 const axisEnd=fullDay&&bounds?bounds[1]:end===null?1:Math.min(bounds![1],Math.ceil(end/3600000)*3600000);
 const span=Math.max(1,axisEnd-axisStart);
 const ticks=Array.from({length:Math.min(26,Math.floor(span/3600000)+1)},(_,i)=>axisStart+i*3600000);
 if(ticks.at(-1)!==axisEnd)ticks.push(axisEnd);
 const percent=(n:number)=>Math.max(0,Math.min(100,(n-axisStart)/span*100));
 const missing=selected.filter(p=>p.end===null||!p.segments.length);
 const noDate=all.filter(p=>!p.date);
 const colors=new Map(rows.map((p,i)=>[p.key,palette[(event?Math.max(0,event.members.indexOf(p.id)):i)%palette.length]]));
 const duplicate=selected.some(p=>selected.some(q=>p.key!==q.key&&p.name.trim().toLocaleLowerCase('de-DE')===q.name.trim().toLocaleLowerCase('de-DE')));
 const axisLabel=(n:number)=>n===bounds?.[1]?'24:00':time(n);
 const comparisonEnd=(end:number|null)=>{if(end===null)return '–';const value=toLocalDateTime(new Date(end));return value.slice(0,10)===edit?.original.scheduledStart?.slice(0,10)?value.slice(11):dateLabel(value.slice(0,10))+' '+value.slice(11);};
 return <div className="tournament-dashboard event-schedule-page">
  <header className={"dashboard-page-hero event-page-heading"+(overview?" event-list-head":"")}><div><h1>{overview?'Veranstaltungen':event?event.name:'Tagesübersicht'}</h1><p className="muted">{overview?'Alle gespeicherten Veranstaltungen auf einen Blick.':event?event.members.length+' verknüpfte Turniere · '+(cloud?'Mit Konto':'Auf diesem Gerät'):'Gemeinsamer Zeitplan deiner Wettbewerbe'}</p></div>
   {overview?<Link className="btn small" to="/events/schedule" aria-disabled={savingEvent||!!editor} onClick={e=>{if(savingEvent||editor)e.preventDefault();}}>Tagesübersicht aller Turniere</Link>:<Link className="btn small" to="/events" aria-disabled={savingEvent||savingStart||hallEditing||!!edit||!!editor} onClick={e=>{if(savingEvent||savingStart||hallEditing||edit||editor)e.preventDefault();}}>Zurück zu Veranstaltungen</Link>}
   {overview&&<button className="btn primary" disabled={savingStart||savingEvent||hallEditing||!!editor||!eventsLoaded} onClick={openNew}>+ Veranstaltung erstellen</button>}
  </header>

  {(!overview || editor || message || eventError || cloudError || location.state?.attachmentError || legacyTest && (signedIn || events.some(item=>item.source==="online"))) && <section className="card event-management" aria-label="Veranstaltungen">
   <div className={'event-toolbar event-compact-toolbar'+(event?.source==='local'?' is-local-event':'')}>
   {!overview&&!event&&<button className="btn primary" disabled={savingStart||savingEvent||hallEditing||!!editor||!eventsLoaded} onClick={openNew}>+ Veranstaltung erstellen</button>}
   {event&&<button className="btn primary" disabled={savingStart||savingEvent||hallEditing||!!editor||!!edit} onClick={()=>navigate('/tournaments/new?event='+encodeURIComponent(event.id)+(event.source==='online'?'&mode=online':''))}>+ Turnier erstellen</button>}
   {event&&<ActionMenu label="Veranstaltungsaktionen">
   {event.source==='local'&&<ProjectionPreference scope={"event:"+event.id}/>}
   {event&&<button className="btn" disabled={savingStart||savingEvent||hallEditing||!!editor||!!edit} onClick={()=>{resetMemberFilter();changeView('schedule');setEdit(null);setEditor({...event});setEventError('');}}>Veranstaltung bearbeiten</button>}
   {event&&<button type="button" className="btn" disabled={event.source!=='local'||savingStart||savingEvent||hallEditing||!!edit||!!editor||missingMembers.length>0} title={event.source==='online'?'Testkopien sind aktuell nur für lokale Veranstaltungen verfügbar.':'Eigenständige Testkopie erstellen'} onClick={()=>{setCopyName(event.name.slice(0,100-' (Testkopie)'.length)+' (Testkopie)');setCopyError('');}}>Testkopie erstellen</button>}
   {event&&<button type="button" className="btn small danger-outline" disabled={savingEvent||savingStart||hallEditing||!!editor||!!edit||!!liveControl} title={liveControl?'Zentrale Leitung zuerst beenden.':undefined} onClick={()=>setDeleteOpen(true)}>Veranstaltung löschen</button>}
   </ActionMenu>}
   {event?.source==='online'&&!event.cloud&&<button className="btn small" disabled={savingEvent||savingStart||hallEditing||!!editor||!!edit||!!cloudError} onClick={()=>void publishLegacy()}>In Cloud übernehmen</button>}
   {legacyTest&&(!overview||!!editor||events.some(item=>item.source==='online'))&&(!event||event.source==='online'||editor?.source==='online')&&(signedIn?<button className="btn small" disabled={busy||savingStart||!!edit} onClick={()=>void refreshOnline()}>{busy?'Lade Online-Turniere …':onlineLoaded?'Online-Stand aktualisieren':'Online-Turniere laden'}</button>:<Link className="btn small" to="/login">Für Online-Turniere anmelden</Link>)}
   {event?.source==='local'&&<Link className="btn small" to={'/live/event/'+encodeURIComponent(event.id)} target="_blank" rel="noopener">Zuschaueransicht</Link>}
   {event&&<div className="event-view-switch" role="group" aria-label="Veranstaltungsansicht">
     {event.source==='local'&&<button className="btn small" aria-pressed={view==='overview'} disabled={!!edit||!!editor||savingEvent||savingStart||hallEditing} onClick={()=>changeView('overview')}>Übersicht</button>}
     <button className="btn small" aria-pressed={view==='control'} disabled={!!edit||!!editor||savingEvent||savingStart||hallEditing} onClick={()=>changeView('control')}>Turnierleitung</button>
    <button className="btn small" aria-pressed={view==='schedule'} disabled={hallEditing||savingEvent||savingStart} onClick={()=>changeView('schedule')}>Zeitplanung</button>
    <button className="btn small" aria-pressed={view==='hall'} disabled={!!edit||!!editor||savingEvent||savingStart} onClick={()=>changeView('hall')}>Hallenplan</button>
    <button className="btn small" aria-pressed={view==='participants'} disabled={!!edit||!!editor||savingEvent||savingStart||hallEditing} onClick={()=>changeView('participants')}>Teilnehmer</button>

   </div>}
   {!overview&&(!event||view==='schedule'||view==='hall'||event.source==='online')&&<div className="event-day-field"><label htmlFor="event-playing-day">Spieltag</label><select id="event-playing-day" value={chosen} disabled={savingStart||savingEvent||hallEditing||!!edit||!!editor||!days.length} onChange={e=>setDate(e.target.value)}>{!days.length&&<option value="">Kein Termin vorhanden</option>}{days.map(d=><option key={d} value={d}>{dateLabel(d)} ({plansOnDay(all,d).length})</option>)}</select></div>}
   {message&&<span className="event-save-message" role="status">{message}</span>}
   </div>
   {!overview&&!event&&<div className="event-source-filter">{(['local','draft','online'] as const).filter(s=>s!=='online'||legacyTest).map(s=><label key={s}><input type="checkbox" checked={sources[s]} onChange={e=>setSources(old=>({...old,[s]:e.target.checked}))}/>{s==='draft'?'Entwürfe':sourceLabels[s]} ({s==='local'?local.length:s==='draft'?drafts.length:online.length})</label>)}</div>}
   {editor&&<section className="event-editor event-editor-compact" aria-label={editor.id?'Veranstaltung bearbeiten':'Veranstaltung erstellen'}>
    <div className="event-editor-fields">
     <label className="field">Veranstaltungsname<input maxLength={100} disabled={savingEvent} value={editor.name} onChange={e=>setEditor({...editor,name:e.target.value})}/></label>
     {legacyTest&&<label className="field">Speicherart<select disabled={!!editor.id||savingEvent} value={editor.source} onChange={e=>{resetMemberFilter();setEditor({...editor,source:e.target.value as 'local'|'online',members:[]});}}><option value="local">{cloud?'Online-Turniere':'Lokale Turniere'}</option>{signedIn&&<option value="online">Online-Turniere</option>}</select></label>}
    </div>
    <div className="event-member-tools">
     <h3>Turniere zuordnen (optional) <span className="event-member-count">{editor.members.length} ausgewählt</span></h3>
     <input type="search" aria-label="Turniere suchen" placeholder="Turniere suchen …" disabled={savingEvent} value={memberSearch} onChange={e=>setMemberSearch(e.target.value)}/>
     <select aria-label="Turnierauswahl filtern" disabled={savingEvent} value={memberFilter} onChange={e=>setMemberFilter(e.target.value as typeof memberFilter)}><option value="all">Alle Turniere</option><option value="selected">Zugeordnet</option><option value="available">Nicht zugeordnet</option></select>
     <button type="button" className="btn small" disabled={savingEvent||!visibleMemberPlans.some(p=>!editor.members.includes(p.id))} onClick={()=>setEditor({...editor,members:[...new Set([...editor.members,...visibleMemberPlans.map(p=>p.id)])]})}>Alle angezeigten auswählen</button>
     <button type="button" className="btn small" disabled={savingEvent||!editor.members.length} onClick={()=>setEditor({...editor,members:[]})}>Auswahl aufheben</button>
    </div>
    {editor.source==='online'&&!onlineLoaded&&<p className="muted event-editor-note">Online-Turniere zuerst über den Ladebutton abrufen.</p>}
    <div className="event-member-list" role="region" aria-label="Turnierauswahl" tabIndex={0}>
     {visibleMemberPlans.map(p=><label key={p.key} className={editor.members.includes(p.id)?'is-selected':''}><input type="checkbox" disabled={savingEvent} checked={editor.members.includes(p.id)} onChange={e=>setEditor({...editor,members:e.target.checked?[...editor.members,p.id]:editor.members.filter(id=>id!==p.id)})}/><span><strong>{p.name}</strong><small>{p.date?dateLabel(p.date):'Termin offen'} · {p.start===null?'–':time(p.start)} · {p.tables} Flächen</small></span></label>)}
     {visibleUnknownMembers.map(id=><label key={id} className="is-selected"><input type="checkbox" disabled={savingEvent} checked onChange={()=>setEditor({...editor,members:editor.members.filter(v=>v!==id)})}/><span><strong>Zuordnung derzeit nicht verfügbar</strong><small>Abwählen zum Entfernen</small></span></label>)}
     {!visibleMemberPlans.length&&!visibleUnknownMembers.length&&<p className="muted event-editor-note">{!editorPlans.length&&!unknownMembers.length?'Keine freien Turniere zur Auswahl. Bereits anderen Veranstaltungen zugeordnete Turniere werden ausgeblendet.':'Keine passenden Turniere.'}</p>}
    </div>
    <div className="event-editor-footer"><p className="muted">{editor.members.length} Turniere zugeordnet. Entfernen einer Zuordnung löscht kein Turnier.</p>
     <div className="actions"><button type="button" className="btn danger" disabled={savingEvent} onClick={()=>{setEditor(null);setEventError('');}}>Abbrechen</button><button type="button" className="btn primary event-editor-save" disabled={savingEvent||!editor.name.trim()} onClick={()=>void persistEvent()}>{savingEvent?'Speichere …':'Veranstaltung speichern'}</button></div>
    </div>
   </section>}
   {requestedEvent&&!event&&<p role="status">{eventsLoaded?'Diese Veranstaltung ist in diesem Browser oder Konto nicht verfügbar.':'Veranstaltung wird geladen …'}</p>}
   {cloudError&&<p role="alert" className="field-error">{cloudError}</p>}
   {location.state?.attachmentError&&<p role="alert" className="field-error">{String(location.state.attachmentError)}</p>}
    {eventError&&<p role="alert" className="field-error">{eventError}</p>}
   {missingMembers.length>0&&<p role="status">Für {missingMembers.length} verknüpfte Turniere liegen noch keine Daten vor. Online-Stand laden oder Zuordnung prüfen.</p>}
  </section>}
  {deleteOpen&&event&&<TypedDeleteDialog title="Veranstaltung löschen?" name={event.name} description="Der Veranstaltungsdatensatz einschließlich Hallenplan und Zuordnungen wird gelöscht. Die Turniere bleiben standardmäßig erhalten." allowCascade={event.source==='local'} onCancel={()=>setDeleteOpen(false)} onDelete={cascade=>removeEvent(event,cascade)}/>}
  {copyName!==null&&event&&<EventActionDialog title="Veranstaltung kopieren" locked={savingEvent} onClose={()=>setCopyName(null)}>
   <div className="event-action-context"><strong>{event.name}</strong><span>{event.members.length} Wettbewerbe · Testkopie</span></div>
   <label className="field">Name der Testkopie<input maxLength={100} disabled={savingEvent} value={copyName} onChange={e=>{setCopyName(e.target.value);setCopyError('');}}/></label>
   <p className="muted">Alle zugeordneten, noch nicht gestarteten Turniere werden mit neuen Kennungen kopiert. Teilnehmerzahl, Doppelpaare, Zeitplan, Hallenplan und Tischkontingente bleiben erhalten. Alle Teilnehmer erhalten neue, eindeutige Testnamen; die Originalmeldungen bleiben unverändert. Auslosungen, Spielstände, Sperren einzelner Turniere und Zugänge werden nicht übernommen. Das Original bleibt unverändert.</p>
   {copyError&&<p role="alert" className="field-error">{copyError}</p>}
   <div className="actions"><button type="button" className="btn" disabled={savingEvent} onClick={()=>setCopyName(null)}>Abbrechen</button><button type="button" className="btn primary" disabled={savingEvent||!copyName.trim()} onClick={()=>void copyEvent()}>{savingEvent?'Kopiere …':'Testkopie erstellen'}</button></div>
  </EventActionDialog>}
  {overview&&<section aria-label="Gespeicherte Veranstaltungen" className="event-overview">
   {!eventsLoaded?<p role="status">Veranstaltungen werden geladen …</p>:events.length===0?<div className="card event-overview-empty"><h2>{cloud?'Neue Veranstaltung planen':'Noch keine Veranstaltungen'}</h2><p className="muted">Erstelle eine Veranstaltung und füge Wettbewerbe jetzt oder später hinzu.</p></div>:<div className="event-overview-grid">
    {events.map(item=>{
     const plans=(item.source==='local'?local:online).filter(p=>item.members.includes(p.id));
     const dates=eventDays(plans),complete=plans.length>0&&plans.length===item.members.length&&plans.every(p=>p.start!==null&&p.end!==null);
     const orderedPlans=[...plans].sort((a,b)=>(a.start??Infinity)-(b.start??Infinity)||a.name.localeCompare(b.name,'de-DE'));
     const missingCount=item.members.length-plans.length;
     const dateText=dates.length===0?'Termin noch nicht verfügbar':dates.length===1?dateLabel(dates[0]):dateLabel(dates[0])+' – '+dateLabel(dates[dates.length-1]);
     const first=complete?Math.min(...plans.map(p=>p.start!)):null,last=complete?Math.max(...plans.map(p=>p.end!)):null;
     const finish=last===null?'–':dateLabel(toLocalDateTime(new Date(last)).slice(0,10))+' '+time(last);
     return <Link key={item.id} className="card event-overview-card" to={'/events/schedule?event='+encodeURIComponent(item.id)} aria-label={item.name+' öffnen'} aria-disabled={savingEvent||!!editor} onClick={e=>{if(savingEvent||editor)e.preventDefault();}}>
      <div className="event-overview-card-head"><span className="event-overview-icon" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-13 4h3m3 0h3"/></svg></span><div><h2>{item.name}</h2><span className="muted">{dateText}</span></div><span className="event-overview-source">{legacyTest?sourceLabels[item.source]:<SyncLabel id={item.id}/>}</span></div>
      <div className="event-overview-metrics"><div><span>Turniere</span><strong>{item.members.length}</strong></div><div><span>Tische</span><strong>{item.venue?item.venue.tableCount:'Offen'}</strong></div></div>
      <div className="event-overview-footer"><span>{first!==null?dateLabel(toLocalDateTime(new Date(first)).slice(0,10))+' '+time(first)+' → '+finish:!item.members.length?'Noch keine Turniere':complete?'Zeitplan offen':'Zeitplan nicht vollständig geladen'}</span></div>
      <div className="event-overview-members">
       <h3>Enthaltene Turniere</h3>
       <ul>{orderedPlans.slice(0,6).map(p=><li key={p.key}><span>{p.name}</span></li>)}</ul>
       {orderedPlans.length>6&&<details onClick={e=>e.stopPropagation()}><summary>Weitere {orderedPlans.length-6} Turniere</summary><ul>{orderedPlans.slice(6).map(p=><li key={p.key}><span>{p.name}</span></li>)}</ul></details>}
       {missingCount>0&&<p className="muted">{missingCount} {missingCount===1?'Turnier':'Turniere'} noch nicht verfügbar{item.source==='online'&&!onlineLoaded?' – Online-Turniere laden.':'.'}</p>}
      </div>
      <strong className="ep-open">Veranstaltung öffnen →</strong>
     </Link>;
    })}
   </div>}
   {eventsLoaded&&<DeviceEntries kind="events"/>}
  </section>}
  {onlineError&&<p role="alert" className="field-error">{onlineError}</p>}
  {!overview&&<>{draftError&&<p role="alert" className="field-error">Gespeicherte Entwürfe konnten nicht geladen werden.</p>}
  {signedIn&&(!event?sources.online:event.source==='online')&&!onlineLoaded&&!busy&&<p className="muted">Online-Turniere sind noch nicht geladen. Die angezeigte Auswahl kann unvollständig sein.</p>}
  {event?.source==='local'&&<Transfer event={event} refresh={setEvents}/>}
  {event?.source==='local'&&view==='overview'?<EventOverview event={event}/>:event&&view==='participants'?<EventParticipantsPanel key={event.id} event={event} tournaments={(event.source==='local'?localRecords:onlineRecords.map(r=>r.tournament)).filter(t=>event.members.includes(t.id))} locked={savingEvent||missingMembers.length>0} onSave={persistRoster}/>:event&&view==='control'?<EventLivePanel key={event.id} event={event}/>:event&&view==='hall'?<EventVenuePanel key={event.id} event={event}
   competitions={event.members.map(id=>({id,tournament:records.get(event.source+':'+id)?.tournament}))}
   busy={savingEvent||!!missingMembers.length} onEditingChange={setHallEditing} onSave={persistVenue}/>:<>
  <section className="event-schedule-kpis" aria-label="Tageskennzahlen">
   <div><span>Ausgewählte Wettbewerbe</span><strong>{selected.length} von {rows.length}</strong></div>
   <div><span>Erster geplanter Start</span><strong>{start===null?'–':time(start)}</strong></div>
   <div><span>Voraussichtliches Spielende</span><strong>{end===null?'–':axisLabel(end)}</strong></div>
  </section>
  {(missing.length>0||duplicate)&&<div className="card"><p className="muted">{missing.length>0&&'Mindestens ein ausgewählter Wettbewerb hat keinen vollständigen Zeitplan. '}{duplicate&&'Gleichnamige Einträge können Entwurf und fertiges Turnier sein. Bitte bei Bedarf abwählen. '}</p></div>}
  <section className="card" aria-label="Gemeinsamer Zeitplan">
   <h2>Geplanter Ablauf {chosen&&'· '+dateLabel(chosen)}</h2>
   <p className="muted">Nur Planung · Rechnerische Prognose aus der gespeicherten Phasenplanung.</p>
   {edit&&<section id="event-start-collapse" className="event-start-collapse" aria-labelledby="event-start-heading">
    <button type="button" className="btn small event-start-close" aria-label="Startzeitbearbeitung einklappen" disabled={savingStart} onClick={()=>{setEdit(null);setStartError('');}}>×</button>
    <div className="event-start-collapse-body">
    <div className="event-start-time-column">
     <header className="event-start-collapse-head">
      <div><h3 id="event-start-heading">Startzeit ändern</h3><span>{edit.original.name} · {dateLabel(edit.original.scheduledStart!.slice(0,10))}</span></div>
     </header>


    <fieldset className="event-action-fields" disabled={savingStart}>
     <label className="event-start-label" htmlFor="event-new-start">Neue Startzeit</label>
     <div className="event-start-controls"><ClockTimePicker id="event-new-start" label="Startzeit" value={edit.time} onChange={value=>setEdit(old=>old?{...old,time:value}:old)}/>
      <div className="event-start-adjust">{[-15,-5,5,15].map(delta=><button type="button" key={delta} className="btn small" disabled={!parseClockTime(edit.time)} onClick={()=>{const parsed=parseClockTime(edit.time);if(!parsed)return;const n=Math.max(0,Math.min(1439,parsed.hour*60+parsed.minute+delta));setEdit({...edit,time:formatClockTime(Math.floor(n/60),n%60)!});}}>{delta>0?'+':''}{delta} Min.</button>)}</div>
     </div>
    </fieldset>
    </div>
    <div className="event-start-result-column">
    <div className="event-start-comparison">
     <div/><span>Bisher</span><span>Neu</span>
     <strong>Start</strong><strong>{edit.original.scheduledStart!.slice(11)}</strong><strong>{edit.time}</strong>
     <strong>Spielende</strong><strong>{comparisonEnd(eventPlanFromTournament(edit.original,'local').end)}</strong><strong>{comparisonEnd(preview?eventPlanFromTournament(preview,'local').end:null)}</strong>
    </div>
    <div className="actions event-start-actions"><button type="button" className="btn danger event-start-cancel" disabled={savingStart} onClick={()=>{setEdit(null);setStartError('');}}>Abbrechen</button><button type="button" className="btn primary event-start-save" disabled={!preview||savingStart||preview.scheduledStart===edit.original.scheduledStart} onClick={()=>void saveStart()}>{savingStart?'Speichere …':'Startzeit übernehmen'}</button></div>
    </div>
    </div>
    {previewError&&<p role="alert" className="field-error">{previewError}</p>}{startError&&<p role="alert" className="field-error">{startError} {edit.key.startsWith('online:')&&<a href={onlineWorkspaceUrl(edit.original.id)}>Einzelturnier zur Klärung öffnen</a>}</p>}
    <p className="muted">Der Ablaufplan zeigt die Vorschau. Erst beim Übernehmen wird der neue Zeitplan im ausgewählten Turnier gespeichert.</p>
   </section>}
   <div className="event-legend"><button className="btn small" aria-pressed={!fullDay} onClick={()=>setFullDay(false)}>Automatisch</button><button className="btn small" aria-pressed={fullDay} onClick={()=>setFullDay(true)}>24 Stunden</button><span><i/>Spielphase (Farbe je Wettbewerb)</span><span className="pause"><i/>Pause</span></div>
   {rows.length===0?<p>{event&&!event.members.length?'Noch keine Turniere zugeordnet. Erstelle ein Turnier oder füge ein bestehendes hinzu.':'Keine Turniere für diesen Tag vorhanden.'}</p>:<div className="event-schedule-scroll"><div className="event-schedule-chart">
    <div/><div className="event-time-axis">{start!==null&&ticks.map(t=><span key={t} style={{left:percent(t)+'%'}}>{axisLabel(t)}</span>)}</div>
    {rows.map((p,index)=><Fragment key={p.key}>
     <div className={'event-schedule-name'+(index%2?' is-alternate':'')+(edit?.key===p.key?' is-editing':'')}>
      <label className="event-row-title"><input type="checkbox" checked={!excluded.has(p.key)} aria-label={p.name+' in Tagesplanung berücksichtigen'} onChange={e=>setExcluded(old=>{const next=new Set(old);if(e.target.checked)next.delete(p.key);else next.add(p.key);return next;})}/><strong title={p.name}><PlanLink plan={p}/></strong></label><button className="btn small event-detail-toggle" type="button" aria-label={'Details zu '+p.name} aria-expanded={expandedPlans.has(p.key)} onClick={()=>setExpandedPlans(old=>{const next=new Set(old);if(next.has(p.key))next.delete(p.key);else next.add(p.key);return next;})}>{expandedPlans.has(p.key)?'▴':'▾'}</button>
      <div className="event-row-start">
       <strong>{p.start===null?'–':time(p.start)} – {p.end===null?'–':time(p.end)}</strong>
       <small>· {disciplineLabel(p.discipline)} · <span title={p.participants+' Teilnehmer'}>{p.participants} TN</span>{p.source==='draft'?' · Entwurf':''}</small>
       {event&&<button className="btn small" aria-expanded={edit?.key===p.key} aria-controls={edit?.key===p.key?'event-start-collapse':undefined} disabled={!!edit&&edit.key!==p.key||savingStart||!!editor||!records.get(p.key)?.tournament.scheduledStart||!["READY","REGISTRATION","DRAFT"].includes(records.get(p.key)?.tournament.status??'')||!!records.get(p.key)?.tournament.hasStarted} onClick={()=>{if(edit?.key===p.key){setEdit(null);setStartError('');}else beginEdit(p);}} aria-label={p.name+' Startzeit ändern'}>{edit?.key===p.key?'Einklappen':'Ändern'}</button>}
      </div>
     </div>
     <div className={'event-track'+(index%2?' is-alternate':'')+(edit?.key===p.key?' is-editing':'')}>
      {start!==null&&ticks.map(t=><i key={t} className="event-grid-line" style={{left:percent(t)+'%'}}/>)}
      {excluded.has(p.key)?<small className="event-track-note muted">Nicht berücksichtigt</small>:p.end===null?<small className="event-track-note muted">Zeitplan offen</small>:p.segments.filter(s=>s.end>axisStart&&s.start<axisEnd).map((s,i)=>{
       const shortLabel=s.label==='K.-o.-Phase'?'K.-o.':s.label==='Gruppenphase'?'Gruppe':s.label==='Schweizer System'?'Schweizer':s.label;
       return <div key={i} className={'event-phase-bar'+(s.kind==='break'?' is-break':'')} style={{left:percent(s.start)+'%',width:(percent(s.end)-percent(s.start))+'%',background:colors.get(p.key)}} title={s.label+' · '+time(s.start)+' – '+time(s.end)}>
        <span className="event-phase-label">{s.label}</span><span className="event-phase-label-short" aria-hidden="true">{shortLabel}</span>
       </div>;
      })}
     </div>
    {expandedPlans.has(p.key)&&<div className="event-inline-details"><div>{p.tables} Spielflächen{p.ceremony&&' · Siegerehrung: '+p.ceremony.replace('T',' ')}</div>{p.warnings.map((w,i)=><p key={i} className="muted">{w}</p>)}</div>}
     </Fragment>)}

   </div></div>}
  </section>
  {event?.source==='local'&&<EventForecastPanel event={event}/>}
  {noDate.length>0&&<section className="card"><h3>Ohne gültigen Termin</h3>{noDate.map(p=><p key={p.key}><PlanLink plan={p}/> · {sourceLabels[p.source]}</p>)}</section>}
<p className="muted">Die Tagesübersicht ist außerhalb einer Veranstaltung schreibgeschützt. Startzeitänderungen innerhalb einer Veranstaltung werden erst nach ausdrücklicher Übernahme im jeweiligen Turnier gespeichert. Die Live-Prognose verändert die gespeicherte Planung nicht.</p>
  </>}
  </>}
 </div>;
}
