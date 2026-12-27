import { supabase, url as supabaseUrl } from '@/lib/supabase';
import {
  backupTournamentName,
  configureWorkspace,
  isPreparingWorkspace,
  initializeLocalTournamentStorage,
  localTournamentStorage as store,
  workspaceSnapshot,
  runLocalEventBatch,
  flushPendingLocalTournamentWrites as flush,
} from './localTournamentStorage';
import {
  components,
  scoped,
  replaceScope,
  CHECKPOINT,
  CONFLICT,
  LOG,
  canonical,
  checkpoint,
  documents,
  fresh,
  journal,
  prepareJournal,
  saveLog,
  toValues,
  validateDocuments,
  type Document,
  type Head,
  type Journal,
  type Operation,
} from './workspaceJournal';
import { setDraftOwner } from '@/domain/draftProfile';
import { books } from './workspaceState';
import { publishWorkspace } from './onlineTournaments';
export const legacyTest = import.meta.env.DEV && import.meta.env.VITE_LEGACY_SMOKE === '1';
// The authenticated identity selects the durable profile. URLs only select views.
export let cloud = false;
type Mode =
  | 'local'
  | 'loading'
  | 'online'
  | 'offline'
  | 'disconnected'
  | 'conflict'
  | 'locked'
  | 'viewer'
  | 'denied';
export let owner: string | null = null;
let mode: Mode = 'local',
  detail = '',
  administrative = false,
  busy = false,
  rescan = false,
  expires = 0;
let token = '',
  device = '',
  session = '',
  generations: Record<string, number> = {};
let nextTimer: number | undefined,
  holdConflict = false;
let publishing = 0;
let conflicts: string[][] = [];
const continued = new Set<string>();
let reading: string | undefined;
let waiting: string | undefined;
let handing = false;
let leaseEnd: number | undefined;
const idle = new Set<() => void>();
function signalIdle() {
  busy=false;
  for(const resolve of idle)resolve();
  idle.clear();
}
function waitForIdle() {
  return busy ? new Promise<void>(resolve=>idle.add(resolve)) : Promise.resolve();
}
function trackLease(server:Server) {
  const id=routeEvent();
  const end=id && server.leases?.[id];
  leaseEnd=end && server.serverTime ? performance.now()+Math.max(0,Date.parse(end)-Date.parse(server.serverTime)) : undefined;
}
export function viewOnly() {
  return mode === 'locked' || mode === 'viewer' || (!!reading && reading === routeEvent());
}
export function readInstead() {
  if(handing)return;
  if (mode === 'locked') {
    reading = routeEvent();
    update('locked', 'Lesemodus · Bearbeitung auf anderem Gerät aktiv.');
    schedule(0);
  }
}
export function takeOver() {
  if(handing)return;
  waiting=undefined;
  leaseEnd=undefined;
  reading = undefined;
  update('loading');
  schedule(0);
}
export function conflictName(id: string) {
  const d =
    documents(workspaceSnapshot()).find((d) => d.book.id === id) ?? exportLog().base[id]?.document;
  return (
    d?.event?.name ??
    (d?.tournaments[0] ? backupTournamentName(d.tournaments[0]) : 'Gelöschte Veranstaltung')
  );
}
export function unresolved() {
  return conflicts.map((ids) => ({
    ids,
    name: ids.map(conflictName).join(' / '),
    continued: ids.some((id) => continued.has(id)),
  }));
}

export function routeChanged() {
  if (reading && reading !== routeEvent()) reading = undefined;
  if (waiting && waiting !== routeEvent()) { waiting=undefined;leaseEnd=undefined; }
  if(handing)return;
  if (
    owner &&
    (['online', 'locked', 'conflict'].includes(mode) || (mode === 'offline' && continued.size)) &&
    routeEvent() !== lastEvent
  ) {
    update('loading');
    schedule(0);
  }
}
let lastEvent: string | undefined;
async function publishMembers(server: Server, id: string, account: string) {
  const run = ++publishing;
  const selected = location.hash.match(/^#\/tournaments\/([^/]+)\/control/)?.[1];
  const members = server.heads[id]?.document?.book.members ?? [];
  for (const member of selected ? members.filter((m) => m === selected) : members) {
    if (
      publishing !== run ||
      mode !== 'online' ||
      journal(account).pending.length ||
      performance.now() >= expires
    )
      return;
    if (server.versions[member])
      await publishWorkspace(member, server.versions[member], account, token);
  }
}
export function status() {
  return {
    mode,
    detail,
    owner,
    reading: !!reading,
    handing, leaseEnd,
    lastConfirmed:owner && mode!=='denied' ? journal(owner).base[routeEvent()??'']?.updated : undefined,
    conflicts: owner ? unresolved() : [],
    pending: owner && mode !== 'denied' ? journal(owner).pending.length : 0,
  };
}
function update(m: Mode, message = '') {
  mode = m;
  detail = message;
  window.dispatchEvent(new Event('workspace-status'));
}
function allowed() {
  if (administrative) return;
  if(handing && !isPreparingWorkspace())throw Error('Geräteübergabe läuft.');
  if (mode === 'online' && Object.keys(generations).length && performance.now() >= expires) {
    update('disconnected', 'Sperre wird erneut geprüft.');
    schedule(0);
  }
  if (viewOnly() || !['local', 'online', 'offline'].includes(mode))
    throw Error('Arbeitsbereich ist schreibgeschützt.');
}
class Failure extends Error {
  constructor(
    public state: Mode,
    message: string,
  ) {
    super(message);
  }
}
interface Server {
  serverTime?: string;
  leases?: Record<string,string>;
  schema: 2;
  owner: string;
  heads: Record<string, Head>;
  versions: Record<string, number>;
  receipts: Record<string, Record<string, number>>;
}
async function rpc<T>(action: string, extra: object = {}): Promise<T> {
  if (mode === 'denied') throw new Failure('denied', 'Anmeldung geändert.');
  if (!supabase || !navigator.onLine)
    throw new Failure('disconnected', 'Netzwerk nicht erreichbar.');
  const { data, error, status } = await supabase
    .rpc('event_workspace_v2', {
      p_action: action,
      p_body: { token, session, device, generations, ...(action==='read'?{leaseInfo:true}:{}), ...extra },
    })
    .abortSignal(AbortSignal.timeout(12000));
  if (error) {
    if (error.message.startsWith('HALL_'))
      throw new Failure('conflict','Belegung abgelehnt. '+error.message.slice(5));
    if (error.code === '55P03')
      throw new Failure('locked', 'Veranstaltung bereits in Bearbeitung oder Sperre abgelaufen.');
    if (error.code === '42501' || status === 401 || status === 403)
      throw new Failure('denied', 'Bitte erneut anmelden und Berechtigung prüfen.');
    if (!status || [502, 503, 504, 408].includes(status))
      throw new Failure('disconnected', 'Supabase ist momentan nicht erreichbar.');
    throw new Failure('conflict', error.message);
  }
  return data as T;
}
function schedule(delay: number) {
  window.clearTimeout(nextTimer);
  if (!handing && !holdConflict && owner && !['denied', 'viewer'].includes(mode))
    nextTimer = window.setTimeout(() => void synchronize(), delay);
}
export function automaticWrite(action: () => void) {
  administrative = true;
  try {
    runLocalEventBatch(action);
    return flush();
  } finally {
    administrative = false;
  }
}
function setDocs(docs: Document[], log: Journal) {
  const next = toValues(docs),
    old = workspaceSnapshot();
  for (const key of old.keys())
    if (
      key.startsWith('online-tournament:local-prototype-tournaments:v1:record:') &&
      !next.has(key)
    )
      store.removeItem(key);
  for (const [k, v] of next) if (old.get(k) !== v) store.setItem(k, v);
  saveLog(log);
}
export function confirmed(server: Server, j: Journal) {
  if (server.schema !== 2 || server.owner !== j.owner)
    throw new Failure('denied', 'Anmeldung oder Serverversion stimmt nicht überein.');
  const pending: Operation[] = [];
  const expected = new Map<string, number>();
  const unconfirmed = new Set<string>();
  for (const [id, head] of Object.entries(j.base)) {
    const current = server.heads[id];
    if (
      !current ||
      !Number.isSafeInteger(current.revision) ||
      current.revision < head.revision ||
      (current.revision === head.revision && current.hash !== head.hash)
    )
      throw new Failure('conflict', 'Abweichender oder älterer Serverstand.');
    expected.set(id, head.revision);
  }
  // Check the whole local chain in order. A receipt is valid only for the
  // exact event set and cannot skip a predecessor of any affected event.
  for (const op of j.pending) {
    const receipt = server.receipts[op.operationId];
    if (receipt && Object.keys(receipt).length !== op.changes.length)
      throw new Failure('conflict', 'Unvollständige Serverbestätigung.');
    for (const c of op.changes) {
      if (c.expected !== (expected.get(c.id) ?? 0))
        throw new Failure('conflict', 'Unvollständige Änderungskette.');
      expected.set(c.id, c.expected + 1);
      const head = server.heads[c.id];
      if (!receipt) {
        if (!unconfirmed.has(c.id) && (head?.revision ?? 0) !== c.expected)
          throw new Failure(
            'conflict',
            'Andere Änderungen auf dem Server. Beide Fassungen bleiben erhalten.',
          );
        unconfirmed.add(c.id);
        continue;
      }
      if (unconfirmed.has(c.id) || receipt[c.id] !== c.expected + 1)
        throw new Failure('conflict', 'Ungültige Serverbestätigung.');
      if (
        !head ||
        !Number.isSafeInteger(head.revision) ||
        head.revision < receipt[c.id] ||
        (head.revision === receipt[c.id] && canonical(head.document) !== canonical(c.document))
      ) {
        throw new Failure(
          'conflict',
          'Serverstand und Speicherbestätigung widersprechen sich. Lokale Änderungen bleiben erhalten.',
        );
      }
    }
    if (!receipt) pending.push(op);
  }
  return pending;
}
function routeEvent() {
  if (location.hash.startsWith('#/tournaments/new?'))
    return new URLSearchParams(location.hash.split('?')[1]).get('event') ?? undefined;
  const t = location.hash.match(/^#\/tournaments\/([^/]+)\/control/)?.[1];
  if (t) return books().find((b) => b.members.includes(t))?.id;
  if (location.hash.startsWith('#/events/schedule'))
    return new URLSearchParams(location.hash.split('?')[1]).get('event') ?? undefined;
}
async function claim(ids: string[]) {
  const removed = Object.keys(generations).filter((id) => !ids.includes(id));
  if (removed.length) {
    await rpc('release', { ids: removed });
    removed.forEach((id) => delete generations[id]);
  }
  if (!ids.length) return;
  const same = ids.every((id) => generations[id]) && performance.now() < expires;
  const start = performance.now();
  generations = await rpc(same ? 'renew' : 'claim', { ids });
  expires = start + 89000;
}
function notify() {
  for (const e of [
    'mock-runtime-change',
    'tournament-events-change',
    'tournament-canonical-refresh',
    'mock-phase-change',
  ])
    window.dispatchEvent(new Event(e));
}
function liveDocs(heads: Record<string, Head>) {
  return Object.values(heads).flatMap((h) => (h.document ? [h.document] : []));
}
function fromServer(s: Server) {
  const log = fresh(s.owner);
  log.base = s.heads;
  for (const [id, h] of Object.entries(s.heads)) {
    log.revision[id] = h.revision;
    log.modified[id] = h.updated;
  }
  return log;
}
export async function synchronize() {
  if(handing)return;
  await syncPass();
}
async function syncPass() {
  if (!owner || mode === 'denied' || mode === 'viewer') return;
  if (busy) {
    rescan = true;
    return;
  }
  holdConflict = false;
  busy = true;
  let server: Server | undefined;
  try {
    await flush();
    const original = journal(owner),
      key = JSON.stringify(original.pending);
    server = await rpc<Server>('read', { operations: original.pending });
    if (server.owner !== owner || server.schema !== 2)
      throw new Failure('denied', 'Konto oder Serverversion stimmt nicht überein.');
    trackLease(server);
    const target = routeEvent(),
      blocked: string[][] = [],
      queued: Operation[] = [];
    const pendingGroups: { ids: string[]; ops: Operation[] }[] = [];
    for (const ids of components(original, server.heads)) {
      try {
        const ops = confirmed(server, scoped(original, ids));
        if (ops.length) pendingGroups.push({ ids, ops });
      } catch (e) {
        if (!(e instanceof Failure) || e.state !== 'conflict') throw e;
        blocked.push(ids);
      }
    }
    const available = (id: string) => !!server!.heads[id]?.document;
    const held: string[] = [];
    const wanted = new Set<string>();
    const reserve = async (ids: string[]) => {
      const live = ids.filter(available);
      if (!live.length) return true;
      try {
        await claim([...new Set([...wanted, ...live])].sort());
        live.forEach((id) => wanted.add(id));
        return true;
      } catch (e) {
        if (!(e instanceof Failure) || e.state !== 'locked') throw e;
        held.push(...ids);
        return false;
      }
    };
    if (reading && reading !== target) reading = undefined;
    if (
      target &&
      !reading && !waiting &&
      !blocked.flat().includes(target) &&
      !pendingGroups.some((g) => g.ids.includes(target))
    )
      await reserve([target]);
    for (const g of pendingGroups) {
      if ((reading && g.ids.includes(reading)) || (waiting && g.ids.includes(waiting))) {
        held.push(...g.ids);
        continue;
      }
      if (await reserve(g.ids)) queued.push(...g.ops);
    }
    if (!wanted.size && !handing) await claim([]);
    if (queued.length) {
      await flush();
      const current = journal(owner);
      if (key !== JSON.stringify(current.pending)) {
        rescan = true;
        return;
      }
      for (const op of queued)
        for (const c of op.changes)
          current.attempted[c.id] = {
            id: op.operationId,
            at: new Date().toISOString(),
            revision: c.expected + 1,
          };
      await automaticWrite(() => saveLog(current));
      const receipts = server.receipts;
      server = await rpc<Server>('commit', {
        operations: queued,
        hashes: Object.fromEntries([...wanted].map((id) => [id, server!.heads[id].hash])),
      });
      const check = { ...server, receipts: { ...receipts, ...server.receipts } };
      for (const group of pendingGroups)
        if (
          !group.ids.some((id) => held.includes(id)) &&
          confirmed(check, scoped(original, group.ids)).length
        )
          throw new Failure('conflict', 'Serverbestätigung unvollständig.');
    }
    await flush();
    if ((mode as Mode) === 'denied') return;
    const latest = journal(owner);
    if (key !== JSON.stringify(latest.pending)) {
      rescan = true;
      return;
    }
    const keep = [
      ...blocked.flat(),
      ...held.filter((id) => latest.pending.some((op) => op.changes.some((c) => c.id === id))),
    ];
    const local = documents(workspaceSnapshot());
    const docs = [
      ...liveDocs(server.heads).filter((d) => !keep.includes(d.book.id)),
      ...local.filter((d) => keep.includes(d.book.id)),
    ];
    validateDocuments(docs);
    const log = replaceScope(fromServer(server), keep, latest);
    log.attempted = latest.attempted;
    const changed = canonical(local) !== canonical(docs);
    const found = blocked.some(
      (ids) => !conflicts.some((old) => canonical(ids) === canonical(old)),
    );
    if (!store.getItem(LOG) || changed || found || canonical(latest) !== canonical(log))
      await automaticWrite(() => {
        if (found) checkpoint('Vor Konfliktauflösung', local, latest);
        if (changed) setDocs(docs, log);
        else saveLog(log);
      });
    conflicts = blocked;
    for (const id of continued) if (!blocked.flat().includes(id)) continued.delete(id);
    if (changed) notify();
    if(waiting&&waiting!==routeEvent())waiting=undefined;
    const current = routeEvent();
    lastEvent = current;
    if ((current && held.includes(current)) || reading || (waiting && waiting===current)) {
      waiting=current;
      if(!handing)await claim([]);
      update(
        'locked',
        reading
          ? 'Der Stand aktualisiert sich automatisch.'
          : 'Auf dem anderen Gerät „Bearbeitung freigeben“ wählen.',
      );
      return;
    }
    if (current && blocked.flat().includes(current)) {
      if(!handing)await claim([]);
      update(
        continued.has(current) ? 'offline' : 'conflict',
        continued.has(current) ? 'Lokale Fassung' : 'Lokale Änderungen weichen vom Serverstand ab.',
      );
      return;
    }
    const retain = current && available(current) ? [current] : [];
    if (
      retain.some((id) => !generations[id]) ||
      Object.keys(generations).some((id) => !retain.includes(id))
    )
      await claim(retain);
    // A reply may finish after the browser has already signalled an outage.
    // Never dismiss the offline prompt or an explicit offline choice with it.
    if (!navigator.onLine) throw new Failure('disconnected', 'Verbindung unterbrochen.');
    update('online', held.length ? 'Ausstehende Änderungen warten auf Freigabe.' : '');
    if (current && generations[current])
      void publishMembers(server, current, owner).catch(() => {});
  } catch (e) {
    const failure =
      e instanceof Failure
        ? e
        : new Failure(
            e instanceof TypeError ? 'disconnected' : 'conflict',
            e instanceof Error ? e.message : 'Abgleich fehlgeschlagen.',
          );
    if (failure.state === 'conflict') {
      await flush()
        .then(() =>
          automaticWrite(() => {
            checkpoint('Vor Konfliktauflösung', documents(workspaceSnapshot()), journal(owner));
            if (server?.owner === owner) store.setItem(CONFLICT, JSON.stringify(server));
          }),
        )
        .catch(() => {});
    }
    if (failure.state === 'locked') { generations = {};waiting=routeEvent(); }
    if (failure.state === 'conflict') holdConflict = true;
    if ((mode as Mode) !== 'denied')
      update(
        mode === 'offline' && failure.state === 'disconnected' ? 'offline' : failure.state,
        failure.message,
      );
  } finally {
    signalIdle();
    schedule(rescan ? 0 : mode === 'online' ? 15000 : 5000);
    rescan = false;
  }
}
export async function chooseServer(id = routeEvent()) {
  if (!owner) throw Error('Kein Konflikt.');
  if (busy || handing) throw Error('Abgleich läuft. Bitte erneut versuchen.');
  const ids = conflicts.find((group) => id && group.includes(id));
  if (!ids) throw Error('Keine eindeutig zugeordnete Konfliktgruppe. Bitte erneut abgleichen.');
  busy = true;
  try {
    await flush();
    const local = documents(workspaceSnapshot()),
      log = journal(owner);
    const server = await rpc<Server>('read');
    if (server.owner !== owner || server.schema !== 2)
      throw Error('Konto oder Serverversion stimmt nicht überein.');
    const actual = components(log, server.heads).find((g) => g.includes(ids[0]));
    if (!actual || canonical(actual) !== canonical(ids))
      throw Error('Zuordnung geändert. Bitte erneut abgleichen.');
    await automaticWrite(() => {
      checkpoint('Lokale Fassung vor Serverübernahme', local, log);
      if (canonical(journal(owner)) !== canonical(log))
        throw Error('Stand wurde zwischenzeitlich geändert.');
      const next = [
        ...local.filter((d) => !ids.includes(d.book.id)),
        ...liveDocs(server.heads).filter((d) => ids.includes(d.book.id)),
      ];
      validateDocuments(next);
      setDocs(next, replaceScope(log, ids, fromServer(server)));
      store.removeItem(CONFLICT);
    });
    location.reload();
  } finally {
    signalIdle();
  }
}
export async function goOffline(id = routeEvent()) {
  if(handing)return;
  const group = conflicts.find((g) => id && g.includes(id));
  if (group) {
    group.forEach((k) => continued.add(k));
    if (group.includes(routeEvent() ?? '')) update('offline');
    else update(mode, detail);
    return;
  }
  if (!owner || reading || !['disconnected', 'conflict'].includes(mode)) return;
  await flush();
  const j = journal(owner);
  // On a first offline visit no server documents can be edited. Newly
  // created events still carry expected revision zero and cannot overwrite one.
  if (!store.getItem(LOG) && documents(workspaceSnapshot()).length)
    throw Error('Abgleichstand fehlt. Bitte zuerst die Daten sichern.');
  await automaticWrite(() => {
    checkpoint('Vor Offlinebetrieb', documents(workspaceSnapshot()), j);
    j.offlineSince ??= new Date().toISOString();
    saveLog(j);
  });
  update('offline');
  schedule(5000);
}
export async function prepareSignOut() {
  await flush();
  if (!owner) return;
  if (journal(owner).pending.length)
    throw Error('Vor dem Abmelden bitte alle Änderungen abgleichen.');
  if (busy || handing) throw Error('Abgleich läuft noch. Bitte kurz warten.');
  if (mode === 'online' && Object.keys(generations).length) await claim([]);
}
function requireConfirmed(id:string, scope:string[]) {
  const j=journal(owner);
  if(mode!=='online'||routeEvent()!==id||!generations[id]||performance.now()>=expires||
     scoped(j,scope).pending.length||conflicts.some(g=>g.some(x=>scope.includes(x))))
    throw Error('Übergabe unterbrochen. Bitte Änderungen abgleichen oder extern sichern.');
  const local=documents(workspaceSnapshot());
  for(const key of scope){
    const head=j.base[key];
    if(!head||head.revision!==j.revision[key]||
      canonical(head.document)!==canonical(local.find(d=>d.book.id===key)??null))
      throw Error('Serverbestätigung fehlt. Bitte erneut abgleichen.');
  }
  return j.base[id];
}

export async function leaveWorkspace() {
  if(handing)return;
  const id=routeEvent();
  if(!id||!owner||mode!=='online'){
    await flush();
    reading=undefined;
    waiting=undefined;
    lastEvent=undefined;
    location.hash='#/';
    schedule(0);
    return;
  }
  handing=true;
  publishing++;
  window.clearTimeout(nextTimer);
  window.dispatchEvent(new Event('workspace-status'));
  let released=false;
  try {
    await waitForIdle();
    await flush();
    if(mode!=='online'||routeEvent()!==id)throw Error('Stand geändert. Bitte erneut prüfen.');
    const log=journal(owner);
    const scope=components(log).find(g=>g.includes(id))??[id];
    await automaticWrite(()=>checkpoint('Vor Geräteübergabe',documents(workspaceSnapshot()),log));
    await syncPass();
    await flush();
    const head=requireConfirmed(id,scope);
    try {
      const result=await rpc<{released?:string[]}>('release',{
        ids:[id],handover:{id,revision:head.revision,hash:head.hash}
      });
      if(!result.released?.includes(id))throw Error('Übergabe wurde nicht bestätigt.');
    }catch(error){
      // A lost response can mean a successful release. Do not reacquire on a timer.
      delete generations[id];
      waiting=id;
      if((mode as Mode)!=='denied')update('locked','Freigabe unklar. Sperrstatus erneut prüfen.');
      throw error;
    }
    released=true;
    delete generations[id];
    lastEvent=undefined;
    waiting=undefined;
    reading=undefined;
    location.hash='#/';
  } finally {
    handing=false;
    window.dispatchEvent(new Event('workspace-status'));
    schedule(released?0:5000);
  }
}
export async function startWorkspace() {
  const viewer = location.hash.startsWith('#/live/');
  if (!legacyTest && supabase) {
    // Let Supabase consume a magic-link fragment before the hash router starts.
    const client = supabase;
    // An expired access token must not make an already cached, explicitly
    // authorised offline workspace inaccessible while refresh cannot reach auth.
    const key = 'sb-' + new URL(supabaseUrl).hostname.split('.')[0] + '-auth-token';
    let cachedUser;
    try {
      cachedUser = JSON.parse(localStorage.getItem(key) ?? 'null')?.user;
    } catch {
      /* Supabase validates its own session. */
    }
    const cached = navigator.onLine
      ? await Promise.race([
          supabase.auth.getSession(),
          new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 8000)),
        ])
      : null;
    const user =
      cached?.data.session?.user ?? (!cached || cached.error?.status === 0 ? cachedUser : null);
    owner = user && !user.is_anonymous && typeof user.id === 'string' && user.id ? user.id : null;
    cloud = Boolean(owner);
    setDraftOwner(owner);
    client.auth.onAuthStateChange((event, s) => {
      const next = s?.user && !s.user.is_anonymous ? s.user.id : null;
      if ((event === 'SIGNED_OUT' && owner) || (next && next !== owner)) {
        // Never let an in-flight write cross an account boundary. An old guest
        // tab must not take the writer lock from a newly opened magic-link tab.
        window.clearTimeout(nextTimer);
        update('denied', 'Anmeldung geändert.');
        if (owner) window.setTimeout(() => location.reload(), 0);
      }
    });
  }
  if (owner) {
    mode = 'loading';
    device = localStorage.getItem('ot-device') ?? crypto.randomUUID();
    localStorage.setItem('ot-device', device);
    if (!viewer) {
      let acquired = false;
      if (navigator.locks) {
        acquired = await new Promise<boolean>((resolve, reject) => {
          void navigator.locks
            .request('ot-writer:' + owner, { ifAvailable: true }, (lock) => {
              resolve(!!lock);
              if (lock)
                return new Promise<void>((release) =>
                  window.addEventListener('pagehide', () => release(), { once: true }),
                );
            })
            .catch(reject);
        });
        if (!acquired)
          throw Error(
            'Die Turnierleitung ist bereits in einem anderen Tab geöffnet. Schließe ihn und lade diese Seite neu.',
          );
      }
      token = (acquired && sessionStorage.getItem('ot-token')) || crypto.randomUUID();
      session = (acquired && sessionStorage.getItem('ot-session')) || crypto.randomUUID();
      sessionStorage.setItem('ot-token', token);
      sessionStorage.setItem('ot-session', session);
    }
  }
  if (viewer) mode = 'viewer';
  configureWorkspace(owner ? ':' + owner : '', {
    assertWrite: allowed,
    prepare: (old, now) => {
      if (!administrative)
        prepareJournal(
          owner,
          old,
          now,
          conflicts.flat().filter((id) => !continued.has(id)),
        );
    },
    after: () => {
      if (owner && journal(owner).pending.length && !busy && mode === 'online') schedule(10);
      window.dispatchEvent(new Event('workspace-status'));
    },
  });
  await initializeLocalTournamentStorage();
  if (!cloud || viewer) return;
  if (journal(owner).offlineSince) mode = 'offline';
  window.addEventListener('offline', () => {
    if (mode === 'online') update('disconnected', 'Verbindung unterbrochen.');
    if (busy) rescan = true;
  });
  window.addEventListener('online', () => schedule(0));
  window.addEventListener('hashchange', routeChanged);
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) location.reload();
  });
  await synchronize();
}
export function exportLog() {
  return journal(owner);
}
export function recoverCloud(docs: Document[], log: Journal, validate: () => void, emergency=false) {
  if (busy || handing) throw Error('Abgleich läuft. Bitte nach Abschluss erneut versuchen.');
  if (!owner || owner !== log.owner || (emergency ? mode !== 'offline' : mode !== 'online'))
    throw Error(emergency?'Zuerst im vorbereiteten Konto „Offline weiterarbeiten“ wählen.':'Bitte mit dem ursprünglichen Konto im Online-Arbeitsbereich anmelden.');
  if(emergency)log.offlineSince??=new Date().toISOString();
  return automaticWrite(() => {
    checkpoint('Vor Import', documents(workspaceSnapshot()), journal(owner));
    setDocs(docs, log);
    validate();
  });
}
export const internalKeys = [LOG, CHECKPOINT, CONFLICT];
