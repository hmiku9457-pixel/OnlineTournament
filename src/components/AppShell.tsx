import {cloud} from '@/services/syncEngine'
import { useEffect, useState } from 'react';
import './AppShell.css';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { groupSidebarTournaments } from '@/domain/sidebarEventFolders';
import { listEvents, type TournamentEvent } from '@/domain/eventStore';
import { sidebarTournaments, type SidebarTournament } from '@/domain/sidebarTournaments';
import { getAllMockTournaments } from '@/services/mockTournamentStore';
import type { SavedCreationDraft } from '@/domain/creationDraft';
import { listSavedCreationDraftsAtomic } from '@/domain/savedCreationDraftStore';

type SidebarIconName = 'trophy' | 'grid' | 'plus' | 'user' | 'calendar' | 'cloud' | 'backup' | 'folder' | 'folder-open' | 'chevron' | 'external';

function SidebarIcon({ name }: { name: SidebarIconName }) {
  const common = { width: 19, height: 19, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8,
    strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true as const };
  switch (name) {
    case 'trophy': return <svg {...common}><path d="M8 4h8v7a4 4 0 0 1-8 0V4Z"/><path d="M8 6H5v2a4 4 0 0 0 4 4m7-6h3v2a4 4 0 0 1-4 4M12 15v4m-4 2h8m-8-2h8"/></svg>;
    case 'grid': return <svg {...common}><rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="8" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/><rect x="13" y="13" width="8" height="8" rx="1.5"/></svg>;
    case 'plus': return <svg {...common}><path d="M12 5v14M5 12h14"/><rect x="3" y="3" width="18" height="18" rx="3"/></svg>;
    case 'user': return <svg {...common}><circle cx="12" cy="8" r="4"/><path d="M5 21v-1a7 7 0 0 1 14 0v1"/></svg>;
    case 'calendar': return <svg {...common}><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-13 4h3m3 0h3"/></svg>;
    case 'cloud': return <svg {...common}><path d="M7 18a5 5 0 1 1 .8-9.9 6 6 0 0 1 11.6 1.8A4 4 0 0 1 19 18H7Z"/></svg>;
    case 'folder': return <svg {...common}><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10H3Z"/></svg>;
    case 'folder-open': return <svg {...common}><path d="M3 19V6h7l2 2h7v3M3 19l3-8h16l-3 8Z"/></svg>;
    case 'chevron': return <svg {...common}><path d="m9 6 6 6-6 6"/></svg>;
    case 'external': return <svg {...common}><path d="M14 4h6v6m0-6-9 9m7-1v7H5V6h7"/></svg>;
    case 'backup': return <svg {...common}><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M8 15h8m-4-3v6"/></svg>;
  }
}

function SidebarTournamentList({ tournaments }: { tournaments: SidebarTournament[] }) {
  if (tournaments.length === 0) {
    return <div className="sidebar-live-empty"><span className="sidebar-live-empty-dot" aria-hidden="true"/>
      <span>Noch keine offenen Turniere vorhanden.</span></div>;
  }

  return (
    <div className="sidebar-live-items">
      {tournaments.map((tournament) => (
        <Link key={tournament.id} className="sidebar-live-item"
          to={`/tournaments/${tournament.id}/control`}
          title={`${tournament.name} – ${tournament.statusLabel}. Turnierleitung öffnen`}>
          <span className="sidebar-live-item-top">
            <strong>{tournament.name}</strong>
            <span className={`sidebar-live-badge ${tournament.status === 'PAUSED' ? 'paused' : tournament.status === 'RUNNING' ? 'running' : 'before'}`}>
              <span className="sidebar-live-status-dot" aria-hidden="true"/>{tournament.statusLabel}
            </span>
          </span>
          <span className="sidebar-live-phase">{tournament.phaseLabel}</span>
          {tournament.needsApproval && <span className="sidebar-live-approval">Freigabe erforderlich</span>}
          <span className="sidebar-live-progress" aria-hidden="true">
            <span style={{ width: `${tournament.progressPercent}%` }}/>
          </span>
          <span className="sidebar-live-progress-label">{tournament.completedPhases}/{tournament.totalPhases} Phasen abgeschlossen</span>
        </Link>
      ))}
    </div>
  );
}

const FOLDER_PREFS_KEY = 'ot-sidebar-event-folders:v1';
function readOpenEventFolders(): string[] {
  try {
    const value:unknown=JSON.parse(window.localStorage.getItem(FOLDER_PREFS_KEY)??'[]');
    return Array.isArray(value)?[...new Set(value.filter((id):id is string=>typeof id==='string'))]:[];
  } catch {return [];}
}

function SidebarEventFolders({tournaments,events,openIds,onToggle,activeTournament,activeEvent}:{
  tournaments:SidebarTournament[];events:TournamentEvent[];openIds:string[];
  onToggle:(id:string)=>void;activeTournament:string|null;activeEvent:string|null;
}) {
  const {folders,standalone}=groupSidebarTournaments(tournaments,events);
  return <div className="sidebar-event-list">
    {folders.map(({event,tournaments:members})=>{
      const open=openIds.includes(event.id);
      const active=activeEvent===event.id||members.some(t=>t.id===activeTournament);
      const approval=members.some(t=>t.needsApproval);
      return <div className={'sidebar-event-folder'+(active?' is-current':'')} key={event.id}>
        <div className="sidebar-event-folder-row">
          <button type="button" className="sidebar-event-toggle" aria-expanded={open} aria-label={event.name+' – '+(open?'einklappen':'ausklappen')} onClick={()=>onToggle(event.id)}>
            <span className={'sidebar-event-chevron'+(open?' is-open':'')}><SidebarIcon name="chevron"/></span>
            <span className="sidebar-event-icon"><SidebarIcon name={open?'folder-open':'folder'}/></span>
            <span className="sidebar-event-folder-copy"><strong>{event.name}</strong><small>{members.length} {members.length===1?'Turnier':'Turniere'}{approval?' · Freigabe erforderlich':''}</small></span>
          </button>
          <Link className="sidebar-event-link" to={'/events/schedule?event='+encodeURIComponent(event.id)} title={event.name+' öffnen'} aria-label={event.name+' öffnen'}><SidebarIcon name="external"/></Link>
        </div>
        {open&&<div className="sidebar-event-members"><SidebarTournamentList tournaments={members}/></div>}
      </div>;
    })}
    {standalone.length>0&&<div className="sidebar-standalone-tournaments"><SidebarTournamentList tournaments={standalone}/></div>}
    {!folders.length&&!standalone.length&&<SidebarTournamentList tournaments={[]}/>}
  </div>;
}

export function AppShell() {
  const location = useLocation();
  const [revision, setRevision] = useState(0);
  const [localEvents,setLocalEvents]=useState<TournamentEvent[]>([]);
  const [openEventIds,setOpenEventIds]=useState<string[]>(readOpenEventFolders);
  const activeTournament=/^\/tournaments\/([^/]+)(?:\/|$)/.exec(location.pathname)?.[1]??null;
  const activeEvent=location.pathname==='/events/schedule'?new URLSearchParams(location.search).get('event'):null;
  useEffect(()=>{
    try{window.localStorage.setItem(FOLDER_PREFS_KEY,JSON.stringify(openEventIds));}catch{/* UI preferences must never block tournament operation. */}
  },[openEventIds]);
  useEffect(()=>{
    let cancelled=false,sequence=0;
    const refresh=()=>{
      const version=++sequence;
      void listEvents(null).then(rows=>{if(!cancelled&&version===sequence)setLocalEvents(rows.filter(e=>e.source==='local'));})
        .catch(()=>{if(!cancelled&&version===sequence)setLocalEvents([]);});
    };
    refresh();
    window.addEventListener('focus',refresh);
    window.addEventListener('tournament-events-change',refresh);
    return()=>{cancelled=true;window.removeEventListener('focus',refresh);window.removeEventListener('tournament-events-change',refresh);};
  },[location.key]);
  function toggleEventFolder(id:string){
    setOpenEventIds(old=>old.includes(id)?old.filter(value=>value!==id):[...old,id]);
  }

  useEffect(() => {
    const refresh = () => setRevision((value) => value + 1);
    const onStorage = (event: StorageEvent) => {
      if (!event.key || event.key.startsWith('online-tournament:')) refresh();
    };
    window.addEventListener('focus', refresh);
    window.addEventListener('storage', onStorage);
    window.addEventListener('mock-runtime-change', refresh);
    window.addEventListener('mock-phase-change', refresh);
    window.addEventListener('mock-audit-change', refresh);
    window.addEventListener('creation-drafts-change', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('mock-runtime-change', refresh);
      window.removeEventListener('mock-phase-change', refresh);
      window.removeEventListener('mock-audit-change', refresh);
      window.removeEventListener('creation-drafts-change', refresh);
    };
  }, []);

  const [savedDrafts, setSavedDrafts] = useState<SavedCreationDraft[]>([]);
  const [savedDraftStorageUnavailable, setSavedDraftStorageUnavailable] = useState(false);
  useEffect(() => {
    let cancelled = false;
    listSavedCreationDraftsAtomic().then((entries) => {
      if (!cancelled) { setSavedDrafts(entries); setSavedDraftStorageUnavailable(false); }
    }).catch(() => {
      if (!cancelled) { setSavedDrafts([]); setSavedDraftStorageUnavailable(true); }
    });
    return () => { cancelled = true; };
  }, [revision, location.key]);
  const yourTournaments = sidebarTournaments(getAllMockTournaments());
  const draftList = (savedDrafts.length > 0 || savedDraftStorageUnavailable) && (
              <div className="sidebar-drafts-section" aria-label="Turnierentwürfe">
                <div className="sidebar-section-heading">
                  <h3>Turnierentwürfe</h3>
                  <span className="sidebar-live-total">{savedDrafts.length}</span>
                </div>
                {savedDraftStorageUnavailable && <p className="sidebar-storage-warning" role="alert">
                  Gespeicherte Entwürfe sind momentan nicht verfügbar: Der Browser blockiert IndexedDB.
                  Die Entwurfsliste lässt sich erst nach Freigabe des Browserspeichers wieder öffnen.
                </p>}
                <div className="sidebar-live-items">
                  {savedDrafts.map((item) => {
                    const content = <>
                      <strong>{item.draft.name.trim() || 'Unbenannter Entwurf'}</strong>
                      <span className="sidebar-live-phase">{item.draft.participants.length} Teilnehmer · Schritt {item.draft.step}/5</span>
                      <span className="sidebar-live-progress-label">Zuletzt gespeichert: {new Date(item.savedAt).toLocaleString('de-DE')}</span>
                    </>;
                    return <Link key={item.id} className="sidebar-live-item sidebar-draft-item"
                      to={`/tournaments/new?draft=${encodeURIComponent(item.id)}`}
                      title="Gespeicherten Turnierentwurf bearbeiten">{content}</Link>;
                  })}
                </div>
              </div>
            );


  return (
    <div className="shell">
      <aside className="sidebar no-print">
        <div className="sidebar-inner">
          <Link className="sidebar-brand-link" to="/" aria-label="OnlineTournament – Turniere">
            <span className="sidebar-brand-symbol"><SidebarIcon name="trophy"/></span>
            <span className="sidebar-brand-copy"><strong>OnlineTournament</strong><small>Turnierverwaltung</small></span>
          </Link>

          <section className="sidebar-tournament-section" aria-labelledby="sidebar-tournaments-heading">
            <h2 id="sidebar-tournaments-heading" className="sidebar-tournament-heading">Turniere &amp; Veranstaltungen</h2>
            <nav className="nav sidebar-navigation" aria-label="Turniernavigation">
              <NavLink to="/" end><SidebarIcon name="grid"/><span>{cloud?'Turniere im Arbeitsbereich':'Lokale Turniere'}</span></NavLink>
              <NavLink to="/events" title="Veranstaltungen und Tagesübersicht"><SidebarIcon name="calendar"/><span>Veranstaltungen</span></NavLink>
              <NavLink to="/tournaments/new"><SidebarIcon name="plus"/><span>Turnier erstellen</span></NavLink>
              <NavLink to="/online" className="sidebar-mobile-login"><SidebarIcon name="cloud"/><span>Online-Turniere</span></NavLink>
              <NavLink to="/backups" className="sidebar-mobile-login"><SidebarIcon name="backup"/><span>Sicherungen</span></NavLink>
              <NavLink to="/login" className="sidebar-mobile-login"><SidebarIcon name="user"/><span>Konto</span></NavLink>
            </nav>
            <div className="sidebar-live-section sidebar-your-tournaments" aria-label="Deine Turniere">
              <div className="sidebar-section-heading">
                <h3 id="sidebar-your-tournaments-heading">Deine Turniere</h3>
                <span className="sidebar-live-total" aria-label={`${yourTournaments.length} offene Turniere`}>
                  {yourTournaments.length}
                </span>
              </div>
              <div className="sidebar-tournament-scroll" role="region" aria-labelledby="sidebar-your-tournaments-heading" tabIndex={0}>
                <SidebarEventFolders tournaments={yourTournaments} events={localEvents} openIds={openEventIds} onToggle={toggleEventFolder} activeTournament={activeTournament} activeEvent={activeEvent}/>
                {draftList}
              </div>
            </div>
          </section>

          <details className="sidebar-mobile-live">
            <summary><span className="sidebar-mobile-live-title">Deine Turniere</span>
              <span className="sidebar-live-total">{yourTournaments.length}</span></summary>
            <div className="sidebar-tournament-scroll" role="region" aria-label="Deine Turniere und Entwürfe" tabIndex={0}>
              <SidebarEventFolders tournaments={yourTournaments} events={localEvents} openIds={openEventIds} onToggle={toggleEventFolder} activeTournament={activeTournament} activeEvent={activeEvent}/>
              {draftList}
            </div>
          </details>

          <section className="sidebar-management" aria-label="Verwaltung">
            <p className="sidebar-section-label">VERWALTUNG</p>
            <nav className="nav sidebar-navigation" aria-label="Verwaltungsnavigation">
              <NavLink to="/online" title="Online-Turniere – experimenteller Testbetrieb"><SidebarIcon name="cloud"/><span>Online-Turniere</span></NavLink>
              <NavLink to="/backups"><SidebarIcon name="backup"/><span>Turniersicherungen</span></NavLink>
              <NavLink to="/login"><SidebarIcon name="user"/><span>Benutzerkonto</span></NavLink>
            </nav>
          </section>
          <div className="sidebar-footer">
            <div className="sidebar-environment"><span className="sidebar-environment-dot" aria-hidden="true"/>
              <span>Lokal &amp; Online-Testbetrieb</span></div>
          </div>
        </div>
      </aside>
      <main className="main"><Outlet/></main>
    </div>
  );
}
