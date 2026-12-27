import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ['--no-sandbox', '--disable-gpu'],
});
const base = 'http://127.0.0.1:4173/';
const ctx = await browser.newContext();
const errors = [];
ctx.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)));
const p = await ctx.newPage();
const button = (name, page = p) => page.getByRole('button', { name, exact: true });
const tables = '.event-live-table.occupied';
const count = async (page, selector, n) =>
  page.waitForFunction(([s, k]) => document.querySelectorAll(s).length === k, [selector, n], {
    timeout: 8000,
  });
p.setDefaultTimeout(9000);
try {
  console.log('[scenario] EP1.7/1.8 / setup and projector');
  await p.goto(base + '#/events');
  await button('+ Veranstaltung erstellen').waitFor();
  const { id, t } = await p.evaluate(async () => {
    const { createMockTournamentAtomic, updateMockTournamentStatus } =
      await import('/src/services/mockTournamentStore.ts');
    const { saveEvent } = await import('/src/domain/eventStore.ts');
    const { createEventVenue } = await import('/src/domain/eventVenue.ts');
    const { activateEventControl, autoAssignEvent } = await import('/src/services/eventControl.ts');
    const { startFirstStage } = await import('/src/services/mockPhaseLifecycle.ts');
    const { flushPendingLocalTournamentWrites: flush } =
      await import('/src/services/localTournamentStorage.ts');
    const t = await createMockTournamentAtomic({
      name: 'Swiss 17',
      sport: 'table_tennis',
      discipline: 'SINGLES',
      tables: 2,
      minimumMatches: 1,
      estimatedDurationMinutes: 60,
      participantNames: ['Alpha', 'Beta', 'Gamma', 'Delta'],
      phases: [
        {
          type: 'SWISS',
          label: 'Swiss',
          entrantCount: 4,
          groupCount: 1,
          bestOf: 3,
          swissRounds: 3,
          knockoutBestOf: [],
        },
      ],
    });
    const e = await saveEvent(
      { name: 'Probe', members: [t.id], source: 'local', capacity: 2, venue: createEventVenue(2) },
      null,
    );
    startFirstStage(t);
    updateMockTournamentStatus(t.id, 'RUNNING');
    await flush();
    await activateEventControl(e);
    await autoAssignEvent(e.id);
    return { id: e.id, t: t.id };
  });
  const url = base + '#/events/schedule?event=' + id;
  await p.goto(url + '&view=hall');
  await p.locator('.event-live-queue').waitFor();
  await count(p, tables, 2);
  const screen = await ctx.newPage();
  await screen.goto(base + '#/live/event/' + id);
  await button('Hallenanzeige', screen).click();
  await count(screen, tables, 2);
  const single = await ctx.newPage();
  await single.goto(base + '#/live/' + t);
  await single.locator('.spectator-shell').waitFor();
  const initial = await single.locator('.spectator-shell').innerText();
  await ctx.setOffline(true);
  const quick = p.locator('.quick-score input');
  for (let n = 1; n >= 0; n--) {
    await p.locator(tables).first().click();
    await p.waitForFunction(() => document.activeElement?.matches('.quick-score input'));
    await quick.fill('7 -5');
    await quick.press('Enter');
    await p.locator('.quick-score [role=alert]').waitFor();
    await quick.fill('7 -5 10');
    await quick.press('Enter');
    await p.locator('.quick-score-preview').waitFor();
    assert.equal(await p.locator(tables).count(), n + 1, 'preview does not release the table');
    assert.equal(await screen.locator(tables).count(), n + 1);
    assert.ok((await p.locator('.quick-score-preview').innerText()).includes('11:7'));
    if (n === 1) {
      // Held Enter may not commit; a corrected preview is still non-binding.
      await quick.dispatchEvent('keydown', { key: 'Enter', repeat: true });
      await p.locator('.quick-score-preview').waitFor();
      await button('Ergebnis korrigieren').click();
      await p.waitForFunction(() => document.activeElement?.matches('.quick-score input'));
      await quick.fill('7 -5 10');
      await quick.press('Enter');
    }
    await quick.press('Enter');
    await count(p, tables, n);
    await count(screen, tables, n);
  }
  await single.waitForFunction(
    (old) => document.querySelector('.spectator-shell').innerText !== old,
    initial,
    { timeout: 5000 },
  );
  await ctx.setOffline(false);
  await button('Turnierleitung').click();
  await button('Abschlusskontrolle').click();
  const checks = '.control-approval-check';
  await count(p, checks, 2);
  assert.equal(await button('Verbindlich freigeben').count(), 0);
  await p
    .getByRole('button', { name: /Ergebnis von .* korrigieren/ })
    .first()
    .click();
  await quick.fill('-7 -9');
  await quick.press('Enter');
  await p.locator('.quick-score-preview').waitFor();
  await button('Endergebnis bestätigen').click();
  await count(p, checks, 2);
  await p.locator('.control-approval-sets').getByText('7:11 · 9:11', { exact: true }).waitFor();
  await p.locator(checks).first().click();
  await count(p, checks, 1);
  await p.goto(base + '#/tournaments/' + t + '/control');
  await button('Ergebnisse prüfen und freigeben').click();
  await count(p, checks, 1);
  const all = button('Alle Ergebnisse bestätigen');
  await all.click();
  const confirm = p.getByRole('dialog', { name: 'Alle Ergebnisse bestätigen?' });
  await confirm.waitFor();
  assert.ok((await confirm.innerText()).includes('1 noch offene Begegnung'));
  assert.ok((await confirm.innerText()).includes('nächste Schweizer Runde'));
  await confirm.getByRole('button', { name: 'Abbrechen' }).click();
  await count(p, checks, 1);
  await all.click();
  console.log('[scenario] EP1.7/1.8 / stale approval');
  // A changed result while the second confirmation is open invalidates the consent.
  await p.evaluate(async (id) => {
    const { getMockTournament } = await import('/src/services/mockTournamentStore.ts');
    const { getMockApprovalReviewMatches, getMockStoredResult, completeMockMatch } = await import('/src/services/mockRuntime.ts');
    const { flushPendingLocalTournamentWrites: flush } = await import('/src/services/localTournamentStorage.ts');
    const remaining = getMockApprovalReviewMatches(getMockTournament(id)).find(m => !getMockStoredResult(m.id)?.reviewConfirmed);
    completeMockMatch(remaining.id, [{number:1,sideAScore:11,sideBScore:1},{number:2,sideAScore:11,sideBScore:2}], 'FINISHED', true);
    await flush();
  }, t);
  await confirm.getByRole('button', { name: 'Verbindlich alle bestätigen' }).click();
  await p.locator('.control-approval-modal [role=alert]').getByText(/inzwischen geändert/).waitFor();
  await count(p, checks, 1);
  await all.click();
  await confirm.getByRole('button', { name: 'Verbindlich alle bestätigen' }).click();
  await count(p, checks, 0);
  await p.waitForFunction(async (id) => {
    const { getMockTournament } = await import('/src/services/mockTournamentStore.ts');
    const { getMockRuntimeMatches } = await import('/src/services/mockRuntime.ts');
    return getMockRuntimeMatches(getMockTournament(id)).some((m) => m.round === 'Runde 2');
  }, t);
  console.log('[scenario] EP1.7/1.8 / individual and bulk review');
  // Second round: finish isolated fixtures, then use event-wide bulk review.
  await p.evaluate(async (id) => {
    const { getMockTournament } = await import('/src/services/mockTournamentStore.ts');
    const { getMockRuntimeMatches, completeMockMatch } = await import('/src/services/mockRuntime.ts');
    const { flushPendingLocalTournamentWrites: flush } = await import('/src/services/localTournamentStorage.ts');
    const tournament = getMockTournament(id);
    getMockRuntimeMatches(tournament).filter(m => m.round === 'Runde 2').forEach(m =>
      completeMockMatch(m.id, [{number:1,sideAScore:11,sideBScore:7},{number:2,sideAScore:11,sideBScore:8}], 'FINISHED', true));
    await flush();
  }, t);
  await p.goto(url + '&view=hall');
  await button('Turnierleitung').click();
  await button('Abschlusskontrolle').click();
  await count(p, checks, 2);
  await all.click();
  await confirm.waitFor();
  assert.ok((await confirm.innerText()).includes('2 noch offene Begegnungen'));
  await confirm.getByRole('button', { name: 'Abbrechen' }).click();
  await count(p, checks, 2);
  await ctx.setOffline(true);
  await all.click();
  await confirm.getByRole('button', { name: 'Verbindlich alle bestätigen' }).click();
  await p.waitForFunction(async (id) => {
    const { getMockTournament } = await import('/src/services/mockTournamentStore.ts');
    const { getMockRuntimeMatches } = await import('/src/services/mockRuntime.ts');
    return getMockRuntimeMatches(getMockTournament(id)).some(m => m.round === 'Runde 3');
  }, t);
  await ctx.setOffline(false);
  await p.evaluate(async (id) => {
    const { getMockTournament } = await import('/src/services/mockTournamentStore.ts');
    const { getMockRuntimeMatches, completeMockMatch } = await import('/src/services/mockRuntime.ts');
    const { flushPendingLocalTournamentWrites: flush } = await import('/src/services/localTournamentStorage.ts');
    getMockRuntimeMatches(getMockTournament(id)).filter(m => m.round === 'Runde 3').forEach(m =>
      completeMockMatch(m.id, [{number:1,sideAScore:11,sideBScore:7},{number:2,sideAScore:11,sideBScore:8}], 'FINISHED', true));
    await flush();
  }, t);
  await p.goto(base + '#/tournaments/' + t + '/control');
  await button('Ergebnisse prüfen und freigeben').click();
  await all.click();
  await confirm.getByText(/gesamte Turnier/).waitFor();
  await confirm.getByRole('button', { name: 'Verbindlich alle bestätigen' }).click();
  await p.waitForFunction(async (id) => {
    const { getMockTournament } = await import('/src/services/mockTournamentStore.ts');
    return getMockTournament(id).status === 'FINISHED';
  }, t);
  await p.reload();
  await p.waitForFunction(async (id) => {
    const { getMockTournament } = await import('/src/services/mockTournamentStore.ts');
    const { getMockStageMatches, getMockStoredResult } = await import('/src/services/mockRuntime.ts');
    const tournament = getMockTournament(id);
    return tournament.status === 'FINISHED' && getMockStageMatches(tournament, tournament.stages[0])
      .every(m => getMockStoredResult(m.id)?.reviewConfirmed);
  }, t);
  console.log('[scenario] EP3 / championship lot, final review and recovery');
  const cup = await p.evaluate(async () => {
    const {createMockTournamentAtomic,updateMockTournamentStatus} = await import('/src/services/mockTournamentStore.ts');
    const {startFirstStage} = await import('/src/services/mockPhaseLifecycle.ts');
    const {getMockStageMatches,completeMockMatch} = await import('/src/services/mockRuntime.ts');
    const {flushPendingLocalTournamentWrites} = await import('/src/services/localTournamentStorage.ts');
    const entry = await createMockTournamentAtomic({
      name:'Siegerlos', sport:'table_tennis', discipline:'SINGLES', tables:2, minimumMatches:1,
      estimatedDurationMinutes:60, participantNames:['Anton','Ben','Clara','Dora'],
      phases:[{type:'GROUPS',label:'Gruppen',entrantCount:4,groupCount:2,bestOf:1,swissRounds:2,knockoutBestOf:[]}],
    });
    if (!startFirstStage(entry)) throw new Error('EP3 start');
    updateMockTournamentStatus(entry.id,'RUNNING');
    for (const match of getMockStageMatches(entry,entry.stages[0])) {
      completeMockMatch(match.id,[{number:1,sideAScore:11,sideBScore:5}]);
    }
    await flushPendingLocalTournamentWrites();
    return entry.id;
  });
  await p.goto(base + '#/tournaments/' + cup + '/control');
  await button('Losentscheid dokumentieren').click();
  assert.equal(await button('Ergebnisse prüfen und freigeben').count(), 0);
  assert.equal(await p.locator('#group-cutoff-method option').count(), 1);
  const choices = p.locator('.group-cutoff-choice label');
  assert.equal(await choices.count(), 2);
  const winner = await choices.last().innerText();
  await choices.last().locator('input').check();
  await p.locator('#group-cutoff-explanation').fill('Papierlos gezogen durch Turnierleitung');
  await button('Losentscheid bestätigen').click();
  await button('Ergebnisse prüfen und freigeben').waitFor();
  await p.evaluate(async () => (await import('/src/services/localTournamentStorage.ts')).flushPendingLocalTournamentWrites());
  await p.reload();
  await p.getByText('Siegerlos dokumentiert', {exact:true}).waitFor();
  await button('Ergebnisse prüfen und freigeben').click();
  await all.click();
  await confirm.getByRole('button', {name:'Verbindlich alle bestätigen'}).click();
  await p.waitForFunction(async ([id, name]) => {
    const {getMockTournament} = await import('/src/services/mockTournamentStore.ts');
    const {getMockFinalStandings} = await import('/src/services/mockParticipantProgress.ts');
    const current = getMockTournament(id);
    return current.status === 'FINISHED' && getMockFinalStandings(current)[0].name === name;
  }, [cup, winner.trim()]);
  assert.deepEqual(errors, []);
  console.log(
    'EP 1.7/1.8 browser passed: hall, offline projectors, explicit quick-score confirmation, correction, individual and bulk reviews',
  );
} catch (e) {
  console.error(
    errors,
    await p
      .locator('body')
      .innerText()
      .then((s) => s.slice(-1250)),
  );
  throw e;
} finally {
  await browser.close();
}
