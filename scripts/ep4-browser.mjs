import assert from 'node:assert/strict';

export async function paperPrint(page) {
  console.log('[scenario] EP4 / all A4 formats');
  await page.getByRole('button', { name: 'Spielzettel drucken', exact: true }).click();
  const settings = page.locator('.slip-settings');
  const select = (name) => settings.getByRole('button', { name, exact: true }).click();
  assert.equal(await settings.locator('input[type=number]').count(), 0);
  for (const count of [4, 8]) {
    await select(count + ' Zettel');
    for (const sets of [3, 5, 7]) {
      await select('BO' + sets);
      const cuts = settings.getByLabel('Schnittlinien anzeigen');
      for (const draw of [false, true]) {
        await cuts.setChecked(draw);
        const preview = settings.locator('.slip-sheet');
        assert.equal(await preview.locator('.slip-form').count(), count);
        assert.equal(await preview.locator('tbody td').count(), count * 2 * sets);
        assert.equal(await preview.locator('tbody th').first().textContent(), 'Spieler A');
        assert.equal(await preview.evaluate((n) => n.classList.contains('with-cuts')), draw);
        await page.emulateMedia({ media: 'print' });
        const output = page.locator('.slip-output .slip-sheet');
        assert.equal(await output.innerHTML(), await preview.innerHTML());
        assert.ok(await output.isVisible());
        assert.ok(!(await settings.isVisible()));
        assert.ok(
          await output.evaluate((el) =>
            Array.from(el.querySelectorAll('.slip-cell')).every((cell) => {
              const rect = cell.getBoundingClientRect();
              return Array.from(cell.querySelectorAll('th,td,i,strong')).every((item) => {
                const b = item.getBoundingClientRect();
                return (
                  b.width > 0 &&
                  b.height > 0 &&
                  b.top >= rect.top &&
                  b.left >= rect.left &&
                  b.bottom <= rect.bottom &&
                  b.right <= rect.right &&
                  item.scrollWidth <= item.clientWidth + 1
                );
              });
            }),
          ),
          'All writing fields and labels inside each slip',
        );
        const pdf = await page.pdf({
          preferCSSPageSize: true,
          path: process.env.EP4_PRINT_DIR
            ? process.env.EP4_PRINT_DIR + '/' + count + '-' + sets + '.pdf'
            : undefined,
        });
        const data = pdf.toString('latin1');
        assert.equal(data.match(/\/Type\s*\/Page\b/g)?.length, 1, 'One page');
        const size = data.match(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)/);
        assert.ok(
          size && Math.abs(Number(size[1]) - 595) < 2 && Math.abs(Number(size[2]) - 842) < 2,
          'A4',
        );
        await page.emulateMedia({ media: 'screen' });
      }
    }
  }
  await select('Schließen');
  assert.equal(await page.locator('.slip-output').count(), 0);
}

export async function paperRecovery(p, base) {
  console.log('[scenario] EP4 / recovery without table, duplicate, abort and reload');
  const id = await p.evaluate(async () => {
    const { createMockTournamentAtomic, updateMockTournamentStatus } =
      await import('/src/services/mockTournamentStore.ts');
    const { startFirstStage } = await import('/src/services/mockPhaseLifecycle.ts');
    const { flushPendingLocalTournamentWrites: flush } =
      await import('/src/services/localTournamentStorage.ts');
    const t = await createMockTournamentAtomic({
      name: 'Papierprobe',
      sport: 'table_tennis',
      discipline: 'SINGLES',
      tables: 2,
      minimumMatches: 1,
      estimatedDurationMinutes: 60,
      participantNames: ['Ava', 'Bea', 'Cara', 'Dana'],
      phases: [
        {
          type: 'ROUND_ROBIN',
          label: 'Liga',
          entrantCount: 4,
          groupCount: 1,
          bestOf: 3,
          swissRounds: 3,
          knockoutBestOf: [],
        },
      ],
    });
    startFirstStage(t);
    updateMockTournamentStatus(t.id, 'RUNNING');
    await flush();
    return t.id;
  });
  await p.goto(base + '#/tournaments/' + id + '/control');
  await p.getByRole('button',{name:'Turnierleitung',exact:true}).click();
  const search = p.getByRole('textbox', { name: 'Spielnummer', exact: true });
  const modal = p.locator('.paper-result');
  const quick = modal.locator('.quick-score input');
  const find = async (number) => {
    await search.fill(number);
    await search.press('Enter');
  };
  await find('99999');
  await p.locator('.paper-lookup [role=alert]').waitFor();
  await find('#1');
  await modal.waitFor();
  assert.equal(await quick.count(), 0);
  await modal.getByText('Paarung geprüft – Ergebnis nachtragen').click();
  await quick.fill('7 -5 10');
  await quick.press('Enter');
  await quick.press('Enter');
  await modal.waitFor({ state: 'detached' });
  await p.waitForFunction(() => document.activeElement?.matches('.paper-lookup input'));
  await p.locator('.control-progress-details').getByText('Liga',{exact:true}).waitFor();
  await p.getByText('1/6 derzeit angesetzte Spiele abgeschlossen',{exact:true}).waitFor();
  await find('00001');
  await modal.getByText(/Gespeichert/).waitFor();
  assert.equal(await quick.count(), 0);
  await modal.getByText('Ergebnis korrigieren', { exact: true }).click();
  await quick.waitFor();
  await quick.press('Enter');
  await quick.press('Enter');
  await modal.getByText('Dieses Ergebnis ist bereits gespeichert.').waitFor();
  await modal.getByText('Schließen', { exact: true }).click();
  await p.evaluate(async (id) => {
    const { getMockTournament } = await import('/src/services/mockTournamentStore.ts');
    const { assignMockMatchToTable, getMockRuntimeMatches } =
      await import('/src/services/mockRuntime.ts');
    const { flushPendingLocalTournamentWrites: flush } =
      await import('/src/services/localTournamentStorage.ts');
    const t = getMockTournament(id),
      m = getMockRuntimeMatches(t).find((m) => m.matchNumber === '00002');
    if (!assignMockMatchToTable(t, m.id, 'Tisch 1')) throw Error('Zuweisung fehlgeschlagen');
    await flush();
  }, id);
  await find('2');
  await quick.fill('8 7');
  await quick.press('Enter');
  await p.evaluate(() => {
    const original = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (...args) {
      const tx = original.apply(this, args);
      if (args[1] === 'readwrite' && tx.objectStoreNames.contains('values')) {
        IDBDatabase.prototype.transaction = original;
        queueMicrotask(() => tx.abort());
      }
      return tx;
    };
  });
  await quick.press('Enter');
  await modal.locator('[role=alert]').waitFor();
  assert.equal(await quick.inputValue(), '8 7');
  await p.reload();
  await p.getByRole('button',{name:'Turnierleitung',exact:true}).click();
  await find('2');
  await quick.waitFor();
  assert.equal(await quick.inputValue(), '');
  await modal.getByText(/Tisch 1/).waitFor();
}
