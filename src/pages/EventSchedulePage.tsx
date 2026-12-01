import { useEffect,useMemo,useRef,useState,Fragment } from 'react';
import { Link,useSearchParams } from 'react-router-dom';
import type { DemoTournament } from '@/data/demoTournaments';
import { listEvents,saveEvent,type TournamentEvent,type EventDraft } from '@/domain/eventStore';
import { useAccount } from '@/lib/useAccount';
import { getAllMockTournaments,rescheduleLocalTournament } from '@/services/mockTournamentStore';
import { listSavedCreationDraftsAtomic } from '@/domain/savedCreationDraftStore';
import { listOnlineCatalog,loadConfirmedOnlineBackup,onlineWorkspaceUrl,rescheduleOnlineTournament } from '@/services/onlineTournaments';
import { backupTournamentRecord } from '@/services/localTournamentStorage';
import { eventPlanFromTournament,eventPlanFromDraft,eventDays,plansOnDay,eventDayBounds,tableDemand,rescheduleEventTournament,type EventPlan,type EventSource } from '@/domain/eventSchedule';
import { toLocalDateTime } from '@/domain/tournamentSchedule';
import { disciplineLabel } from '@/domain/sports';

const sourceLabels:Record<EventSource,string>={local:'Lokal',online:'Online',draft:'Entwurf'};
const palette=['#315b88','#12746e','#76528e','#a34d25','#4b6685','#39774c','#8d4666','#546d34'];
const time=(n:number)=>toLocalDateTime(new Date(n)).slice(11);
const dateLabel=(d:string)=>d.split('-').reverse().join('.');
function PlanLink({plan}:{plan:EventPlan}){
 if(plan.source==='online')return <a href={onlineWorkspaceUrl(plan.id)}>{plan.name}</a>;
 return <Link to={plan.source==='draft'?'/tournaments/new?draft='+encodeURIComponent(plan.id):'/tournaments/'+plan.id+'/control'}>{plan.name}</Link>;
}
export function EventSchedulePage(){
 const {session}=useAccount();
 return <EventScheduleWorkspace key={session?.user.id??'local'} ownerId={session?.user.id&&!session.user.is_anonymous?session.user.id:null}/>;
}
function EventScheduleWorkspace({ownerId}:{ownerId:string|null}){
 const signedIn=!!ownerId;
 const [params,setParams]=useSearchParams();
 const [events,setEvents]=useState<TournamentEvent[]>([]);
 const [eventsLoaded,setEventsLoaded]=useState(false);
 const [eventError,setEventError]=useState('');
 const [editor,setEditor]=useState<EventDraft|null>(null);
 const [savingEvent,setSavingEvent]=useState(false);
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
 const [capacity,setCapacity]=useState('');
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
   if(alive.current){setOnlineRecords(plans);setOnlineLoaded(true);if(failures.length)setOnlineError('Nicht alle Online-Turniere konnten geladen werden: '+failures.join(', ')+'. Der Bedarf ist daher möglicherweise unvollständig.');}
  }catch{if(alive.current)setOnlineError('Online-Turniere konnten nicht geladen werden.');}
  finally{if(alive.current)setBusy(false);}
 }
 useEffect(()=>{
  let active=true;
  const refresh=()=>void listEvents(ownerId).then(rows=>{if(active){setEvents(rows);setEventsLoaded(true);}}).catch(()=>{if(active){setEventsLoaded(true);setEventError('Veranstaltungen konnten nicht geladen werden.');}});
  refresh();window.addEventListener('focus',refresh);
  return()=>{active=false;window.removeEventListener('focus',refresh);};
 },[ownerId]);
 const requestedEvent=params.get('event');
 const event=events.find(e=>e.id===requestedEvent);
 const local=useMemo(()=>localRecords.map(t=>eventPlanFromTournament(t,'local')),[localRecords]);
 const online=useMemo(()=>onlineRecords.map(r=>eventPlanFromTournament(r.tournament,'online')),[onlineRecords]);
 const records=new Map<string,{tournament:DemoTournament;revision?:number}>([...localRecords.map(t=>['local:'+t.id,{tournament:t}] as const),...onlineRecords.map(r=>['online:'+r.tournament.id,r] as const)]);
 let preview:DemoTournament|null=null,previewError='';
 if(edit){try{preview=rescheduleEventTournament(edit.original,edit.original.scheduledStart!.slice(0,10)+'T'+edit.time);}catch(e){previewError=e instanceof Error?e.message:'Ungültige Uhrzeit.';}}
 const basePlans=requestedEvent&&!event?[]:event?[...local,...online].filter(p=>p.source===event.source&&event.members.includes(p.id)):[...local,...drafts,...online].filter(p=>sources[p.source]);
 const all=preview&&edit?basePlans.map(p=>p.key===edit.key?eventPlanFromTournament(preview!,p.source as 'local'|'online'):p):basePlans;
 const missingMembers=event?event.members.filter(id=>!basePlans.some(p=>p.id===id)):[];
 function selectEvent(id:string){
  setParams(id?{event:id}:{});setEditor(null);setEdit(null);setDate('');setExcluded(new Set());setMessage('');setEventError('');
 }
 function openNew(){
  setEdit(null);setEditor({name:'',source:'local',members:[],capacity:null});setEventError('');
 }
 async function persistEvent(){
  if(!editor||savingEvent)return;
  setSavingEvent(true);setEventError('');
  try{
   const saved=await saveEvent(editor,ownerId);
   if(!alive.current)return;
   setEvents(old=>[...old.filter(e=>e.id!==saved.id),saved].sort((a,b)=>a.name.localeCompare(b.name,'de-DE')));
   selectEvent(saved.id);setMessage('Veranstaltung gespeichert.');
  }catch(e){if(alive.current)setEventError(e instanceof Error?e.message:'Veranstaltung konnte nicht gespeichert werden.');}
  finally{if(alive.current)setSavingEvent(false);}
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
 const editorPlans=editor?.source==='online'?online:local;
 const days=eventDays(all);
 const chosen=days.includes(date)?date:days.slice().sort((a,b)=>plansOnDay(all,b).length-plansOnDay(all,a).length||a.localeCompare(b))[0]??'';
 const rows=plansOnDay(all,chosen);
 const selected=rows.filter(p=>!excluded.has(p.key));
 const bounds=eventDayBounds(chosen);
 const segments=selected.flatMap(p=>p.segments).filter(s=>bounds&&s.end>bounds[0]&&s.start<bounds[1]);
 const start=bounds&&segments.length?Math.max(bounds[0],Math.min(...segments.map(s=>s.start))):null;
 const end=bounds&&segments.length?Math.min(bounds[1],Math.max(...segments.map(s=>s.end))):null;
 const axisStart=start===null?0:Math.max(bounds![0],Math.floor(start/3600000)*3600000);
 const axisEnd=end===null?1:Math.min(bounds![1],Math.ceil(end/3600000)*3600000);
 const span=Math.max(1,axisEnd-axisStart);
 const ticks=Array.from({length:Math.min(26,Math.floor(span/3600000)+1)},(_,i)=>axisStart+i*3600000);
 if(ticks.at(-1)!==axisEnd)ticks.push(axisEnd);
 const percent=(n:number)=>Math.max(0,Math.min(100,(n-axisStart)/span*100));
 const demand=tableDemand(selected,chosen);
 const peak=Math.max(0,...demand.map(d=>d.demand));
 const capacityNumber=event?event.capacity:capacity.trim()!==''&&Number.isInteger(Number(capacity))&&Number(capacity)>0?Number(capacity):null;
 const missing=selected.filter(p=>p.end===null||!p.segments.length);
 const noDate=all.filter(p=>!p.date);
 const colors=new Map(rows.map((p,i)=>[p.key,palette[(event?Math.max(0,event.members.indexOf(p.id)):i)%palette.length]]));
 const mixedSports=new Set(selected.map(p=>p.sport)).size>1;
 const duplicate=selected.some(p=>selected.some(q=>p.key!==q.key&&p.name.trim().toLocaleLowerCase('de-DE')===q.name.trim().toLocaleLowerCase('de-DE')));
 const axisLabel=(n:number)=>n===bounds?.[1]?'24:00':time(n);
 return <div className="tournament-dashboard event-schedule-page">
  <header className="dashboard-page-hero"><div><p className="dashboard-kicker">VERANSTALTUNGSPLANUNG</p><h1>{event?event.name:'Tagesübersicht'}</h1><p className="muted">Alle ausgewählten Wettbewerbe eines Tages auf einer gemeinsamen Zeitachse.</p></div><Link className="btn" to="/">Zurück zu Turnieren</Link></header>
  <section className="card event-management" aria-label="Veranstaltungen">
   <div className="event-toolbar"><label className="field">Veranstaltung<select value={event?.id??''} disabled={savingEvent||savingStart} onChange={e=>selectEvent(e.target.value)}><option value="">Alle Turniere – Tagesübersicht</option>{events.map(e=><option key={e.id} value={e.id}>{e.name} ({e.source==='local'?'Lokal':'Online'})</option>)}</select></label>
   <button className="btn primary" disabled={savingStart||savingEvent} onClick={openNew}>+ Veranstaltung erstellen</button>
   {event&&<button className="btn" disabled={savingStart||savingEvent} onClick={()=>{setEdit(null);setEditor({...event});setEventError('');}}>Veranstaltung bearbeiten</button>}</div>
   {editor&&<div className="event-editor">
    <div className="event-toolbar"><label className="field">Veranstaltungsname<input maxLength={100} disabled={savingEvent} value={editor.name} onChange={e=>setEditor({...editor,name:e.target.value})}/></label>
    <label className="field">Speicherart<select disabled={!!editor.id||savingEvent} value={editor.source} onChange={e=>setEditor({...editor,source:e.target.value as 'local'|'online',members:[]})}><option value="local">Lokale Turniere</option>{signedIn&&<option value="online">Online-Turniere</option>}</select></label>
    <label className="field">Gemeinsame Spielflächen<input type="number" min="1" max="9999" disabled={savingEvent} value={editor.capacity??''} onChange={e=>setEditor({...editor,capacity:e.target.value===''?null:Number(e.target.value)})}/></label></div>
    <div className="actions"><h3>Bestehende Turniere zuordnen</h3><button className="btn small" disabled={savingEvent||!editorPlans.length} onClick={()=>setEditor({...editor,members:[...new Set([...editor.members,...editorPlans.map(p=>p.id)])]})}>Alle angezeigten auswählen</button><button className="btn small" disabled={savingEvent||!editor.members.length} onClick={()=>setEditor({...editor,members:[]})}>Auswahl aufheben</button></div>
    {editor.source==='online'&&!onlineLoaded&&<p className="muted">Online-Turniere zuerst über den Ladebutton abrufen.</p>}
    <div className="event-member-list">{editorPlans.map(p=><label key={p.key}><input type="checkbox" disabled={savingEvent} checked={editor.members.includes(p.id)} onChange={e=>setEditor({...editor,members:e.target.checked?[...editor.members,p.id]:editor.members.filter(id=>id!==p.id)})}/><span><strong>{p.name}</strong><small>{p.date?dateLabel(p.date):'Termin offen'} · {p.start===null?'–':time(p.start)} · {p.tables} Flächen</small></span></label>)}
    {editor.members.filter(id=>!editorPlans.some(p=>p.id===id)).map(id=><label key={id}><input type="checkbox" disabled={savingEvent} checked onChange={()=>setEditor({...editor,members:editor.members.filter(v=>v!==id)})}/><span>Zuordnung derzeit nicht verfügbar (abwählen zum Entfernen)</span></label>)}</div>
    <p className="muted">{editor.members.length} Turniere zugeordnet. Entfernen einer Zuordnung löscht kein Turnier.</p>
    <div className="actions"><button className="btn primary" disabled={savingEvent||!editor.name.trim()||!editor.members.length} onClick={()=>void persistEvent()}>{savingEvent?'Speichere …':'Veranstaltung speichern'}</button><button className="btn" disabled={savingEvent} onClick={()=>setEditor(null)}>Abbrechen</button></div>
   </div>}
   {requestedEvent&&!event&&<p role="status">{eventsLoaded?'Diese Veranstaltung ist in diesem Browser oder Konto nicht verfügbar.':'Veranstaltung wird geladen …'}</p>}
   {eventError&&<p role="alert" className="field-error">{eventError}</p>}{message&&<p role="status">{message}</p>}
   {event&&<p className="muted">{event.members.length} verknüpfte Turniere · Zuordnung in diesem Browser gespeichert. {event.source==='online'?'Bestätigte Startzeitänderungen werden in der Online-Datenbank gespeichert.':''}</p>}
   {missingMembers.length>0&&<p role="status">Für {missingMembers.length} verknüpfte Turniere liegen noch keine Daten vor. Online-Stand laden oder Zuordnung prüfen.</p>}
  </section>
  <section className="card event-toolbar" aria-label="Tagesübersicht Einstellungen">
   <label className="field">Spieltag<select value={chosen} disabled={savingStart||!!edit} onChange={e=>setDate(e.target.value)}>{!days.length&&<option value="">Kein Termin vorhanden</option>}{days.map(d=><option key={d} value={d}>{dateLabel(d)} ({plansOnDay(all,d).length})</option>)}</select></label>
   <label className="field">Verfügbare Spielflächen<input type="number" min="1" max="9999" value={event?(event.capacity??''):capacity} readOnly={!!event} placeholder="Optional" onChange={e=>setCapacity(e.target.value)}/></label>
   {!event&&<div className="event-source-filter">{(['local','draft','online'] as const).map(s=><label key={s}><input type="checkbox" checked={sources[s]} onChange={e=>setSources(old=>({...old,[s]:e.target.checked}))}/>{s==='draft'?'Entwürfe':sourceLabels[s]} ({s==='local'?local.length:s==='draft'?drafts.length:online.length})</label>)}</div>}
   {signedIn?<button className="btn small" disabled={busy||savingStart||!!edit} onClick={()=>void refreshOnline()}>{busy?'Lade Online-Turniere …':onlineLoaded?'Online-Stand aktualisieren':'Online-Turniere laden'}</button>:<Link className="btn small" to="/login">Für Online-Turniere anmelden</Link>}
  </section>
  {draftError&&<p role="alert" className="field-error">Gespeicherte Entwürfe konnten nicht geladen werden.</p>}
  {onlineError&&<p role="alert" className="field-error">{onlineError}</p>}
  {signedIn&&(!event?sources.online:event.source==='online')&&!onlineLoaded&&!busy&&<p className="muted">Online-Turniere sind noch nicht geladen. Die angezeigte Auswahl kann unvollständig sein.</p>}
  <section className="event-schedule-kpis" aria-label="Tageskennzahlen">
   <div><span>Ausgewählte Wettbewerbe</span><strong>{selected.length} von {rows.length}</strong></div>
   <div><span>Erster geplanter Start</span><strong>{start===null?'–':time(start)}</strong></div>
   <div><span>Voraussichtliches Spielende</span><strong>{end===null?'–':axisLabel(end)}</strong></div>
   <div className={capacityNumber!==null&&peak>capacityNumber?'over-capacity':''}><span>Max. paralleler Flächenbedarf (Plan)</span><strong>{peak||'–'}{capacityNumber!==null?' / '+capacityNumber:''}</strong></div>
  </section>
  {capacityNumber!==null&&peak>capacityNumber&&<p className="wizard-schedule-errors" role="status">Die geplanten Flächenkontingente überschreiten die verfügbare Kapazität um bis zu {peak-capacityNumber}. Zeitplan oder Tischkontingente prüfen.</p>}
  {(missing.length>0||duplicate||mixedSports)&&<div className="card"><p className="muted">{missing.length>0&&'Mindestens ein ausgewählter Wettbewerb hat keinen vollständigen Zeitplan. '}{duplicate&&'Gleichnamige Einträge können Entwurf und fertiges Turnier sein. Bitte bei Bedarf abwählen. '}{mixedSports&&'Unterschiedliche Sportarten: Die Flächenzahl ist nur vergleichbar, wenn dieselben Flächen genutzt werden können.'}</p></div>}
  <section className="card" aria-label="Gemeinsamer Zeitplan">
   <h2>Geplanter Ablauf {chosen&&'· '+dateLabel(chosen)}</h2>
   <p className="muted">Rechnerische Prognose aus der gespeicherten Phasenplanung. Flächenbedarf = Summe der konfigurierten Kontingente während der Spielphasen; keine tatsächliche Tischbelegung oder Reservierung.</p>
   {edit&&<div className="event-start-editor"><strong>Startzeit ändern: {edit.original.name} · {dateLabel(edit.original.scheduledStart!.slice(0,10))}</strong><div className="event-toolbar">
    <label className="field">Neue Startzeit<input type="time" step="60" disabled={savingStart} value={edit.time} onChange={e=>setEdit({...edit,time:e.target.value})}/></label>
    <div className="actions">{[-15,-5,5,15].map(delta=><button key={delta} className="btn small" disabled={savingStart||!edit.time} onClick={()=>{const [h,m]=edit.time.split(':').map(Number);const n=Math.max(0,Math.min(1439,h*60+m+delta));setEdit({...edit,time:String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')});}}>{delta>0?'+':''}{delta} Min.</button>)}</div>
    <button className="btn primary" disabled={!preview||savingStart||preview.scheduledStart===edit.original.scheduledStart} onClick={()=>void saveStart()}>{savingStart?'Speichere …':'Startzeit übernehmen'}</button><button className="btn" disabled={savingStart} onClick={()=>{setEdit(null);setStartError('');}}>Abbrechen</button></div>
    {previewError&&<p role="alert" className="field-error">{previewError}</p>}{startError&&<p role="alert" className="field-error">{startError} {edit.key.startsWith('online:')&&<a href={onlineWorkspaceUrl(edit.original.id)}>Einzelturnier zur Klärung öffnen</a>}</p>}{preview&&<p className="muted">Vorschau – noch nicht gespeichert. Endzeiten und Flächenbedarf werden sofort neu berechnet. Die Übernahme gilt für das Originalturnier und damit auch für andere Ansichten.</p>}</div>}
   <div className="event-legend"><span><i/>Spielphase (Farbe je Wettbewerb)</span><span className="pause"><i/>Pause</span><span className="demand"><i/>Flächenbedarf</span></div>
   {rows.length===0?<p>Keine Turniere für diesen Tag vorhanden.</p>:<div className="event-schedule-scroll"><div className="event-schedule-chart">
    <div/><div className="event-time-axis">{start!==null&&ticks.map(t=><span key={t} style={{left:percent(t)+'%'}}>{axisLabel(t)}</span>)}</div>
    {rows.map(p=><Fragment key={p.key}><div className="event-schedule-name"><label><input type="checkbox" checked={!excluded.has(p.key)} aria-label={p.name+' in Tagesplanung berücksichtigen'} onChange={e=>setExcluded(old=>{const next=new Set(old);if(e.target.checked)next.delete(p.key);else next.add(p.key);return next;})}/><strong><PlanLink plan={p}/></strong></label><small>{sourceLabels[p.source]} · {disciplineLabel(p.discipline)} · {p.participants} Teilnehmer · {p.tables} Flächen</small>{event&&<div className="event-row-start"><strong>{p.start===null?'–':time(p.start)} – {p.end===null?'–':time(p.end)}</strong><button className="btn small" disabled={!!edit||savingStart||!!editor||!records.get(p.key)?.tournament.scheduledStart||!["READY","REGISTRATION","DRAFT"].includes(records.get(p.key)?.tournament.status??'')||!!records.get(p.key)?.tournament.hasStarted} onClick={()=>beginEdit(p)} aria-label={p.name+' Startzeit ändern'}>Ändern</button></div>}</div>
    <div className="event-track">{start!==null&&ticks.map(t=><i key={t} className="event-grid-line" style={{left:percent(t)+'%'}}/>)}{excluded.has(p.key)?<small className="muted">Nicht berücksichtigt</small>:p.end===null?<small className="muted">Zeitplan offen</small>:p.segments.filter(s=>s.end>axisStart&&s.start<axisEnd).map((s,i)=><div key={i} className={'event-phase-bar'+(s.kind==='break'?' is-break':'')} style={{left:percent(s.start)+'%',width:(percent(s.end)-percent(s.start))+'%',background:colors.get(p.key)}} title={s.label+' · '+time(s.start)+' – '+time(s.end)}>{s.label}</div>)}</div></Fragment>)}
    <div className="event-schedule-name"><strong>Flächenbedarf</strong><small>Geplante Kontingente</small></div><div className="event-track">{demand.map((d,i)=><div key={i} className={'event-capacity-bar'+(capacityNumber!==null&&d.demand>capacityNumber?' over-capacity':'')} title={time(d.start)+' – '+axisLabel(d.end)+': '+d.demand+' Flächen'} style={{left:percent(d.start)+'%',width:(percent(d.end)-percent(d.start))+'%'}}>{d.demand}</div>)}</div>
   </div></div>}
  </section>
  <section className="card event-schedule-details"><h2>Wettbewerbe im Detail</h2>{selected.map(p=><details key={p.key}><summary>{p.name} · {p.start===null?'–':time(p.start)} – {p.end===null?'offen':toLocalDateTime(new Date(p.end)).replace('T',' ')} · {p.tables} Flächen</summary><ul>{p.segments.map((s,i)=><li key={i}>{toLocalDateTime(new Date(s.start)).replace('T',' ')} – {toLocalDateTime(new Date(s.end)).replace('T',' ')}: {s.label}</li>)}{p.ceremony&&<li>Siegerehrung: {p.ceremony.replace('T',' ')}</li>}</ul>{p.warnings.map((w,i)=><p key={i} className="muted">{w}</p>)}<PlanLink plan={p}/></details>)}
   {noDate.length>0&&<div><h3>Ohne gültigen Termin</h3>{noDate.map(p=><p key={p.key}><PlanLink plan={p}/> · {sourceLabels[p.source]}</p>)}</div>}
  </section>
  <p className="muted">Die Tagesübersicht ist außerhalb einer Veranstaltung schreibgeschützt. Startzeitänderungen innerhalb einer Veranstaltung werden erst nach ausdrücklicher Übernahme im jeweiligen Turnier gespeichert. Die zentrale Live-Zuweisung gemeinsamer Tische folgt separat.</p>
 </div>;
}
