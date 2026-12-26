import {ask} from '@/components/ask'
import { useContext, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { dashboardStatus, type DashboardFilter } from '@/domain/tournamentDashboard';
import { backupTournamentRecord } from '@/services/localTournamentStorage';
import { cloud } from '@/services/syncEngine';
import { WorkspaceView } from './workspaceView';
import {
  availableOnDevice,
  connectDeviceDocument,
  readDeviceDocuments,
} from '@/services/deviceEntries';
import type { Document } from '@/services/workspaceJournal';

export function SyncLabel({ id }: { id: string }) {
  const view = useContext(WorkspaceView);
  if (!view || !cloud) return <>Auf diesem Gerät</>;
  const { mode } = view;
  const pending = view.outstanding.has(id);
  if (view.conflicted.has(id)) return <>Abgleich prüfen</>;
  if (mode === 'offline' || mode === 'disconnected')
    return <>{pending ? 'Offline · ausstehend' : 'Offline'}</>;
  if (pending) return <>Abgleich ausstehend</>;
  return <>{mode === 'online' ? 'Synchronisiert' : 'Wird geprüft'}</>;
}

export function DeviceEntries({
  kind,
  query = '',
  filter = 'all',
}: {
  kind: 'events' | 'tournaments';
  query?: string;
  filter?: DashboardFilter;
}) {
  const [docs, setDocs] = useState<Document[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const view = useContext(WorkspaceView);
  useEffect(() => {
    if (!cloud) return;
    let generation = 0;
    const refresh = () => {
      const run = ++generation;
      void readDeviceDocuments()
        .then((rows) => {
          if (run === generation) {
            setDocs(rows);
            setError('');
          }
        })
        .catch(() => {
          if (run === generation) setError('Daten ohne Anmeldung konnten nicht geladen werden.');
        });
    };
    refresh();
    window.addEventListener('focus', refresh);
    return () => {
      generation++;
      window.removeEventListener('focus', refresh);
    };
  }, []);
  if (!cloud || !view) return null;
  const visible = availableOnDevice(docs).filter((doc) =>
    kind === 'events'
      ? doc.event
      : doc.tournaments.some((b) => {
          const t = backupTournamentRecord(b);
          return (
            (filter === 'all' || dashboardStatus(t.status).group === filter) &&
            [t.name, t.sport, ...t.stages.map((s) => s.name)]
              .join(' ')
              .toLocaleLowerCase('de-DE')
              .includes(query.trim().toLocaleLowerCase('de-DE'))
          );
        }),
  );
  async function connect(doc: Document, name: string) {
    if (
      busy ||
      !await ask(
        '„' +
          name +
          '“ mit allen zugehörigen Turnieren, Teilnehmerdaten und Ergebnissen in dein Konto übernehmen? Die bisherige Fassung bleibt unverändert auf diesem Gerät. Nur die Kontofassung erhält spätere Änderungen.',
      )
    )
      return;
    setBusy(true);
    setError('');
    try {
      navigate(await connectDeviceDocument(doc));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Übernahme fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {error && <p role="alert">{error}</p>}
      {visible.map((doc) => {
        const names = doc.tournaments.map((b) => backupTournamentRecord(b).name);
        const name = doc.event?.name ?? names[0];
        return (
          <article className="card device-entry" key={doc.book.id}>
            <div>
              <strong>{name}</strong>
              <p className="muted">
                Auf diesem Gerät · Ohne Anmeldung erstellt
                {doc.event && names.length ? ' · ' + names.join(', ') : ''}
              </p>
            </div>
            <button
              type="button"
              className="btn small"
              disabled={busy}
              onClick={() => void connect(doc, name)}
            >
              Ins Konto übernehmen
            </button>
          </article>
        );
      })}
    </>
  );
}
