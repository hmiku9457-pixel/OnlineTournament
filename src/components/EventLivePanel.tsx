import {useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {Link} from 'react-router-dom';
import {SportResultEntry} from '@/components/SportResultEntry';
import type {TournamentEvent} from '@/domain/eventStore';
import {listEvents} from '@/domain/eventStore';
import {eventPeople,confirmedEventIdentity,linkEventPeople,eventIdentityQuestions} from '@/domain/eventPeople';
import {requiresFinalApproval} from '@/domain/matchFinalization';
import {sportScoring} from '@/domain/sportScoring';
import {eventTableLimit} from '@/domain/eventVenue';
import {eventConfigMatches,eventControlState,type EventControlState} from '@/services/eventControlState';
import {activateEventControl,deactivateEventControl,autoAssignEvent,updateEventControl,fillEventPlaceholders} from '@/services/eventControl';
import {assignMockEventMatch,eventAssignmentReason,getEventRuntimeSnapshot,getMockRuntimeMatches,getPendingMockApproval,getMockApprovalReviewMatches,getMockStoredResult,confirmMockApprovalReviewMatch,approveMockProgress,unassignMockMatch,reconcileWithdrawalsForTournament} from '@/services/mockRuntime';
import {getAllMockTournaments,updateMockTournamentStatus,localEventPlaceholderPlan} from '@/services/mockTournamentStore';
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
 const [identityOpen,setIdentityOpen]=useState(false),[personA,setPersonA]=useState(''),[personB,setPersonB]=useState('');
 const [identityDeferred,setIdentityDeferred]=useState(false);
 const [placeholdersOpen,setPlaceholdersOpen]=useState(false),[placeholderTarget,setPlaceholderTarget]=useState('19');
 const [reviewId,setReviewId]=useState(''),[confirm,setConfirm]=useState<{title:string;detail:string;action:()=>void}|null>(null);
 const pending=useRef(false);
 useEffect(()=>{const refresh=()=>setRevision(v=>v+1);const events=['mock-runtime-change','mock-phase-change','mock-draw-change','mock-audit-change','tournament-canonical-refresh','focus','tournament-storage-integrity-change'];events.forEach(e=>window.addEventListener(e,refresh));return()=>events.forEach(e=>window.removeEventListener(e,refresh));},[]);
 const state=useMemo(()=>event.source==='local'?eventControlState(event.id):undefined,[event.id,event.source,revision]);
 const snapshot=useMemo(()=>state?getEventRuntimeSnapshot(state):null,[state,revision]);
 const people=useMemo(()=>eventPeople(snapshot?.tournaments??[]),[snapshot]);
 const storageError=getTournamentStorageError();
 const stale=!!state&&!eventConfigMatches(event,state);
 const locked=busy||!!storageError;
 const allowAssign=!!state&&!stale&&!snapshot?.issues.length&&!locked;
 const current=selectedMatch?snapshot?.waiting.find(e=>e.match.id===selectedMatch):undefined;
 const occupied=new Map(snapshot?.active.map(e=>[e.match.physicalTable,e])??[]);
 const tableEntry=selectedTable===null?undefined:occupied.get(selectedTable);
 const awaitingFinal=!!tableEntry&&sportScoring(tableEntry.match.sport).mode==='sets'&&requiresFinalApproval(tableEntry.match.bestOf,tableEntry.match.sets??[],['SWISS','KNOCKOUT'].includes(tableEntry.tournament.stages.find(s=>s.id===tableEntry.match.stageId)?.type??''));
 const ordered=(snapshot?.waiting??[]).slice().sort((a,b)=>(state?.priorities[b.tournament.id]??0)-(state?.priorities[a.tournament.id]??0)||Number(!!b.match.startedAt)-Number(!!a.match.startedAt)||a.tournament.name.localeCompare(b.tournament.name,'de-DE'));
 const queue=ordered.filter(e=>(!filter||e.tournament.id===filter)&&(!query||[e.match.sideA,e.match.sideB,e.tournament.name].join(' ').toLocaleLowerCase('de-DE').includes(query.toLocaleLowerCase('de-DE'))));
 const reviewTournament=snapshot?.tournaments.find(t=>t.id===reviewId);
 const review=reviewTournament?getPendingMockApproval(reviewTournament):null;
 const reviewMatches=reviewTournament&&review?getMockApprovalReviewMatches(reviewTournament):[];
 const questions=useMemo(()=>eventIdentityQuestions(people,state?.links??{}),[people,state]);
 const question=questions[0];
 const showQuestion=!!question&&!!state&&!stale&&!snapshot?.active.length&&!identityDeferred&&!identityOpen&&!confirm&&!reviewId&&!tableEntry&&!placeholdersOpen;
 const target=Number(placeholderTarget),targetValid=Number.isInteger(target)&&target>=2&&target<=200;
 const placeholderPlan=placeholdersOpen&&targetValid&&event.source==='local'?localEventPlaceholderPlan(event.members,target):[];
 const placeholderCount=placeholderPlan.reduce((sum,row)=>sum+row.add,0);
 const placeholderDialog=placeholdersOpen?<LiveDialog title="Platzhalter-Teilnehmer hinzufügen" busy={locked} onClose={()=>setPlaceholdersOpen(false)}>
  <p className="muted">Füllt jedes noch nicht gestartete Turnier auf die gewählte Teilnehmerzahl auf. Vorhandene Meldungen bleiben erhalten. Bei Doppel zählt ein Paar als ein Teilnehmer. Nur für Testzwecke verwenden.</p>
  <label className="field">Zielanzahl je Turnier<input type="number" min="2" max="200" step="1" disabled={locked} value={placeholderTarget} onChange={e=>setPlaceholderTarget(e.target.value)}/></label>
  <div className="event-placeholder-preview"><div className="event-placeholder-row header"><span>Wettbewerb</span><span>Aktuell</span><span>Neu</span></div>{placeholderPlan.map(row=><div className="event-placeholder-row" key={row.id}><div><strong>{row.name}</strong>{row.reason&&<small>{row.reason}</small>}</div><span>{row.current}</span><strong>{row.add?'+'+row.add:'–'}</strong></div>)}</div>
  <p>{targetValid?placeholderCount+' zusätzliche Meldungen insgesamt.':'Bitte eine Zielanzahl zwischen 2 und 200 eingeben.'}</p>
  {error&&<p role="alert" className="field-error">{error}</p>}
  <div className="actions"><button className="btn danger" disabled={locked} onClick={()=>setPlaceholdersOpen(false)}>Abbrechen</button><button className="btn primary event-placeholder-save" disabled={locked||stale||!targetValid||!placeholderCount||placeholderPlan.some(r=>r.reason==='Turnier fehlt')} onClick={()=>void run(async()=>{const n=await fillEventPlaceholders(event,target,placeholderPlan);setPlaceholdersOpen(false);setMessage(n+' Platzhalter-Meldungen hinzugefügt.');},'',false)}>Platzhalter hinzufügen</button></div>
 </LiveDialog>:null;
 async function run(action:()=>void|Promise<void>,success='',requireCurrent=true){
  if(pending.current||storageError)return;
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
 function identityAction(distinct:boolean,leftKey=personA,rightKey=personB){
  if(!state||!leftKey||!rightKey)return;
  changeState(latest=>{
   if(getEventRuntimeSnapshot(latest).active.length)throw new Error('Identitäten nur bei leerem Hallenplan ändern.');
   return {...latest,links:linkEventPeople(eventPeople(getAllMockTournaments().filter(t=>latest.members.includes(t.id))),latest.links,leftKey,rightKey,distinct)};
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
 if(!state)return <section className="card event-live-intro"><h2>Zentrale Veranstaltungsleitung</h2><p className="muted">Die zentrale Leitung verwendet den gemeinsamen Hallenplan und sperrt konkurrierende Tischzuweisungen in den Einzelturnieren. Vorhandene Zuweisungen müssen beendet oder aufgehoben sein.</p>
  {!event.venue&&<p>Bitte zuerst einen Hallenplan einrichten.</p>}{error&&<p role="alert" className="field-error">{error}</p>}{storageError&&<p role="alert" className="field-error">{storageError}</p>}
  {message&&<p role="status" className="event-live-message">{message}</p>}
  <div className="actions"><button className="btn" disabled={locked} onClick={()=>{setError('');setPlaceholdersOpen(true);}}>Platzhalter-Teilnehmer</button><button className="btn primary" disabled={!event.venue||locked} onClick={()=>void run(()=>activateEventControl(event),'Zentrale Leitung aktiviert.',false)}>Zentrale Leitung aktivieren</button></div>{placeholderDialog}</section>;
 if(!snapshot)return null;
 return <section className="event-live-panel" aria-label="Zentrale Veranstaltungsleitung">
  <div className="card event-live-toolbar">
   <div><h2>Gemeinsamer Live-Hallenplan</h2><p className="muted">{snapshot.active.length} belegt · {snapshot.issues.length?'Belegung ungeklärt':state.venue.tables.filter(t=>!t.blocked&&!occupied.has(t.number)).length+' unbelegt'} · {snapshot.waiting.length} wartend</p></div>
   <div className="actions"><button className="btn small" disabled={locked||stale} onClick={()=>{setError('');setPlaceholdersOpen(true);}}>Platzhalter-Teilnehmer</button><button className="btn small" disabled={locked||stale||!!snapshot.active.length} onClick={()=>{if(questions.length){setIdentityOpen(false);setIdentityDeferred(false);}else setIdentityOpen(true);}}>Teilnehmer verknüpfen {questions.length>0&&'('+questions.length+' prüfen)'}</button><button className="btn small primary" disabled={!allowAssign||!snapshot.waiting.length} onClick={()=>void run(async()=>{const n=await autoAssignEvent(event.id);setMessage(n+' Spiele zugewiesen.');})}>Automatisch zuweisen</button><button className="btn small danger-outline" disabled={locked||snapshot.active.length>0} onClick={()=>void run(()=>deactivateEventControl(event.id),'Zentrale Leitung beendet.',false)}>Leitung beenden</button></div>
  </div>
  {stale&&<p role="alert" className="field-error">Veranstaltungskonfiguration geändert. Neue Zuweisungen gesperrt. Laufende Spiele beenden oder aufheben, dann Leitung neu aktivieren.</p>}
  {snapshot.issues.map((issue,index)=><p key={index} role="alert" className="field-error">{issue}</p>)}
  {storageError&&<p role="alert" className="field-error">{storageError}</p>}
  {error&&<p role="alert" className="field-error">{error}</p>}{message&&<p role="status" className="event-live-message">{message}</p>}
  {questions.length>0&&<p className="event-live-warning">Namensgleiche Meldungen: {questions.length} offene Vergleiche. Ungeklärte gleichnamige Personen werden nicht gleichzeitig zugewiesen.{snapshot.active.length>0?' Der Abgleich ist nach Abschluss der laufenden Spiele verfügbar.':''}</p>}
  {snapshot.tournaments.some(t=>t.discipline==='TEAMS')&&<p className="event-live-warning">Bei Mannschaften kennt das System nur den Mannschaftsnamen, nicht die tatsächlichen Spieler. Personenkonflikte innerhalb von Mannschaften sind manuell zu prüfen.</p>}
  <div className="card event-live-floor" aria-label="Live-Tischbelegung">
   <div className="event-live-grid-scroll"><div className="event-live-grid" style={{gridTemplateColumns:'repeat('+state.venue.layout.columns+',minmax(116px,1fr))'}}>
   {state.venue.layout.cells.map((cell,index)=>{
    if(!cell.startsWith('table:'))return <div key={index} className={'event-live-space'+(cell==='desk'?' desk':'')}>{cell==='desk'?'TL':''}</div>;
    const number=Number(cell.slice(6)),rule=state.venue.tables.find(t=>t.number===number)!,entry=occupied.get(number);
    const reason=current?eventAssignmentReason(state,snapshot,current,number):null;
    const available=!entry&&!rule.blocked&&!snapshot.issues.length&&!stale;
    return <button key={cell} type="button" className={'event-live-table '+(entry?'occupied':rule.blocked?'blocked':rule.reservedFor?'reserved':'free')+(current&&available&&!reason?' target':'')} aria-label={'Hallentisch '+number+(entry?' belegt':rule.blocked?' gesperrt':snapshot.issues.length?' Belegung ungeklärt':' frei')} disabled={locked||(!entry&&(!available||!current||!!reason||!allowAssign))} title={reason??undefined} onDragOver={e=>{if(allowAssign&&available)e.preventDefault();}} onDrop={e=>{e.preventDefault();const id=e.dataTransfer.getData('text/plain');if(allowAssign&&available&&id)assign(id,number);}} onClick={()=>entry?setSelectedTable(number):current&&assign(current.match.id,number)}>
      <strong>Hallentisch {number}</strong>{entry?<><small>{entry.tournament.name}</small><span>{entry.match.sideA} – {entry.match.sideB}</span><strong>{entry.match.score}</strong></>:<small>{rule.blocked?'Gesperrt':snapshot.issues.length?'Belegung ungeklärt':rule.reservedFor?snapshot.tournaments.find(t=>t.id===rule.reservedFor)?.name??'Reserviert':'Flexibler Pool'}</small>}
    </button>;
   })}
   </div></div>
   {current&&<p className="muted">Ausgewählt: {current.match.sideA} – {current.match.sideB}. Einen zulässigen Hallentisch anklicken.</p>}
  </div>
  {showQueue&&<>
   <section className="card event-live-competitions"><h2>Wettbewerbe</h2>
    {snapshot.tournaments.map(t=>{
     const active=getActiveStage(t),next=t.hasStarted?getNextStartableStage(t):t.stages[0],approval=getPendingMockApproval(t),count=snapshot.active.filter(e=>e.tournament.id===t.id).length;
     const inline=active?getInlineBreakStatus(t,active,getMockRuntimeMatches(t)):null;
     return <div key={t.id} className="event-live-competition"><div><strong>{t.name}</strong><small>{statusText[t.status]??t.status} · {active?.name??next?.name??'Keine offene Phase'} · {count}/{eventTableLimit(state.venue,t.id,t.tables)} Tische</small></div>
      <label className="event-live-priority">Priorität<select disabled={locked||stale} value={state.priorities[t.id]??0} onChange={e=>{const value=Number(e.target.value);changeState(s=>({...s,priorities:{...s.priorities,[t.id]:value}}));}}><option value="-1">Niedrig</option><option value="0">Normal</option><option value="1">Hoch</option></select></label>
      <div className="actions">
       {!active&&next&&!['FINISHED','ABORTED'].includes(t.status)&&<button className="btn small primary" disabled={locked||stale} onClick={()=>setConfirm({title:t.hasStarted?'Phase starten':'Turnier starten',detail:t.name+' · '+next.name,action:()=>lifecycle(t.id,'start')})}>{next.type==='BREAK'?'Pause starten':t.hasStarted?'Phase starten':'Turnier starten'}</button>}
       {active?.type==='BREAK'&&<button className="btn small" disabled={locked||stale||!canFinishBreak(t,active)} onClick={()=>void run(()=>lifecycle(t.id,'finish-break'))}>Pause beenden</button>}
       {active&&active.type!=='BREAK'&&t.status==='RUNNING'&&<button className="btn small" disabled={locked||stale} onClick={()=>void run(()=>lifecycle(t.id,'pause'))}>Pausieren</button>}
       {active&&active.type!=='BREAK'&&t.status==='PAUSED'&&inline?.state!=='running'&&<button className="btn small" disabled={locked||stale} onClick={()=>void run(()=>lifecycle(t.id,'resume'))}>Fortsetzen</button>}
       {approval&&<button className="btn small primary" disabled={locked||stale} onClick={()=>setReviewId(t.id)}>Abschlusskontrolle</button>}
       <Link className="btn small" to={'/tournaments/'+t.id+'/control'}>Einzelturnier</Link>
      </div>
     </div>;
    })}
   </section>
   <section className="card event-live-queue" aria-label="Gemeinsame Spielwarteschlange"><div className="event-live-queue-head"><h2>Warteschlange ({queue.length})</h2><input type="search" aria-label="Spiele suchen" placeholder="Spieler oder Wettbewerb" value={query} onChange={e=>{setQuery(e.target.value);setQueueLimit(40);}}/><select aria-label="Wettbewerb filtern" value={filter} onChange={e=>{setFilter(e.target.value);setQueueLimit(40);}}><option value="">Alle Wettbewerbe</option>{snapshot.tournaments.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
    <div className="event-live-queue-list">{queue.slice(0,queueLimit).map(entry=>{
     const {match,tournament}=entry,available=state.venue.tables.filter(t=>!eventAssignmentReason(state,snapshot,entry,t.number));
     const reason=available.length?null:state.venue.tables.map(t=>eventAssignmentReason(state,snapshot,entry,t.number)).find(r=>r?.includes('Person')||r?.includes('spielt')||r?.includes('anderen Spiel'))??'Zurzeit kein zulässiger Tisch frei.';
     return <div key={match.id} className={'event-live-queue-item'+(selectedMatch===match.id?' selected':'')} draggable={allowAssign&&available.length>0} onDragStart={e=>{e.dataTransfer.setData('text/plain',match.id);setSelectedMatch(match.id);}}>
      <div><strong>{match.sideA} – {match.sideB}</strong><small>{tournament.name} · {match.phase} · {match.round}</small>{reason&&<small className="muted">{reason}</small>}</div>
      <button className="btn small" disabled={!allowAssign||!available.length} onClick={()=>setSelectedMatch(old=>old===match.id?'':match.id)}>{selectedMatch===match.id?'Abwählen':'Tisch wählen'}</button>
      <button className="btn small primary" disabled={!allowAssign||!available.length} onClick={()=>assign(match.id,available[0].number)}>Zuweisen</button>
     </div>;
    })}{!queue.length&&<p className="muted">Keine wartenden Spiele. Wettbewerbe starten oder Freigaben prüfen.</p>}</div>
    {queue.length>queueLimit&&<button className="btn small" onClick={()=>setQueueLimit(n=>n+40)}>Weitere Spiele anzeigen</button>}
   </section>
  </>}
  {selectedTable!==null&&tableEntry&&<LiveDialog title={'Hallentisch '+selectedTable} busy={locked} onClose={()=>setSelectedTable(null)}>
   <div className="event-action-context"><strong>{tableEntry.tournament.name}</strong><span>{tableEntry.match.phase} · {tableEntry.match.round}</span></div>
   <SportResultEntry key={tableEntry.match.id} match={tableEntry.match} directorEntry compact swissAdminEntry={['SWISS','KNOCKOUT'].includes(tableEntry.tournament.stages.find(s=>s.id===tableEntry.match.stageId)?.type??'')} onSaved={()=>{void flushPendingLocalTournamentWrites().catch(e=>setError(String(e)));setRevision(v=>v+1);}} onCompleted={()=>setSelectedTable(null)}/>
   <div className="actions"><button className="btn danger-outline" disabled={locked||awaitingFinal} onClick={()=>void run(()=>{const t=getAllMockTournaments().find(t=>t.id===tableEntry.tournament.id);if(!t||!unassignMockMatch(t,tableEntry.match.id))throw new Error('Zuweisung nicht mehr aktiv.');setSelectedTable(null);},'Tisch freigegeben.',false)}>Zuweisung aufheben</button><button className="btn" onClick={()=>setSelectedTable(null)}>Schließen</button></div>
  </LiveDialog>}
  {placeholderDialog}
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
   <p className="muted">Wähle zwei Meldungen aus verschiedenen Wettbewerben. Bestätige dieselbe Person oder ausdrücklich verschiedene Personen. Doppelpartner werden einzeln aufgeführt. Identitätsänderungen sind nur ohne laufende Spiele möglich.</p>
   <label className="field">Person 1<select value={personA} onChange={e=>setPersonA(e.target.value)}><option value="">Auswählen</option>{people.map(p=><option key={p.key} value={p.key}>{p.name} · {p.tournamentName}{confirmedEventIdentity(p,state.links)?' (geprüft)':''}</option>)}</select></label>
   <label className="field">Person 2<select value={personB} onChange={e=>setPersonB(e.target.value)}><option value="">Auswählen</option>{people.filter(p=>p.tournamentId!==people.find(p=>p.key===personA)?.tournamentId).map(p=><option key={p.key} value={p.key}>{p.name} · {p.tournamentName}{confirmedEventIdentity(p,state.links)?' (geprüft)':''}</option>)}</select></label>
   <div className="actions"><button className="btn primary" disabled={locked||stale||!personA||!personB||!!snapshot.active.length} onClick={()=>identityAction(false)}>Dieselbe Person</button><button className="btn" disabled={locked||stale||!personA||!personB||!!snapshot.active.length} onClick={()=>identityAction(true)}>Verschiedene Personen</button><button className="btn danger-outline" disabled={locked||stale||!!snapshot.active.length||!Object.keys(state.links).length} onClick={()=>changeState(s=>({...s,links:{}}))}>Verknüpfungen zurücksetzen</button></div>
   {questions.length>0&&<button className="btn small" disabled={locked} onClick={()=>{setIdentityOpen(false);setIdentityDeferred(false);}}>Zum geführten Namensabgleich ({questions.length})</button>}
   {error&&<p role="alert" className="field-error">{error}</p>}
  </LiveDialog>}
  {reviewTournament&&review&&<LiveDialog title="Abschlusskontrolle" busy={locked} onClose={()=>setReviewId('')}>
   <strong>{reviewTournament.name} · {review.stageName}</strong><div className="event-live-review">{reviewMatches.map(m=><div key={m.id}><span>{m.sideA} – {m.sideB}<small>{m.sets?.map(s=>s.sideAScore+':'+s.sideBScore).join(' · ')||m.score}</small></span><strong>{m.score}</strong><button className="btn small" disabled={locked||stale||!!getMockStoredResult(m.id)?.reviewConfirmed} onClick={()=>void run(()=>{const t=getAllMockTournaments().find(t=>t.id===reviewId);if(!t||!confirmMockApprovalReviewMatch(t,m.id))throw new Error('Freigabe nicht mehr möglich.');})}>{getMockStoredResult(m.id)?.reviewConfirmed?'Geprüft':'✓'}</button></div>)}</div>
   <div className="actions"><button className="btn danger-outline" onClick={()=>setReviewId('')}>Schließen</button><button className="btn primary" disabled={locked||stale} onClick={()=>void run(()=>{const t=getAllMockTournaments().find(t=>t.id===reviewId);if(!t||!approveMockProgress(t))throw new Error('Freigabe nicht mehr möglich.');setReviewId('');},'Freigabe gespeichert.')}>Verbindlich freigeben</button></div>
  </LiveDialog>}
  {confirm&&<LiveDialog title={confirm.title} busy={locked} onClose={()=>setConfirm(null)}><p>{confirm.detail}</p><p className="muted">Die aktuelle Auslosung wird übernommen. Den Wettbewerb nur starten, wenn die Planung geprüft wurde.</p><div className="actions"><button className="btn" onClick={()=>setConfirm(null)}>Abbrechen</button><button className="btn primary" disabled={locked||stale} onClick={()=>void run(()=>{confirm.action();setConfirm(null);},'Start gespeichert.')}>Verbindlich starten</button></div></LiveDialog>}
 </section>;
}
