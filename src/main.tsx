import {startWorkspace,cloud,legacyTest} from './services/syncEngine'
import {WorkspaceStatus} from './components/WorkspaceStatus'
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createHashRouter, RouterProvider } from 'react-router-dom';
import App from './App';
import { OnlinePlayerPage } from './pages/OnlinePlayerPage';
import { OnlineSpectatorPage } from './pages/OnlineSpectatorPage';
import { OnlineRecoveryPage } from './pages/OnlineRecoveryPage';
import { OnlineWorkspaceApp } from './pages/OnlineWorkspaceApp';
import { initializeOnlineWorkspace, localOverviewUrl, WorkspaceBusyError } from './services/onlineTournaments';
import { markLocalTournamentStorageUnavailable } from './services/localTournamentStorage';
import './styles.css';
import './operations.css';
import './refinements.css';

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((error) => {
      console.warn('Service worker registration failed', error);
    });
  });
}

// Data router enables blocking all internal navigation while pre-start edits are unsaved.
const onlineId = new URLSearchParams(window.location.search).get('online');
const root = createRoot(document.getElementById('root')!);
// A hash-only link change does not reload a document. Public capabilities
// must never retain the previous token or rendered private workspace.
const viewer = location.hash.startsWith('#/live/');
let previousWatch = /^#\/(watch|my-games)\//.test(window.location.hash) ? window.location.hash : null;
window.addEventListener('hashchange',()=>{
  const nextWatch=/^#\/(watch|my-games)\//.test(window.location.hash)?window.location.hash:null;
  if(viewer!==location.hash.startsWith('#/live/')||(nextWatch!==previousWatch&&(nextWatch!==null||previousWatch!==null))){
    previousWatch=nextWatch;
    root.render(<main className="main"><p role="status">Ansicht wird geladen …</p></main>);
    window.location.reload();
  }
});
const createRouter = () => createHashRouter([{ path: '*', element: onlineId && legacyTest ? <OnlineWorkspaceApp id={onlineId} /> : <WorkspaceStatus><App /></WorkspaceStatus> }]);
async function boot() {
  const player=window.location.hash.match(/^#\/my-games\/([^/?#]+)$/);
  if(player){root.render(<StrictMode><OnlinePlayerPage token={player[1]}/></StrictMode>);return;}
  const spectator=window.location.hash.match(/^#\/watch\/([^/?#]+)$/);
  if(spectator){root.render(<StrictMode><OnlineSpectatorPage token={spectator[1]}/></StrictMode>);return;}
  if (onlineId !== null && legacyTest) {
    root.render(<main className="main"><p role="status">Online-Turnier wird geladen …</p></main>);
    try {
      const unresolved = await initializeOnlineWorkspace(onlineId);
      if (unresolved.length) { root.render(<StrictMode><OnlineRecoveryPage operations={unresolved}/></StrictMode>); return; }
    }
    catch (error) {
      root.render(<main className="main"><section className="card" role="alert"><h1>{error instanceof WorkspaceBusyError ? 'Turnier wird bereits bearbeitet' : 'Online-Turnier nicht verfügbar'}</h1>
        <p>{error instanceof Error ? error.message : 'Verbindung fehlgeschlagen.'}</p>
        {error instanceof WorkspaceBusyError && <p>Gib die Sperre im bisherigen Arbeitsbereich frei. Nach einem Verbindungsabbruch oder Schließen läuft sie spätestens 90 Sekunden nach der letzten Verlängerung aus.</p>}
        <button className="btn primary" onClick={()=>window.location.reload()}>Erneut versuchen</button>
        <a className="btn" href={localOverviewUrl()}>Zur Online-Übersicht</a>
      </section></main>);
      return;
    }
  } else {
    try { await startWorkspace(); }
    catch (error) {
     if(cloud){root.render(<main className="main"><section className="card" role="alert">{error instanceof Error?error.message:'Online-Daten nicht verfügbar.'} <button className="btn" onClick={()=>location.reload()}>Erneut versuchen</button></section></main>);return}
     markLocalTournamentStorageUnavailable(error);
    }
  }
  root.render(<StrictMode><RouterProvider router={createRouter()} /></StrictMode>);
}
void boot();
