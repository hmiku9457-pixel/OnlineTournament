import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
const target = process.env.DATABASE_URL;
if (!/^postgres(ql)?:\/\/postgres(:[^@]+)?@127\.0\.0\.1:[0-9]+\/tournament_ci$/.test(target))
  throw Error('Disposable PostgreSQL required');
const sql = (input) =>
  execFileSync('psql', [target, '-XAtq', '-v', 'ON_ERROR_STOP=1'], {
    input,
    encoding: 'utf8',
    stdio: 'pipe',
  }).trim();
const base = 'http://127.0.0.1:4175/';
const { url } = JSON.parse(readFileSync('supabase-public.json', 'utf8'));
const key = 'sb-' + new URL(url).hostname.split('.')[0] + '-auth-token';
const user = {
  id: '00000000-0000-4000-8000-000000000001',
  aud: 'authenticated',
  role: 'authenticated',
  email: 'online-smoke@example.invalid',
  app_metadata: {},
  user_metadata: {},
  created_at: '2026-01-01T00:00:00Z',
  is_anonymous: false,
};
const exp = Math.floor(Date.now() / 1000) + 3600;
const segment = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const accessToken =
  segment({ alg: 'HS256', typ: 'JWT' }) +
  '.' +
  segment({ sub: user.id, role: 'authenticated', exp }) +
  '.smoke';
const session = {
  access_token: accessToken,
  refresh_token: 'smoke-refresh',
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: exp,
  user,
};
sql("insert into auth.users(id) values ('" + user.id + "') on conflict do nothing");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ['--disable-gpu'],
});
const context = await browser.newContext();
let lose = false,
  commits = 0,
  latest,
  failed,
  unavailable = false;
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('dialog', (d) => d.accept());
page.setDefaultTimeout(12000);
try {
  async function connect(client) {
    await client.addInitScript(
      ({ key, session }) => localStorage.setItem(key, JSON.stringify(session)),
      { key, session },
    );
    await client.route('**/*', async (route) => {
      const req = route.request();
      if (req.url().startsWith(base)) return route.continue();
      if (!req.url().startsWith(url + '/')) return route.abort();
      const headers = {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': '*',
        'access-control-allow-methods': 'GET,POST,OPTIONS',
        'content-type': 'application/json',
      };
      const send = (data) => route.fulfill({ headers, body: JSON.stringify(data) });
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (req.url().endsWith('/user')) return send(user);
      if (!req.url().includes('/rpc/event_workspace_v2')) return send([]);
      if (client === context && unavailable)
        return route.fulfill({
          status: 503,
          headers,
          body: JSON.stringify({ message: 'Test outage' }),
        });
      const { p_action, p_body } = req.postDataJSON();
      assert.match(p_action, /^(claim|renew|read|release|commit)$/);
      const body = JSON.stringify(p_body).replaceAll("'", "''");
      try {
        latest = JSON.parse(
          sql(
            "set role authenticated; set request.jwt.claim.sub = '" +
              user.id +
              "';select public.event_workspace_v2('" +
              p_action +
              "','" +
              body +
              "'::jsonb)",
          ),
        );
      } catch (e) {
        if (p_action === 'claim' && e.stderr?.includes('LEASE_HELD'))
          return route.fulfill({
            status: 409,
            headers,
            body: JSON.stringify({ code: '55P03', message: 'LEASE_HELD' }),
          });
        failed = e;
        return route.abort();
      }
      if (p_action === 'commit') {
        commits++;
        if (lose) {
          lose = false;
          return route.abort();
        }
      }
      return send(latest);
    });
  }
  await connect(context);
  const wait = (mode) =>
    page.waitForFunction(
      (mode) => document.querySelector('.workspace-bar strong')?.textContent === mode,
      mode,
    );
  const create = async (name) => {
    await page.getByRole('button', { name: '+ Veranstaltung erstellen' }).click();
    await page.getByLabel('Veranstaltungsname').fill(name);
    await page.locator('.event-editor-save').click();
    await page.getByRole('heading', { name, exact: true }).first().waitFor();
  };
  await page.goto(base + '?workspace=cloud#/events');
  await wait('Online');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const duplicate = await context.newPage();
  await duplicate.goto(page.url());
  await duplicate.getByText(/bereits in einem anderen Tab/).waitFor({ timeout: 8000 });
  await duplicate.close();
  await context.setOffline(true);
  await page.getByText('Offline weiterarbeiten', { exact: true }).click();
  await wait('Offlinebetrieb');
  await create('Hallentag');
  await page.locator('.workspace-bar').getByText('1 ausstehend').waitFor();
  await page.reload();
  await wait('Offlinebetrieb');
  await page.getByRole('heading', { name: 'Hallentag', exact: true }).first().waitFor();
  await page.goto(base + '?workspace=cloud#/events');
  await create('Sonntag');
  await page.locator('.workspace-bar').getByText('2 ausstehend').waitFor();
  lose = true;
  await context.setOffline(false);
  await wait('Online');
  assert.equal(commits, 1);
  assert.equal(
    Number(
      sql("select count(*) from tournament_private.online_events where owner_id='" + user.id + "'"),
    ),
    2,
  );
  await page.waitForFunction(
    () => !document.querySelector('.workspace-bar').innerText.includes('ausstehend'),
  );
  await page.reload();
  await wait('Online');
  assert.equal(commits, 1);
  // A Supabase-only outage must allow explicit local continuation, even
  // when the browser still reports a working Internet connection.
  unavailable = true;
  await page.getByRole('button', { name: 'Abgleichen', exact: true }).click();
  await wait('Verbindung verloren');
  assert.equal(await page.evaluate(() => navigator.onLine), true);
  await page.getByText('Offline weiterarbeiten', { exact: true }).click();
  await wait('Offlinebetrieb');
  const rename = async (tab, name) => {
    await tab.getByRole('button', { name: 'Veranstaltung bearbeiten', exact: true }).click();
    await tab.getByLabel('Veranstaltungsname').fill(name);
    await tab.locator('.event-editor-save').click();
    await tab.getByRole('heading', { name, exact: true }).first().waitFor();
  };
  await rename(page, 'Sonntag lokal');
  await page.locator('.workspace-bar').getByText('1 ausstehend').waitFor();
  const eventId = new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('event');
  assert.match(eventId, /^[0-9a-f-]{36}$/);
  const peer = await browser.newContext();
  await connect(peer);
  const second = await peer.newPage();
  second.on('pageerror', (e) => errors.push(e.message));
  await second.goto(page.url());
  await second
    .locator('.workspace-bar strong')
    .getByText('Bearbeitung gesperrt', { exact: true })
    .waitFor();
  // Advance only this synthetic lease in the throwaway test database.
  sql(
    "update tournament_private.online_event_leases set expires_at=clock_timestamp()-interval '1 second' where event_id='" +
      eventId +
      "'",
  );
  await second.getByRole('button', { name: 'Abgleichen', exact: true }).click();
  await second.waitForFunction(
    () => document.querySelector('.workspace-bar strong')?.textContent === 'Online',
  );
  await rename(second, 'Sonntag Server');
  await second.waitForFunction(
    () => !document.querySelector('.workspace-bar').innerText.includes('ausstehend'),
  );
  assert.equal(commits, 2);
  await second.getByRole('button', { name: 'Freigeben und zurück' }).click();
  await second.waitForURL('**/#/online');
  await peer.close();
  unavailable = false;
  await page.getByRole('button', { name: 'Abgleichen', exact: true }).click();
  await wait('Abgleich erforderlich');
  assert.equal(commits, 2);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Alles sichern' }).click();
  const file = JSON.parse(readFileSync(await (await download).path(), 'utf8'));
  assert.equal(file.payload.sync.pending.length, 1);
  assert.equal(
    file.payload.documents.find((d) => d.book.id === eventId).event.name,
    'Sonntag lokal',
  );
  assert.equal(JSON.stringify(file).includes(accessToken), false);
  await page.getByRole('button', { name: 'Serverstand übernehmen' }).click();
  await wait('Online');
  await page.getByRole('heading', { name: 'Sonntag Server', exact: true }).first().waitFor();
  assert.equal(commits, 2);
  assert.deepEqual(errors, []);
  assert.ifError(failed);
  console.log(
    'Release browser + SQL: writer exclusion, cached restart, two offline events, lost reply, 503, lease takeover, two-browser conflict and recovery passed.',
  );
} catch (e) {
  console.log(page.url(), (await page.locator('body').innerText()).slice(0, 1000), errors);
  throw failed ?? e;
} finally {
  await browser.close();
}
