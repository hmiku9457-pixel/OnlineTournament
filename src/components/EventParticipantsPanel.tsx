import {IdentityCorrection} from './IdentityCorrection';
import {useState} from 'react';
import {Link} from 'react-router-dom';
import type {DemoTournament} from '@/data/demoTournaments';
import {listEvents,type TournamentEvent} from '@/domain/eventStore';
import {reconcileEventRoster,splitRosterName,randomRosterPairs,type EventRosterPerson} from '@/domain/eventRoster';
import {eventPeople,eventSidePeople} from '@/domain/eventPeople';
import {participantNameKey,isAllowedParticipantName} from '@/domain/participantNames';
import {hasStartedAnyStage} from '@/domain/prestartPhasePlanning';
import {getPhaseLifecycle} from '@/services/mockPhaseLifecycle';
import {addMockParticipant,removeMockParticipantPrestart,updateMockParticipantName,getAllMockTournaments} from '@/services/mockTournamentStore';
import {editIdentity,identityVersion} from '@/services/eventIdentity';
import {flushPendingLocalTournamentWrites} from '@/services/localTournamentStorage';
import {eventControlState} from '@/services/eventControlState';
import {onlineWorkspaceUrl} from '@/services/onlineTournaments';

const editable=(t:DemoTournament)=>!hasStartedAnyStage(t,getPhaseLifecycle(t).startedStageIds)&&['DRAFT','REGISTRATION','READY'].includes(t.status);
export function EventParticipantsPanel({event,tournaments,locked,onSave}:{event:TournamentEvent;tournaments:DemoTournament[];locked:boolean;onSave:(roster:()=>EventRosterPerson[])=>Promise<void>}){
 const [first,setFirst]=useState(''),[last,setLast]=useState(''),[query,setQuery]=useState(''),[message,setMessage]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const [selected,setSelected]=useState(''),[doubleId,setDoubleId]=useState(''),[mergeId,setMergeId]=useState(''),[editId,setEditId]=useState('');
 const roster=reconcileEventRoster(event.roster??[],tournaments);
 const entries=eventPeople(tournaments.filter(t=>t.discipline!=='TEAMS'));
 const singles=tournaments.filter(t=>t.discipline==='SINGLES'),doubles=tournaments.filter(t=>t.discipline==='DOUBLES');
 const double=doubles.find(t=>t.id===doubleId)??doubles[0];
 const live=eventControlState(event.id);
 const disabled=!!live||locked||busy||event.source!=='local';
 const entryFor=(p:EventRosterPerson,t:DemoTournament)=>entries.find(e=>e.tournamentId===t.id&&p.keys.includes(e.key));
 const current=()=>getAllMockTournaments().filter(t=>event.members.includes(t.id));
 const fresh=()=>reconcileEventRoster(event.roster??[],current());
 function assertWrite(){if(disabled||eventControlState(event.id))throw new Error('Zentrale Leitung zuerst beenden.');}
 async function execute(action:()=>Promise<void>,success:string){
  if(disabled)return;setBusy(true);setError('');setMessage('');
  try{assertWrite();const persisted=(await listEvents(null)).find(e=>e.id===event.id&&e.source==='local');if(!persisted||persisted.revision!==event.revision)throw new Error('Veranstaltung wurde geändert. Bitte neu laden.');assertWrite();await action();setMessage(success);}catch(e){setError(e instanceof Error?e.message:'Speicherung nicht bestätigt.');}
  finally{setBusy(false);}
 }
 async function mutate(action:()=>EventRosterPerson[]){
  await flushPendingLocalTournamentWrites();assertWrite();
  await onSave(action);
 }
 function assignSingle(p:EventRosterPerson,t:DemoTournament){
  void execute(async()=>mutate(()=>{
   const rows=fresh(),person=rows.find(x=>x.id===p.id),latest=current().find(x=>x.id===t.id);
   if(!person||!latest||!editable(latest))throw new Error('Teilnehmer oder bearbeitbares Turnier fehlt.');
   const [f,l]=splitRosterName(person.name),result=addMockParticipant(t.id,f,l);
   if(!result.ok)throw new Error(result.error??'Meldung nicht möglich.');
   const updated=current().find(x=>x.id===t.id)!;
   person.keys=[...person.keys,eventSidePeople(updated,f+' '+l)[0].key];return rows;
  }),'Teilnehmer zugeordnet.');
 }
 function addPairs(pairs:[string,string][]){
  if(!double||!pairs.length)return;
  void execute(async()=>mutate(()=>{
   const rows=fresh();
   for(const [a,b] of pairs){
    const p=rows.find(x=>x.id===a),q=rows.find(x=>x.id===b),latest=current().find(t=>t.id===double.id);
    if(!p||!q||p.id===q.id||!latest||!editable(latest))throw new Error('Doppelpartner oder bearbeitbares Turnier fehlt.');
    const [f,l]=splitRosterName(p.name),[pf,pl]=splitRosterName(q.name);
    const result=addMockParticipant(latest.id,f,l,pf,pl);
    if(!result.ok)throw new Error(result.error??'Doppel konnte nicht gebildet werden.');
    const updated=current().find(t=>t.id===latest.id)!;
    const keys=eventSidePeople(updated,f+' '+l+' / '+pf+' '+pl);
    p.keys=[...p.keys,keys[0].key];q.keys=[...q.keys,keys[1].key];
   }
   return rows;
  }),pairs.length+' Doppel gebildet.');setSelected('');
 }
 function removeEntry(t:DemoTournament,name:string){
  if(!window.confirm('Meldung '+name+' auflösen? Die Spieler bleiben in der Veranstaltung erhalten.'))return;
  void execute(async()=>mutate(()=>{
   const rows=fresh(),latest=current().find(x=>x.id===t.id);
   if(!latest||!editable(latest))throw new Error('Meldung kann nur vor dem Turnierstart aufgelöst werden.');
   const keys=new Set(eventSidePeople(latest,name).map(p=>p.key));
   removeMockParticipantPrestart(latest.id,name);
   return rows.map(p=>({...p,keys:p.keys.filter(k=>!keys.has(k))}));
  }),'Meldung aufgelöst.');
 }
 function merge(a:EventRosterPerson,b:EventRosterPerson){
  void execute(async()=>{
   const all=fresh(),x=all.find(p=>p.id===a.id),y=all.find(p=>p.id===b.id);
   if(!x||!y||x.id===y.id||participantNameKey(x.name)!==participantNameKey(y.name))throw new Error('Nur ausdrücklich identische Namensmeldungen zusammenführen.');
   const keys=[...x.keys,...y.keys],members=eventPeople(current()).filter(e=>keys.includes(e.key)).map(e=>e.tournamentId);
   if(new Set(members).size!==members.length)throw new Error('Eine Person darf nicht zweimal im selben Wettbewerb gemeldet sein.');
   if(x.keys.length&&y.keys.length)await editIdentity(event,identityVersion(event),x.keys[0],y.keys[0],'same');
   else await onSave(()=>all.filter(p=>p.id!==y.id).map(p=>p.id===x.id?{...p,keys}:p));setMergeId('');
  },'Personen verknüpft.');
 }
 function saveName(){
  const name=first.trim()+' '+last.trim();
  if(!first.trim()||!last.trim()||!isAllowedParticipantName(name)){setError('Bitte gültigen Vor- und Nachnamen eingeben.');return;}
  void execute(async()=>{
   const rows=fresh(),old=rows.find(p=>p.id===editId);
   if(!old){await onSave(()=>[...rows,{id:crypto.randomUUID(),name,keys:[]}]);}
   else{
    await mutate(()=>{
     const latestRows=fresh(),person=latestRows.find(p=>p.id===editId);
     if(!person)throw new Error('Teilnehmer fehlt.');
     for(const e of eventPeople(current()).filter(e=>person.keys.includes(e.key))){
      const t=current().find(t=>t.id===e.tournamentId)!;
      if(!editable(t))throw new Error('Name kann nach Turnierstart nicht veranstaltungsweit geändert werden.');
      const entry=e.entryName??e.name,parts=entry.split(/\s+\/\s+/);
      if(t.discipline==='DOUBLES')parts[parts[0]===e.name?0:1]=name;else parts[0]=name;
      const [f,l]=splitRosterName(parts[0]),[pf,pl]=parts[1]?splitRosterName(parts[1]):['',''];
      if(!updateMockParticipantName(t.id,entry,f,l,t.participantCodes?.[entry]??'',pf,pl))throw new Error('Name ist in einem Wettbewerb ungültig oder bereits vergeben.');
     }
     return latestRows.map(p=>p.id===person.id?{...p,name}:p);
    });
   }
   setFirst('');setLast('');setEditId('');
  },editId?'Teilnehmer geändert.':'Teilnehmer angelegt.');
 }
 const registeredNames=new Set((double?.participantNames??[]).flatMap(n=>n.split(/\s+\/\s+/)).map(participantNameKey));
 const available=roster.filter(p=>!registeredNames.has(participantNameKey(p.name)));
 const unresolvedNames=new Set(available.filter(p=>available.some(q=>q.id!==p.id&&participantNameKey(q.name)===participantNameKey(p.name))).map(p=>participantNameKey(p.name)));
 const visible=roster.filter(p=>participantNameKey(p.name).includes(participantNameKey(query)));
 const mergeCandidates=roster.filter(p=>p.id!==mergeId&&participantNameKey(p.name)===participantNameKey(roster.find(x=>x.id===mergeId)?.name??''));
 return <section className="card event-participants" aria-label="Veranstaltungsweite Teilnehmerverwaltung">
  <header><h2>Teilnehmer</h2><p className="muted">{roster.length} Personen · {tournaments.length} Wettbewerbe</p></header>
  {event.source==='online'&&<p className="callout">Online-Meldungen sind hier vorerst schreibgeschützt. Änderungen im jeweiligen Online-Turnier vornehmen.</p>}
  {event.source==='local'&&live&&<p className="callout">Die zentrale Leitung ist aktiv. Du kannst Zuordnungen korrigieren. Für Änderungen an den Meldungen zuerst die Leitung beenden.</p>}
  {event.source==='local'&&entries.length>0&&<details>
    <summary>Teilnehmer verknüpfen oder Zuordnung korrigieren</summary>
    <IdentityCorrection event={event} people={entries} links={live?.links??event.links??{}} disabled={locked||busy} onBusy={setBusy}/>
  </details>}
  <form className="event-people-toolbar" onSubmit={e=>{e.preventDefault();saveName();}}>
   <input aria-label="Teilnehmer suchen" type="search" placeholder="Teilnehmer suchen …" value={query} onChange={e=>setQuery(e.target.value)}/>
   {event.source==='local'&&<><input aria-label="Vorname" placeholder="Vorname" value={first} disabled={disabled} onChange={e=>setFirst(e.target.value)} required/><input aria-label="Nachname" placeholder="Nachname" value={last} disabled={disabled} onChange={e=>setLast(e.target.value)} required/><button className="btn primary small" disabled={disabled}>{editId?'Änderung speichern':'+ Teilnehmer anlegen'}</button>{editId&&<button type="button" className="btn small" onClick={()=>{setEditId('');setFirst('');setLast('');}}>Abbrechen</button>}</>}
  </form>
  {error&&<p role="alert" className="field-error">{error}</p>}{message&&<p role="status">{message}</p>}
  <div className="event-people-list">{visible.map(p=><article key={p.id} className="event-people-row">
   <div><strong>{p.name}</strong><small>{p.keys.length} Meldungen</small></div>
   <div className="event-people-competitions">{singles.map(t=>{const e=entryFor(p,t);return <span key={t.id} className={e?'is-enrolled':''}>{t.name} {e?<><span>✓</span><button className="btn small" aria-label={'Meldung '+p.name+' für '+t.name+' entfernen'} disabled={disabled||!editable(t)} onClick={()=>removeEntry(t,e.name)}>×</button></>:<button className="btn small" disabled={disabled||!editable(t)} onClick={()=>assignSingle(p,t)}>+ Zuordnen</button>}</span>;})}{doubles.filter(t=>entryFor(p,t)).map(t=><span className="is-enrolled" key={t.id}>{t.name} ✓</span>)}</div>
   {event.source==='local'&&<div className="actions"><button className="btn small" disabled={disabled} onClick={()=>{try{const [f,l]=splitRosterName(p.name);setFirst(f);setLast(l);setEditId(p.id);}catch(e){setError(e instanceof Error?e.message:'Name ungültig.');}}}>Bearbeiten</button>{roster.some(x=>x.id!==p.id&&participantNameKey(x.name)===participantNameKey(p.name))&&<button className="btn small" disabled={disabled} onClick={()=>setMergeId(p.id)}>Identität prüfen</button>}{!p.keys.length&&<button className="btn small danger-outline" disabled={disabled} onClick={()=>void execute(async()=>onSave(()=>fresh().filter(x=>x.id!==p.id)),'Teilnehmer entfernt.')}>Entfernen</button>}</div>}
  </article>)}</div>
  {!visible.length&&<p className="muted">Keine Teilnehmer vorhanden.</p>}
  {mergeId&&<div className="event-identity-compare"><p>Ist {roster.find(x=>x.id===mergeId)?.name} dieselbe Person wie eine dieser Meldungen? Nur bei sicherer Identität zusammenführen.</p>{mergeCandidates.map(p=><button key={p.id} className="btn small" disabled={disabled} onClick={()=>{const a=roster.find(x=>x.id===mergeId);if(a&&window.confirm('Diese beiden Meldungen derselben Person zuordnen? Bisherige Ergebnisse und Platzierungen bleiben erhalten.'))merge(a,p);}}>{p.name} · {entries.filter(e=>p.keys.includes(e.key)).map(e=>e.tournamentName).join(', ')||'Noch ohne Wettbewerb'}</button>)}<button className="btn small" onClick={()=>setMergeId('')}>Schließen</button></div>}
  {double&&<section className="event-double-section" aria-label="Doppelpartnerverwaltung"><h2>Doppel</h2><div className="event-people-toolbar"><label>Wettbewerb <select value={double.id} onChange={e=>{setDoubleId(e.target.value);setSelected('');}}>{doubles.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label><button className="btn small" disabled={disabled||!editable(double)||available.length<2||unresolvedNames.size>0} onClick={()=>{const {pairs}=randomRosterPairs(available.map(p=>p.id));addPairs(pairs);}}>Doppelpartner zulosen</button></div>
   {unresolvedNames.size>0&&<p className="muted">Gleichnamige Meldungen vor der automatischen Auslosung eindeutig zuordnen.</p>}<div className="event-double-columns"><div><h3>Verfügbare Spieler ({available.length})</h3>{available.map(p=><button key={p.id} className={'btn event-double-person'+(selected===p.id?' is-selected':'')} disabled={disabled||!editable(double)} onClick={()=>{if(selected===p.id)setSelected('');else if(selected)addPairs([[selected,p.id]]);else setSelected(p.id);}}>{p.name}</button>)}{selected&&<p className="muted">Jetzt Partner für {available.find(p=>p.id===selected)?.name} auswählen.</p>}</div>
   <div><h3>Gebildete Doppel ({double.participantNames?.length??0})</h3>{(double.participantNames??[]).map(name=><div key={name} className="event-double-pair"><strong>{name.replace(' / ',' · ')}</strong><button className="btn small danger-outline" disabled={disabled||!editable(double)} onClick={()=>removeEntry(double,name)}>Auflösen</button></div>)}</div></div>
  </section>}
  <details><summary>Teilnehmerverwaltung der Einzelwettbewerbe</summary>{tournaments.map(t=><p key={t.id}>{event.source==='online'?<a href={onlineWorkspaceUrl(t.id)}>{t.name}</a>:<Link to={'/tournaments/'+encodeURIComponent(t.id)+'/control?event='+encodeURIComponent(event.id)}>{t.name}</Link>}</p>)}</details>
 </section>;
}
