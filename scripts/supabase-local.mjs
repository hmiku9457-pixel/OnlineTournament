import { createClient } from '@supabase/supabase-js';
import assert from 'node:assert/strict';
import { randomUUID as uuid } from 'node:crypto';

const client = () =>
  createClient('http://127.0.0.1:54321', process.env.LOCAL_TEST_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
const connection = () => ({ token: uuid(), device: uuid(), session: uuid() });
const rpc = (db, action, body) => db.rpc('event_workspace_v2', { p_action: action, p_body: body });
const ok = async (request) => {
  const { error, data } = await request;
  if (error) throw error;
  return data;
};
async function account() {
  const db = client();
  const { session } = await ok(
    db.auth.signUp({ email: uuid() + '@example.com', password: uuid() + 'Aa!' }),
  );
  assert.ok(session);
  return db;
}
const a = await account(),
  b = await account();
const ids = [uuid(), uuid()];
const operations = [
  {
    operationId: uuid(),
    changes: ids.map((id) => ({
      id,
      expected: 0,
      document: {
        book: {
          id,
          kind: 'EXPLICIT',
          members: [],
          active: [],
          numberingActive: false,
          nextMatchNumber: 1,
          assignments: [],
        },
        tournaments: [],
        control: null,
        event: {
          id,
          source: 'local',
          revision: 1,
          capacity: null,
          ownerId: null,
          members: [],
          name: 'Isolation',
        },
      },
    })),
  },
];
const body = { ...connection(), operations, ids };
const initial = await ok(rpc(a, 'commit', body));
assert.deepEqual(await ok(rpc(a, 'commit', body)), initial);
assert.deepEqual((await ok(rpc(b, 'read', body))).heads, {});
assert.ok((await rpc(client(), 'read', body)).error);
const generations = await ok(rpc(a, 'claim', body));
const peer = { ...body, ...connection() };
assert.equal((await rpc(a, 'claim', peer)).error?.code, '55P03');
const hashes = Object.fromEntries(ids.map((id) => [id, initial.heads[id].hash]));
const bad = {
  ...body,
  generations,
  hashes,
  operations: [
    {
      operationId: uuid(),
      changes: operations[0].changes.map((c, i) => ({ ...c, expected: i ? 0 : 1 })),
    },
  ],
};
assert.equal((await rpc(a, 'commit', bad)).error?.code, '40001');
assert.deepEqual((await ok(rpc(a, 'read', body))).heads, initial.heads);
await ok(
  rpc(a, 'release', {
    ...body,
    generations: Object.fromEntries(ids.map((id) => [id, generations[id] - 1])),
  }),
);
assert.equal((await rpc(a, 'claim', peer)).error?.code, '55P03');
await ok(rpc(a, 'release', { ...body, generations }));
await ok(rpc(a, 'claim', peer));
console.log(
  'Local Supabase Auth and PostgREST passed: account isolation, idempotency, atomic rejection and lease handover',
);
