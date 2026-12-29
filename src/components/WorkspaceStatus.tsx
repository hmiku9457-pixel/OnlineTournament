import {savingFeedback} from '@/domain/operationalTime'
import { ActionMenu } from '@/components/ActionMenu';
import {isResultPending,getTournamentStorageError} from '@/services/localTournamentStorage';
import { ask } from './ask';
import { WorkspaceTools } from './workspaceView';
import { readInstead, takeOver } from '@/services/syncEngine';
import { useLocation } from 'react-router-dom';
import { OnlineMatchCallPanel } from './OnlineMatchCallPanel';
import { OnlineResultInbox } from './OnlineResultInbox';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { WorkspaceView, workspaceView } from './workspaceView';
import {
  routeChanged,
  goOffline,
  synchronize,
  leaveWorkspace,
  chooseServer,
  cloud,
} from '@/services/syncEngine';
import { captureEventBackup, downloadBackup } from '@/services/eventBackup';
import { books } from '@/services/workspaceState';
import { moveMember, listEvents, type TournamentEvent } from '@/domain/eventStore';
import { getAllMockTournaments } from '@/services/mockTournamentStore';

// Use the browser top layer so a connection loss is actionable even when a
// hall table or result editor already has a modal open. Keep its draft mounted.
function WorkspaceBlock({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="workspace-block"
      aria-label="Arbeitsbereich"
      onCancel={(event) => event.preventDefault()}
    >
      {children}
    </dialog>
  );
}
function LeaseCountdown({end}:{end?:number}){
  const [now,tick]=useState(()=>performance.now());
  useEffect(()=>{
    const timer=window.setInterval(()=>tick(performance.now()),1000);
    return ()=>window.clearInterval(timer);
  },[]);
  const sec=end?Math.max(0,Math.ceil((end-now)/1000)):0;
  if(!sec)return <span>Sperrstatus bei Übernahme erneut prüfen.</span>;
  return <span>Voraussichtlicher Ablauf in {String(Math.floor(sec/60)).padStart(2,'0')}:{String(sec%60).padStart(2,'0')}</span>;
}

export function WorkspaceStatus({ children }: { children: React.ReactNode }) {
  const [showSaving, setShowSaving] = useState(false);
  const [saving,setSaving]=useState(isResultPending);
  useEffect(()=>{
    const feedback=savingFeedback(isResultPending,setShowSaving)
    function refresh(){
      setSaving(isResultPending())
      feedback.refresh()
    }
    refresh();
    const protect=(event:BeforeUnloadEvent)=>{if(isResultPending())event.preventDefault();};
    window.addEventListener('result-saving',refresh);
    window.addEventListener('beforeunload',protect);
    return ()=>{
      feedback.dispose();
      window.removeEventListener('result-saving',refresh);
      window.removeEventListener('beforeunload',protect);
    };
  },[]);
  const route = useLocation();
  const tournament = route.pathname.match(/^\/tournaments\/([^/]+)\/control/)?.[1];
  const [reports, setReports] = useState(false),
    [calls, setCalls] = useState(false);
  useEffect(() => {
    routeChanged();
  }, [route.pathname, route.search]);
  const [state, set] = useState(workspaceView),
    [message, show] = useState('');
  const [offlineReady, ready] = useState(() => Boolean(navigator.serviceWorker?.controller));
  useEffect(() => {
    const refresh = () => set(workspaceView());
    const rejected = (e: Event) => show((e as CustomEvent<string>).detail);
    window.addEventListener('workspace-status', refresh);
    window.addEventListener('workspace-rejected', rejected);
    const workers = navigator.serviceWorker;
    const check = () => ready(Boolean(workers?.controller));
    let active = true;
    workers?.addEventListener('controllerchange', check);
    void workers?.ready.then((registration) => {
      if (!active) return;
      if (!workers.controller) registration.active?.postMessage('claim-tournament-page');
      check();
    });
    return () => {
      active = false;
      workers?.removeEventListener('controllerchange', check);
      window.removeEventListener('workspace-status', refresh);
      window.removeEventListener('workspace-rejected', rejected);
    };
  }, []);
  const { mode, detail, pending } = state;
  if (mode === 'denied')
    return (
      <main className="main">
        <section className="card" role="alert">
          <p>{detail}</p>
          <button className="btn primary" onClick={() => location.reload()}>
            Neu laden
          </button>
        </section>
      </main>
    );
  const blocked = state.handing || !state.reading && !['online', 'offline', 'local', 'viewer'].includes(mode);
  const run = (action: () => Promise<unknown>) => {
    show('');
    void action().catch((e) => show(String(e)));
  };
  const offline = (id?: string) =>
    run(async () => {
      if (
        await ask(
          'Änderungen werden auf diesem Gerät gespeichert. Andere Geräte können einen abweichenden Stand haben. Beim Abgleich bleiben Konflikte zur Prüfung erhalten.',
          'Lokal fortfahren',
          'Offline weiterarbeiten?',
        )
      )
        await goOffline(id);
    });
  const server = (id: string) =>
    run(async () => {
      if (
        await ask(
          'Die lokale Fassung dieser Auswahl bleibt als Wiederherstellungspunkt gesichert. Andere Veranstaltungen bleiben unverändert.',
          'Stand übernehmen',
          'Serverstand übernehmen?',
        )
      )
        await chooseServer(id);
    });
  const controls = cloud && mode !== 'viewer' && (
    <section className={'workspace-bar no-print mode-' + mode} role="status">
      <strong>
        {state.reading
          ? 'Lesemodus'
          : {
              online: 'Online',
              offline: 'Offlinebetrieb',
              loading: 'Lade Arbeitsbereich …',
              denied: 'Zugriff gesperrt',
              disconnected: 'Verbindung verloren',
              conflict: 'Abgleich erforderlich',
              locked: 'Bearbeitung gesperrt',
              local: 'Lokal',
            }[mode]}
      </strong>
      {detail && <span>{detail}</span>}
      {state.handing&&<strong>Übergabe läuft …</strong>}
      {mode==='locked'&&<LeaseCountdown end={state.leaseEnd}/>}
      {mode==='disconnected'&&<span>Sperrstatus unbestätigt</span>}
      {state.lastConfirmed&&(mode!=='online'||pending>0)&&<span>Serverstand vom {new Date(state.lastConfirmed).toLocaleString('de-DE')}</span>}
      {mode === 'online' && !pending && !state.conflicts.length && <span>Synchronisiert</span>}
      {pending > 0 && <span>{pending} ausstehend</span>}
      {!offlineReady && <span>Offline-Neustart noch nicht bereit</span>}
      {mode === 'offline' && <span>Änderungen bleiben bis zum Abgleich auf diesem Gerät.</span>}
      {mode === 'disconnected' && pending>0 && !saving && !getTournamentStorageError() && <>
        <span>Lokal gespeichert · Synchronisierung ausstehend</span>
        <button className="btn small" onClick={()=>run(synchronize)}>Speicherung erneut versuchen</button>
      </>}
      {mode === 'disconnected' && !state.reading && !saving && !getTournamentStorageError() && (
        <button className="btn small primary" onClick={() => offline()}>
          Offline weiterarbeiten
        </button>
      )}
      {mode !== 'disconnected' &&
        mode !== 'loading' &&
        state.conflicts.map((c) => (
          <div key={c.ids.join()} className="sync-conflict">
            <b>{c.name}</b>
            <span>{c.continued ? 'Lokal in Arbeit' : 'Abgleich erforderlich'}</span>
            {!c.continued && (
              <button className="btn small" onClick={() => offline(c.ids[0])}>
                Offline weiterarbeiten
              </button>
            )}
            <button className="btn small" onClick={() => server(c.ids[0])}>
              Serverstand übernehmen
            </button>
          </div>
        ))}
      {mode === 'locked' &&
        (state.reading ? (
          <button className="btn small primary" onClick={takeOver}>
            Bearbeitung übernehmen
          </button>
        ) : (
          <>
            <p>
              Du kannst den Stand ansehen. Nach der Freigabe am bisherigen Gerät oder nach Ablauf der Sperre kannst du die Bearbeitung hier übernehmen.
            </p>
            <button className="btn primary" onClick={readInstead}>
              {tournament ? 'Turnier ansehen' : 'Veranstaltung ansehen'}
            </button>
            <button className="btn small" onClick={takeOver}>
              Bearbeitung übernehmen
            </button>
          </>
        ))}
      {state.reading && mode !== 'locked' && (
        <button className="btn small" onClick={takeOver}>
          Bearbeitung erneut prüfen
        </button>
      )}
      {!state.handing && mode !== 'loading' && (
        <>
          <button className="btn small" title="Abgleichen" aria-label="Abgleichen" onClick={() => run(synchronize)}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 5v6h-6M20 11a8 8 0 1 0-2 6"/></svg>
          </button>
          <ActionMenu label="Sicherung und Bearbeitung">
          <button
            className="btn small"
            onClick={() => run(async () => downloadBackup(await captureEventBackup()))}
          >
            Alles sichern
          </button>
          {(tournament || route.pathname.startsWith('/events/schedule')) && (
            <button className="btn small" onClick={() => run(async () => {
              const id = tournament ?? new URLSearchParams(route.search).get('event');
              if (!id) throw Error('Veranstaltung nicht gefunden.');
              downloadBackup(await captureEventBackup(id));
            })}>
              Veranstaltung sichern
            </button>
          )}
          {(tournament || route.pathname.startsWith('/events/schedule')) && (
            <button
              className="btn small"
              title="Zur Übersicht wechseln"
              disabled={state.handing || calls || reports}
              onClick={() => {
                if(document.querySelector('.quick-score-preview')){
                  show('Das vorläufige Ergebnis zuerst bestätigen oder schließen.');
                  return;
                }
                run(leaveWorkspace);
              }}
            >
              {mode === 'online' ? 'Bearbeitung freigeben' : 'Zur Übersicht'}
            </button>
          )}
          </ActionMenu>
        </>
      )}
    </section>
  );
  return (
    <>
      {saving&&showSaving&&<WorkspaceBlock><span role="status">Ergebnis wird gespeichert …</span></WorkspaceBlock>}
      {message && !blocked && (
        <div className="workspace-toast" role="alert">
          {message}{' '}
          <button className="btn small" onClick={() => show('')}>
            Schließen
          </button>
        </div>
      )}
      {blocked && (
        <WorkspaceBlock>
          {controls}
          {message && (
            <p role="alert" className="field-error">
              {message}
            </p>
          )}
        </WorkspaceBlock>
      )}
      {mode === 'online' && tournament && (
        <>
          <OnlineMatchCallPanel
            key={'calls' + tournament}
            id={tournament}
            disabled={pending > 0 || reports}
            onBusyChange={setCalls}
          />
          <OnlineResultInbox
            key={'inbox' + tournament}
            id={tournament}
            disabled={pending > 0 || calls}
            onBusyChange={setReports}
            onApplied={() => void synchronize()}
          />
        </>
      )}
      <WorkspaceView.Provider value={state}>
        <WorkspaceTools.Provider value={blocked ? null : controls}>
          <div
            className={state.reading ? 'workspace-reader' : ''}
            style={{ display: 'contents' }}
            inert={blocked || reports || calls}
            onClickCapture={(e) => {
              if (!state.reading || !(e.target instanceof Element)) return;
              const control = e.target.closest(
                'main button,main input,main select,main textarea,main a,main [draggable=true]',
              );
              if (
                !control ||
                control.matches(
                  '.action-toggle,.control-tab,.event-view-switch button,.event-day-field select,[role=tab],button[aria-label="Schließen"],a[href^="#/live/"],a[href$="/control"],a[href="#/events"]',
                )
              )
                return;
              e.preventDefault();
              e.stopPropagation();
              show('Lesemodus · Zum Ändern zuerst die Bearbeitung übernehmen.');
            }}
          >
            {children}
          </div>
        </WorkspaceTools.Provider>
      </WorkspaceView.Provider>
    </>
  );
}
export function Transfer({
  event,
  refresh,
}: {
  event: TournamentEvent;
  refresh: (rows: TournamentEvent[]) => void;
}) {
  const [id, select] = useState(''),
    [target, choose] = useState(''),
    [message, show] = useState('');
  const [rows, set] = useState<TournamentEvent[]>([]);
  useEffect(() => {
    void listEvents(null).then(set);
  }, [event]);
  const book = books().find((b) => b.id === event.id);
  const choices = getAllMockTournaments().filter(
    (t) => event.members.includes(t.id) && !book?.active.includes(t.id),
  );
  const targets = rows.filter((e) => e.source === 'local' && e.id !== event.id);
  if (!choices.length || !targets.length) return null;
  return (
    <details className="card">
      <summary>Turnier verschieben</summary>
      <div className="actions">
        <select
          aria-label="Turnier verschieben"
          value={id}
          onChange={(e) => select(e.target.value)}
        >
          <option value="">Turnier auswählen</option>
          {choices.map((t) => (
            <option value={t.id} key={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Zielveranstaltung"
          value={target}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">Zielveranstaltung</option>
          {targets.map((t) => (
            <option value={t.id} key={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <button
          className="btn small"
          disabled={!id || !target}
          onClick={() => {
            void moveMember(
              id,
              event,
              targets.find((t) => t.id === target)!,
            )
              .then(() => listEvents(null))
              .then((updated) => {
                set(updated);
                refresh(updated);
                select('');
                show('Turnier verschoben.');
              })
              .catch((e) => show(String(e)));
          }}
        >
          Verschieben
        </button>
        {message && <span role="status">{message}</span>}
      </div>
    </details>
  );
}
