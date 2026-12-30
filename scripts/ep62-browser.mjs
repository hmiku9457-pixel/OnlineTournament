import assert from 'node:assert/strict';

// Standalone local event. Never use an existing organizer workspace for this check.
export async function testEventRegistrations(browser, base) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  const page = await context.newPage();
  page.setDefaultTimeout(7500);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.goto(base + '/#/');
    await page.getByRole('main').getByRole('heading', { name: 'Turniere', exact: true }).waitFor();
    const id = await page.evaluate(async () => {
      const { createMockTournamentAtomic, getAllMockTournaments } =
        await import('/src/services/mockTournamentStore.ts');
      const { saveEvent } = await import('/src/domain/eventStore.ts');
      const { createEventVenue } = await import('/src/domain/eventVenue.ts');
      for (const name of ['Einzel Blau', 'Doppel Grün', 'Doppel Rot']) {
        const single = name.startsWith('Einzel');
        await createMockTournamentAtomic({
          name,
          sport: 'table_tennis',
          discipline: single ? 'SINGLES' : 'DOUBLES',
          tables: 2,
          minimumMatches: 1,
          estimatedDurationMinutes: 60,
          scheduledStart: '2030-10-24T09:00',
          participantNames: single
            ? ['Erik Ohne', 'Eva Ohne']
            : ['Alex ' + name + ' / Bernd ' + name, 'Claus ' + name + ' / Dana ' + name],
          phases: [
            {
              type: 'ROUND_ROBIN',
              label: 'Liga',
              bestOf: 3,
              entrantCount: 2,
              groupCount: 1,
              swissRounds: 1,
              knockoutBestOf: [],
            },
          ],
        });
      }
      return (
        await saveEvent(
          {
            name: 'Test Verwaltung',
            members: getAllMockTournaments().map((t) => t.id),
            source: 'local',
            capacity: 2,
            venue: createEventVenue(2),
          },
          null,
        )
      ).id;
    });
    await page.goto(base + '/#/events/schedule?event=' + id + '&view=participants');
    const panel = page.locator('.event-participants');
    const pick = async () =>
      panel.locator('.event-double-section select').selectOption({ label: 'Doppel Grün' });
    const btn = (name, root = panel) => root.getByRole('button', { name, exact: true });
    await pick();
    assert.equal(await panel.locator('.ep62-choice').count(), 0);
    for (const first of ['Anna', 'Ben', 'Carla']) {
      await btn('+ Teilnehmer anlegen').click();
      const dialog = page.getByRole('dialog', { name: 'Teilnehmer anlegen' });
      await dialog.getByLabel('Vorname').fill(first);
      await dialog.getByLabel('Nachname').fill('Test');
      await dialog.getByRole('checkbox', { name: /Doppel Grün/ }).check();
      await dialog.getByRole('checkbox', { name: /Einzel Blau/ }).check();
      await btn('Teilnehmer anlegen', dialog).click();
      await dialog.waitFor({ state: 'hidden' });
    }
    await page.reload();
    await pick();
    assert.equal(await panel.locator('.ep62-choice').count(), 3);
    assert.match(await panel.locator('header').first().innerText(), /3 Mehrfachmeldungen/);
    await btn('Doppelpartner zulosen').click();
    await panel.getByText('Verfügbare Spieler (1)', { exact: true }).waitFor();
    const pair = panel.locator('.event-double-pair').filter({ hasText: 'Test' });
    await btn('Auflösen', pair).click();
    const confirm = page.getByRole('dialog', { name: 'Doppel auflösen?' });
    await btn('Doppel auflösen', confirm).click();
    await panel.getByText('Verfügbare Spieler (3)', { exact: true }).waitFor();
    await panel.locator('.ep62-choice input').first().check();
    await panel.locator('.ep62-choice input').nth(1).check();
    await btn('Doppel bilden · 2/2').click();
    await pair.waitFor();
    await btn('Meldung Anna Test für Doppel Grün entfernen').click();
    const remove = page.getByRole('dialog', { name: 'Wettbewerbsmeldung entfernen?' });
    await btn('Meldung entfernen', remove).click();
    await panel.getByText('Verfügbare Spieler (2)', { exact: true }).waitFor();
    await panel.locator('.event-double-section select').selectOption({ label: 'Doppel Rot' });
    assert.equal(await panel.locator('.ep62-choice').count(), 0);
    // Equal names are never drawn automatically. An explicit confirmation
    // must bind both slots to separate people, including after reload.
    for (let i = 0; i < 2; i++) {
      await btn('+ Teilnehmer anlegen').click();
      const dialog = page.getByRole('dialog', { name: 'Teilnehmer anlegen' });
      await dialog.getByLabel('Vorname').fill('Robin');
      await dialog.getByLabel('Nachname').fill('Winter');
      await dialog.getByRole('checkbox', { name: /Doppel Rot/ }).check();
      await btn('Teilnehmer anlegen', dialog).click();
      await dialog.waitFor({ state: 'hidden' });
    }
    const check = btn('Robin Winter / Robin Winter als Doppel prüfen');
    const decision = page.getByRole('dialog', { name: 'Gleichnamige Doppelpartner prüfen' });
    await check.click();
    await btn('Abbrechen', decision).click();
    assert.equal(await panel.locator('.ep62-choice').count(), 0);
    await check.click();
    await btn('Zwei Personen bestätigen und Doppel bilden', decision).click();
    await check.waitFor({ state: 'hidden' });
    await page.reload();
    await panel.locator('.event-double-section select').selectOption({ label: 'Doppel Rot' });
    await panel.locator('.event-double-pair').filter({ hasText: 'Robin Winter · Robin Winter' }).waitFor();
    const distinct = await page.evaluate(async (id) => {
      const { events } = await import('/src/services/workspaceState.ts');
      const event = events().find(e => e.id === id);
      const rows = event.roster.filter(p => p.name === 'Robin Winter');
      return rows.length === 2 && rows[0].id !== rows[1].id && rows.every((p, i) =>
        p.keys.length === 1 && event.links[p.keys[0]].identity === p.id &&
        event.links[p.keys[0]].distinctIdentities.includes(rows[1-i].id));
    }, id);
    assert.ok(distinct);
    const startIssue = await page.evaluate(async () => {
      const { getAllMockTournaments } = await import('/src/services/mockTournamentStore.ts');
      const { getStageStartIssue } = await import('/src/services/mockPhaseLifecycle.ts');
      const t = getAllMockTournaments().find(t => t.name === 'Doppel Rot');
      return getStageStartIssue(t, t.stages[0]);
    });
    assert.equal(startIssue, null);
    await page.getByRole('button', { name: 'Turnierleitung', exact: true }).click();
    await btn('Kompakt', page).click();
    await page.reload();
    await page.locator('.ep62-compact').waitFor();
    assert.equal(await page.locator('.ep62-compact article').count(), 2);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}
