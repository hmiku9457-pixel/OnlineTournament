import {reviewAll} from './reviewAll';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import type { TournamentEvent } from '@/domain/eventStore';
import type { DemoTournament } from '@/data/demoTournaments';

beforeEach(() => {
  vi.stubGlobal('BroadcastChannel', undefined);
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), { localStorage: { getItem: () => null } }),
  );
});
afterEach(() => vi.unstubAllGlobals());

async function boot(db = new IDBFactory()) {
  vi.resetModules();
  vi.stubGlobal('indexedDB', db);
  const storage = await import('@/services/localTournamentStorage');
  const journal = await import('@/services/workspaceJournal');
  const state = await import('@/services/workspaceState');
  const store = await import('@/services/mockTournamentStore');
  const runtime = await import('@/services/mockRuntime');
  const lifecycle = await import('@/services/mockPhaseLifecycle');
  const backup = await import('@/services/eventBackup');
  const control = await import('@/services/eventControlState');
  const { saveEvent } = await import('@/domain/eventStore');
  const { createEventVenue } = await import('@/domain/eventVenue');
  storage.configureWorkspace('', {
    prepare: (before, after) => journal.prepareJournal(null, before, after),
    after() {},
    assertWrite() {},
  });
  await storage.initializeLocalTournamentStorage();
  const flush = storage.flushPendingLocalTournamentWrites;
  const create = (
    name: string,
    type: 'KNOCKOUT' | 'SWISS' | 'ROUND_ROBIN',
    count: number,
    target?: TournamentEvent,
  ) =>
    store.createMockTournamentAtomic(
      {
        name,
        sport: 'table_tennis',
        discipline: 'SINGLES',
        tables: 2,
        minimumMatches: 1,
        estimatedDurationMinutes: 90,
        participantNames: Array.from({ length: count }, (_, i) => name + ' Spieler ' + (i + 1)),
        phases: [
          {
            type,
            label: name,
            entrantCount: count,
            groupCount: 1,
            bestOf: 1,
            swissRounds: 3,
            knockoutBestOf: type === 'KNOCKOUT' ? Array(Math.ceil(Math.log2(count))).fill(1) : [],
          },
        ],
      },
      target,
    );
  async function start(t: DemoTournament) {
    expect(lifecycle.startFirstStage(t)).toBe(true);
    store.updateMockTournamentStatus(t.id, 'RUNNING');
    await flush();
    return store.getMockTournament(t.id);
  }
  async function finish(id: string, a = 11, b = 7) {
    runtime.completeMockMatch(id, [{ number: 1, sideAScore: a, sideBScore: b }], 'FINISHED', true);
    await flush();
  }
  const matches = (t: DemoTournament) =>
    runtime.getMockStageMatches(store.getMockTournament(t.id), t.stages[0]);
  const book = () => state.books()[0];
  const snapshot = () => journal.documents(storage.workspaceSnapshot());
  async function live() {
    const a = await create('Jugend', 'ROUND_ROBIN', 4);
    const b = await create('Aktive', 'ROUND_ROBIN', 4);
    const venue = createEventVenue(4);
    const event = await saveEvent(
      { name: 'Hallentag', members: [a.id, b.id], source: 'local', capacity: 4, venue },
      null,
    );
    await start(a);
    await start(b);
    control.saveEventControlState({
      eventId: event.id,
      eventRevision: event.revision,
      members: event.members,
      venue,
      links: {},
      priorities: { [a.id]: 1 },
    });
    await flush();
    for (const [index, t] of [a, b].entries()) {
      const match = matches(t)[0];
      expect(runtime.assignMockEventMatch(event.id, match.id, index + 2)).toBeNull();
      runtime.saveMockMatchSets(match.id, [{ number: 1, sideAScore: 5 + index, sideBScore: 3 }]);
      await flush();
    }
    return event;
  }
  return {
    db,
    book,
    matches,
    finish,
    start,
    create,
    live,
    snapshot,
    flush,
    backup,
    runtime,
    control,
    store,
    state,
    journal,
    storage,
  };
}

describe('Verbindliche Spielnummern', () => {
  it('nummeriert im Schweizer System erst nach Freigabe und lässt Freilose aus', async () => {
    const w = await boot();
    const t = await w.start(await w.create('Schweiz', 'SWISS', 5));
    for (let round = 1; round <= 3; round++) {
      const current = w.matches(t).filter((m) => m.round === 'Runde ' + round);
      expect(current).toHaveLength(2);
      const before = w.book();
      expect(before.assignments).toHaveLength(2 * round);
      for (const m of current) await w.finish(m.id);
      expect(w.book()).toEqual(before);
      expect(reviewAll(w.store.getMockTournament(t.id),w.runtime)?.kind).toBe(
        round === 3 ? 'STAGE' : 'ROUND',
      );
      await w.flush();
    }
    const reopened = await boot(w.db);
    expect(reopened.book().nextMatchNumber).toBe(7);
    expect(reopened.matches(t).map((m) => m.matchNumber)).toEqual([
      '00001',
      '00002',
      '00003',
      '00004',
      '00005',
      '00006',
    ]);
  });
  it('schützt Finale und Bronze nach einer Korrektur und einem Neustart', async () => {
    const w = await boot();
    const t = await w.start(await w.create('Endrunde', 'KNOCKOUT', 4));
    const [left, right] = w.matches(t);
    expect(w.book().assignments).toHaveLength(2);
    await w.finish(left.id);
    expect(w.book().assignments).toHaveLength(2);
    await w.finish(right.id);
    const original = w.book();
    expect(original.assignments).toHaveLength(4);
    await w.finish(left.id, 11, 8);
    expect(w.book()).toEqual(original);
    await w.finish(left.id, 8, 11);
    const changed = w.book();
    expect(changed.assignments.slice(0, 2)).toEqual(original.assignments.slice(0, 2));
    expect(changed.assignments.map((a) => a.cancelled)).toEqual([
      false,
      false,
      true,
      true,
      false,
      false,
    ]);
    expect(changed.nextMatchNumber).toBe(7);
    const reloaded = await boot(w.db);
    expect(reloaded.book()).toEqual(changed);
    const final = reloaded.matches(t).find((m) => m.round === 'Finale')!;
    expect(['00005', '00006']).toContain(final.matchNumber);
    await reloaded.finish(final.id);
    await expect(reloaded.finish(left.id)).rejects.toThrow(/gesperrt/);
    expect(reloaded.book()).toEqual(changed);
  });
  it('vergibt bei sechs KO-Teilnehmern genau sechs Nummern einschließlich Bronze', async () => {
    const w = await boot();
    const t = await w.start(await w.create('Pokal', 'KNOCKOUT', 6));
    for (let round = 0; round < 3; round++) {
      for (const match of w.matches(t).filter((m) => m.status === 'WAITING'))
        await w.finish(match.id);
    }
    expect(w.matches(t)).toHaveLength(6);
    expect(w.matches(t).every((m) => m.status === 'FINISHED')).toBe(true);
    expect(w.book().nextMatchNumber).toBe(7);
  });
});

describe('Vollständige Wiederherstellung im laufenden Spielbetrieb', () => {
  it('stellt zwei Turniere in einer frischen Datenbank samt Leitung, Satzständen und Tischbelegung wieder her', async () => {
    const w = await boot();
    const event = await w.live();
    const expected = w.snapshot();
    expect(w.book().assignments).toHaveLength(12);
    const json = JSON.stringify(await w.backup.captureEventBackup(event.members[1]));
    const other = await boot();
    await other.backup.restoreEventBackup(JSON.parse(json));
    const reopened = await boot(other.db);
    expect(reopened.snapshot()).toEqual(expected);
    const live = reopened.runtime.getEventRuntimeSnapshot(
      reopened.control.eventControlState(event.id)!,
    );
    expect(live.issues).toEqual([]);
    expect(
      live.active.map((e) => [e.match.physicalTable, e.match.sets?.[0].sideAScore]).sort(),
    ).toEqual([
      [2, 5],
      [3, 6],
    ]);
    await expect(reopened.backup.restoreEventBackup(JSON.parse(json))).rejects.toThrow(/bereits/);
    expect(reopened.snapshot()).toEqual(expected);
  });
  it('trennt eine Testkopie vom laufenden Original', async () => {
    const w = await boot();
    const event = await w.live();
    const source = w.snapshot()[0];
    const file = await w.backup.captureEventBackup(event.id);
    await w.backup.restoreEventBackup(file, 'copy');
    const copy = w.snapshot().find((d) => d.book.id !== event.id)!;
    expect(w.snapshot().find((d) => d.book.id === event.id)).toEqual(source);
    expect(copy.book.members.every((id) => !event.members.includes(id))).toBe(true);
    expect(copy.book.assignments.map((a) => a.number)).toEqual(
      source.book.assignments.map((a) => a.number),
    );
    expect(w.runtime.getEventRuntimeSnapshot(copy.control!).active).toHaveLength(2);
    await w.finish(w.runtime.getEventRuntimeSnapshot(copy.control!).active[0].match.id);
    expect(w.snapshot().find((d) => d.book.id === event.id)).toEqual(source);
  });
  it('rollt einen inhaltlich widersprüchlichen Import trotz korrekter Prüfsumme vollständig zurück', async () => {
    const w = await boot();
    await w.live();
    const docs = w.snapshot();
    const first = docs[0].book.assignments[0];
    [first.a, first.b] = [first.b, first.a];
    const file = await w.backup.pack(docs, w.journal.journal(null));
    const other = await boot();
    await other.create('Bestand', 'ROUND_ROBIN', 4);
    const before = other.storage.workspaceSnapshot();
    await expect(other.backup.restoreEventBackup(file)).rejects.toThrow(/Nummernkreis/);
    await other.flush();
    expect(other.storage.workspaceSnapshot()).toEqual(before);
    expect((await boot(other.db)).storage.workspaceSnapshot()).toEqual(before);
  });
});

it('weist eine fremde Spielidentität auch mit neu berechneter Prüfsumme ab', async () => {
  const w = await boot();
  await w.start(await w.create('Finale', 'KNOCKOUT', 4));
  const docs = w.snapshot();
  docs[0].book.assignments[0].matchId = 'fremd@1';
  const file = await w.backup.pack(docs, w.journal.journal(null));
  await expect(w.backup.validatePortable(file)).rejects.toThrow(/Spielnummer/);
});

describe('Gemeinsame Übersicht', () => {
  it('liest Gastdaten ohne Kontoänderung und erkennt einen geänderten Ausgangsstand', async () => {
    const w = await boot();
    await w.live();
    const { readDeviceDocuments, connectDeviceDocument, unlinkedDocuments } =
      await import('@/services/deviceEntries');
    const docs = await readDeviceDocuments();
    expect(docs).toEqual(w.snapshot());
    const { book } = docs[0];
    expect(unlinkedDocuments(docs, {}, new Set())).toEqual(docs);
    expect(unlinkedDocuments(docs, { [book.id]: 3 }, new Set())).toEqual([]);
    expect(unlinkedDocuments(docs, {}, new Set([book.members[1]]))).toEqual([]);
    const stale = structuredClone(docs[0]);
    stale.event!.name = 'Fremder Stand';
    await expect(connectDeviceDocument(stale)).rejects.toThrow(/geändert/);
    await expect(connectDeviceDocument(docs[0])).rejects.toThrow(/Anmeldung/);
    expect(w.snapshot()).toEqual(docs);
  });

  it('erzeugt beim Lesen ohne Gerätebestand keine leere Gastdatenbank', async () => {
    vi.resetModules();
    const db = new IDBFactory();
    vi.stubGlobal('indexedDB', db);
    const { readDeviceDocuments } = await import('@/services/deviceEntries');
    expect(await readDeviceDocuments()).toEqual([]);
    expect(await db.databases()).toEqual([]);
  });

  it('trennt Wiederherstellung und Entwurfsschlüssel pro Konto und Gast', async () => {
    const w = await boot();
    const { setDraftOwner, draftKey } = await import('@/domain/draftProfile');
    const keys = () => [draftKey('new'), w.storage.prestartRecoveryStorageKey('id')];
    const guest = keys();
    const first = crypto.randomUUID();
    setDraftOwner(first);
    const account = keys();
    setDraftOwner(crypto.randomUUID());
    expect(keys()).not.toEqual(guest);
    expect(keys()).not.toEqual(account);
    setDraftOwner(first);
    expect(keys()).toEqual(account);
    setDraftOwner(null);
    expect(keys()).toEqual(guest);
  });
});

describe('EP 1.7 · Struktur im Spielbetrieb',()=>{
 it('ergänzt ein Turnier ohne Unterbrechung und lehnt konkurrierende Nummernkreise mit Namen ab',async()=>{
  const w=await boot()
  const e=await w.live()
  const before=w.snapshot()[0]
  const added=await w.create('Nachmittag','SWISS',4,e)
  const updated=w.snapshot().find(d=>d.book.id===e.id)!
  expect(updated.book.assignments).toEqual(before.book.assignments)
  expect(updated.control?.members).toEqual([...e.members,added.id])
  expect(updated.control?.eventRevision).toEqual(updated.event?.revision)
  expect(w.runtime.getEventRuntimeSnapshot(updated.control!).active.map(x=>x.match.physicalTable).sort()).toEqual([2,3])
  const separate=await w.start(await w.create('Gastpokal','SWISS',4))
  const {saveEvent}=await import('@/domain/eventStore')
  const baseline=w.snapshot()
  await expect(saveEvent({...updated.event!,members:[...updated.book.members,separate.id]},null)).rejects.toThrow(/Gastpokal/)
  const venue=structuredClone(updated.event!.venue!)
  venue.tables[1].blocked=true
  await expect(saveEvent({...updated.event!,venue},null)).rejects.toThrow(/Hallenbelegung|Kontingent|Tische/)
  expect(w.snapshot()).toEqual(baseline)
 })
 it.each([true,false])('behält bestätigte Personen nach Beenden, Neustart und Kopie (verschieden %s)',async distinct=>{
  const w=await boot()
  const e=await w.live()
  const {eventPeople,linkEventPeople,eventPersonRelation}=await import('@/domain/eventPeople')
  const {deactivateEventControl,activateEventControl}=await import('@/services/eventControl')
  const state=w.control.eventControlState(e.id)!
  for(const entry of w.runtime.getEventRuntimeSnapshot(state).active)await w.finish(entry.match.id)
  const people=eventPeople(w.runtime.getEventRuntimeSnapshot(state).tournaments)
  const a=people[0],b=people.find(p=>p.tournamentId!==a.tournamentId)!
  const links=linkEventPeople(people,{},a.key,b.key,distinct)
  w.control.saveEventControlState({...state,links})
  await w.flush()
  await deactivateEventControl(e.id)
  await activateEventControl(e)
  expect(eventPersonRelation(a,b,w.control.eventControlState(e.id)!.links)).toBe(distinct?'different':'same')
  await deactivateEventControl(e.id)
  const next=await boot(w.db)
  const copy=next.backup.independentCopy(next.snapshot())[0]
  expect(next.snapshot()[0].event?.links).toEqual(links)
  expect(Object.keys(copy.event!.links!)).toHaveLength(2)
  expect(Object.keys(copy.event!.links!)).not.toContain(a.key)
 })
})

describe('EP2 · Identitäten und Belegung', () => {
  it('A01/A03: eine korrigierte Zuordnung bleibt nach Neustart verbindlich', async () => {
    const w = await boot();
    const a=await w.create('Einzel','ROUND_ROBIN',4), b=await w.create('Weitere','ROUND_ROBIN',4);
    const {saveEvent}=await import('@/domain/eventStore');
    const {createEventVenue}=await import('@/domain/eventVenue');
    const {activateEventControl,deactivateEventControl}=await import('@/services/eventControl');
    const {eventPeople,eventPersonRelation}=await import('@/domain/eventPeople');
    const {editIdentity,identityVersion}=await import('@/services/eventIdentity');
    const e=await saveEvent({name:'Probe',source:'local',members:[a.id,b.id],capacity:3,venue:createEventVenue(3)},null);
    await activateEventControl(e);
    const people=eventPeople([a,b]);
    const left=people[0],right=people[4];
    const change=async(kind:'same'|'different'|'detach')=> {
      const current=w.state.events()[0];
      await editIdentity(current,identityVersion(current),left.key,right.key,kind);
    };
    await change('different');
    await deactivateEventControl(e.id);
    await change('same');
    await activateEventControl(w.state.events()[0]);
    const next=await boot(w.db);
    const state=next.control.eventControlState(e.id)!;
    expect(eventPersonRelation(left,right,state.links)).toBe('same');
    const ta=await next.start(a),tb=await next.start(b);
    const game=(t:typeof a,name:string)=>next.matches(t).find(m=>[m.sideA,m.sideB].includes(name))!;
    expect(next.runtime.assignMockEventMatch(e.id,game(ta,left.name).id,2)).toBeNull();
    await next.flush();
    expect(next.runtime.assignMockEventMatch(e.id,game(tb,right.name).id,1)).toMatch(/anderen Spiel/);
    const identity=await import('@/services/eventIdentity');
    const cur=next.state.events()[0], before=identity.identityVersion(cur);
    await identity.editIdentity(cur,before,left.key,right.key,'detach');
    expect(eventPersonRelation(left,right,next.control.eventControlState(e.id)!.links)).toBe('unknown');
    await expect(identity.editIdentity(cur,before,left.key,right.key,'same')).rejects.toThrow(/geändert/);
    expect(next.runtime.assignMockEventMatch(e.id,game(tb,right.name).id,1)).toBeNull();
    await next.flush();
    const after=next.state.events()[0];
    await expect(identity.editIdentity(after,identity.identityVersion(after),left.key,right.key,'same')).rejects.toThrow(/Tisch/);
    expect(next.runtime.getEventRuntimeSnapshot(next.control.eventControlState(e.id)!).active).toHaveLength(2);
  });
  it('A04/A05: Zuordnung nach Spielende protokolliert die Änderung und erhält das Ergebnis', async () => {
    const w = await boot();
    const event = await w.live();
    const { eventSidePeople } = await import('@/domain/eventPeople');
    const { editIdentity, identityPreview, identityVersion } = await import('@/services/eventIdentity');
    const { getMockAudit } = await import('@/services/mockAudit');
    const live = () => w.runtime.getEventRuntimeSnapshot(w.control.eventControlState(event.id)!);
    const [a,b] = live().active;
    const left = eventSidePeople(a.tournament,a.match.sideA)[0].key;
    const right = eventSidePeople(b.tournament,b.match.sideA)[0].key;
    const old = identityVersion(event);
    expect(identityPreview(event,left,right)).toHaveLength(2);
    await w.finish(a.match.id);
    expect(identityPreview(event,left,right)).toHaveLength(1);
    await expect(editIdentity(event,old,left,right,'same')).rejects.toThrow(/geändert/);
    const result = w.runtime.getMockStoredResult(a.match.id);
    expect(result?.status).toBe('FINISHED');
    const assignments = w.book().assignments;
    await editIdentity(event,identityVersion(event),left,right,'same');
    expect(w.runtime.getMockStoredResult(a.match.id)).toEqual(result);
    expect(w.book().assignments).toEqual(assignments);
    expect(live().active.map(x=>x.match.id)).toEqual([b.match.id]);
    for (const t of [a.tournament,b.tournament])
      expect(getMockAudit(t.id).some(row=>row.description.includes('Zuordnung ·'))).toBe(true);
    const file = await w.backup.captureEventBackup(event.id);
    expect((await w.backup.validatePortable(file)).payload.documents[0].event?.links?.[left].identity)
      .toBe(w.control.eventControlState(event.id)!.links[right].identity);
  });
  it('A06: fehlerhafte Zuordnung rollt die gesamte Meldung zurück', async () => {
    const w=await boot();
    const a=await w.create('Einzel','ROUND_ROBIN',4);
    const {saveEvent}=await import('@/domain/eventStore');
    const {saveRoster}=await import('@/services/eventIdentity');
    const e=await saveEvent({name:'Probe',source:'local',members:[a.id],capacity:null},null);
    const before=w.snapshot();
    await expect(saveRoster(e,()=>{
      w.store.removeMockParticipantPrestart(a.id,a.participantNames![0]);
      return [{id:'',name:'Ungültig',keys:[]}];
    })).rejects.toThrow();
    await w.flush();
    expect(w.snapshot()).toEqual(before);
    expect((await boot(w.db)).snapshot()).toEqual(before);
  });
});

describe('EP4 · Papierbetrieb', () => {
  it('löst nur den richtigen Nummernkreis auf und unterscheidet Storno, Ersatz und 00000', async () => {
    const w=await boot();
    const event=await w.live();
    const {lookupAssignment,resolvePaperMatch}=await import('@/services/paperResult');
    const scope={eventId:event.id};
    const b=w.book(), a=b.assignments[0];
    const before=w.storage.workspaceSnapshot();
    for(const n of ['#1','1','00001','#00001']) expect(resolvePaperMatch(scope,n).match.id).toBe(a.fixture);
    for(const n of ['','000','100000','abc','1#','-1','1.0','0','##1']) expect(()=>resolvePaperMatch(scope,n)).toThrow();
    expect(()=>resolvePaperMatch({eventId:'fremd'},'1')).toThrow(/unbekannt/);
    expect(()=>resolvePaperMatch({tournamentId:event.members[1]},'1')).toThrow(/unbekannt/);
    expect(resolvePaperMatch({tournamentId:a.tournamentId},'1').active).toBe(true);
    expect(w.storage.workspaceSnapshot()).toEqual(before);
    const assigned=[{...a,cancelled:true},{...a,a:a.b,b:a.a,number:2,matchId:a.fixture+'@2'}];
    assigned[99999]={...a,number:100000,matchId:a.fixture+'@100000'};
    const books=[{...b,assignments:assigned}];
    expect(()=>lookupAssignment(books,scope,'1')).toThrow(/storniert/);
    expect(lookupAssignment(books,scope,'2').a).toBe(a.b);
    expect(lookupAssignment(books,scope,'00000').number).toBe(100000);
  });
  it('hält den bisherigen Tischstand bis zum Commit und verhindert zweite Ergebnisaktionen',async()=>{
    const w=await boot();
    const event=await w.live();
    const {commitResult,resolvePaperMatch}=await import('@/services/paperResult');
    const get=()=>resolvePaperMatch({eventId:event.id},'1');
    const {match}=get();
    const save=()=>commitResult(match,()=>w.runtime.completeMockMatch(match.id,[{number:1,sideAScore:11,sideBScore:7}],'FINISHED',true));
    const pending=save();
    expect(w.storage.isResultPending()).toBe(true);
    expect(get().active).toBe(true);
    expect(()=>w.storage.runLocalEventBatch(()=>{})).toThrow(/abwarten/);
    await expect(save()).rejects.toThrow(/bereits/);
    await pending;
    expect(get().finished).toBe(true);
    expect(get().active).toBe(false);
    const after=w.storage.workspaceSnapshot();
    await expect(save()).rejects.toThrow(/geändert/);
    expect(w.storage.workspaceSnapshot()).toEqual(after);
    const restarted=await boot(w.db);
    expect(restarted.runtime.getMockStoredResult(match.id)?.status).toBe('FINISHED');
  });
  it('behält bei lokaler Ablehnung die ursprüngliche Paarung einschließlich Belegung',async()=>{
    const w=await boot();
    const event=await w.live();
    const {commitResult,resolvePaperMatch}=await import('@/services/paperResult');
    const {match}=resolvePaperMatch({eventId:event.id},'1');
    const before=w.storage.workspaceSnapshot();
    await expect(commitResult(match,()=>{
      w.runtime.completeMockMatch(match.id,[{number:1,sideAScore:11,sideBScore:7}],'FINISHED',true);
      throw Error('Abbruch');
    })).rejects.toThrow(/Abbruch/);
    await w.flush();
    expect(w.storage.workspaceSnapshot()).toEqual(before);
    expect(resolvePaperMatch({eventId:event.id},'1').active).toBe(true);
  });
});

describe('EP6.1 · gemeinsame Halle und Teilnehmer',()=>{
 it('bewahrt Entwurf, Historie und aktive Belegung auch nach Neustart',async()=>{
   const w=await boot(),e=await w.live();
   const {updateVenuePlan}=await import('@/domain/eventStore');
   const {createEventVenue}=await import('@/domain/eventVenue');
   const venue=createEventVenue(6);
   venue.layout.deskDock='left';
   const planned=await updateVenuePlan(e,{kind:'save',plan:{name:'Nach der Pause',venue}});
   expect(planned.venue).toEqual(e.venue);
   expect(w.control.eventControlState(e.id)?.venue).toEqual(e.venue);
   const before=w.snapshot();
   await expect(updateVenuePlan(planned,{kind:'apply'})).rejects.toThrow(/Tischzuweisungen/);
   expect(w.snapshot()).toEqual(before);
   const next=await boot(w.db);
   const {updateVenuePlan:change}=await import('@/domain/eventStore');
   const saved=next.state.events()[0];
   expect(saved.venueDraft?.venue).toEqual(venue);
   const live=next.control.eventControlState(e.id)!;
   for(const a of next.runtime.getEventRuntimeSnapshot(live).active) await next.finish(a.match.id);
   const updated=await change(saved,{kind:'apply'});
   expect(updated.venueDraft).toBeUndefined();
   expect(updated.venueHistory?.[0].venue).toEqual(e.venue);
   expect(next.control.eventControlState(e.id)?.venue).toEqual(venue);
   expect(next.control.eventControlState(e.id)?.priorities).toEqual(live.priorities);
   await expect(change(saved,{kind:'apply'})).rejects.toThrow(/geändert/);
   const reboot=await boot(w.db);
   expect(reboot.state.events()[0]).toEqual(updated);
   for(const id of e.members)expect(reboot.runtime.linkedHall(reboot.store.getMockTournament(id))?.venue.layout).toEqual(venue.layout);
 });
 it('erlaubt vor dem Start Meldungen bei aktiver Leitung und sperrt Nachmeldungen',async()=>{
   const w=await boot(),a=await w.create('Frei','ROUND_ROBIN',4),b=await w.create('Aktiv','ROUND_ROBIN',4);
   const {saveEvent}=await import('@/domain/eventStore');
   const {createEventVenue}=await import('@/domain/eventVenue');
   const {saveRoster}=await import('@/services/eventIdentity');
   const {activateEventControl}=await import('@/services/eventControl');
   const e=await saveEvent({name:'Probe',source:'local',members:[a.id,b.id],capacity:2,venue:createEventVenue(2)},null);
   await activateEventControl(e);
   await w.start(b);
   const edited=await saveRoster(e,()=>{
     expect(w.store.addMockParticipant(a.id,'Test','Neu').ok).toBe(true);
     return [];
   });
   expect(w.control.eventControlState(e.id)?.eventRevision).toEqual(edited.revision);
   expect(w.store.addMockParticipant(b.id,'Test','Neu').ok).toBe(false);
   expect(()=>w.store.removeMockParticipantPrestart(b.id,b.participantNames![0])).toThrow();
 });
});

it('EP6.1-027 synchronisiert ohne zentrale Leitung und wahrt Kontingente und Belegung', async () => {
  const w = await boot();
  const a = await w.create('Einzel', 'ROUND_ROBIN', 4);
  const b = await w.create('Nachwuchs', 'ROUND_ROBIN', 4);
  const solo = await w.create('Eigene Halle', 'ROUND_ROBIN', 4);
  const { saveEvent, updateVenuePlan } = await import('@/domain/eventStore');
  const { createEventVenue } = await import('@/domain/eventVenue');
  const venue = createEventVenue(2);
  venue.layout.cells = ['table:2', '', '', 'table:1'];
  venue.layout.deskDock = 'right';
  venue.limits[a.id] = 1;
  const event = await saveEvent(
    { name: 'Spieltag', source: 'local', members: [a.id, b.id], capacity: 2, venue },
    null,
  );
  expect(w.control.eventControlState(event.id)).toBeFalsy();
  expect(w.runtime.linkedHall(solo)).toBeUndefined();
  const next = createEventVenue(1);
  const draft = await updateVenuePlan(event, { kind: 'save', plan: { name: 'Später', venue: next } });
  for (const t of [a, b]) expect(w.runtime.linkedHall(t)?.venue.layout).toEqual(venue.layout);
  const first = await w.start(a);
  const second = await w.start(b);
  const match = w.matches(first)[0];
  const waiting = w.matches(second)[0];
  expect(w.runtime.assignMockMatchToTable(first, match.id, 'Tisch 2')).toBe(true);
  await w.flush();
  expect([...w.runtime.getMockQueueAssignableTables(first).values()].flat()).toEqual([]);
  expect(w.runtime.getMockQueueAssignableTables(second).get(waiting.id)).toEqual(['Tisch 1']);
  expect(w.runtime.assignMockMatchToTable(second, waiting.id, 'Tisch 2')).toBe(false);
  await expect(updateVenuePlan(draft, { kind: 'apply' })).rejects.toThrow(/Tischzuweisungen/);
  await w.finish(match.id);
  await updateVenuePlan(draft, { kind: 'apply' });
  for (const t of [a, b]) expect(w.runtime.linkedHall(t)?.venue.layout).toEqual(next.layout);
  expect(w.runtime.getMockStoredResult(match.id)?.status).toBe('FINISHED');
  expect(w.runtime.linkedHall(solo)).toBeUndefined();
});

describe('EP7-F005 · Entscheidungen in unabhängigen V2-Kopien', () => {
  // Increasing IDs in the source, then either order in the copy.
  let serial: number;
  let step: number;
  beforeEach(() => {
    serial = 0;
    step = 1;
    vi.spyOn(crypto, 'randomUUID').mockImplementation(() =>
      `00000000-0000-4000-8000-${String(serial += step).padStart(12, '0')}`);
  });
  afterEach(() => vi.restoreAllMocks());

  type Workspace = Awaited<ReturnType<typeof boot>>;
  async function copy(w: Workspace, t: DemoTournament, reverse = true) {
    const source = w.snapshot()[0];
    const file = await w.backup.captureEventBackup(t.id);
    serial = 50000;
    step = reverse ? -1 : 1;
    await w.backup.restoreEventBackup(file, 'copy');
    expect(w.snapshot().find(d => d.book.id === source.book.id)).toEqual(source);
    expect(file.payload.documents).toEqual([source]);
    const next = await boot(w.db);
    const copied = next.snapshot().find(d => d.book.id !== source.book.id)!;
    const tournament = next.store.getMockTournament(copied.book.members[0]);
    expect(tournament.id).not.toBe(t.id);
    expect(copied.book.assignments.map(a => a.number)).toEqual(source.book.assignments.map(a => a.number));
    const decisions = JSON.parse(copied.tournaments[0].entries['online-tournament:group-cutoff-decisions:v1']);
    const { tie, groups, ranked } = JSON.parse(decisions[0].signature);
    expect(tie.players).toEqual([...tie.players].sort());
    for (const rows of [ranked, ...(groups ?? []).map((group: unknown[]) => group.slice(1))]) {
      if (!rows) continue;
      const ids = rows.map(([id]: [string]) => id);
      expect(ids).toEqual([...ids].sort());
    }
    return { next, tournament };
  }

  async function groups(qualify = false) {
    const w = await boot();
    const phase = { label: 'Gruppen', entrantCount: 4, groupCount: 2, bestOf: 1, swissRounds: 2 };
    const t = await w.start(await w.store.createMockTournamentAtomic({
      name: 'Los', sport: 'table_tennis', discipline: 'SINGLES', tables: 2, minimumMatches: 1,
      estimatedDurationMinutes: 45, participantNames: ['Anna Nord', 'Ben Süd', 'Clara West', 'Dirk Ost'],
      phases: [{ ...phase, type: 'GROUPS', knockoutBestOf: [] }, ...qualify ? [
        { ...phase, type: 'KNOCKOUT' as const, label: 'Finalrunde', entrantCount: 3, knockoutBestOf: [1, 1] },
      ] : []],
    }));
    for (const m of w.matches(t)) await w.finish(m.id);
    const pending = w.runtime.getPendingGroupCutoff(t)!;
    expect(pending.tie.players).toHaveLength(2);
    return { w, t, pending };
  }

  it.each([false, true])('behält den ausgelosten Titel nach Neustart (umgekehrte IDs %s)', async reverse => {
    const { w, t, pending } = await groups();
    const [second, first] = pending.tie.players;
    expect(w.runtime.resolveGroupCutoff(t, [first], 'LOT', 'Testlos')).toBeNull();
    await w.flush();
    expect(reviewAll(t, w.runtime)?.kind).toBe('STAGE');
    await w.flush();
    const { next, tournament } = await copy(w, t, reverse);
    const { getMockFinalStandings } = await import('@/services/mockParticipantProgress');
    expect(tournament.status).toBe('FINISHED');
    expect(next.runtime.titleDecision(tournament, tournament.stages[0])?.decision?.winners).toEqual([first]);
    expect(getMockFinalStandings(tournament).slice(0, 2).map(r => [r.name, r.placementNumber]))
      .toEqual([[first, 1], [second, 2]]);
  });

  it('übernimmt die Gruppenqualifikation und verwirft sie nach geänderten Satzpunkten', async () => {
    const { w, t, pending } = await groups(true);
    const chosen = pending.tie.players[1];
    expect(w.runtime.resolveGroupCutoff(t, [chosen], 'LOT', 'Testlos')).toBeNull();
    await w.flush();
    const { next, tournament } = await copy(w, t);
    expect(next.runtime.getPendingGroupCutoff(tournament)).toBeNull();
    expect(next.runtime.getEditableGroupCutoff(tournament)?.decision?.winners).toEqual([chosen]);
    for (const m of next.matches(tournament)) await next.finish(m.id, 11, 6);
    expect(next.runtime.getPendingGroupCutoff(tournament)?.tie.players).toEqual(pending.tie.players);
  });

  it('liest eine ältere Kopie mit vertauschter ID-Reihenfolge ohne die Datei zu verändern', async () => {
    const { w, t, pending } = await groups();
    const [chosen] = pending.tie.players;
    expect(w.runtime.resolveGroupCutoff(t, [chosen], 'LOT', 'Testlos')).toBeNull();
    await w.flush();
    const doc = w.snapshot()[0];
    const key = 'online-tournament:group-cutoff-decisions:v1';
    const rows = JSON.parse(doc.tournaments[0].entries[key]);
    const old = JSON.parse(rows[0].signature);
    old.tie.players.reverse();
    rows[0].signature = JSON.stringify(old);
    doc.tournaments[0].entries[key] = JSON.stringify(rows);
    const file = await w.backup.pack([doc], w.journal.fresh(null));
    const next = await boot();
    await next.backup.restoreEventBackup(file, 'identity');
    const restored = next.store.getMockTournament(t.id);
    expect(next.runtime.titleDecision(restored, restored.stages[0])?.decision?.winners).toEqual([chosen]);
    expect(next.snapshot()).toEqual([doc]);
    await next.backup.validatePortable(file);
  });

  it('bewahrt das gespielte Entscheidungsspiel samt Sieger', async () => {
    const { w, t, pending } = await groups();
    expect(w.runtime.startTieRound(t, pending, 'MATCH', 1)).toBeNull();
    await w.flush();
    const [game] = w.runtime.getTieMatches(t, t.stages[0]);
    await w.finish(game.id, 7, 11);
    const { next, tournament } = await copy(w, t);
    const [restored] = next.runtime.getTieMatches(tournament, tournament.stages[0]);
    expect(restored).toMatchObject({ sideA: game.sideA, sideB: game.sideB, status: 'FINISHED' });
    expect(next.runtime.titleDecision(tournament, tournament.stages[0])?.decision?.winners).toEqual([game.sideB]);
  });

  it.each(['ROUND_ROBIN', 'SWISS'] as const)('erhält das Qualifikationslos bei %s', async type => {
    const w = await boot();
    const names = ['Anna Nord', 'Ben Süd', 'Clara West', 'Dirk Ost'];
    const settings = { groupCount: 1, bestOf: 1, swissRounds: 3 };
    const t = await w.start(await w.store.createMockTournamentAtomic({
      name: 'Qualifikation', sport: 'table_tennis', discipline: 'SINGLES', tables: 2,
      minimumMatches: 1, estimatedDurationMinutes: 45, participantNames: names,
      phases: [
        { ...settings, type, label: 'Vorrunde', entrantCount: 4, knockoutBestOf: [] },
        { ...settings, type: 'KNOCKOUT', label: 'Finale', entrantCount: 2, knockoutBestOf: [1] },
      ],
    }));
    // A, B and C beat D and win one game each against each other.
    for (let round = 1; round <= (type === 'SWISS' ? 3 : 1); round++) {
      for (const m of w.matches(t).filter(m => m.status !== 'FINISHED')) {
        const a = names.indexOf(m.sideA), b = names.indexOf(m.sideB);
        const win = b === 3 || (a !== 3 && (a + 1) % 3 === b);
        await w.finish(m.id, win ? 11 : 7, win ? 7 : 11);
      }
      if (type === 'SWISS') {
        reviewAll(t, w.runtime);
        await w.flush();
      }
    }
    const selected = [names[2], names[1]];
    expect(w.runtime.pendingDecision(t)?.tie.slots).toBe(2);
    expect(w.runtime.resolveGroupCutoff(t, selected, 'LOT', 'Testlos')).toBeNull();
    await w.flush();
    const { next, tournament } = await copy(w, t);
    const { getStageEntrants } = await import('@/services/mockPhaseLifecycle');
    expect(next.runtime.pendingDecision(tournament)).toBeNull();
    expect(reviewAll(tournament, next.runtime)?.kind).toBe('STAGE');
    await next.flush();
    expect(new Set(getStageEntrants(tournament, tournament.stages[1]))).toEqual(new Set(selected));
  });
});
