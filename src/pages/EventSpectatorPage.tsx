import {useEffect,useMemo,useState} from 'react';
import {Link,useParams} from 'react-router-dom';
import {listEvents,type TournamentEvent} from '@/domain/eventStore';
import {getAllMockTournaments} from '@/services/mockTournamentStore';
import {getMockRuntimeMatches} from '@/services/mockRuntime';
import {getPhaseLifecycle} from '@/services/mockPhaseLifecycle';
import {eventControlState} from '@/services/eventControlState';
import {useEventLiveRefresh} from '@/components/EventForecastPanel';
import '@/pages/EventSchedulePage.css';
import '@/components/EventLivePanel.css';
const labels:Record<string,string>={READY:'Bereit',DRAFT:'Entwurf',REGISTRATION:'Anmeldung',RUNNING:'Läuft',PAUSED:'Pausiert',FINISHED:'Abgeschlossen',ABORTED:'Abgebrochen'};
export function EventSpectatorPage(){
 const {eventId}=useParams(),rev=useEventLiveRefresh();
 const [event,setEvent]=useState<TournamentEvent|null|undefined>(undefined),[error,setError]=useState('');
 const [mode,setMode]=useState<'overview'|'hall'>('overview'),[filter,setFilter]=useState('');
 useEffect(()=>{let alive=true;listEvents(null).then(rows=>{if(alive){setEvent(rows.find(e=>e.id===eventId&&e.source==='local')??null);setError('');}}).catch(()=>{if(alive)setError('Veranstaltung nicht verfügbar.');});return()=>{alive=false;};},[eventId,rev]);
 const data=useMemo(()=>{
  const competitions=event?getAllMockTournaments().filter(t=>event.members.includes(t.id)):[];
  const state=event?eventControlState(event.id):undefined;
  const all=competitions.flatMap(t=>getMockRuntimeMatches(t).map(match=>({t,match})));
  const active=all.filter(({match})=>['LIVE','READY','CONFIRMATION'].includes(match.status)&&match.table.startsWith('Tisch '));
  const assigned=active.filter(({match})=>state&&match.eventId===state.eventId&&match.physicalTable!==undefined);
  const physical=new Map<number,typeof assigned>();
  for(const e of assigned){const n=e.match.physicalTable!;physical.set(n,[...(physical.get(n)??[]),e]);}
  const valid=!!state&&state.eventRevision===event?.revision&&competitions.length===event?.members.length&&assigned.length===active.length&&[...physical.entries()].every(([n,es])=>es.length===1&&state.venue.tables.some(t=>t.number===n&&!t.blocked&&(t.reservedFor===null||t.reservedFor===es[0].t.id)));
  return {competitions,state,all,active,physical,valid};
 },[event,rev]);
 if(error)return <main className="spectator-shell"><p role="alert">{error}</p></main>;
 if(event===undefined)return <main className="spectator-shell"><p role="status">Veranstaltung wird geladen …</p></main>;
 if(!event)return <main className="spectator-shell"><h1>Veranstaltung nicht gefunden</h1><p>Lokale Zuschaueransichten sind nur im selben Browserprofil verfügbar.</p><Link to="/events">Zur Übersicht</Link></main>;
 const visible=data.active.filter(e=>!filter||e.t.id===filter),waiting=data.all.filter(e=>(!filter||e.t.id===filter)&&e.match.status==='WAITING');
 const venue=data.state?.venue??event.venue;
 return <main className="spectator-shell event-spectator">
  <header className="spectator-head"><div className="control-kicker">Veranstaltung · Zuschaueransicht</div><h1>{event.name}</h1><p className="muted">Lokale Live-Anzeige · {data.competitions.length} von {event.members.length} Wettbewerben verfügbar</p><div className="actions"><button className="btn small" aria-pressed={mode==='overview'} onClick={()=>setMode('overview')}>Übersicht</button><button className="btn small" aria-pressed={mode==='hall'} onClick={()=>setMode('hall')}>Hallenanzeige</button>{mode==='overview'&&<select aria-label="Wettbewerb filtern" value={filter} onChange={e=>setFilter(e.target.value)}><option value="">Alle Wettbewerbe</option>{data.competitions.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select>}</div></header>
  {!data.valid&&<p className="event-live-warning">Gemeinsame Hallenbelegung nicht verlässlich verfügbar. Einzelne Spielorte können interne Tischslots sein. Keine freien Tische ableiten.</p>}
  {mode==='hall'?<section className="card"><h2>Gemeinsamer Hallenplan</h2>{!venue?<p>Kein Hallenplan vorhanden.</p>:<div className="event-live-grid-scroll"><div className="event-live-grid" style={{gridTemplateColumns:'repeat('+venue.layout.columns+',minmax(116px,1fr))'}}>{venue.layout.cells.map((cell,i)=>{
   if(!cell.startsWith('table:'))return <div className={'event-live-space'+(cell==='desk'?' desk':'')} key={i}>{cell==='desk'?'TL':''}</div>;
   const n=Number(cell.slice(6)),entries=data.physical.get(n)??[],rule=venue.tables.find(t=>t.number===n);
   return <article key={cell} className={'event-live-table '+(entries.length?'occupied':rule?.blocked?'blocked':'free')}><strong>Tisch {n}</strong>{entries.map(({t,match})=><div key={match.id}><small>{t.name}</small><div>{match.sideA} – {match.sideB}</div><strong>{match.score}</strong></div>)}{!entries.length&&<small>{!data.valid?'Belegung unbekannt':rule?.blocked?'Gesperrt':'Frei'}</small>}</article>;
  })}</div></div>}</section>:<>
  <section className="spectator-section"><h2>Wettbewerbe</h2><div className="event-overview-grid">{data.competitions.filter(t=>!filter||filter===t.id).map(t=>{const life=getPhaseLifecycle(t);return <article className="card event-spectator-competition" key={t.id}><strong>{t.name}</strong><small>{labels[t.status]??t.status} · {t.participants} Meldungen · {life.completedStageIds.length}/{t.stages.length} Phasen</small><progress max={Math.max(1,t.stages.length)} value={life.completedStageIds.length}/><Link className="btn small" to={'/live/'+t.id}>Tabellen &amp; Turnierbaum</Link></article>;})}</div></section>
  <section className="spectator-section"><h2>Aktuelle Spiele ({visible.length})</h2><div className="spectator-live-grid">{visible.map(({t,match})=><article className="card spectator-match-card" key={match.id}><strong>{match.physicalTable?'Tisch '+match.physicalTable:data.valid?'Spielort offen':t.name+' · '+match.table}</strong><small>{t.name} · {match.matchNumber&&'#'+match.matchNumber+' · '}{match.round}</small><strong>{match.sideA}</strong><div className="spectator-score">{match.score}</div><strong>{match.sideB}</strong></article>)}</div>{!visible.length&&<p>Aktuell keine laufenden Spiele.</p>}</section>
  <section className="card"><h2>Wartende Begegnungen ({waiting.length})</h2><p className="muted">Noch kein Spieleraufruf – Tischzuweisung steht aus.</p><div className="event-spectator-waiting">{waiting.slice(0,40).map(({t,match})=><div key={match.id}><strong>{match.sideA} – {match.sideB}</strong><small>{t.name} · {match.matchNumber&&'#'+match.matchNumber+' · '}{match.round}</small></div>)}</div>{waiting.length>40&&<p className="muted">Erste 40 Begegnungen; für weitere Spiele den Wettbewerb auswählen.</p>}</section>
  </>}
 </main>;
}
