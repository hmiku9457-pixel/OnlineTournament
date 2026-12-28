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
const context = await browser.newContext({ viewport: { width: 1440, height: 1080 } });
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
  async function connect(client,serverBase=base,serverUrl=url,faults={}) {
    const key='sb-'+new URL(serverUrl).hostname.split('.')[0]+'-auth-token';
    if (client !== context)
      await client.addInitScript(
        ({ key, session }) => localStorage.setItem(key, JSON.stringify(session)),
        { key, session },
      );
    await client.route('**/*', async (route) => {
      const req = route.request();
      if (req.url().startsWith(serverBase)) return route.continue();
      if (!req.url().startsWith(serverUrl + '/')) return route.abort();
      const headers = {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': '*',
        'access-control-allow-methods': 'GET,POST,OPTIONS',
        'content-type': 'application/json',
      };
      const send = (data) => route.fulfill({ headers, body: JSON.stringify(data) });
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (req.url().includes('/auth/v1/token?')) return send(session);
      if (req.url().includes('/auth/v1/logout')) return route.fulfill({ status: 204, headers });
      if (req.url().endsWith('/user')) return send(user);
      if (!req.url().includes('/rpc/event_workspace_v2')) return send([]);
      if ((client === context && unavailable) || (faults.rejectCommit && req.postDataJSON().p_action === 'commit'))
        return route.fulfill({
          status: 503,
          headers,
          body: JSON.stringify({ message: 'Test outage' }),
        });
      const { p_action, p_body } = req.postDataJSON();
      assert.match(p_action, /^(claim|renew|read|release|commit)$/);
      const body = JSON.stringify(p_body).replaceAll("'", "''");
      let response;
      try {
        response = JSON.parse(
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
        console.error('SQL error',p_action,String(e.stderr).slice(0,350));
        failed = e;
        return route.abort();
      }
      // Drop only the response after the database has accepted the handover.
      if (p_action === 'release' && p_body.handover && faults.dropHandover) {
        faults.dropHandover = false;
        return route.abort();
      }
      if (p_action === 'commit') {
        commits++;
        if (lose) {
          lose = false;
          return route.abort();
        }
      }
      if (p_action === 'commit' || p_action === 'read') latest = response;
      return send(response);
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
    assert.equal(await page.getByLabel('Speicherart').count(), 0);
    await page.getByLabel('Veranstaltungsname').fill(name);
    await page.locator('.event-editor-save').click();
    await page.getByRole('heading', { name, exact: true }).first().waitFor();
  };
  await page.goto(base + '#/events');
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await create('Gasttag');
  assert.equal(commits, 0);
  assert.equal(await page.locator('.workspace-bar').count(), 0);
  assert.equal(await page.getByRole('link', { name: 'Online-Turniere', exact: true }).count(), 0);
  const login = async () => {
    await page.goto(base + '#/login');
    await page.locator('#email').fill(user.email);
    await page.locator('#password').fill('synthetic-test-password');
    await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
    await wait('Online');
    await page.getByRole('heading', { name: 'Mein Konto' }).waitFor();
  };
  await login();
  await page.goto(base + '#/events');
  await page.locator('.device-entry').getByText('Gasttag', { exact: true }).waitFor();
  assert.equal(commits, 0, 'login never uploads guest data without consent');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.getByText('Offline-Neustart noch nicht bereit').waitFor({ state: 'hidden' });
  const duplicate = await context.newPage();
  await duplicate.goto(page.url());
  await duplicate.getByText(/bereits in einem anderen Tab/).waitFor({ timeout: 8000 });
  await duplicate.close();
  console.log('[scenario] offline / outage over modal');
  // A modal opened by the application must not cover the outage decision.
  await page.evaluate(() => {
    const d = document.createElement('dialog');
    d.id = 'open-before-outage';
    document.body.appendChild(d);
    d.showModal();
  });
  await context.setOffline(true);
  await page.getByText('Offline weiterarbeiten', { exact: true }).click();
  await page
    .locator('.workspace-confirm .primary')
    .getByText('Lokal fortfahren', { exact: true })
    .click();
  await wait('Offlinebetrieb');
  await page.evaluate(() => {
    const dialog = document.querySelector('#open-before-outage');
    if (!dialog.open) throw Error('Existing dialog unexpectedly dismissed');
    dialog.close();
    dialog.remove();
  });
  await create('Hallentag');
  await page.locator('.workspace-bar').getByText('1 ausstehend').waitFor();
  await page.reload();
  await wait('Offlinebetrieb');
  await page.getByRole('heading', { name: 'Hallentag', exact: true }).first().waitFor();
  await page.goto(base + '#/events');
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
  console.log('[scenario] offline / 503 and local continuation');
  // A Supabase-only outage must allow explicit local continuation, even
  // when the browser still reports a working Internet connection.
  unavailable = true;
  await page.getByRole('button', { name: 'Abgleichen', exact: true }).click();
  await wait('Verbindung verloren');
  assert.equal(await page.evaluate(() => navigator.onLine), true);
  await page.getByText('Offline weiterarbeiten', { exact: true }).click();
  await page
    .locator('.workspace-confirm .primary')
    .getByText('Lokal fortfahren', { exact: true })
    .click();
  await wait('Offlinebetrieb');
  const rename = async (tab, name) => {
    await tab.getByRole('button',{name:'Veranstaltungsaktionen'}).click();
    await tab.getByRole('button', { name: 'Veranstaltung bearbeiten', exact: true }).click();
    await tab.getByLabel('Veranstaltungsname').fill(name);
    await tab.locator('.event-editor-save').click();
    await tab.getByRole('heading', { name, exact: true }).first().waitFor();
  };
  await rename(page, 'Sonntag lokal');
  await page.locator('.workspace-bar').getByText('1 ausstehend').waitFor();
  const eventId = new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('event');
  assert.match(eventId, /^[0-9a-f-]{36}$/);
  const conflictUrl = page.url();
  await page.goto(base + '#/events');
  await page.getByRole('link', { name: 'Hallentag öffnen' }).click();
  await rename(page, 'Hallentag offline');
  await page.locator('.workspace-bar').getByText('2 ausstehend').waitFor();
  await page.goto(conflictUrl);
  await page.getByRole('heading', { name: 'Sonntag lokal', exact: true }).first().waitFor();
  const peer = await browser.newContext();
  await connect(peer);
  const second = await peer.newPage();
  second.on('pageerror', (e) => errors.push(e.message));
  await second.goto(page.url());
  await second
    .locator('.workspace-bar strong')
    .getByText('Bearbeitung gesperrt', { exact: true })
    .waitFor();
  await second.getByRole('button', { name: 'Veranstaltung ansehen' }).click();
  await second.locator('.workspace-bar strong').getByText('Lesemodus').waitFor();
  await second.getByRole('heading', { name: 'Sonntag', exact: true }).first().waitFor();
  await second.getByRole('button',{name:'Veranstaltungsaktionen'}).click();
  await second.getByRole('button', { name: 'Veranstaltung bearbeiten', exact: true }).click();
  assert.equal(await second.locator('.event-editor-save').count(), 0);
  await second.getByRole('button', { name: 'Hallenplan', exact: true }).click();
  assert.equal(
    await second
      .getByRole('button', { name: 'Hallenplan', exact: true })
      .getAttribute('aria-pressed'),
    'true',
  );
  await second.getByRole('button', { name: 'Zeitplanung', exact: true }).click();
  console.log('[scenario] offline / lease takeover');
  // Advance only this synthetic lease in the throwaway test database.
  sql(
    "update tournament_private.online_event_leases set expires_at=clock_timestamp()-interval '1 second' where event_id='" +
      eventId +
      "'",
  );
  await second.getByRole('button', { name: 'Bearbeitung übernehmen', exact: true }).click();
  await second.waitForFunction(
    () => document.querySelector('.workspace-bar strong')?.textContent === 'Online',
  );
  await rename(second, 'Sonntag Server');
  await second.waitForFunction(
    () => !document.querySelector('.workspace-bar').innerText.includes('ausstehend'),
  );
  assert.equal(commits, 2);
  await second.getByRole("button",{name:"Sicherung und Bearbeitung"}).click();
  await second.getByRole('button', { name: 'Bearbeitung freigeben' }).click();
  await second.waitForURL('**/#/');
  await peer.close();
  unavailable = false;
  await page.getByRole('button', { name: 'Abgleichen', exact: true }).click();
  await wait('Abgleich erforderlich');
  assert.ok(
    Object.values(latest.heads).some((h) => h.document?.event?.name === 'Hallentag offline'),
  );
  assert.equal(latest.heads[eventId].document.event.name, 'Sonntag Server');
  assert.equal(commits, 3);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Sicherung und Bearbeitung' }).click();
  await page.getByRole('button', { name: 'Alles sichern' }).click();
  const file = JSON.parse(readFileSync(await (await download).path(), 'utf8'));
  assert.equal(file.payload.sync.pending.length, 1);
  assert.equal(
    file.payload.documents.find((d) => d.book.id === eventId).event.name,
    'Sonntag lokal',
  );
  assert.equal(JSON.stringify(file).includes(accessToken), false);
  await page.getByRole('button', { name: 'Offline weiterarbeiten', exact: true }).click();
  await page.locator('.workspace-confirm .primary').click();
  await wait('Offlinebetrieb');
  await rename(page, 'Sonntag weiterhin lokal');
  await page.locator('.workspace-bar').getByText('2 ausstehend').waitFor();
  assert.equal(commits, 3);
  await page.getByRole('button', { name: 'Serverstand übernehmen' }).click();
  await page
    .locator('.workspace-confirm .primary')
    .getByText('Stand übernehmen', { exact: true })
    .click();
  await wait('Online');
  await page.getByRole('heading', { name: 'Sonntag Server', exact: true }).first().waitFor();
  assert.equal(commits, 3);
  await page.goto(base + '#/events');
  const device = page.locator('.device-entry');
  await device.getByRole('button', { name: 'Ins Konto übernehmen' }).click();
  await page
    .locator('.workspace-confirm .primary')
    .getByText('Bestätigen', { exact: true })
    .click();
  await page.getByRole('heading', { name: 'Gasttag', exact: true }).first().waitFor();
  await page.waitForFunction(
    () =>
      document.querySelector('.workspace-bar strong')?.textContent === 'Online' &&
      !document.querySelector('.workspace-bar').innerText.includes('ausstehend'),
  );
  assert.equal(commits, 4);
  await page.goto(base + '#/events');
  await page.getByRole('link', { name: 'Gasttag öffnen' }).waitFor();
  assert.equal(await device.count(), 0);
  await page.goto(base + '#/login');
  await page.getByRole('button', { name: 'Abmelden' }).click();
  await page.locator('#email').waitFor();
  await page.goto(base + '#/events');
  await page.getByRole('link', { name: 'Gasttag öffnen' }).waitFor();
  assert.equal(
    await page.locator('.event-overview-card').count(),
    1,
    'logout hides private events',
  );
  await login();
  await page.goto(base + '#/events');
  await page.getByRole('link', { name: 'Sonntag Server öffnen' }).waitFor();
  await page.getByRole('link', { name: 'Gasttag öffnen' }).waitFor();
  assert.equal(await page.locator('.event-overview-card').count(), 3);
  assert.equal(await device.count(), 0);
  assert.equal(commits, 4, 'no duplicate adoption on re-login');
  await page.goto(base + '#/online');
  await page.waitForURL('**/#/');
  await page.getByRole('heading', { name: 'Turniere', exact: true }).waitFor();
  console.log('[scenario] offline / production wizard');
  // Real release wizard + disposable authenticated SQL. No storage selector or
  // workspace query parameter, including after reload and old bookmarks.
  await page.goto(base + '#/events');
  await page.getByRole('link', { name: 'Sonntag Server öffnen' }).click();
  await page.getByRole('button', { name: '+ Turnier erstellen' }).click();
  const next = () => page.locator('.wizard-continue-button').click();
  await page.locator('#name').fill('Kontoliga');
  await page.locator('#tournament-date').click();
  await page.locator('.calendar-picker-dialog input[aria-label="Jahr"]').fill('2030');
  await page.locator('.calendar-picker-dialog select[aria-label="Monat"]').selectOption('10');
  await page.locator('.calendar-picker-day').filter({ hasText: /^21$/ }).click();
  await page.locator('#sport').selectOption('table_tennis');
  assert.equal(await page.locator('#discipline').inputValue(), 'SINGLES');
  await page
    .getByRole('group', { name: 'Gewünschte Mindestspiele pro Teilnehmer (Pflichtfeld)' })
    .getByRole('button', { name: '4', exact: true })
    .click();
  await next();
  await page.waitForSelector('.participant-step');

  for (const [first, last] of [
    ['Ada', 'Lovelace'],
    ['Grace', 'Hopper'],
    ['Alan', 'Turing'],
    ['Linus', 'Torvalds'],
  ]) {
    await page.locator('#participant-first').fill(first);
    await page.locator('#participant-last').fill(last);
    await page.getByRole('button', { name: 'Spieler hinzufügen' }).click();
  }
  assert.equal(await page.locator('.participant-roster-row').count(), 4);
  await next();
  await page.locator('.format-step').waitFor();
  await next();
  await page.getByRole('button', { name: '+ Jeder gegen jeden' }).click();
  await next();
  await page.locator('.wizard-create-button').waitFor();
  assert.equal(await page.getByRole('group', { name: 'Speicherort' }).count(), 0);
  await page.locator('.wizard-create-button').click();
  await page.waitForURL(/#\/events\/schedule/);
  await page.waitForFunction(
    () =>
      document.querySelector('.workspace-bar strong')?.textContent === 'Online' &&
      !document.querySelector('.workspace-bar').innerText.includes('ausstehend'),
  );
  assert.equal(commits, 5);
  assert.equal(latest.heads[eventId].document.book.members.length, 1);
  await page.goto(base + '#/');
  await page.reload();
  await wait('Online');
  const card = page.locator('.dashboard-tournament-card').filter({ hasText: 'Kontoliga' });
  await card.getByText('Synchronisiert', { exact: true }).waitFor();
  await card.getByRole('link', { name: 'Turnierleitung öffnen' }).click();
  await page.waitForURL(/#\/tournaments\/[^/]+\/control/);
  assert.equal(new URL(page.url()).search, '');
  await wait('Online');
  console.log('[scenario] offline / EP2 rehearsal');
  const {rehearsal}=await import('./ep2-browser.mjs');
  await rehearsal({browser,connect,sql});
  assert.deepEqual(errors, []);
  assert.ifError(failed);
  console.log(
    'Release browser + SQL: automatic account selection, guest adoption, logout isolation, wizard, writer exclusion, cached restart, two offline events, lost reply, 503, lease takeover, two-browser conflict and recovery passed.',
  );
} catch (e) {
  console.log(page.url(), (await page.locator('body').innerText()).slice(0, 1000), errors);
  throw failed ?? e;
} finally {
  await browser.close();
}
