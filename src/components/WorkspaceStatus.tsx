import {useLocation} from 'react-router-dom'
import {OnlineMatchCallPanel} from './OnlineMatchCallPanel'
import {OnlineResultInbox} from './OnlineResultInbox'
import {useEffect,useRef,useState} from 'react'
import {WorkspaceView,workspaceView} from './workspaceView'
import {routeChanged,goOffline,synchronize,leaveWorkspace,chooseServer,cloud} from '@/services/syncEngine'
import {captureEventBackup,downloadBackup} from '@/services/eventBackup'
import {books} from '@/services/workspaceState'
import {moveMember,listEvents,type TournamentEvent} from '@/domain/eventStore'
import {getAllMockTournaments} from '@/services/mockTournamentStore'
import {eventControlState} from '@/services/eventControlState'

export function WorkspaceStatus({children}:{children:React.ReactNode}){
 const bar=useRef<HTMLElement>(null)
 useEffect(()=>{
  if(!bar.current)return
  const node=bar.current
  const observer=new ResizeObserver(()=>document.documentElement.style.setProperty('--sync-height',node.offsetHeight+'px'))
  observer.observe(node)
  return ()=>{observer.disconnect();document.documentElement.style.removeProperty('--sync-height')}
 },[])
 const route=useLocation()
 const tournament=route.pathname.match(/^\/tournaments\/([^/]+)\/control/)?.[1]
 const [reports,setReports]=useState(false),[calls,setCalls]=useState(false)
 useEffect(()=>{routeChanged()},[route.pathname,route.search])
 const [state,set]=useState(workspaceView),[message,show]=useState('')
 const [offlineReady,ready]=useState(()=>Boolean(navigator.serviceWorker?.controller))
 useEffect(()=>{
  const refresh=()=>set(workspaceView())
  const rejected=(e:Event)=>show((e as CustomEvent<string>).detail)
  window.addEventListener('workspace-status',refresh)
  window.addEventListener('workspace-rejected',rejected)
  const workers=navigator.serviceWorker
  const check=()=>ready(Boolean(workers?.controller))
  let active=true
  workers?.addEventListener('controllerchange',check)
  void workers?.ready.then(registration=>{
   if(!active)return
   if(!workers.controller)registration.active?.postMessage('claim-tournament-page')
   check()
  })
  return ()=>{
   active=false
   workers?.removeEventListener('controllerchange',check)
   window.removeEventListener('workspace-status',refresh)
   window.removeEventListener('workspace-rejected',rejected)
  }
 },[])
 const {mode,detail,pending}=state
 if(mode==='denied')return <main className="main"><section className="card" role="alert">
 <p>{detail}</p><button className="btn primary" onClick={()=>location.reload()}>Neu laden</button>
 </section></main>
 const blocked=!['online','offline','local','viewer'].includes(mode)
 const run=(action:()=>Promise<unknown>)=>{show('');void action().catch(e=>show(String(e)))}
 return <>
 {message&&<div className="workspace-toast" role="alert">{message} <button className="btn small" onClick={()=>show('')}>Schließen</button></div>}
 {cloud&&mode!=='viewer'&&<section ref={bar} className="workspace-bar no-print" role="status">
 <strong>{{online:'Online',offline:'Offlinebetrieb',loading:'Lade Arbeitsbereich …',denied:'Zugriff gesperrt',disconnected:'Verbindung verloren',conflict:'Abgleich erforderlich',locked:'Bearbeitung gesperrt',local:'Lokal'}[mode]}</strong>
 {detail&&<span>{detail}</span>}
 {mode==='online'&&!pending&&<span>Synchronisiert</span>}
 {pending>0&&<span>{pending} ausstehend</span>}
 {!offlineReady&&<span>Offline-Neustart noch nicht bereit</span>}
 {mode==='offline'&&<span>Nur auf diesem Gerät aktuell · Fehlende Daten werden beim Abgleich geladen</span>}
 {['disconnected','conflict'].includes(mode)&&<button className="btn small primary" onClick={()=>{if(confirm('Lokal weiterarbeiten? Andere Geräte können zwischenzeitlich Änderungen vornehmen. Bei Konflikten bleiben beide Fassungen gesichert.'))run(goOffline)}}>Offline weiterarbeiten</button>}
 {mode==='conflict'&&<button className="btn small" onClick={()=>{if(confirm('Serverstand übernehmen? Lokale Änderungen bleiben als Wiederherstellungspunkt gesichert.'))run(chooseServer)}}>Serverstand übernehmen</button>}
 {mode!=='conflict'&&<button className="btn small" onClick={()=>run(synchronize)}>Abgleichen</button>}
 <button className="btn small" onClick={()=>run(async()=>downloadBackup(await captureEventBackup()))}>Alles sichern</button>
 {(tournament||route.pathname.startsWith('/events/schedule'))&&<button className="btn small" onClick={()=>run(leaveWorkspace)}>Freigeben und zurück</button>}
 </section>}
 {mode==='online'&&tournament&&<>
 <OnlineMatchCallPanel key={'calls'+tournament} id={tournament} disabled={pending>0||reports} onBusyChange={setCalls}/>
 <OnlineResultInbox key={'inbox'+tournament} id={tournament} disabled={pending>0||calls} onBusyChange={setReports} onApplied={()=>void synchronize()}/>
 </>}
 <WorkspaceView.Provider value={state}><div style={{display:'contents'}} inert={blocked||reports||calls}>{children}</div></WorkspaceView.Provider>
 </>
}
export function Transfer({event,refresh}:{event:TournamentEvent;refresh:(rows:TournamentEvent[])=>void}){
 const [id,select]=useState(''),[target,choose]=useState(''),[message,show]=useState('')
 const [rows,set]=useState<TournamentEvent[]>([])
 useEffect(()=>{void listEvents(null).then(set)},[event])
 const book=books().find(b=>b.id===event.id)
 const choices=getAllMockTournaments().filter(t=>event.members.includes(t.id)&&!book?.active.includes(t.id))
 const targets=rows.filter(e=>e.source==='local'&&e.id!==event.id&&!eventControlState(e.id))
 if(!choices.length||!targets.length||eventControlState(event.id))return null
 return <details className="card"><summary>Turnier verschieben</summary>
 <div className="actions">
 <select aria-label="Turnier verschieben" value={id} onChange={e=>select(e.target.value)}><option value="">Turnier auswählen</option>{choices.map(t=><option value={t.id} key={t.id}>{t.name}</option>)}</select>
 <select aria-label="Zielveranstaltung" value={target} onChange={e=>choose(e.target.value)}><option value="">Zielveranstaltung</option>{targets.map(t=><option value={t.id} key={t.id}>{t.name}</option>)}</select>
 <button className="btn small" disabled={!id||!target} onClick={()=>{void moveMember(id,event,targets.find(t=>t.id===target)!).then(()=>listEvents(null)).then(updated=>{set(updated);refresh(updated);select('');show('Turnier verschoben.')}).catch(e=>show(String(e)))}}>Verschieben</button>
 {message&&<span role="status">{message}</span>}</div></details>
}
