import { type NumberBook, validateBook } from '@/domain/matchNumbering';
import { isValidTournamentEvent, type TournamentEvent } from '@/domain/eventStore';
import { type EventControlState } from './eventControlState';
import {
  snapshotFor,
  materialize,
  validateTournamentBackup,
  backupTournamentRecord,
  localTournamentStorage as store,
  type TournamentBackup,
} from './localTournamentStorage';
import { BOOKS, CONTROL, EVENTS, prepareNumbers } from './workspaceState';

export interface Document {
  book: NumberBook;
  event: TournamentEvent | null;
  control: EventControlState | null;
  tournaments: TournamentBackup[];
}
export type Change = { id: string; expected: number; document: Document | null };
export interface Operation {
  operationId: string;
  createdAt: string;
  changes: Change[];
}
export interface Head {
  revision: number;
  hash: string;
  document: Document | null;
  updated: string;
}
export interface Journal {
  owner: string | null;
  base: Record<string, Head>;
  revision: Record<string, number>;
  pending: Operation[];
  attempted: Record<string, { id: string; revision: number; at: string }>;
  offlineSince?: string;
  modified: Record<string, string>;
}
export const LOG = 'online-tournament:sync:v2',
  CHECKPOINT = 'online-tournament:checkpoints:v2',
  CONFLICT = 'online-tournament:conflict:v2';
export const fresh = (owner: string | null): Journal => ({
  owner,
  base: {},
  revision: {},
  pending: [],
  attempted: {},
  modified: {},
});
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  if (v !== null && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return (
      '{' +
      Object.keys(o)
        .sort()
        .map((k) => JSON.stringify(k) + ':' + canonical(o[k]))
        .join(',') +
      '}'
    );
  }
  if (
    (typeof v === 'number' && !Number.isFinite(v)) ||
    (typeof v === 'string' && /[\uD800-\uDFFF]/u.test(v))
  )
    throw Error('Ungültiger JSON-Wert.');
  return JSON.stringify(v);
}
export async function hash(v: unknown) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical(v)));
  return Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('');
}
export function documents(map: Map<string, string>): Document[] {
  const books: NumberBook[] = JSON.parse(map.get(BOOKS) ?? '[]');
  const rows: TournamentEvent[] = JSON.parse(map.get(EVENTS) ?? '[]');
  const controls: EventControlState[] = JSON.parse(map.get(CONTROL) ?? '[]');
  return books.map((book) => ({
    book,
    event: rows.find((e) => e.id === book.id) ?? null,
    control: controls.find((c) => c.eventId === book.id) ?? null,
    tournaments: book.members.map((id) => ({
      ...snapshotFor(id, map),
      exportedAt: '1970-01-01T00:00:00.000Z',
    })),
  }));
}
export function validateDocuments(docs: Document[]) {
  const events = new Set<string>(),
    ids = new Set<string>();
  for (const { book, event, control, tournaments } of docs) {
    validateBook(book);
    if (
      events.has(book.id) ||
      !uuid(book.id) ||
      !Array.isArray(tournaments) ||
      canonical(book.members) !== canonical(tournaments.map((t) => t.tournamentId))
    )
      throw Error('Ungültige Veranstaltungszuordnung.');
    events.add(book.id);
    if (
      book.kind === 'EXPLICIT'
        ? !event ||
          !isValidTournamentEvent(event) ||
          event.source !== 'local' ||
          event.id !== book.id ||
          canonical(event.members) !== canonical(book.members)
        : event !== null
    )
      throw Error('Fehlerhafte Veranstaltungsdaten.');
    if (
      control &&
      (!event ||
        event.id !== control.eventId ||
        event.revision !== control.eventRevision ||
        canonical(control.members) !== canonical(event.members) ||
        !event.venue ||
        canonical(control.venue) !== canonical(event.venue))
    )
      throw Error('Ungültiger Leitungsstand.');
    for (const backup of tournaments) {
      const t = backupTournamentRecord(validateTournamentBackup(backup));
      if (ids.has(t.id)) throw Error('Turnier mehrfach zugeordnet.');
      ids.add(t.id);
      const roster = new Set(Object.values(t.participantIds ?? {}));
      for (const a of book.assignments)
        if (
          a.tournamentId === t.id &&
          !a.cancelled &&
          (!roster.has(a.a) ||
            !roster.has(a.b) ||
            !t.stages.some((s) => a.fixture.startsWith(s.id + '-')))
        )
          throw Error('Paarung verweist auf unbekannte Teilnehmer oder Phase.');
    }
  }
}
export function uuid(s: string) {
  return /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(s);
}
export function toValues(docs: Document[]) {
  validateDocuments(docs);
  const result = materialize(docs.flatMap((d) => d.tournaments));
  result.set(BOOKS, JSON.stringify(docs.map((d) => d.book)));
  result.set(EVENTS, JSON.stringify(docs.flatMap((d) => (d.event ? [d.event] : []))));
  result.set(CONTROL, JSON.stringify(docs.flatMap((d) => (d.control ? [d.control] : []))));
  return result;
}
export function closure(ids: string[], ops: Operation[]) {
  const result = new Set(ids);
  let prior = -1;
  while (prior !== result.size) {
    prior = result.size;
    for (const op of ops)
      if (op.changes.some((c) => result.has(c.id))) op.changes.forEach((c) => result.add(c.id));
  }
  return [...result].sort();
}
export function journal(owner: string | null): Journal {
  const raw = store.getItem(LOG);
  const j = raw ? JSON.parse(raw) : fresh(owner);
  if (j.owner !== owner) throw Error('Arbeitsbereich gehört zu einem anderen Konto.');
  return j;
}
export function saveLog(j: Journal) {
  store.setItem(LOG, JSON.stringify(j));
}
export interface Checkpoint {
  at: string;
  reason: string;
  docs: Document[];
  log: Journal;
}
export function checkpoints(): Checkpoint[] {
  return JSON.parse(store.getItem(CHECKPOINT) ?? '[]');
}
export function checkpoint(reason: string, docs: Document[], log: Journal) {
  if (docs.length || log.pending.length)
    store.setItem(
      CHECKPOINT,
      JSON.stringify([
        { at: new Date().toISOString(), reason, docs, log },
        ...checkpoints().slice(0, 4),
      ]),
    );
}
export function plan(before: Document[], after: Document[], j: Journal) {
  const changes: Change[] = [];
  const old = new Map(before.map((d) => [d.book.id, d])),
    now = new Map(after.map((d) => [d.book.id, d]));
  for (const id of new Set([...old.keys(), ...now.keys()])) {
    const a = old.get(id) ?? null,
      b = now.get(id) ?? null;
    if (canonical(a) === canonical(b)) continue;
    changes.push({ id, expected: j.revision[id] ?? 0, document: b });
  }
  if (!changes.length) return;
  const op = { operationId: crypto.randomUUID(), createdAt: new Date().toISOString(), changes };
  for (const c of changes) {
    j.revision[c.id] = c.expected + 1;
    j.modified[c.id] = op.createdAt;
  }
  if (j.owner) j.pending.push(op);
  return op;
}
export function prepareJournal(
  owner: string | null,
  before: Map<string, string>,
  now: Map<string, string>,
  blocked: string[] = [],
) {
  prepareNumbers();
  const previous = documents(before),
    next = documents(now),
    j = journal(owner);
  const op = plan(previous, next, j);
  if (!op) return;
  if (op.changes.some((c) => blocked.includes(c.id)))
    throw Error(
      'Vor Änderungen an dieser Veranstaltung den Konflikt klären oder offline weiterarbeiten.',
    );
  const critical = previous.some((p) => {
    const d = next.find((n) => n.book.id === p.book.id);
    return (
      !d ||
      canonical(p.event?.links??{}) !== canonical(d.event?.links??{}) ||
      canonical(p.event?.roster??[]) !== canonical(d.event?.roster??[]) ||
      canonical(p.book.members) !== canonical(d.book.members) ||
      d.book.active.length !== p.book.active.length ||
      d.tournaments.some(
        (t, i) =>
          t.entries['online-tournament:mock-phase-lifecycle:v1'] !==
          p.tournaments[i]?.entries['online-tournament:mock-phase-lifecycle:v1'],
      )
    );
  });
  if (critical)
    checkpoint(
      'Vor Änderung des Turnierbetriebs',
      previous,
      JSON.parse(before.get(LOG) ?? JSON.stringify(fresh(owner))),
    );
  saveLog(j);
}

// Combine both sides of any transfer, including concurrent moves into a
// third event on the server. No merged view may contain a tournament twice.
export function components(j: Journal, heads: Record<string, Head> = {}) {
  const edges = new Map<string, Set<string>>(),
    owners = new Map<string, string>();
  function connect(id: string, other = id) {
    if (!edges.has(id)) edges.set(id, new Set());
    if (!edges.has(other)) edges.set(other, new Set());
    edges.get(id)!.add(other);
    edges.get(other)!.add(id);
  }
  function add(id: string, doc: Document | null) {
    connect(id);
    for (const t of doc?.book.members ?? []) {
      connect(id, owners.get(t));
      owners.set(t, id);
    }
  }
  for (const op of j.pending)
    for (const c of op.changes) {
      connect(c.id, op.changes[0].id);
      add(c.id, c.document);
    }
  for (const [id, h] of [...Object.entries(j.base), ...Object.entries(heads)]) add(id, h.document);
  const done = new Set<string>(),
    groups: string[][] = [];
  for (const id of edges.keys()) {
    if (done.has(id)) continue;
    const group = new Set([id]);
    for (const member of group) {
      done.add(member);
      for (const k of edges.get(member)!) group.add(k);
    }
    groups.push([...group].sort());
  }
  return groups;
}
export function scoped(j: Journal, ids: string[]): Journal {
  const pick = <T>(m: Record<string, T>) =>
    Object.fromEntries(Object.entries(m).filter(([id]) => ids.includes(id)));
  return {
    ...j,
    base: pick(j.base),
    revision: pick(j.revision),
    modified: pick(j.modified),
    attempted: pick(j.attempted),
    pending: j.pending.filter((op) => op.changes.some((c) => ids.includes(c.id))),
  };
}
export function replaceScope(j: Journal, ids: string[], source: Journal): Journal {
  const keep = scoped(
    j,
    [
      ...new Set([
        ...Object.keys(j.revision),
        ...Object.keys(j.base),
        ...Object.keys(j.attempted),
        ...Object.keys(j.modified),
      ]),
    ].filter((k) => !ids.includes(k)),
  );
  const add = scoped(source, ids);
  return {
    ...j,
    base: { ...keep.base, ...add.base },
    revision: { ...keep.revision, ...add.revision },
    modified: { ...keep.modified, ...add.modified },
    attempted: { ...keep.attempted, ...add.attempted },
    pending: [...keep.pending, ...add.pending],
  };
}
