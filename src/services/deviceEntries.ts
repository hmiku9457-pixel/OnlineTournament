import {
  canonical,
  documents,
  fresh,
  LOG,
  validateDocuments,
  type Document,
  type Journal,
} from './workspaceJournal';
import { inspectSnapshot, localTournamentStorage as store } from './localTournamentStorage';
import { pack, restoreEventBackup, deviceLink } from './eventBackup';
import { exportLog, owner, status } from './syncEngine';
import { books } from './workspaceState';

/** Only the device's guest database is a possible source. Never enumerate
 * other identities, mount a second writable profile, or initialise a new DB. */
export async function readDeviceDocuments(): Promise<Document[]> {
  const values = await new Promise<Map<string, string>>((resolve, reject) => {
    const open = indexedDB.open('online-tournament:workspace:v2', 1);
    let missing = false;
    open.onupgradeneeded = () => {
      missing = true;
      open.transaction?.abort();
    };
    open.onerror = () => (missing ? resolve(new Map()) : reject(open.error));
    open.onblocked = () => reject(Error('Gerätedaten sind gerade gesperrt.'));
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('values', 'readonly');
      const request = tx.objectStore('values').getAll();
      tx.onabort = () => reject(tx.error);
      tx.oncomplete = () => {
        const { valid, corrupt } = inspectSnapshot(request.result);
        if (corrupt.length) reject(Error('Gerätedaten vor einer Übernahme ohne Anmeldung prüfen.'));
        else resolve(new Map(valid.map((row) => [row.key, row.value])));
      };
      db.close();
    };
  });
  const log: Journal = JSON.parse(values.get(LOG) ?? 'null') ?? fresh(null);
  if (log.owner !== null || log.pending.length) throw Error('Kein gültiger Gerätebestand.');
  const docs = documents(values);
  validateDocuments(docs);
  return docs;
}

export function unlinkedDocuments(
  docs: Document[],
  revisions: Record<string, number>,
  members: Set<string>,
) {
  // Includes deletions and changes that have not yet reached the server.
  return docs.filter(
    (d) => !Object.hasOwn(revisions, d.book.id) && !d.book.members.some((id) => members.has(id)),
  );
}

export function availableOnDevice(docs: Document[]) {
  if (!docs.length) return [];
  const revisions = exportLog().revision;
  const unlinked = unlinkedDocuments(docs, revisions, new Set(books().flatMap((b) => b.members)));
  return unlinked.filter(
    ({ book }) =>
      ![book.id, ...book.members].some((id) => {
        const linked = store.getItem(deviceLink(id));
        return linked && Object.hasOwn(revisions, linked);
      }),
  );
}

export async function connectDeviceDocument(doc: Document) {
  const account = owner;
  const current = (await readDeviceDocuments()).find((row) => row.book.id === doc.book.id);
  if (!current || canonical(current) !== canonical(doc))
    throw Error('Der Bestand hat sich geändert. Bitte die Übersicht neu laden.');
  if (!account) throw Error('Für die Übernahme bitte zuerst die Anmeldung abschließen.');
  if (!availableOnDevice([doc]).length) throw Error('Bereits in dieses Konto übernommen.');
  const backup = await pack([current], fresh(null));
  if (owner !== account || !['online', 'offline'].includes(status().mode))
    throw Error('Die Anmeldung hat sich geändert. Bitte die Übersicht neu laden.');
  return restoreEventBackup(backup, 'device');
}
