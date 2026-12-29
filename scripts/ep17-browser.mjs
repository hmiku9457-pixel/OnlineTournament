import {projectionLayouts} from './ep63-browser.mjs';
import {paperPrint,paperRecovery} from './ep4-browser.mjs';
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
  page.waitForFunction(([s, k]) => (document.querySelector('.beamer-host')?.shadowRoot ?? document).querySelectorAll(s).length === k, [selector, n], {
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
  await p.goto(url + "&view=hall");
  await p.locator(".active-hall").waitFor();
  assert.equal(await p.locator(".active-table").count(),2);
  assert.equal(await p.locator(".event-live-queue,.quick-score").count(),0);
  await p.goto(url + '&view=control');
  await p.locator('.event-live-queue').waitFor();
  await count(p, tables, 2);
  await paperPrint(p);
  const screen = await ctx.newPage();
  await screen.goto(base + '#/live/event/' + id);
  await screen.getByRole('heading',{name:/^Hallenplan/}).waitFor();
  await count(screen, tables, 2);
  assert.equal(await screen.getByRole('heading',{name:'Zeitplan',exact:true}).count(),0);
  await screen.getByRole('heading',{name:'Nächste Spiele',exact:true}).waitFor();
  await screen.getByText('Keine nächsten Spiele',{exact:true}).waitFor();
  await screen.getByRole('heading',{name:'Turnierfortschritt',exact:true}).waitFor();
  assert.equal(await screen.locator('.standing .table-row[data-rank]').count(),4);
  // Keep the director's compact table font out of the projected hall.
  const projectedTable = screen.locator('.projection-hall .event-live-table.occupied').first();
  assert.ok(await projectedTable.evaluate((table) => {
    const title = getComputedStyle(table.querySelector('.tile-head strong')).fontSize;
    const names = [...table.querySelectorAll('.tile-side')];
    return names.length === 2 && names.every((name) => getComputedStyle(name).fontSize === title);
  }));
  assert.equal(await screen.locator('.ep-clock,.paper-lookup,.quick-score,.projection-sport progress').count(),0);
  assert.equal(await p.locator('.event-live-table.occupied .ep-clock').count(),2);
  await button('Kompakt').click()
  assert.equal(await p.locator('.ep62-game').count(),2)
  assert.equal(await p.locator('.ep-floor .quick-score input').count(),0)
  await p.locator('.ep62-game').first().press('Enter')
  await p.locator('dialog .quick-score input').waitFor()
  await p.keyboard.press('Escape')
  await p.locator('dialog .quick-score input').waitFor({state:'hidden'})
  await button('Kartenansicht').click();
  assert.equal(await p.locator('.ep-floor .quick-score input').count(),2);
  assert.equal(await p.locator('.ep-floor .current-set-entry-row input').count(),2);
  await p.getByRole('button',{name:'Hallenplan darstellen'}).click();
  await count(p,tables,2);
  const single = await ctx.newPage();
  await single.goto(base + '#/live/' + t);
  await single.locator('.spectator-shell').waitFor();
  const initial = await single.locator('.projection-sport').innerText();
  const number=await p.locator(tables).first().locator('small').filter({hasText:/^#/}).innerText();
  const search=p.getByRole('textbox',{name:'Spielnummer',exact:true});
  await search.fill(number.split(' ')[0]);
  await search.press('Enter');
  await p.locator('.paper-result .quick-score input').waitFor();
  await p.locator('.paper-result').getByText('Schließen').click();
  await ctx.setOffline(true);
  await screen.getByText(/Verbindung unterbrochen/).waitFor({timeout:5000});
  await count(screen,tables,2);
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
    if(n===1) {
      // Hold a real transaction in front of the result, so the pending state is observable.
      await p.evaluate(async()=>{
        const db=await new Promise((ok,fail)=>{
          const request=indexedDB.open('online-tournament:workspace:v2');
          request.onsuccess=()=>ok(request.result);
          request.onerror=()=>fail(request.error);
        });
        const tx=db.transaction(['values'],'readwrite');
        let hold=true;
        const read=()=>{if(hold)tx.objectStore('values').get('probe').onsuccess=read;};
        read();
        window.releaseTestWrite=()=>{hold=false;db.close();};
      });
    }
    await quick.press('Enter');
    if(n===1){
      assert.equal(await p.getByText('Ergebnis wird gespeichert …').count(),0);
      await p.getByText('Ergebnis wird gespeichert …').waitFor();
      assert.equal(await p.locator(tables).count(),2);
      assert.equal(await screen.locator(tables).count(),2);
      await p.evaluate(()=>window.releaseTestWrite());
    }
    await count(p, tables, n);
    await count(screen, tables, n);
  }
  await single.waitForFunction(
    (old) => document.querySelector('.beamer-host').shadowRoot.querySelector('.projection-sport').innerText !== old,
    initial,
    { timeout: 5000 },
  );
  await ctx.setOffline(false);
  await screen.getByText(/Lokale Anzeige/).waitFor({timeout:5000});
  await screen.locator('#offlineBanner').waitFor({state:'hidden',timeout:5000});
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
  await p.goto(url + '&view=control');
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
  const createCup = (groups=2) => p.evaluate(async groups => {
    const {createMockTournamentAtomic,updateMockTournamentStatus} = await import('/src/services/mockTournamentStore.ts');
    const {startFirstStage} = await import('/src/services/mockPhaseLifecycle.ts');
    const {getMockStageMatches,completeMockMatch} = await import('/src/services/mockRuntime.ts');
    const {flushPendingLocalTournamentWrites} = await import('/src/services/localTournamentStorage.ts');
    const entry = await createMockTournamentAtomic({
      name:'Siegerlos', sport:'table_tennis', discipline:'SINGLES', tables:2, minimumMatches:1,
      estimatedDurationMinutes:60, participantNames:['Anton','Ben','Clara','Dora','Emma','Felix'].slice(0,groups*2),
      phases:[{type:'GROUPS',label:'Gruppen',entrantCount:groups*2,groupCount:groups,bestOf:1,swissRounds:2,knockoutBestOf:[]}],
    });
    if (!startFirstStage(entry)) throw new Error('EP3 start');
    updateMockTournamentStatus(entry.id,'RUNNING');
    for (const match of getMockStageMatches(entry,entry.stages[0])) {
      completeMockMatch(match.id,[{number:1,sideAScore:11,sideBScore:5}]);
    }
    await flushPendingLocalTournamentWrites();
    return entry.id;
  },groups);
  const cup = await createCup();
  await p.goto(base + '#/tournaments/' + cup + '/control');
  await button('Entscheidungsverfahren wählen').click();
  assert.equal(await button('Ergebnisse prüfen und freigeben').count(), 0);
  assert.equal(await p.locator('#group-cutoff-method option').count(), 3);
  assert.equal(await p.locator('#group-cutoff-method').inputValue(), 'LOT');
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
  console.log('[scenario] EP3.1 / choose SET, reset, change BO, reload, play, review');
  const sportCup = await createCup();
  await p.goto(base + '#/tournaments/' + sportCup + '/control');
  await button('Entscheidungsverfahren wählen').click();
  await p.locator('#group-cutoff-method').selectOption('SET');
  await button('Entscheidung ansetzen').click();
  await button('Entscheidung zurücksetzen').click();
  await button('Entscheidungsverfahren wählen').click();
  await p.locator('#group-cutoff-method').selectOption('MATCH');
  await p.locator('#tie-format').selectOption('3');
  await button('Entscheidung ansetzen').click();
  await button('Entscheidung zurücksetzen').waitFor();
  await p.evaluate(async () => (await import('/src/services/localTournamentStorage.ts')).flushPendingLocalTournamentWrites());
  await p.reload();
  await button('Turnierleitung').click();
  await button('Zuweisen').first().click();
  await button('Tisch 1').first().click();
  await p.locator('.overview-table-card.busy').first().click();
  await quick.fill('7 -5 9');
  await quick.press('Enter');
  await p.locator('.quick-score-preview').waitFor();
  await quick.press('Enter');
  await button('Ergebnisse prüfen und freigeben').click();
  await count(p, checks, 3);
  await all.click();
  await confirm.getByRole('button', {name:'Verbindlich alle bestätigen'}).click();
  await p.waitForFunction(async id => {
    const {getMockTournament} = await import('/src/services/mockTournamentStore.ts');
    const {getTieMatches} = await import('/src/services/mockRuntime.ts');
    const {getMockConfirmedFinalStandings} = await import('/src/services/mockParticipantProgress.ts');
    const current = getMockTournament(id);
    const [game] = getTieMatches(current,current.stages[0]);
    return current.status === 'FINISHED' && game.bestOf===3 && game.sets.length===3 &&
      getMockConfirmedFinalStandings(current)[0].name === game.sideA;
  },sportCup);
  console.log('[scenario] EP3.1 / three groups, league table and event hall');
  const league=await createCup(3);
  await p.goto(base+'#/tournaments/'+league+'/control');
  await button('Entscheidungsverfahren wählen').click();
  assert.deepEqual(await p.locator('#group-cutoff-method option').evaluateAll(nodes=>nodes.map(o=>o.value)),['LOT','LEAGUE']);
  await p.locator('#group-cutoff-method').selectOption('LEAGUE');
  await button('Entscheidung ansetzen').click();
  await p.getByText('Gruppen · 0 von 3 Spielen abgeschlossen',{exact:true}).waitFor();
  const hall=await p.evaluate(async id=>{
    const {saveEvent} = await import('/src/domain/eventStore.ts');
    const {createEventVenue} = await import('/src/domain/eventVenue.ts');
    const {activateEventControl,autoAssignEvent} = await import('/src/services/eventControl.ts');
    const {flushPendingLocalTournamentWrites:flush} = await import('/src/services/localTournamentStorage.ts');
    await flush();
    const event=await saveEvent({name:'Entscheidungsrunde',members:[id],source:'local',capacity:2,venue:createEventVenue(2)},null);
    await activateEventControl(event);
    await autoAssignEvent(event.id);
    await flush();
    return event.id;
  },league);
  await p.goto(base+'#/events/schedule?event='+hall+'&view=control');
  await count(p,tables,1);
  await p.locator(tables).first().click();
  await quick.fill('7');
  await quick.press('Enter');
  await p.locator('.quick-score-preview').waitFor();
  await quick.press('Enter');
  await count(p,tables,0);
  await single.goto(base+'#/live/'+league);
  await single.getByText('Gruppen · 1 von 3 Spielen abgeschlossen',{exact:true}).waitFor({timeout:5000});
  console.log('[scenario] EP3.1 / vacant semifinal in director and spectator brackets');
  const knockout = await p.evaluate(async () => {
    const {createMockTournamentAtomic,updateMockTournamentStatus} = await import('/src/services/mockTournamentStore.ts');
    const {startFirstStage} = await import('/src/services/mockPhaseLifecycle.ts');
    const {getMockStageMatches,completeMockMatch,withdrawMockParticipant} = await import('/src/services/mockRuntime.ts');
    const {flushPendingLocalTournamentWrites:flush} = await import('/src/services/localTournamentStorage.ts');
    const t = await createMockTournamentAtomic({
      name:'Doppelrückzug',sport:'table_tennis',discipline:'SINGLES',tables:2,minimumMatches:1,estimatedDurationMinutes:60,
      participantNames:['Anton','Ben','Clara','Dora'],
      phases:[{type:'KNOCKOUT',label:'Endrunde',entrantCount:4,groupCount:1,bestOf:1,swissRounds:2,knockoutBestOf:[1,1]}],
    });
    startFirstStage(t);
    updateMockTournamentStatus(t.id,'RUNNING');
    const [left,right]=getMockStageMatches(t,t.stages[0]);
    completeMockMatch(right.id,[{number:1,sideAScore:11,sideBScore:5}]);
    for(const n of [left.sideA,left.sideB]) { withdrawMockParticipant(t,n); await flush(); }
    return t.id;
  });
  await p.goto(base+'#/tournaments/'+knockout+'/control');
  await button('Turnierverlauf').click();
  await single.goto(base+'#/live/'+knockout);
  for(const view of [p,single]){
    await view.getByText('Entscheidend für Platz 1 und 2',{exact:true}).waitFor({timeout:5000});
    assert.equal(await view.getByText('Beidseitiger Rückzug · Kein Sieger',{exact:true}).count(),1);
    assert.equal(await view.getByText('Entfällt',{exact:true}).count(),2);
    assert.equal(await view.getByText('Freilos',{exact:true}).count(),0);
  }
  await paperRecovery(p,base);
  await hallSwitch(browser,base);
  await projectionLayouts(browser,base);
  assert.deepEqual(errors, []);
  console.log(
    'EP 1.7–3.1 browser passed: hall, offline projectors, result correction, reviews, lot, deciding game, league and KO withdrawals',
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
async function hallSwitch(browser, base) {
  console.log(
    '[scenario] EP6.1 / hall draft, activation, locking and projection',
  );
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  const button = (name) => p.getByRole('button', { name, exact: true });
  p.setDefaultTimeout(9000);
  try {
    await p.goto(base + '#/events');
    await button('+ Veranstaltung erstellen').waitFor();
    const { id } = await p.evaluate(async () => {
      const { createMockTournamentAtomic, updateMockTournamentStatus } =
        await import('/src/services/mockTournamentStore.ts');
      const { saveEvent } = await import('/src/domain/eventStore.ts');
      const { createEventVenue } = await import('/src/domain/eventVenue.ts');

      const { startFirstStage } =
        await import('/src/services/mockPhaseLifecycle.ts');
      const { flushPendingLocalTournamentWrites: flush } =
        await import('/src/services/localTournamentStorage.ts');
      const t = await createMockTournamentAtomic({
        name: 'Hallenwechsel',
        sport: 'table_tennis',
        discipline: 'SINGLES',
        tables: 2,
        minimumMatches: 1,
        estimatedDurationMinutes: 60,
        participantNames: Array.from(
          { length: 16 },
          (_, i) => 'Test Spieler ' + (i + 1),
        ),
        phases: [
          {
            type: 'KNOCKOUT',
            label: 'Endrunde',
            entrantCount: 16,
            groupCount: 1,
            bestOf: 3,
            swissRounds: 3,
            knockoutBestOf: [3, 3, 3, 3],
          },
        ],
      });
      const e = await saveEvent(
        {
          name: 'Probe',
          members: [t.id],
          source: 'local',
          capacity: 8,
          venue: createEventVenue(8),
        },
        null,
      );
      startFirstStage(t);
      updateMockTournamentStatus(t.id, 'RUNNING');
      await flush();

      return { id: e.id };
    });
    const url = base + '#/events/schedule?event=' + id;

    await p.goto(url + '&view=control');
    await p.locator('.event-live-queue').waitFor();

    assert.equal(await button('Automatisch zuweisen').isDisabled(), true);
    await p.goto(url + '&view=hall');
    await button('Hallenplan bearbeiten').click();
    await p.getByLabel('Anzahl physischer Tische').fill('6');
    await button('Tischanzahl übernehmen').click();
    await button('Entwurf speichern').click();
    await button('Hallenplan übernehmen').waitFor();
    assert.equal(await p.locator('.active-table').count(), 8);
    await p.reload();
    await button('Hallenplan übernehmen').click();
    await button('Übernehmen').click();
    await count(p, '.active-table', 6);
    await p.goto(url + '&view=control');
    await p.locator('.event-live-queue').waitFor();
    await count(p, '.event-live-table', 6);
    await p.getByRole('button', { name: /Leitung aktivieren/ }).click();
    await button('Kartenansicht').click();
    await button('Tisch sperren').first().click();
    await button('Tisch entsperren').first().click();
    await count(p, '.overview-table-card', 6);

    await count(p, '.overview-table-card.busy', 0);
    await count(p, '.table-free .table-lock-button:not(:disabled)', 6);
    assert.equal(await button('Tisch entsperren').count(), 0);
    const screen = await ctx.newPage();
    await screen.goto(base + '#/live/event/' + id);
    await count(screen, '.projection-hall .event-live-table', 6);
    // All four rounds of this 16-player draw fit on one projection.
    await screen.locator('.bracket').waitFor();
    assert.deepEqual(await screen.locator('.bracket-rounds span').allTextContents(),
      ['Achtelfinale','Viertelfinale','Halbfinale','Finale']);
    assert.deepEqual(await screen.locator('.match-card:not(.third-match)').evaluateAll(cards=>{
      const columns=new Map();
      for(const node of cards)columns.set(node.style.left,(columns.get(node.style.left)??0)+1);
      return [...columns.values()];
    }),[8,4,2,1]);
    await count(screen,'.third-match',1);
    await count(screen,'.bracket-lines path',14);
    await screen.locator('.dashboard.tall').waitFor();
    const first=await screen.locator('#nextRange').innerText();
    assert.match(first,/^1(–2)? \/ 8$/);
    await screen.waitForFunction(old=>document.querySelector('.beamer-host').shadowRoot.getElementById('nextRange').textContent!==old,first,{timeout:8500});
    assert.equal(await screen.locator('.bracket-rounds span').count(),4);
    await screen.reload();
    await screen.locator('.dashboard.tall').waitFor({timeout:5000});
    await count(screen,'.projection-hall .event-live-table',6);
    assert.equal(await screen.getByLabel('Hallenlayout der Zuschaueransicht').count(),0);
  } finally {
    await ctx.close();
  }
}
