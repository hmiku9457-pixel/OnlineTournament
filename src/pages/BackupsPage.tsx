import {ask} from '@/components/ask'
import {listEvents,type TournamentEvent} from '@/domain/eventStore';
import {captureEventBackup,restoreEventBackup,downloadBackup,pack} from '@/services/eventBackup';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAccount } from '@/lib/useAccount';
import { getAllMockTournaments } from '@/services/mockTournamentStore';
import {checkpoints} from '@/services/workspaceJournal'
import {cloud as inWorkspace} from '@/services/syncEngine'
import { listCloudBackups, saveCloudBackup, loadCloudBackup, deleteCloudBackup, type CloudBackupSummary } from '@/services/cloudBackups';

export function BackupsPage() {
  const {session,loading}=useAccount();
  return <BackupWorkspace key={session?.user.id??'anonymous'} userId={session?.user.id} loading={loading}/>;
}
function BackupWorkspace({userId,loading}:{userId:string|undefined;loading:boolean}) {
  const navigate = useNavigate();
  const [local, setLocal] = useState(getAllMockTournaments);
  const [events,setEvents]=useState<TournamentEvent[]>([]);
  const [mode,setMode]=useState<'identity'|'copy'|'resume'|'emergency'>(inWorkspace?'resume':'identity');
  const [cloud, setCloud] = useState<CloudBackupSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [removeId, setRemoveId] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    // The parent keys this view by user ID, so a new session starts with empty state.
    if (userId) listCloudBackups().then((items) => { if (current) setCloud(items); })
      .catch((error: unknown) => { if (current) setMessage(error instanceof Error ? error.message : 'Sicherungen konnten nicht geladen werden.'); });
    return () => { current = false; };
  }, [userId]);
  useEffect(()=>{
    let active=true;const refresh=()=>{void listEvents(null).then(items=>{if(active)setLocal(getAllMockTournaments());setEvents(items.filter(e=>e.source==='local'));}).catch(e=>{if(active)setMessage(String(e));});};
    refresh();window.addEventListener('tournament-events-change',refresh);window.addEventListener('tournament-canonical-refresh',refresh);
    return()=>{active=false;window.removeEventListener('tournament-events-change',refresh);window.removeEventListener('tournament-canonical-refresh',refresh);};
  },[]);
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setMessage('');
    try { await action(); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Aktion fehlgeschlagen.'); }
    finally { setBusy(false); setLocal(getAllMockTournaments()); }
  }
  async function download(id: string) {
    const backup=await captureEventBackup(id)
    if(backup.payload.documents.length>1&&!await ask('Verknüpfte Änderungen erfordern eine gemeinsame Sicherung von '+backup.payload.documents.length+' Veranstaltungen. Fortfahren?'))return
    downloadBackup(backup)
    setMessage('JSON-Sicherung erstellt. Bitte vertraulich aufbewahren.');
  }
  async function restore(input:unknown) {
    if(mode==='emergency'&&!await ask('Nur im vorbereiteten Konto fortfahren. Am bisherigen Gerät darf niemand mehr schreiben. Bis zum Abgleich bleibt die Veranstaltung auf diesem Gerät.','Nur hier weiterarbeiten','Notfallwechsel ohne Netz?'))return
    if(mode==='resume'&&!await ask('Online-Fassung mit dem gesicherten Stand abgleichen? Der aktuelle Stand wird zuvor lokal gesichert.'))return
    navigate(await restoreEventBackup(input,mode))
  }
  return <div className="tournament-dashboard">
    <header className="dashboard-page-hero"><div><h1>Turniersicherungen</h1><p className="muted">Vollständige Veranstaltungen einschließlich ausstehender Änderungen sichern oder auf einem anderen Rechner fortsetzen.</p></div><Link className="btn" to="/">Zur Übersicht</Link></header>
    {message && <p className="callout" role="status">{message}</p>}
    <section className="card"><label className="field">Beim Import<select value={mode} onChange={e=>setMode(e.target.value as typeof mode)}>{inWorkspace?<><option value="resume">Online-Veranstaltung fortsetzen</option><option value="emergency">Notfallwechsel im Offlinebetrieb</option></>:<option value="identity">Identisch wiederherstellen</option>}<option value="copy">Als unabhängige Kopie importieren</option></select></label>
    {checkpoints().length>0&&<details><summary>Automatische Wiederherstellungspunkte</summary>{checkpoints().map((c,i)=><div className="actions" key={i}>{c.reason} · {new Date(c.at).toLocaleString('de-DE')}<button className="btn small" onClick={()=>void run(async()=>downloadBackup(await pack(c.docs,c.log)))}>Stand sichern</button></div>)}</details>}
    </section>
    <section className="card"><h2>Turniere</h2>
      <p className="muted">Sicherungen enthalten auch Auslosungen, Ergebnisse, Pausen, Bestätigungen und Teilnehmercodes. Nicht öffentlich weitergeben.</p>
      {!local.length && <p>Keine Turniere vorhanden.</p>}
      {local.map((t) => <div className="actions" key={t.id} style={{ marginTop: 12 }}><strong>{t.name}</strong>
        <button className="btn small" disabled={busy} onClick={() => void run(() => download(t.id))}>JSON herunterladen</button>
        <button className="btn small primary" disabled={busy || !userId} onClick={() => void run(async () => { await saveCloudBackup(t.id); setCloud(await listCloudBackups()); setMessage('Cloud-Sicherung gespeichert.'); })}>In Supabase sichern</button>
      </div>)}
      <div className="field" style={{ marginTop: 16 }}><label htmlFor="restore-file">JSON-Sicherung wiederherstellen</label><input id="restore-file" type="file" accept=".json,application/json" disabled={busy} onChange={(event) => {
        const file = event.target.files?.[0]; event.target.value = '';
        if (file) void run(async () => { if (file.size > 64 * 1024 * 1024) throw new Error('Sicherungsdatei zu groß.'); await restore(JSON.parse(await file.text())); });
      }} /></div>
    </section>
    <section className="card"><h2>Veranstaltungen</h2><p className="muted">Eine JSON-Datei sichert alle zugeordneten Turniere, den Hallenplan, Spielstände, Auslosungen, Teilnehmercodes, Prioritäten und die aktive zentrale Leitung. Vertraulich aufbewahren.</p>
      {events.map(event=><div key={event.id} className="actions"><strong>{event.name} · {event.members.length} Turniere</strong><button className="btn small" disabled={busy} onClick={()=>void run(async()=>{await download(event.id)})}>Veranstaltung sichern</button></div>)}
      {!events.length&&<p>Keine Veranstaltungen vorhanden.</p>}
      <label className="field">Veranstaltungssicherung wiederherstellen<input type="file" accept=".json,application/json" disabled={busy} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void run(async()=>{if(file.size>64*1024*1024)throw new Error('Veranstaltungssicherung zu groß (maximal 64 MB).');await restore(JSON.parse(await file.text()))});}}/></label>
      <p className="muted">Vorhandene IDs werden nicht überschrieben. Wiederherstellung nur in einem Browser ohne diese Turniere und Veranstaltung.</p>
    </section>
    <section className="card"><h2>Cloud-Sicherungen</h2>
      {loading ? <p>Lade Konto …</p> : !userId ? <p>Für private Cloud-Sicherungen bitte <Link to="/login">anmelden</Link>.</p> : <>
        <p className="muted">Bis zu 100 jüngste Sicherungen deines Kontos. Bestehende Turniere werden beim Wiederherstellen niemals überschrieben.</p>
        <button className="btn small" disabled={busy} onClick={() => void run(async () => setCloud(await listCloudBackups()))}>Aktualisieren</button>
        {!cloud.length && <p>Keine Cloud-Sicherungen gefunden.</p>}
        {cloud.map((item) => <div key={item.id} style={{ marginTop: 12 }}>
          <strong>{item.tournament_name}</strong><p className="muted">{new Date(item.created_at).toLocaleString('de-DE')}</p>
          <div className="actions">
            <button className="btn small primary" disabled={busy} onClick={() => void run(async () => restore(await loadCloudBackup(item.id)))}>Wiederherstellen</button>
            {local.some(t => t.id === item.tournament_id) && <span className="muted">Bereits vorhanden</span>}
            {removeId === item.id ? <><button className="btn small danger" disabled={busy} onClick={() => void run(async () => { await deleteCloudBackup(item.id); setRemoveId(null); setCloud(await listCloudBackups()); setMessage('Cloud-Sicherung gelöscht.'); })}>Endgültig löschen</button><button className="btn small" disabled={busy} onClick={() => setRemoveId(null)}>Abbrechen</button></>
              : <button className="btn small" disabled={busy} onClick={() => setRemoveId(item.id)}>Sicherung löschen</button>}
          </div>
        </div>)}
      </>}
    </section>
  </div>;
}