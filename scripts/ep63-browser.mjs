import assert from 'node:assert/strict';

export async function projectionLayouts(browser, base) {
  console.log('[scenario] EP6.3 / live Swiss ranking, four groups and horizontal knockout');
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const page = await ctx.newPage(),
    errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  try {
    await page.goto(base + '#/events');
    await page.getByRole('button', { name: '+ Veranstaltung erstellen' }).waitFor();
    const ids = await page.evaluate(async () => {
      const { createMockTournamentAtomic, updateMockTournamentStatus } =
        await import('/src/services/mockTournamentStore.ts');
      const { startFirstStage } = await import('/src/services/mockPhaseLifecycle.ts');
      const { flushPendingLocalTournamentWrites: flush } =
        await import('/src/services/localTournamentStorage.ts');
      const { getMockRuntimeMatches, assignMockMatchToTable } =
        await import('/src/services/mockRuntime.ts');
      const ids = [];
      for (const [type, n, columns, rows] of [
        ['SWISS', 48, 2, 6],
        ['SWISS', 48, 6, 2],
        ['GROUPS', 32, 2, 6],
        ['KNOCKOUT', 16, 6, 2],
      ]) {
        const tables = columns * rows;
        const t = await createMockTournamentAtomic({
          name: 'Probe ' + type + ' ' + columns,
          sport: 'table_tennis',
          discipline: 'SINGLES',
          tables,
          minimumMatches: 1,
          estimatedDurationMinutes: 60,
          participantNames: Array.from({ length: n }, (_, i) => 'Spieler Test ' + (i + 1)),
          phases: [
            {
              type,
              label: 'Phase 1',
              entrantCount: n,
              groupCount: type === 'GROUPS' ? 4 : 1,
              bestOf: 3,
              swissRounds: 6,
              knockoutBestOf: type === 'KNOCKOUT' ? [3, 3, 3, 3] : [],
            },
          ],
          venueLayout: {
            columns,
            rows,
            cells: Array.from({ length: tables }, (_, i) => 'table:' + (i + 1)),
            deskDock: 'bottom',
          },
        });
        startFirstStage(t);
        const current = updateMockTournamentStatus(t.id, 'RUNNING');
        const first = getMockRuntimeMatches(current)[0];
        if (!first || !assignMockMatchToTable(current, first.id, 'Tisch 1'))
          throw Error('Test assignment failed');
        await flush();
        ids.push(t.id);
      }
      return ids;
    });
    for (const [i, id] of ids.entries()) {
      await page.goto(base + '#/live/' + id);
      await page.locator(i % 2 ? '.dashboard.wide' : '.dashboard.tall').waitFor();
      await page.locator('.tile.occupied').waitFor();
      await page.locator('.next-game').first().waitFor();
      const panel = await page.locator('.next-panel').boundingBox(),
        office = await page.locator('.hall-office').boundingBox();
      assert.ok(i % 2 ? panel.x >= office.x + office.width : panel.y >= office.y + office.height);
      const preview = await page.locator('.next-game').count();
      assert.ok(i % 2 ? preview >= 2 : preview === 2);
      assert.equal(await page.locator('.tile.occupied .tile-versus').innerText(), 'VS');
      assert.equal(await page.locator('.rotation-pill.active').count(), 1);
      if (i === 0) {
        assert.equal(await page.locator('.rank-range').innerText(), 'Plätze 1–20 / 48');
        assert.ok(await page.locator('.standing').getByText('SB', { exact: true }).count() > 0);
        assert.equal(await page.locator('.standing').getByText('BH', { exact: true }).count(), 0);
        assert.equal(await page.locator('.standing .table-row[data-rank]').count(), 48);
      } else if (i === 1) {
        assert.deepEqual(
          await page
            .locator('.wide-rank-column')
            .evaluateAll((cols) => cols.map((c) => c.querySelectorAll('[data-rank]').length)),
          [10, 10, 10, 10, 8],
        );
      } else if (i === 2) {
        assert.deepEqual(
          await page
            .locator('.group-standing')
            .evaluateAll((cols) => cols.map((c) => c.querySelectorAll('[data-rank]').length)),
          [8, 8, 8, 8],
        );
      } else {
        await page.locator('.round-overview').waitFor();
        assert.equal(await page.locator('.round-card').count(), 16);
        assert.equal(await page.locator('.third-match').count(), 1);
      }
      assert.deepEqual(
        await page
          .locator('.tile-body,.next-game,.table-row,.round-card')
          .evaluateAll((nodes) =>
            nodes
              .filter(
                (n) => n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + 1,
              )
              .map((n) => n.className),
          ),
        [],
      );
    }
    await readingStops(page, ids);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
}

// Advance the projector's frame clock without changing application time or
// waiting through several minutes of reading stops on every CI invocation.
async function readingStops(page, ids) {
  const result = await page.evaluate(async (ids) => {
    const { createDisplay } = await import('/src/components/beamer/display.js');
    const { projectionData } = await import('/src/services/projectionData.ts');
    const { getMockTournament } = await import('/src/services/mockTournamentStore.ts');
    const ts = ids.map(getMockTournament);
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;inset:0';
    document.body.append(host);
    const real = window.requestAnimationFrame;
    let next;
    const results = [];
    try {
      window.requestAnimationFrame = (cb) => {
        next = cb;
        return 0;
      };
      for (const [t, count] of [
        [ts[0], 21],
        [ts[0], 40],
        [ts[0], 48],
        [ts[1], 48],
      ]) {
        const model = {
          ...projectionData({
            name: t.name,
            ids,
            competitions: [t, ts[3]],
            layout: t.venueLayout,
            entries: new Map(),
            blocked: new Set(),
            upcoming: [],
            valid: true,
          }),
          extras: [],
        };
        // Vary the length of the Swiss field, keeping the same viewport and row height.
        model.tables[0].players = model.tables[0].players.slice(0, count);
        const display = createDisplay(host, () => {});
        try {
          display.update(model, false);
          const start = performance.now(),
            root = host.shadowRoot;
          const ranges = new Set(),
            pages = new Set();
          let prevX, prevY;
          for (let i = 0; i < 190; i++) {
            next(start + 1000 * i);
            const range = root.querySelector('.rank-range')?.textContent;
            const active = root.querySelector('.rotation-pill.active')?.textContent;
            if (active) pages.add(active.split(' · ')[0]);
            // A confirmed change must preserve the reading interval.
            if (i % 11 === 5) display.update({ ...model, name: t.name + ' ' + i }, false);
            if (range && range === root.querySelector('.rank-range')?.textContent) {
              const viewport =
                root.querySelector('.wide-rank-columns') ?? root.querySelector('.table-scroll');
              if (
                viewport &&
                (i === 0 || (viewport.scrollLeft === prevX && viewport.scrollTop === prevY))
              ) {
                ranges.add(range);
                if (
                  viewport.classList.contains('table-scroll') &&
                  range.endsWith('–' + count + ' / ' + count)
                ) {
                  const rows = viewport.querySelectorAll('[data-rank]');
                  const bottom = rows[rows.length - 1].getBoundingClientRect().bottom;
                  if (Math.abs(viewport.getBoundingClientRect().bottom - bottom) > 1)
                    throw Error('Last participant must align with the bottom of the table');
                }
              }
              prevX = viewport?.scrollLeft;
              prevY = viewport?.scrollTop;
            }
          }
          results.push([[...ranges], [...pages]]);
        } finally {
          display.destroy();
        }
      }
    } finally {
      window.requestAnimationFrame = real;
      host.remove();
    }
    return results;
  }, ids);
  assert.deepEqual(result, [
    [
      ['Plätze 1–20 / 21', 'Plätze 2–21 / 21'],
      ['Probe SWISS 2', 'Probe KNOCKOUT 6'],
    ],
    [
      ['Plätze 1–20 / 40', 'Plätze 21–40 / 40'],
      ['Probe SWISS 2', 'Probe KNOCKOUT 6'],
    ],
    [
      ['Plätze 1–20 / 48', 'Plätze 21–40 / 48', 'Plätze 29–48 / 48'],
      ['Probe SWISS 2', 'Probe KNOCKOUT 6'],
    ],
    [
      ['Plätze 1–30 / 48', 'Plätze 11–40 / 48', 'Plätze 21–48 / 48'],
      ['Probe SWISS 6', 'Probe KNOCKOUT 6'],
    ],
  ]);
}
