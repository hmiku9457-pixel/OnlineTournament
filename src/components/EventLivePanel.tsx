import {resolvedLinks} from '@/domain/eventRoster'
import {buildDashboardTournament} from '@/domain/tournamentDashboard'
import {estimateRemainingTournamentMinutes} from '@/services/mockDuration'
import {AssignmentClock,QueuePair,QueueHeading} from './Operations'
import {getActiveSwissRecordLookup} from '@/services/activeSwissRecords'
import {getMockAudit} from '@/services/mockAudit'
import {assignmentStarts} from '@/domain/operationalTime'
import {competitionColor} from '@/domain/eventDisplay'
import {moveMockMatchToTable} from '@/services/mockRuntime'
import {eligibleEventTables,validateEventVenue} from '@/domain/eventVenue'
import {eventControlForTournament} from '@/services/eventControlState'
import {PaperSearch} from './PaperAccess'
import {SlipPrint} from './SlipPrint'
import {IdentityCorrection} from './IdentityCorrection';
import {ask} from './ask';
import {editIdentity,identityVersion,identityPreview} from '@/services/eventIdentity';
import { ConfirmAllReviews } from './ConfirmAllReviews';
import {useContext} from 'react'
import {WorkspaceView} from './workspaceView'
import {ApprovalRows} from './ApprovalRows'
import {EventRosterPanel} from '@/components/EventRosterPanel';
import {useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {Link} from 'react-router-dom';
import {SportResultEntry} from '@/components/SportResultEntry';
import type {TournamentEvent} from '@/domain/eventStore';
import {listEvents, saveEvent} from '@/domain/eventStore';
import {eventPeople,confirmedEventIdentity,eventIdentityQuestions,eventSidePeople,eventPersonConflict} from '@/domain/eventPeople';
import {requiresFinalApproval} from '@/domain/matchFinalization';
import {sportScoring} from '@/domain/sportScoring';
import {eventTableLimit} from '@/domain/eventVenue';
import {eventConfigMatches,eventControlState,type EventControlState} from '@/services/eventControlState';
import {activateEventControl,deactivateEventControl,autoAssignEvent,updateEventControl} from '@/services/eventControl';
import {getPendingGroupCutoff,getPendingSwissCutoff,canEditMockMatch,assignMockEventMatch,eventAssignmentReason,getEventRuntimeSnapshot,getMockRuntimeMatches,getPendingMockApproval,getMockApprovalReviewMatches,getMockStoredResult,confirmMockApprovalReviewMatch,confirmAllMockApprovalReviewMatches,getMockApprovalReviewSnapshot,approveMockProgress,unassignMockMatch,reconcileWithdrawalsForTournament} from '@/services/mockRuntime';
import {getAllMockTournaments,updateMockTournamentStatus} from '@/services/mockTournamentStore';
import {getActiveStage,getNextStartableStage,getStageStartIssue,startStage,completeStage,canFinishBreak} from '@/services/mockPhaseLifecycle';
import {getInlineBreakStatus} from '@/services/mockInlineBreak';
import {flushPendingLocalTournamentWrites,getTournamentStorageError,runLocalEventBatch} from '@/services/localTournamentStorage';
import './EventLivePanel.css';

const statusText:Record<string,string>={READY:'Bereit',DRAFT:'Entwurf',REGISTRATION:'Anmeldung',RUNNING:'Läuft',PAUSED:'Pausiert',FINISHED:'Abgeschlossen',ABORTED:'Abgebrochen'};
function LiveDialog({title,children,onClose,busy}:{title:string;children:ReactNode;onClose:()=>void;busy:boolean}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const d=ref.current;if(d&&!d.open)d.showModal();return()=>{if(d?.open)d.close();};},[]);
 return <dialog className="event-action-dialog event-live-dialog" ref={ref} aria-label={title} onCancel={e=>{e.preventDefault();if(!busy)onClose();}}>
  <header><h2>{title}</h2><button className="btn small" disabled={busy} onClick={onClose} aria-label="Schließen">×</button></header>{children}
 </dialog>;
}
export function EventLivePanel({event,showQueue=true}:{event:TournamentEvent;showQueue?:boolean}){
 const [revision,setRevision]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const [selectedMatch,setSelectedMatch]=useState(''),[selectedTable,setSelectedTable]=useState<number|null>(null);
 const [filter,setFilter]=useState(''),[query,setQuery]=useState(''),[queueLimit,setQueueLimit]=useState(40);
 const [identityOpen,setIdentityOpen]=useState(false);
 const [identityDeferred,setIdentityDeferred]=useState(false);
 const [rosterId,setRosterId]=useState(''),[rosterRevision,setRosterRevision]=useState(0);
 const [reviewId,setReviewId]=useState(''),[confirm,setConfirm]=useState<{title:string;detail:string;action:()=>void}|null>(null);
 const pending=useRef(false);
 useEffect(()=>{const refresh=()=>setRevision(v=>v+1);const events=['mock-runtime-change','mock-phase-change','mock-draw-change','mock-audit-change','tournament-canonical-refresh','focus','tournament-storage-integrity-change'];events.forEach(e=>window.addEventListener(e,refresh));return()=>events.forEach(e=>window.removeEventListener(e,refresh));},[]);
 const live=useMemo(()=>event.source==='local'?eventControlState(event.id):undefined,[event.id,event.source,event.revision,revision]);
 const state=useMemo<EventControlState|undefined>(()=>{
  if(live)return live;
  if(event.source!=='local'||!event.venue||validateEventVenue(event.venue,event.members).length)return;
  const tournaments=getAllMockTournaments().filter(t=>event.members.includes(t.id));
  return {eventId:event.id,eventRevision:event.revision,members:event.members,venue:event.venue,
    links:resolvedLinks(event.roster??[],tournaments,event.links??{}),priorities:{}};
 },[event,live,revision]);
 const preview=!live;
 const snapshot=useMemo(()=>state?getEventRuntimeSnapshot(state):null,[state,revision]);
 const people=useMemo(()=>eventPeople(snapshot?.tournaments??[]),[snapshot]);
 const storageError=getTournamentStorageError();
 const stale=!!state&&!eventConfigMatches(event,state);
 const workspace=useContext(WorkspaceView)
 const locked=busy||!!storageError||!!workspace?.reading;
 const allowAssign=!!live&&!stale&&!snapshot?.issues.length&&!locked;
 const current=selectedMatch?snapshot?.waiting.find(e=>e.match.id===selectedMatch):undefined;
 const occupied=new Map(snapshot?.active.map(e=>[e.match.physicalTable,e])??[]);
 const tableEntry=selectedTable===null?undefined:occupied.get(selectedTable);

 const ordered=(snapshot?.waiting??[]).slice().sort((a,b)=>(state?.priorities[b.tournament.id]??0)-(state?.priorities[a.tournament.id]??0)||Number(!!b.match.startedAt)-Number(!!a.match.startedAt)||a.tournament.name.localeCompare(b.tournament.name,'de-DE'));
 const [availability,setAvailability]=useState('all'),[group,setGroup]=useState(''),[day,setDay]=useState(''),[sortByRest,sortRest]=useState(false);
 const groups=[...new Set(ordered.map(e=>e.match.round).filter(r=>r.startsWith('Gruppe ')))];
 const days=[...new Set(ordered.map(e=>String(e.match.matchDay??'')).filter(Boolean))];
 const candidates=ordered.filter(e=>(!filter||e.tournament.id===filter)&&(!query||[e.match.sideA,e.match.sideB,e.tournament.name].join(' ').toLocaleLowerCase('de-DE').includes(query.toLocaleLowerCase('de-DE'))));
 const choices=candidates.filter(({match:m})=>(!groups.includes(group)||m.round===group)&&(!days.includes(day)||String(m.matchDay)===day)).map(entry=>{
  // Every free, eligible table shares the same sporting and participant checks.
  const rules=state!.venue.tables;
  const eligible=rules.filter(t=>!t.blocked&&(!t.reservedFor||t.reservedFor===entry.tournament.id));
  const table=eligible.find(t=>!occupied.has(t.number))??eligible[0]??rules[0];
  const reason=table?eventAssignmentReason(state!,snapshot!,entry,table.number):'Kein zulässiger Tisch frei.';
  const available=!reason&&table?[table]:[];
  const rest=Math.min(entry.match.pauseA??-1,entry.match.pauseB??-1);
  return {entry,available,rest,reason};
 });
 const ready=choices.filter(c=>c.available.length);
 const longest=Math.max(-1,...ready.filter(c=>!c.entry.match.startedAt).map(c=>c.rest));
 const queue=choices.filter(c=>availability==='all'||(availability==='ready')===!!c.available.length);
 if(sortByRest)queue.sort((a,b)=>Number(!!b.entry.match.startedAt)-Number(!!a.entry.match.startedAt)||b.rest-a.rest);
 const rosterTournament=snapshot?.tournaments.find(t=>t.id===rosterId);
 const [threshold,setThreshold]=useState(30)
 const [cards,setCards]=useState(false)
 const [picker,setPicker]=useState<number|null>(null)
 const info=useMemo(()=>new Map(snapshot?.tournaments.map(t=>[t.id,{progress:buildDashboardTournament(t,0).percent,remaining:estimateRemainingTournamentMinutes(t),starts:assignmentStarts(getMockAudit(t.id)),record:getActiveSwissRecordLookup(t)}])),[snapshot])
 const [edit,setEdit]=useState('');
 const reviewTournament=snapshot?.tournaments.find(t=>t.id===reviewId);
 const review=reviewTournament?getPendingMockApproval(reviewTournament):null;
 const reviewMatches=reviewTournament&&review?getMockApprovalReviewMatches(reviewTournament).filter(m=>!getMockStoredResult(m.id)?.reviewConfirmed):[];
 const editing=reviewMatches.find(m=>m.id===edit);
 const questions=useMemo(()=>eventIdentityQuestions(people,state?.links??{}),[people,state]);
 const question=questions[0];
 const showQuestion=!preview&&!locked&&!!question&&!!state&&!stale&&!snapshot?.active.length&&!identityDeferred&&!identityOpen&&!confirm&&!reviewId&&!tableEntry&&!rosterId;
 async function run(action:()=>void|Promise<void>,success='',requireCurrent=true){
  if(pending.current||storageError||workspace?.reading)return;
  pending.current=true;setBusy(true);setError('');setMessage('');
  try{
   await flushPendingLocalTournamentWrites();
   if(requireCurrent){const latest=(await listEvents(null)).find(e=>e.id===event.id);const active=eventControlState(event.id);
    if(!latest||!active||!eventConfigMatches(latest,active))throw new Error('Veranstaltungskonfiguration wurde geändert. Zentrale Leitung zuerst beenden und neu aktivieren.');}
   await action();await flushPendingLocalTournamentWrites();if(success)setMessage(success);
  }catch(e){setError(e instanceof Error?e.message:'Aktion fehlgeschlagen.');}
  finally{pending.current=false;setBusy(false);setRevision(v=>v+1);}
 }
 function assign(matchId:string,number:number){
  void run(()=>{runLocalEventBatch(()=>{const reason=assignMockEventMatch(event.id,matchId,number);if(reason)throw new Error(reason);});setSelectedMatch('');},'Spiel zugewiesen.');
 }
 function changeState(action:(current:EventControlState)=>EventControlState){
  void run(async()=>{const latest=eventControlState(event.id);if(!latest)throw new Error('Zentrale Leitung nicht aktiv.');await updateEventControl(action(latest));});
 }
 function identityAction(distinct:boolean,left:string,right:string){
   if(!state||!snapshot)return;
   const version=identityVersion(event);
   const participants=people.filter(p=>p.key===left||p.key===right);
   const started=snapshot.tournaments.some(t=>participants.some(p=>p.tournamentId===t.id)&&
     (t.hasStarted||t.status==='FINISHED'||t.status==='ABORTED'));
   void run(async()=>{
     if(started){
       const names=participants.map(p=>p.name+' ('+p.tournamentName+')');
       const games=identityPreview(event,left,right);
       const details=[...names,...games,'Bereits gespielte Ergebnisse und Platzierungen bleiben erhalten.'].join(' · ');
       if(!await ask(details,'Zuordnung speichern',distinct?'Als verschiedene Personen führen?':'Als dieselbe Person führen?'))return;
     }
     await editIdentity(event,version,left,right,distinct?'different':'same');
   });
 }
 function lifecycle(id:string,kind:'start'|'pause'|'resume'|'finish-break'){
  const t=getAllMockTournaments().find(t=>t.id===id);if(!t)throw new Error('Turnier fehlt.');
  const active=getActiveStage(t);
  if(kind==='start'){
   const next=t.hasStarted?getNextStartableStage(t):t.stages[0];
   if(active||!next||['FINISHED','ABORTED'].includes(t.status))throw new Error('Keine startbare Phase.');
   const issue=getStageStartIssue(t,next);if(issue)throw new Error(issue);
   if(!startStage(t,next))throw new Error('Phase kann nicht starten. Bitte Zeitplanung im Einzelturnier prüfen.');
   const updated=updateMockTournamentStatus(t.id,next.type==='BREAK'?'PAUSED':'RUNNING');reconcileWithdrawalsForTournament(updated);
  }else if(kind==='finish-break'){
   if(!active||active.type!=='BREAK'||!canFinishBreak(t,active)||!completeStage(t,active))throw new Error('Die Pause kann noch nicht beendet werden.');
  }else{
   if(!active||active.type==='BREAK'||['FINISHED','ABORTED'].includes(t.status))throw new Error('Keine aktive Spielphase.');
   if(kind==='resume'&&getInlineBreakStatus(t,active,getMockRuntimeMatches(t))?.state==='running')throw new Error('Geplante Zwischenpause im Einzelturnier freigeben.');
   updateMockTournamentStatus(t.id,kind==='pause'?'PAUSED':'RUNNING');
  }
 }
 if(event.source!=='local')return <section className="card"><h2>Zentrale Veranstaltungsleitung</h2><p>Die gemeinsame Live-Steuerung ist zunächst nur im lokalen Modus verfügbar. Online-Turniere benötigen eine eigene serverseitige Veranstaltungs-Lease und atomare Tischreservierungen.</p></section>;
  const members=getAllMockTournaments().filter(t=>event.members.includes(t.id))
  const blocked=members.some(t=>eventControlForTournament(t.id)||getMockRuntimeMatches(t).some(m=>['LIVE','READY','CONFIRMATION'].includes(m.status)&&m.table.startsWith('Tisch ')))
  const reason=!members.length?'Zuerst Turniere zuordnen.':members.length!==event.members.length?'Mindestens ein Turnier fehlt.':!event.venue||validateEventVenue(event.venue,event.members).length?'Zuerst einen gültigen Hallenplan einrichten.':blocked?'Bestehende Zuweisungen abschließen oder andere zentrale Leitung beenden.':locked?'Bearbeitung gesperrt.':''
  if(!state||!snapshot)return <section className="event-live-intro">
    <div className={'ep-banner '+(reason?'blocked':'')}><div><h2>Zentrale Veranstaltungsleitung</h2><strong>Inaktiv · {reason||'Bereit zum Aktivieren'}</strong></div>
    <button className="btn primary" disabled={!!reason} onClick={()=>void run(()=>activateEventControl(event),'Zentrale Leitung aktiviert.',false)}>Zentrale Leitung aktivieren</button></div>
    {error&&<p role="alert" className="field-error">{error}</p>}{storageError&&<p role="alert" className="field-error">{storageError}</p>}
    <div className="actions"><SlipPrint/><Link className="btn small" to={'/events/schedule?event='+encodeURIComponent(event.id)+'&view=participants'}>Teilnehmer verwalten</Link></div>

  </section>
 const activationReason=reason;
 const tableFor=(t:typeof members[number],name:string)=>{
  const players=eventSidePeople(t,name);
  const game=snapshot.active.find(({tournament,match})=>[match.sideA,match.sideB].some(n=>
    eventSidePeople(tournament,n).some(a=>players.some(b=>a.key===b.key||eventPersonConflict(a,b,state.links)))));
  return game?'Tisch '+(game.match.physicalTable??game.match.table.slice(6)):undefined;
 };
 const tableActions=(tableEntry:NonNullable<ReturnType<typeof occupied.get>>,dialog=false)=>{
  const awaitingFinal=sportScoring(tableEntry.match.sport).mode==='sets'&&requiresFinalApproval(tableEntry.match.bestOf,tableEntry.match.sets??[],['SWISS','KNOCKOUT'].includes(tableEntry.tournament.stages.find(s=>s.id===tableEntry.match.stageId)?.type??''));
   return <div className="actions ep-table-controls"><select aria-label="Tisch wechseln" value="" disabled={locked||awaitingFinal||stale} onChange={e=>{
    const target=e.target.value
    if(target)void run(()=>{if(!moveMockMatchToTable(tableEntry.tournament,tableEntry.match.id,target))throw Error('Tischwechsel nicht möglich.');setSelectedTable(null)},'Tisch gewechselt.')
   }}><option value="">Tisch wechseln</option>{eligibleEventTables(state.venue,tableEntry.tournament.id).filter(n=>!occupied.has(n)).map(n=><option key={n} value={'Tisch '+n}>Hallentisch {n}</option>)}</select><button className="btn danger-outline" disabled={locked||awaitingFinal} onClick={()=>void run(()=>{const t=getAllMockTournaments().find(t=>t.id===tableEntry.tournament.id);if(!t||!unassignMockMatch(t,tableEntry.match.id))throw new Error('Zuweisung nicht mehr aktiv.');setSelectedTable(null);},'Tisch freigegeben.',false)}>Zuweisung aufheben</button>{dialog&&<button className="btn" onClick={()=>setSelectedTable(null)}>Schließen</button>}</div>
 }
 return <section className={preview?"event-live-panel is-preview":"event-live-panel"} aria-label="Zentrale Veranstaltungsleitung">
  {preview?<div className="ep-banner"><div><strong>Zentrale Turnierleitung · Inaktiv</strong><small>{activationReason||'Vorschau · Bereit zum Aktivieren'}</small></div><button className="btn primary" disabled={!!activationReason} onClick={()=>void run(()=>activateEventControl(event),'Zentrale Leitung aktiviert.',false)}>Zentrale Leitung aktivieren</button></div>:
  <div className="ep-banner active"><strong>Zentrale Turnierleitung · Aktiv</strong><div><button className="btn small danger-outline" disabled={locked||snapshot.active.length>0} onClick={()=>void run(()=>deactivateEventControl(event.id),'Zentrale Leitung beendet.',false)}>Leitung beenden</button>{snapshot.active.length>0&&<small>Zum Beenden zuerst {snapshot.active.length} aktive Tischzuweisungen abschließen oder aufheben.</small>}</div></div>}
  <div className="card event-live-toolbar">
   <div><h2>Gemeinsamer Live-Hallenplan</h2><p className="muted">{snapshot.active.length} belegt · {snapshot.issues.length?'Belegung ungeklärt':state.venue.tables.filter(t=>!t.blocked&&!occupied.has(t.number)).length+' unbelegt'} · {snapshot.waiting.length} wartend</p></div>
   <div className="actions"><PaperSearch scope={{eventId:event.id}} disabled={locked||stale||preview}/><SlipPrint/><button className="btn small" disabled={locked||stale} onClick={()=>{if(!preview&&questions.length){setIdentityOpen(false);setIdentityDeferred(false);}else setIdentityOpen(true);}}>Teilnehmer verknüpfen {questions.length>0&&'('+questions.length+' prüfen)'}</button><button className="btn small primary" disabled={!allowAssign||!snapshot.waiting.length} onClick={()=>void run(async()=>{const n=await autoAssignEvent(event.id);setMessage(n+' Spiele zugewiesen.');})}>Automatisch zuweisen</button><div className="ep-switch"><button aria-pressed={cards} onClick={()=>setCards(true)}>Karten</button><button aria-label="Hallenplan darstellen" aria-pressed={!cards} onClick={()=>setCards(false)}>Hallenplan</button></div></div>
  </div>
  {stale&&<p role="alert" className="field-error">Veranstaltungskonfiguration geändert. Neue Zuweisungen gesperrt. Laufende Spiele beenden oder aufheben, dann Leitung neu aktivieren.</p>}
  {snapshot.issues.map((issue,index)=><p key={index} role="alert" className="field-error">{issue}</p>)}
  {storageError&&<p role="alert" className="field-error">{storageError}</p>}
  {error&&<p role="alert" className="field-error">{error}</p>}{message&&<p role="status" className="event-live-message">{message}</p>}
  {questions.length>0&&<p className="event-live-warning">Namensgleiche Meldungen: {questions.length} offene Vergleiche. Ungeklärte gleichnamige Personen werden nicht gleichzeitig zugewiesen.</p>}
  {snapshot.tournaments.some(t=>t.discipline==='TEAMS')&&<p className="event-live-warning">Bei Mannschaften kennt das System nur den Mannschaftsnamen, nicht die tatsächlichen Spieler. Personenkonflikte innerhalb von Mannschaften sind manuell zu prüfen.</p>}
  <div className="ep-floor">
  <div className="card event-live-floor" aria-label="Live-Tischbelegung">
   {cards?<div className="overview-table-grid">{state.venue.tables.map(rule=>{
    const entry=preview?undefined:occupied.get(rule.number)
    if(!entry)return <article key={rule.number} className="card overview-table-card table-free"
      onDragOver={e=>{if(allowAssign&&!rule.blocked)e.preventDefault()}}
      onDrop={e=>{e.preventDefault();const id=e.dataTransfer.getData('text/plain');if(allowAssign&&!rule.blocked&&id)assign(id,rule.number)}}>
     <div className="table-status-top"><strong>Hallentisch {rule.number}</strong><span className="badge">{preview?'Inaktiv':rule.blocked?'Gesperrt':'Frei'}</span></div>
     <button className="btn ep-free" disabled={!allowAssign||rule.blocked||!!(current&&eventAssignmentReason(state,snapshot,current,rule.number))} onClick={()=>current?assign(current.match.id,rule.number):setPicker(old=>old===rule.number?null:rule.number)}>
      {preview?'Vorschau':rule.blocked?'Gesperrt':snapshot.issues.length?'Belegung ungeklärt':rule.reservedFor?'Reserviert · '+snapshot.tournaments.find(t=>t.id===rule.reservedFor)?.name:'Frei'}
     </button>
     {!preview&&!rule.blocked&&<small>Spiel zuweisen oder hierher ziehen</small>}
     {!preview&&<button className="btn small table-lock-button" disabled={!allowAssign} onClick={()=>void run(async()=>{
       const venue={...state.venue,tables:state.venue.tables.map(t=>t.number===rule.number?{...t,blocked:!rule.blocked}:t)};
       await saveEvent({...event,venue},null);
       setPicker(null);
     })}>{rule.blocked?'Tisch entsperren':'Tisch sperren'}</button>}
     {picker===rule.number&&<select aria-label={'Spiel für Tisch '+rule.number} disabled={!allowAssign} value="" onChange={e=>{if(e.target.value){assign(e.target.value,rule.number);setPicker(null)}}}><option value="">Partie wählen</option>
       {ordered.filter(e=>!eventAssignmentReason(state,snapshot,e,rule.number)).map(e=><option key={e.match.id} value={e.match.id}>{e.tournament.name} · #{e.match.matchNumber} · {e.match.sideA} – {e.match.sideB}</option>)}
     </select>}
    </article>
    const {tournament,match}=entry
    const details=info.get(tournament.id)
    return <article className="card overview-table-card busy" key={match.id}>
      <div className="table-status-top"><strong>Hallentisch {rule.number}</strong><AssignmentClock since={details?.starts.get(match.id)}/></div>
      <span className="ep-competition" style={{background:competitionColor(event.members,tournament.id)}}>{tournament.name}</span>
      <small>{match.matchNumber&&'#'+match.matchNumber+' · '}{match.phase} · {match.round}{sportScoring(match.sport).mode==='sets'&&' · BO'+match.bestOf}</small>
      <fieldset disabled={locked} style={{border:0,padding:0,minWidth:0}}>
       <SportResultEntry match={match} directorEntry compact swissAdminEntry={['SWISS','KNOCKOUT'].includes(tournament.stages.find(s=>s.id===match.stageId)?.type??'')} onSaved={()=>setRevision(v=>v+1)} sideARecord={details?.record(match,match.sideA)} sideBRecord={details?.record(match,match.sideB)}/>
      </fieldset>
      {tableActions(entry)}
    </article>
   })}</div>:<div className={'event-live-grid-scroll physical-layout dock-'+state.venue.layout.deskDock}>
   {state.venue.layout.deskDock!=='none'&&<div className="event-venue-desk">Turnierleitung</div>}<div className="event-live-grid"  style={{gridTemplateColumns:'repeat('+state.venue.layout.columns+',minmax(116px,1fr))'}}>
   {state.venue.layout.cells.map((cell,index)=>{
    if(!cell.startsWith('table:'))return <div key={index} className={'event-live-space'+(cell==='desk'?' desk':'')}>{cell==='desk'?'TL':''}</div>;
    const number=Number(cell.slice(6)),rule=state.venue.tables.find(t=>t.number===number)!,entry=preview?undefined:occupied.get(number);
    const reason=current?eventAssignmentReason(state,snapshot,current,number):null;
    const available=!entry&&!rule.blocked&&!snapshot.issues.length&&!stale;
    return <button key={cell} type="button" className={'event-live-table '+(entry?'occupied':rule.blocked?'blocked':rule.reservedFor?'reserved':'free')+(current&&available&&!reason?' target':'')} aria-label={'Hallentisch '+number+(entry?' belegt':rule.blocked?' gesperrt':snapshot.issues.length?' Belegung ungeklärt':' frei')} disabled={preview||locked||(!entry&&(!available||!current||!!reason||!allowAssign))} title={reason??undefined} onDragOver={e=>{if(allowAssign&&available)e.preventDefault();}} onDrop={e=>{e.preventDefault();const id=e.dataTransfer.getData('text/plain');if(allowAssign&&available&&id)assign(id,number);}} onClick={()=>entry?setSelectedTable(number):current&&assign(current.match.id,number)}>
      <strong>Hallentisch {number}</strong>{entry?<><small style={{color:competitionColor(event.members,entry.tournament.id)}}>{entry.match.matchNumber&&'#'+entry.match.matchNumber+' · '}{entry.tournament.name}</small><span>{entry.match.sideA} – {entry.match.sideB}</span><strong>{entry.match.score}</strong><AssignmentClock since={info.get(entry.tournament.id)?.starts.get(entry.match.id)}/></>:<small>{rule.blocked?'Gesperrt':snapshot.issues.length?'Belegung ungeklärt':rule.reservedFor?snapshot.tournaments.find(t=>t.id===rule.reservedFor)?.name??'Reserviert':'Flexibler Pool'}</small>}
    </button>;
   })}
   </div></div>}
   {current&&<p className="muted">Ausgewählt: {current.match.sideA} – {current.match.sideB}. Einen zulässigen Hallentisch anklicken.</p>}
  </div>
  <aside className="card ep-side"><h3>Hallenstatus</h3>
   <strong>{snapshot.active.length} / {state.venue.tableCount} belegt</strong>
   <p>{state.venue.tables.filter(t=>t.blocked).length} gesperrt · {snapshot.waiting.length} wartend</p>
   {snapshot.tournaments.map(t=><div key={t.id}><b style={{color:competitionColor(event.members,t.id)}}>{t.name}</b><small>{snapshot.active.filter(e=>e.tournament.id===t.id).length} Tische · {snapshot.waiting.filter(e=>e.tournament.id===t.id).length} wartend</small><progress max={100} value={info.get(t.id)?.progress}/><small>{info.get(t.id)?.progress} % · Rest {info.get(t.id)?.remaining??'–'} min</small></div>)}
  </aside></div>
  {showQueue&&<>
   <section className="card event-live-competitions"><h2>Wettbewerbe</h2>
    {snapshot.tournaments.map(t=>{
     const active=getActiveStage(t),next=t.hasStarted?getNextStartableStage(t):t.stages[0],approval=getPendingMockApproval(t),count=snapshot.active.filter(e=>e.tournament.id===t.id).length;
     const startIssue=!active&&next&&!['FINISHED','ABORTED'].includes(t.status)?getStageStartIssue(t,next):null;
     const decision=active&&!approval&&(getPendingGroupCutoff(t)??getPendingSwissCutoff(t));
     const inline=active?getInlineBreakStatus(t,active,getMockRuntimeMatches(t)):null;
     return <div key={t.id} className="event-live-competition"><div><strong>{t.name}</strong><small>{statusText[t.status]??t.status} · {active?.name??next?.name??'Keine offene Phase'} · {count}/{eventTableLimit(state.venue,t.id,t.tables)} Tische</small>
       {startIssue&&<small>{startIssue} Bitte im Einzelturnier prüfen.</small>}
       {decision&&<small>Offenen Stich- oder Losentscheid im Einzelturnier bearbeiten.</small>}</div>
      <label className="event-live-priority">Priorität<select disabled={locked||stale||preview} value={state.priorities[t.id]??0} onChange={e=>{const value=Number(e.target.value);changeState(s=>({...s,priorities:{...s.priorities,[t.id]:value}}));}}><option value="-1">Niedrig</option><option value="0">Normal</option><option value="1">Hoch</option></select></label>
      <div className="actions">
       {!active&&next&&!['FINISHED','ABORTED'].includes(t.status)&&<button className="btn small primary" disabled={locked||stale||preview||!!startIssue} onClick={()=>setConfirm({title:t.hasStarted?'Phase starten':'Turnier starten',detail:t.name+' · '+next.name,action:()=>lifecycle(t.id,'start')})}>{next.type==='BREAK'?'Pause starten':t.hasStarted?'Phase starten':'Turnier starten'}</button>}
       {active?.type==='BREAK'&&<button className="btn small" disabled={locked||stale||preview||!canFinishBreak(t,active)} onClick={()=>void run(()=>lifecycle(t.id,'finish-break'))}>Pause beenden</button>}
       {active&&active.type!=='BREAK'&&t.status==='RUNNING'&&<button className="btn small" disabled={locked||stale||preview} onClick={()=>void run(()=>lifecycle(t.id,'pause'))}>Pausieren</button>}
       {active&&active.type!=='BREAK'&&t.status==='PAUSED'&&inline?.state!=='running'&&<button className="btn small" disabled={locked||stale||preview} onClick={()=>void run(()=>lifecycle(t.id,'resume'))}>Fortsetzen</button>}
       {approval&&<button className="btn small primary" disabled={locked||stale||preview} onClick={()=>setReviewId(t.id)}>Abschlusskontrolle</button>}
       {preview?<Link className="btn small" to={'/events/schedule?event='+encodeURIComponent(event.id)+'&view=participants'}>Teilnehmer ({t.participants})</Link>:<button className="btn small" disabled={locked||stale||preview} onClick={()=>{setError('');setRosterRevision(v=>v+1);setRosterId(t.id);}}>Teilnehmer ({t.participants})</button>}
       <Link className="btn small" to={'/tournaments/'+t.id+'/control'} state={{eventReturn:'/events/schedule?event='+encodeURIComponent(event.id)+'&view=control'}}>Einzelturnier</Link>
      </div>
     </div>;
    })}
   </section>
  </>}
   <section className="card event-live-queue" aria-label="Gemeinsame Spielwarteschlange"><div className="event-live-queue-head"><h2>Nächste Spiele ({queue.length})</h2><label>Pausenhinweis ab <select value={threshold} onChange={e=>setThreshold(Number(e.target.value))}>{[15,20,30,45,60].map(n=><option key={n} value={n}>{n} min</option>)}</select></label><input type="search" aria-label="Spiele suchen" placeholder="Spieler oder Wettbewerb" value={query} onChange={e=>{setQuery(e.target.value);setQueueLimit(40);}}/><select aria-label="Wettbewerb filtern" value={filter} onChange={e=>{setFilter(e.target.value);setQueueLimit(40);}}><option value="">Alle Wettbewerbe</option>{snapshot.tournaments.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
    <div className="control-match-status-filters" role="group" aria-label="Zuweisungsstatus">
      {['Alle','Zuweisbar','Blockiert'].map((title,i)=>{const key=['all','ready','blocked'][i];return <button key={key} aria-pressed={availability===key} className={availability===key?'active':''} onClick={()=>setAvailability(key)}>{title} ({[choices.length,ready.length,choices.length-ready.length][i]})</button>})}
      <label>Gruppe <select value={groups.includes(group)?group:''} onChange={e=>setGroup(e.target.value)}><option value="">Alle Gruppen</option>{groups.map(g=><option key={g}>{g}</option>)}</select></label>
      <label>Spieltag <select value={days.includes(day)?day:''} onChange={e=>setDay(e.target.value)}><option value="">Alle Spieltage</option>{days.map(d=><option key={d}>{d}</option>)}</select></label>
      <label>Reihenfolge <select value={sortByRest?'rest':'schedule'} onChange={e=>sortRest(e.target.value==='rest')}><option value="schedule">Spielplan</option><option value="rest">Längste gemeinsame Pause</option></select></label>
      <small>Längste gemeinsame Pause · {longest<0?'–':longest+' min'}</small>
    </div>
    <div className="event-live-queue-list operational-queue">{queue.length>0&&<QueueHeading/>}{queue.slice(0,queueLimit).map(({entry,available,reason})=>{
     const {match,tournament}=entry;
     return <div key={match.id} className={'event-live-queue-item'+(selectedMatch===match.id?' selected':'')} draggable={allowAssign&&available.length>0} onDragStart={e=>{e.dataTransfer.setData('text/plain',match.id);setSelectedMatch(match.id);}}>
      <div className="ep-queue-id" tabIndex={0} title={[tournament.name,match.phase,match.round,match.note].filter(Boolean).join(' · ')}>
        <b>#{match.matchNumber} <span className="ep-competition" style={{background:competitionColor(event.members,tournament.id)}}>{tournament.name}</span></b>
        <small>{match.phase} · {match.round}</small>
      </div>
      <div className="match-queue-main"><QueuePair threshold={threshold} available={!!available.length} pauseA={match.pauseA} pauseB={match.pauseB}
       a={match.sideA} b={match.sideB} recordA={info.get(tournament.id)?.record(match,match.sideA)} recordB={info.get(tournament.id)?.record(match,match.sideB)}
       tableA={tableFor(tournament,match.sideA)} tableB={tableFor(tournament,match.sideB)} reason={reason} preview={preview}/></div>
      <div className="queue-row-actions">
      <button className="btn small primary" disabled={!allowAssign||!available.length} onClick={()=>assign(match.id,available[0].number)} aria-label={'Spiel '+match.matchNumber+' automatisch zuweisen'}>Automatisch zuweisen</button>
      <button className="btn small" disabled={!allowAssign||!available.length} onClick={()=>setSelectedMatch(old=>old===match.id?'':match.id)}>{selectedMatch===match.id?'Abwählen':'Zuweisen'}</button></div>
     </div>;
    })}{!queue.length&&<p className="muted">Keine wartenden Spiele. Wettbewerbe starten oder Freigaben prüfen.</p>}</div>
    {queue.length>queueLimit&&<button className="btn small" onClick={()=>setQueueLimit(n=>n+40)}>Weitere Spiele anzeigen</button>}
   </section>
  {!preview&&selectedTable!==null&&tableEntry&&<LiveDialog title={'Hallentisch '+selectedTable} busy={locked} onClose={()=>setSelectedTable(null)}>
   <div className="event-action-context"><strong>{tableEntry.match.matchNumber&&"#"+tableEntry.match.matchNumber+" · "}{tableEntry.tournament.name}</strong><span>{tableEntry.match.phase} · {tableEntry.match.round}</span></div>
   <SportResultEntry key={tableEntry.match.id} match={tableEntry.match} directorEntry compact swissAdminEntry={['SWISS','KNOCKOUT'].includes(tableEntry.tournament.stages.find(s=>s.id===tableEntry.match.stageId)?.type??'')} onSaved={()=>setRevision(v=>v+1)} onCompleted={()=>setSelectedTable(null)}/>
   {tableActions(tableEntry,true)}
  </LiveDialog>}
  {rosterTournament&&<LiveDialog title={'Teilnehmer · '+rosterTournament.name} busy={locked} onClose={()=>setRosterId('')}><EventRosterPanel key={rosterTournament.id+':'+rosterRevision} tournament={rosterTournament} locked={locked||stale} run={run} error={error} onClose={()=>setRosterId('')}/></LiveDialog>}
  {showQuestion&&question&&<LiveDialog title="Namensgleiche Spieler prüfen" busy={locked} onClose={()=>setIdentityDeferred(true)}>
   <div className="event-identity-question-head"><span className="muted">{questions.length} {questions.length===1?'offener Vergleich':'offene Vergleiche'}</span><strong>{question.a.name}</strong><p>Handelt es sich bei diesen Meldungen um dieselbe Person?</p></div>
   <div className="event-identity-compare">
    {[question.a,question.b].map((p,i)=>{
     const identity=confirmedEventIdentity(p,state.links);
     const linked=identity?people.filter(other=>other.key!==p.key&&confirmedEventIdentity(other,state.links)===identity):[];
     return <div className="event-identity-person" key={p.key}><small>Meldung {i+1}</small><strong>{p.name}</strong><span>{p.tournamentName}</span>{p.entryName&&<small>Doppel: {p.entryName}</small>}{linked.length>0&&<small>Bereits verknüpft: {linked.map(other=>other.tournamentName).join(' · ')}</small>}</div>;
    })}
   </div>
   <div className="event-identity-answer"><button className="btn primary" disabled={locked} onClick={()=>identityAction(false,question.a.key,question.b.key)}>Dieselbe Person</button><button className="btn" disabled={locked} onClick={()=>identityAction(true,question.a.key,question.b.key)}>Unterschiedliche Spieler</button></div>
   <div className="event-identity-secondary"><button className="btn small" disabled={locked} onClick={()=>setIdentityOpen(true)}>Manuelle Zuordnung</button><button className="btn small" disabled={locked} onClick={()=>setIdentityDeferred(true)}>Später klären</button></div>
   {error&&<p role="alert" className="field-error">{error}</p>}
  </LiveDialog>}
  {identityOpen&&<LiveDialog title="Teilnehmer verknüpfen" busy={locked} onClose={()=>setIdentityOpen(false)}>
   <IdentityCorrection event={event} people={people} links={state.links} disabled={locked||stale}
     onBusy={setBusy} onHall={()=>setIdentityOpen(false)}/>
   {!preview&&questions.length>0&&<button className="btn small" disabled={locked} onClick={()=>{setIdentityOpen(false);setIdentityDeferred(false);}}>Zum geführten Namensabgleich ({questions.length})</button>}
   {error&&<p role="alert" className="field-error">{error}</p>}
  </LiveDialog>}
  {!preview&&reviewTournament&&review&&<LiveDialog title={editing?'Ergebnis korrigieren':'Abschlusskontrolle'} busy={locked} onClose={()=>editing?setEdit(''):setReviewId('')}>
   <strong>{reviewTournament.name} · {review.stageName} {review.round?'· Runde '+review.round:''}</strong>
   <fieldset disabled={locked||stale||preview} style={{border:0,minWidth:0}}>
   {editing?<SportResultEntry key={edit} match={editing} directorEntry swissAdminEntry allowEditFinished={canEditMockMatch(reviewTournament,edit)} onSaved={()=>setRevision(v=>v+1)} onCompleted={()=>setEdit('')}/>:<>
   <p>{reviewMatches.length} Begegnungen offen. {review.awaitingCutoff?'Danach den Stichentscheid im Einzelturnier öffnen.':review.kind==='ROUND'?'Der letzte Haken gibt die nächste Schweizer Runde frei.':'Der letzte Haken schließt die Phase ab.'}</p>
   <ApprovalRows tournament={reviewTournament} unreviewedMatches={reviewMatches} openApprovalMatchCorrection={setEdit} confirmApprovalReviewMatch={id=>void run(()=>{
    const t=getAllMockTournaments().find(t=>t.id===reviewId)
    const result=t&&confirmMockApprovalReviewMatch(t,id)
    if(!result)throw new Error('Freigabe nicht mehr möglich.')
    if(result.advanced||!getPendingMockApproval(t))setReviewId('')
   })}/>
   <ConfirmAllReviews snapshot={getMockApprovalReviewSnapshot(reviewTournament)} disabled={locked||stale||preview} onConfirmed={token=>void run(()=>{
    const result=confirmAllMockApprovalReviewMatches(reviewTournament.id,token);
    if(result.advanced||!getPendingMockApproval(reviewTournament))setReviewId('');
   },'Freigabe gespeichert.')}/>
   {!reviewMatches.length&&<button className="btn primary" onClick={()=>void run(()=>{if(!approveMockProgress(reviewTournament))throw new Error('Freigabe nicht mehr möglich.');setReviewId('');},'Freigabe gespeichert.')}>Verbindlich freigeben</button>}
   </>}
   </fieldset>
   <button className="btn" onClick={()=>editing?setEdit(''):setReviewId('')}>{editing?'Zurück zur Kontrolle':'Später'}</button>
   {error&&<p role="alert">{error}</p>}
  </LiveDialog>}
  {confirm&&<LiveDialog title={confirm.title} busy={locked} onClose={()=>setConfirm(null)}><p>{confirm.detail}</p><p className="muted">Die aktuelle Auslosung wird übernommen. Den Wettbewerb nur starten, wenn die Planung geprüft wurde.</p><div className="actions"><button className="btn" onClick={()=>setConfirm(null)}>Abbrechen</button><button className="btn primary" disabled={locked||stale||preview} onClick={()=>void run(()=>{confirm.action();setConfirm(null);},'Start gespeichert.')}>Verbindlich starten</button></div></LiveDialog>}
 </section>;
}
