import {displayTable} from '@/domain/displayTable';
import {useState} from 'react';
import type {DemoTournament} from '@/data/demoTournaments';
import {getRuntimeParticipantNames} from '@/services/mockParticipants';
import {getMockRuntimeMatches,canWithdrawMockParticipant,withdrawMockParticipant,canRestoreMockParticipant,restoreMockParticipant,isMockParticipantWithdrawn} from '@/services/mockRuntime';
import {addMockParticipant,updateMockParticipantName,getAllMockTournaments} from '@/services/mockTournamentStore';
import {runLocalEventBatch} from '@/services/localTournamentStorage';
type Run=(action:()=>void|Promise<void>,success?:string)=>Promise<void>;
function parts(name:string){const [first,...rest]=name.trim().split(/\s+/);return [first??'',rest.join(' ')];}
export function EventRosterPanel({tournament,locked,run,error,onClose}:{tournament:DemoTournament;locked:boolean;run:Run;error:string;onClose:()=>void}){
 const [query,setQuery]=useState(''),[edit,setEdit]=useState<string|null>(null),[confirm,setConfirm]=useState<string|null>(null);
 const [first,setFirst]=useState(''),[last,setLast]=useState(''),[partnerFirst,setPartnerFirst]=useState(''),[partnerLast,setPartnerLast]=useState(''),[code,setCode]=useState('');
 const people=getRuntimeParticipantNames(tournament);
 const live=getMockRuntimeMatches(tournament).filter(m=>['LIVE','READY','CONFIRMATION'].includes(m.status)&&m.table.startsWith('Tisch '));
 const team=tournament.discipline==='TEAMS',doubles=tournament.discipline==='DOUBLES';
 const canAdd=!tournament.hasStarted&&['DRAFT','REGISTRATION','READY'].includes(tournament.status);
 // Renames during live play can invalidate an event identity. Keep those
 // changes in the dedicated participant workflow until no games run.
 function openEdit(name:string){
  const [a,b='']=name.split(/\s+\/\s+/);
  const [f,l]=parts(a),[pf,pl]=parts(b);
  setFirst(team?name:f);setLast(l);setPartnerFirst(pf);setPartnerLast(pl);setCode(tournament.participantCodes?.[name]??'');setEdit(name);
 }
 function save(){
  const target=edit;
  void run(()=>runLocalEventBatch(()=>{
   const t=getAllMockTournaments().find(t=>t.id===tournament.id);if(!t)throw new Error('Turnier fehlt.');
   if(target===''){const result=addMockParticipant(t.id,first,last,partnerFirst,partnerLast);if(!result.ok)throw new Error(result.error??'Nachmeldung nicht möglich.');}
   else if(target!==null){if(t.hasStarted||!updateMockParticipantName(t.id,target,first,last,code,partnerFirst,partnerLast))throw new Error('Umbenennung nur vor Turnierstart mit gültigen, eindeutigen Daten möglich.');}
   setEdit(null);
  }),'Teilnehmer gespeichert.');
 }
 return <div className="event-roster">
  <div className="event-roster-tools"><strong>{people.length} Meldungen</strong><input type="search" aria-label="Teilnehmer suchen" placeholder="Teilnehmer suchen …" value={query} onChange={e=>setQuery(e.target.value)}/>{canAdd&&<button className="btn small primary" disabled={locked||edit!==null} onClick={()=>{setFirst('');setLast('');setPartnerFirst('');setPartnerLast('');setCode('');setEdit('');}}>Nachmelden</button>}</div>
  {edit!==null&&<form className="event-roster-edit" onSubmit={e=>{e.preventDefault();save();}}>
   <label className="field">{team?'Mannschaft':'Vorname'}<input value={first} disabled={locked} onChange={e=>setFirst(e.target.value)} required/></label>
   {!team&&<label className="field">Nachname<input value={last} disabled={locked} onChange={e=>setLast(e.target.value)} required/></label>}
   {doubles&&<><label className="field">Partner Vorname<input value={partnerFirst} disabled={locked} onChange={e=>setPartnerFirst(e.target.value)} required/></label><label className="field">Partner Nachname<input value={partnerLast} disabled={locked} onChange={e=>setPartnerLast(e.target.value)} required/></label></>}
   {edit!==''&&<label className="field">Spielercode<input value={code} disabled={locked} onChange={e=>setCode(e.target.value)} required/></label>}
   <div className="actions"><button type="button" className="btn small" disabled={locked} onClick={()=>setEdit(null)}>Abbrechen</button><button type="submit" className="btn small primary" disabled={locked}>Speichern</button></div>
  </form>}
  {confirm!==null&&<div className="event-live-warning"><strong>{confirm} zurückziehen?</strong><p>Die bestehende Turnierengine behandelt die Folgen für Auslosung, offene Spiele und Qualifikation. Bereits laufende Spiele können betroffen sein.</p><div className="actions"><button className="btn small" disabled={locked} onClick={()=>setConfirm(null)}>Abbrechen</button><button className="btn small danger" disabled={locked} onClick={()=>void run(()=>runLocalEventBatch(()=>{const t=getAllMockTournaments().find(t=>t.id===tournament.id);if(!t||!withdrawMockParticipant(t,confirm))throw new Error('Rückzug nicht möglich.');setConfirm(null);}), 'Teilnehmer zurückgezogen.')}>Rückzug bestätigen</button></div></div>}
  <div className="event-roster-list">{people.filter(n=>n.toLocaleLowerCase('de-DE').includes(query.toLocaleLowerCase('de-DE'))).map(name=>{const withdrawn=isMockParticipantWithdrawn(tournament,name),match=live.find(m=>m.sideA===name||m.sideB===name);return <div className="event-roster-row" key={name}><div><strong>{name}</strong><small>{withdrawn?'Zurückgezogen':match?'Spielt · '+displayTable(match):'Gemeldet'}</small></div><div className="actions">
   {canAdd&&<button className="btn small" disabled={locked||edit!==null||confirm!==null} onClick={()=>openEdit(name)}>Bearbeiten</button>}
   {canWithdrawMockParticipant(tournament,name)&&<button className="btn small danger-outline" disabled={locked||confirm!==null||edit!==null} onClick={()=>setConfirm(name)}>Zurückziehen</button>}
   {canRestoreMockParticipant(tournament,name)&&<button className="btn small" disabled={locked||confirm!==null||edit!==null} onClick={()=>void run(()=>runLocalEventBatch(()=>{const t=getAllMockTournaments().find(t=>t.id===tournament.id);if(!t||!restoreMockParticipant(t,name))throw new Error('Wiederaufnahme nicht möglich.');}), 'Teilnehmer wieder aufgenommen.')}>Wieder aufnehmen</button>}
  </div></div>;})}</div>
  {error&&<p role="alert" className="field-error">{error}</p>}
  <div className="actions"><button className="btn" disabled={locked} onClick={onClose}>Schließen</button></div>
 </div>;
}
