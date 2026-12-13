import {useEffect,useMemo,useState} from 'react';
import {Link} from 'react-router-dom';
import {getAllMockTournaments} from '@/services/mockTournamentStore';
import {getMockRuntimeMatches} from '@/services/mockRuntime';
import type {TournamentEvent} from '@/domain/eventStore';
import {buildEventForecast} from '@/services/eventForecast';
import {toLocalDateTime} from '@/domain/tournamentSchedule';

const format=(value:number|null)=>value===null?'–':toLocalDateTime(new Date(value)).replace('T',' ');
const delta=(a:number|null,b:number|null)=>a===null||b===null?null:Math.round((a-b)/60000);
export function useEventLiveRefresh(){
 const [revision,setRevision]=useState(0);
 useEffect(()=>{const refresh=()=>setRevision(v=>v+1);const events=['focus','tournament-canonical-refresh','mock-runtime-change','mock-phase-change','mock-draw-change','mock-audit-change','tournament-events-change'];events.forEach(e=>window.addEventListener(e,refresh));const timer=window.setInterval(refresh,15000);return()=>{events.forEach(e=>window.removeEventListener(e,refresh));window.clearInterval(timer);};},[]);
 return revision;
}
export function EventForecastPanel({event}:{event:TournamentEvent}){
 const [expanded,setExpanded]=useState<Set<string>>(new Set());
 const rev=useEventLiveRefresh();
 const forecast=useMemo(()=>buildEventForecast(event),[event,rev]);
 const values=forecast.rows.flatMap(r=>[r.plannedStart,r.plannedEnd,r.forecastStart,r.forecastEnd]).filter((n):n is number=>n!==null);
 const first=values.length?Math.min(...values):0,last=values.length?Math.max(...values):first;
 const span=Math.max(60000,last-first);
 const bar=(start:number|null,end:number|null,kind:string)=>start!==null&&end!==null&&end>=start?<span className={'event-forecast-bar '+kind} style={{left:100*(start-first)/span+'%',width:Math.max(.4,100*(end-start)/span)+'%'}} title={format(start)+' – '+format(end)}/>:null;
 return <section className="card event-forecast" aria-label="Live-Zeitprognose">
  <header><div><h2>Live-Zeitprognose</h2><p className="muted">Plan bleibt unverändert. Prognose aus offenen Spielen, gemeinsamem Tischpool und Pausen; keine automatische Startfreigabe.</p></div><small>Stand {format(forecast.updatedAt).slice(11)}</small></header>
  <div className="event-forecast-legend"><span>■ Plan</span><span>■ Live-Prognose</span><span>{format(first||null)} – {format(last||null)}</span></div>
  {forecast.rows.length===0&&<p className="muted">Noch keine Wettbewerbe für die Live-Prognose vorhanden.</p>}<div className="event-forecast-list">{forecast.rows.map(r=>{const d=delta(r.forecastEnd,r.plannedEnd),s=delta(r.actualStart,r.plannedStart);const t=getAllMockTournaments().find(t=>t.id===r.id);const matches=t?getMockRuntimeMatches(t):[];const occupied=matches.filter(m=>['LIVE','READY','CONFIRMATION'].includes(m.status)&&m.table.startsWith('Tisch ')).length;return <article key={r.id} className="event-forecast-row">
   <div><div className="event-forecast-name"><strong><Link to={'/tournaments/'+encodeURIComponent(r.id)+'/control?event='+encodeURIComponent(event.id)}>{r.name}</Link></strong><button className="btn small event-detail-toggle" type="button" aria-label={'Details zu '+r.name} aria-expanded={expanded.has(r.id)} onClick={()=>setExpanded(old=>{const next=new Set(old);if(next.has(r.id))next.delete(r.id);else next.add(r.id);return next;})}>{expanded.has(r.id)?'▴':'▾'}</button></div><small>Plan: {format(r.plannedStart)} – {format(r.plannedEnd)}</small><small>{r.actualStart!==null?'Ist-Start: '+format(r.actualStart):'Prognostizierter Start: '+format(r.forecastStart)}{s!==null&&' ('+(s>0?'+':'')+s+' min)'}</small></div>
   <div className="event-forecast-track" aria-hidden="true">{bar(r.plannedStart,r.plannedEnd,'planned')}{bar(r.forecastStart,r.forecastEnd,'live')}</div>
   <div><strong>{r.actualEnd!==null?'Ist-Ende: ':'Ende ca.: '}{format(r.forecastEnd)}</strong>{d!==null&&<span className={'event-forecast-delta '+(d>0?'late':'early')}>{d>0?'+':''}{d} min</span>}</div>
   {expanded.has(r.id)&&<div className="event-inline-details"><div>{t?.participants??'–'} Meldungen · {occupied} aktuell belegte Tische · {matches.filter(m=>m.status==='FINISHED').length} von {matches.length} bisher generierten Begegnungen abgeschlossen</div><div>{r.reason??(r.peakTables?r.peakTables+' Tische max. in Prognose':'')}</div></div>}
  </article>;})}</div>
  {forecast.overlaps.length>0&&<details><summary>Mögliche Teilnehmerüberschneidungen ({forecast.overlaps.length})</summary><p className="muted">Zeitfenster überlappen; tatsächliche Spielkonflikte werden erst bei Zuweisung verbindlich geprüft.</p>{forecast.overlaps.map(w=><p key={w}>{w}</p>)}</details>}
  {forecast.warnings.length>0&&<details><summary>Hinweise zur Prognose ({forecast.warnings.length})</summary>{forecast.warnings.map(w=><p key={w}>{w}</p>)}</details>}
 </section>;
}
