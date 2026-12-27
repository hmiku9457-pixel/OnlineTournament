import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyBook } from '@/domain/matchNumbering';
import { checkpoint, checkpoints, fresh, plan, type Document } from '@/services/workspaceJournal';
import { pack, validatePortable } from '@/services/eventBackup';
import { confirmed } from '@/services/syncEngine';

const owner = crypto.randomUUID();
const makeEvent = (name: string): Document => {
  const id = crypto.randomUUID();
  return {
    book: emptyBook(id, [], 'EXPLICIT'),
    event: { id, name, revision: 1, source: 'local', members: [], capacity: null, ownerId: null },
    tournaments: [],
    control: null,
  };
};
const a = makeEvent('Samstag');
const b = makeEvent('Sonntag');
const id = a.book.id;
const head = { revision: 1, hash: 'rev1', document: a, updated: new Date().toISOString() };
const base = () => ({ ...fresh(owner), base: { [id]: head }, revision: { [id]: 1 } });

afterEach(() => vi.unstubAllGlobals());

describe('Offline-Löschungen im Wiederherstellungspunkt', () => {
  it('erhält das Journal nach dem Löschen der letzten Veranstaltung', async () => {
    const data = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => data.set(key, value),
      },
    });
    const log = base();
    checkpoint('Leerer Stand', [], fresh(owner));
    expect(checkpoints()).toHaveLength(0);
    const deletion = plan([a], [], log);
    checkpoint('Vor Serverübernahme', [], log);
    expect(checkpoints()).toHaveLength(1);
    const [saved] = checkpoints();
    const backup = await validatePortable(await pack(saved.docs, saved.log));
    expect(backup.payload.documents).toEqual([]);
    expect(backup.payload.sync.pending).toEqual([deletion]);
    expect(backup.payload.sync.base[id]).toEqual(head);
  });

  it('sichert unabhängige Löschungen bei Gesamtexport und begrenzt Einzelexporte', async () => {
    const log = base();
    plan([a], [], log);
    plan([], [b], log);
    const all = await validatePortable(await pack([b], log));
    expect(all.payload.sync.pending).toHaveLength(2);
    expect(all.payload.rootEventIds).toContain(id);
    const single = await validatePortable(await pack([b], log, [b.book.id]));
    expect(single.payload.sync.pending).toHaveLength(1);
    expect(single.payload.sync.base).toEqual({});
  });
});

describe('Verlorene Schreibbestätigung', () => {
  const log = base();
  const deletion = plan([a], [], log)!;
  const server = {
    schema: 2 as const,
    owner,
    versions: {},
    heads: { [id]: { ...head, revision: 2, hash: 'deleted', document: null } },
    receipts: { [deletion.operationId]: { [id]: 2 } },
  };
  it('akzeptiert eine bestätigte Löschrevision', () => {
    expect(confirmed(server, log)).toEqual([]);
  });
  it('verwirft keine offene Löschung bei älterem Serverstand trotz Beleg', () => {
    expect(() => confirmed({ ...server, heads: { [id]: head } }, log)).toThrow();
    expect(log.pending).toEqual([deletion]);
  });
  it('verwirft keine Änderung, falls die bestätigte Revision einen anderen Inhalt hat', () => {
    expect(() =>
      confirmed({ ...server, heads: { [id]: { ...head, revision: 2 } } }, log),
    ).toThrow();
  });
  it('akzeptiert spätere Serverstände nach belegtem Abschluss', () => {
    expect(confirmed({ ...server, heads: { [id]: { ...head, revision: 3 } } }, log)).toEqual([]);
  });
});

describe('Abgleich zusammenhängender Veranstaltungen', () => {
  const bId = b.book.id;
  const secondHead = { ...head, document: b };
  const server = {
    schema: 2 as const,
    owner,
    versions: {},
    heads: { [id]: head, [bId]: secondHead },
    receipts: {},
  };
  it('akzeptiert keine Teilbestätigung eines gemeinsamen Vorgangs', () => {
    const log = fresh(owner);
    const op = plan([], [a, b], log)!;
    const partial = { [op.operationId]: { [id]: 1 } };
    expect(() => confirmed({ ...server, receipts: partial }, log)).toThrow(
      /Bestätigung|bestätigung/,
    );
    expect(log.pending).toEqual([op]);
  });
  it('bestätigt den ersten Vorgang und überträgt nur den offenen Nachfolger', () => {
    const log = fresh(owner);
    const create = plan([], [a, b], log)!;
    const deletion = plan([a, b], [], log)!;
    const receipts = { [create.operationId]: { [id]: 1, [bId]: 1 } };
    expect(confirmed({ ...server, receipts }, log)).toEqual([deletion]);
    const divergent = { ...server.heads, [bId]: { ...secondHead, revision: 2 } };
    expect(() => confirmed({ ...server, receipts, heads: divergent }, log)).toThrow();
    expect(log.pending).toEqual([create, deletion]);
  });
  it('akzeptiert keinen Beleg mit einem Sprung in der Änderungskette', () => {
    const log = base();
    const op = plan([a], [], log)!;
    op.changes[0].expected = 3;
    const receipts = { [op.operationId]: { [id]: 4 } };
    const heads = { [id]: { ...head, revision: 4, document: null } };
    expect(() => confirmed({ ...server, heads, receipts }, log)).toThrow(/Änderungskette/);
  });
  it('lehnt einen Beleg für weitere Veranstaltungen ab', () => {
    const log = fresh(owner);
    const create = plan([], [a], log)!;
    const receipts = { [create.operationId]: { [id]: 1, [bId]: 1 } };
    expect(() => confirmed({ ...server, receipts }, log)).toThrow(/bestätigung/);
  });
});

it('C07: die letzten fünf von sechs Wiederherstellungspunkten bleiben exportierbar', async () => {
  const values = new Map<string,string>();
  vi.stubGlobal('window', { localStorage: {
    getItem: (key:string) => values.get(key) ?? null,
    setItem: (key:string, value:string) => values.set(key, value),
  } });
  for (let index=1;index<=6;index++) {
    const doc=makeEvent('Probe '+index);
    const log=fresh(owner);
    plan([], [doc], log);
    checkpoint('Stand '+index,[doc],log);
  }
  const saved=checkpoints();
  expect(saved.map(p=>p.reason)).toEqual(['Stand 6','Stand 5','Stand 4','Stand 3','Stand 2']);
  for (const point of saved) {
    const file=await validatePortable(await pack(point.docs,point.log));
    expect(file.payload.documents).toEqual(point.docs);
    expect(file.payload.sync.pending).toEqual(point.log.pending);
  }
});
