import styles from './screen.css?inline';
/**
 * DOM measurements, card placement and reading stops for one display.
 * The shadow root isolates projector sizes from the director's dense CSS.
 * All competition data is projected by projectionData.ts. Text from that
 * model must pass through e() or textContent before entering the DOM.
 * @param {HTMLElement} host
 * @param {(id:string|undefined)=>void} onCompetition
 */
export function createDisplay(host, onCompetition) {
  const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>${styles}</style><div id="screen" class="screen" aria-label="Turnieranzeige">
    <div class="screen-header"><h1 id="screenTitle" class="screen-title"></h1><div style="display:flex;gap:.55em;align-items:center"><span class="offline hidden" id="offlineBanner"></span><span id="clock" class="clock"></span></div></div>
    <div class="dashboard" id="dashboard">
      <section class="dash-card hall"><div class="dash-heading"><h2>Hallenplan</h2><small id="hallInfo"></small></div><div class="hall-content" id="hallContent"><div class="hall-field" id="hallField"></div><section class="next-panel" aria-label="Nächste Spiele"><div class="next-heading"><h3>Nächste Spiele</h3><span class="next-range" id="nextRange"></span></div><div class="next-games" id="nextGames"></div></section></div></section>

      <section class="dash-card progress projection-sport"><div class="dash-heading"><h2>Turnierfortschritt</h2><small id="progressSummary"></small></div><div id="progressBody" class="progress-body"></div><div class="progress-footer" id="progressFooter"><div id="pageNote" class="rotation-nav" aria-label="Wettbewerbsrotation"></div><span class="rotation-count hidden" id="rotationCount"></span><div class="meter" id="meter"><span id="pageMeter"></span></div><span id="waitText"></span></div></section>
    </div>
   </div>`;
  const $ = (id) => root.getElementById(id);
  const settings = () => ({ static: 30, read: 15, speed: 1.5 });
  let model,
    signature = '',
    pages = [],
    activePage = 0,
    pageElapsed = 0,
    pageDuration = 30,
    activeTrackers = [],
    W,
    H,
    F,
    G,
    P,
    inner,
    layout,
    hallGeom,
    tileChoice;
  let nextQueue = [],
    nextPage = 0,
    nextElapsed = 0,
    nextCapacity = 1;
  const canvas = document.createElement('canvas'),
    ctx = canvas.getContext('2d');
  const e = (s) =>
    String(s ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const measure = (s, fs, weight = 650) => {
    ctx.font = weight + ' ' + fs + 'px system-ui, sans-serif';
    return ctx.measureText(s).width;
  };
  const isDoubles = (c) => c.discipline === 'double';
  function renderName(p, maxWidth, fs) {
    if (!p || !p.length) return 'Noch offen';
    return p
      .map((n) => {
        let text = measure(n.full, fs) <= maxWidth ? n.full : n.short;
        return '<span title="' + e(n.full) + '">' + e(text) + '</span>';
      })
      .join('');
  }

  function setScreenSize() {
    W = host.clientWidth;
    H = host.clientHeight;
    F = clamp(Math.min(W / 1920, H / 1080) * 23, 12, 46);
    G = Math.max(5, Math.round(F * 0.45));
    P = G;
    inner = Math.max(3, Math.round(F * 0.28));
    const el = $('screen');
    Object.assign(el.style, { width: W + 'px', height: H + 'px' });
    for (const [k, v] of Object.entries({
      '--font': F,
      '--gap': G,
      '--pad': P,
      '--inner': inner,
      '--radius': Math.max(3, F * 0.28),
      '--head-height': F * 1.95,
    }))
      el.style.setProperty(k, v + 'px');

    $('screenTitle').textContent = model.name;
  }
  function getHall() {
    const { columns: cols = 1, rows = 1, deskDock: dock = 'none' } = model.layout ?? {};
    const side = dock === 'left' || dock === 'right',
      office = dock === 'top' || dock === 'bottom';
    return {
      cols,
      rows,
      side,
      office,
      dock,
      fullCols: cols + (side ? 0.42 : 0),
      fullRows: rows + (office ? 0.45 : 0),
    };
  }
  function chooseTile(w, h) {
    const tc = hallGeom,
      availW = Math.max(1, w - inner * 2 - 3),
      availH = Math.max(1, h - inner * 2 - 3);
    const tg = Math.max(2, F * 0.23),
      gapW = (tc.cols - 1 + (tc.side ? 1 : 0)) * tg,
      gapH = (tc.rows - 1 + (tc.office ? 1 : 0)) * tg;
    const tw = Math.max(1, (availW - gapW) / tc.fullCols),
      maxH = Math.max(1, (availH - gapH) / tc.fullRows);
    const hasDouble = model.comps.some(isDoubles);
    let best = null;
    for (const strategy of hasDouble ? ['stack', 'inline'] : ['stack']) {
      const inline = strategy === 'inline',
        textW = tw / (hasDouble ? (inline ? 14.8 : 9.1) : 8.6);
      const maxFont = Math.min(textW, F * 1.25, maxH / (hasDouble ? (inline ? 5.7 : 8.35) : 5.5));
      const neededH = Math.min(
        maxH,
        Math.max(maxFont * (hasDouble ? (inline ? 5.95 : 8.7) : 5.85), F * 3.1),
      );
      const ratio = tw / neededH,
        name = ratio > 1.28 ? 'Horizontal' : ratio < 0.82 ? 'Vertikal' : 'Quadratisch';
      let score = maxFont + (inline ? -0.02 : 0) * F;
      if (!best || score > best.score)
        best = { name, ratio, tw, th: neededH, font: Math.max(1, maxFont), score, gap: tg, inline };
    }
    return best;
  }
  function setLayout() {
    hallGeom = getHall();
    const d = $('dashboard'),
      dw = d.clientWidth,
      dh = d.clientHeight,
      tc = hallGeom;
    layout = tc.cols > tc.rows * 1.12 ? 'wide' : 'tall';
    let best = null;
    if (layout === 'wide') {
      const ceiling = Math.max(F * 5, dh * 0.52);
      const limit = Math.max(F * 4.4, Math.min(ceiling, dh - F * 10));
      const nextSpace = Math.round(
        Math.min(dw * 0.3, Math.max(F * 11.7, Math.min(F * 15, dw * 0.2))),
      );
      $('hallContent').style.setProperty('--next-space', nextSpace + 'px');
      const initial = chooseTile(dw - nextSpace, limit - F * 2.15);
      const need =
        initial.th * tc.fullRows +
        initial.gap * (tc.rows - 1 + (tc.office ? 1 : 0)) +
        inner * 2 +
        F * 2.15 +
        5;
      const top = Math.max(F * 4.4, Math.min(limit, need));
      d.className = 'dashboard wide';
      d.style.gridTemplateColumns = 'minmax(0,1fr)';
      d.style.gridTemplateRows = top + 'px minmax(0,1fr)';
    } else {
      const minLeft = Math.min(dw * 0.43, Math.max(F * 9.5, tc.fullCols * F * 5.7));
      const maxLeft = Math.max(minLeft, Math.min(dw * 0.58, dw - F * 15 - G));
      for (let left = minLeft; left <= maxLeft + F * 0.23; left += F * 0.45) {
        left = Math.min(left, maxLeft);
        const tile = chooseTile(left, dh - F * 2.15),
          pw = dw - left - G;
        const score =
          tile.score * 1.42 + Math.min(1, pw / (F * 47)) * F * 0.77 - (left / dw) * F * 0.85;
        if (!best || score > best.score) best = { left, score };
        if (left === maxLeft) break;
      }
      const nextSpace = Math.round(Math.min(dh * 0.16, F * 6.05));
      $('hallContent').style.setProperty('--next-space', nextSpace + 'px');
      d.className = 'dashboard tall';
      d.style.gridTemplateColumns = Math.round(best.left) + 'px minmax(0,1fr)';
      d.style.gridTemplateRows = 'minmax(0,1fr)';
    }
    void d.offsetHeight;
    tileChoice = chooseTile($('hallField').clientWidth, $('hallField').clientHeight);
  }
  function tileSide(names, c, t, fs) {
    const inline = isDoubles(c) && t.inline;
    return (
      '<div class="tile-side ' +
      (isDoubles(c) ? (inline ? 'duo-inline' : 'duo') : '') +
      '">' +
      (inline
        ? names
            .map((n) => renderName([n], (t.tw - fs * 2.25) / 2, fs))
            .join('<span class="partner-join" aria-hidden="true">+</span>')
        : renderName(names, t.tw - fs * 1.15, fs)) +
      '</div>'
    );
  }

  function renderHall() {
    const tc = hallGeom,
      t = tileChoice,
      fs = Math.max(2, t.font),
      hall = model.hall;
    const entries = hall?.filter((x) => x.number) ?? [];
    $('hallInfo').textContent = !model.valid
      ? 'Belegung ungeklärt'
      : hall
        ? entries.filter((x) => x.game).length + ' / ' + entries.length + ' belegt'
        : '';
    if (!hall) {
      $('hallField').innerHTML = '<div class="empty">Kein Hallenplan verfügbar</div>';
      return;
    }
    const tracks = Array(tc.cols).fill(t.tw + 'px'),
      rowTracks = Array(tc.rows).fill(t.th + 'px');
    const left = tc.dock === 'left',
      top = tc.dock === 'top';
    if (tc.side) tracks.splice(left ? 0 : tracks.length, 0, t.tw * 0.42 + 'px');
    if (tc.office) rowTracks.splice(top ? 0 : rowTracks.length, 0, t.th * 0.45 + 'px');
    let html =
      '<div class="hall-grid projection-hall" style="grid-template-columns:' +
      tracks.join(' ') +
      ';grid-template-rows:' +
      rowTracks.join(' ') +
      ';--tile-gap:' +
      t.gap +
      'px">';
    const desk = (pos) =>
      '<div class="hall-office ' +
      (tc.side ? 'side' : '') +
      '" style="' +
      pos +
      ';font-size:' +
      Math.min(F * 0.86, t.font) +
      'px">Turnierleitung</div>';
    if (tc.office) html += desk('grid-column:1 / -1;grid-row:' + (top ? 1 : rowTracks.length));
    if (tc.side) html += desk('grid-row:1 / -1;grid-column:' + (left ? 1 : tracks.length));
    for (const [i, entry] of hall.entries()) {
      const pos =
        'grid-column:' +
        ((i % tc.cols) + 1 + Number(left)) +
        ';grid-row:' +
        (Math.floor(i / tc.cols) + 1 + Number(top));
      if (entry.cell === 'desk') {
        html += desk(pos);
        continue;
      }
      if (!entry.number) continue;
      const game = entry.game,
        c = game?.c,
        assigned = game?.assigned,
        locked = entry.blocked;
      const label = !model.valid
        ? 'Unbekannt'
        : game
          ? assigned
            ? 'Zugewiesen'
            : 'Läuft'
          : locked
            ? 'Gesperrt'
            : 'Frei';
      const color = !model.valid
        ? '#526779'
        : game
          ? assigned
            ? '#92400e'
            : '#166534'
          : locked
            ? '#991b1b'
            : '#526779';
      const body = game
        ? '<div class="tile-meta"><span class="tile-comp">' +
          e(c.name) +
          '</span> · ' +
          e(game.phase) +
          '</div>' +
          tileSide(game.a, c, t, fs) +
          '<div class="tile-versus"><span>VS</span></div>' +
          tileSide(game.b, c, t, fs)
        : '<div class="tile-empty ' + (locked ? 'locked' : '') + '">' + label + '</div>';
      html +=
        '<article class="tile event-live-table ' +
        (game ? 'occupied' : locked ? 'blocked' : 'free') +
        (assigned ? ' assigned' : '') +
        '" data-table="' +
        entry.number +
        '" style="' +
        pos +
        ';font-size:' +
        fs +
        'px;--state:' +
        color +
        ';--competition:' +
        e(c?.color ?? '#526779') +
        '"><div class="tile-head"><strong>Tisch ' +
        entry.number +
        '</strong><span>' +
        label +
        '</span></div><div class="tile-body">' +
        body +
        '</div></article>';
    }
    $('hallField').innerHTML = html + '</div>';
    // Verify the actual rendered names and metadata against the card dimensions.
    // Uniform reduction keeps every card the same size and prevents double names
    // from overlapping its header. The format is still governed by the hall.
    const tiles = Array.from($('hallField').querySelectorAll('.tile'));
    const overflows = () =>
      tiles.some((tile) => {
        const box = tile.querySelector('.tile-body'),
          head = tile.querySelector('.tile-head'),
          br = box.getBoundingClientRect();
        return (
          head.scrollWidth > head.clientWidth + 1 ||
          box.scrollHeight > box.clientHeight + 1 ||
          Array.from(box.children).some((x) => {
            const r = x.getBoundingClientRect();
            return (
              r.top < br.top - 1 || r.bottom > br.bottom + 1 || x.scrollWidth > x.clientWidth + 1
            );
          })
        );
      });
    for (let j = 0; j < 20 && overflows(); j++) {
      t.font *= 0.93;
      for (const tile of tiles) tile.style.fontSize = Math.max(2, t.font) + 'px';
    }
  }
  function prepareNext() {
    const old = nextQueue[nextPage * nextCapacity],
      oldElapsed = nextElapsed;
    nextQueue = model.upcoming;
    const box = $('nextGames'),
      gap = inner * 0.65,
      w = box.clientWidth,
      h = box.clientHeight;
    const hasDouble = nextQueue.some((m) => isDoubles(m.c));
    // One row under a tall hall; a single column alongside a wide hall. Width
    // and height are measured in actual projection pixels, not browser zoom.
    nextCapacity =
      layout === 'tall'
        ? w >= F * (hasDouble ? 18.4 : 15.7) + gap
          ? 2
          : 1
        : Math.max(1, Math.floor((h + gap) / (F * (hasDouble ? 4.65 : 3.85) + gap)));

    const oldIndex = old ? nextQueue.findIndex((m) => m.c.id === old.c.id && m.id === old.id) : -1;
    nextPage = oldIndex >= 0 ? Math.floor(oldIndex / nextCapacity) : 0;
    nextElapsed = oldIndex >= 0 ? oldElapsed : 0;
    renderNext();
  }
  function renderNext() {
    const box = $('nextGames'),
      range = $('nextRange'),
      count = nextQueue.length;
    const capacity = nextCapacity,
      start = nextPage * capacity,
      end = Math.min(count, start + capacity);
    if (!count) {
      range.textContent = '';
      box.style.gridTemplateColumns = '1fr';
      box.style.gridTemplateRows = '1fr';
      box.innerHTML = '<div class="next-empty">Keine nächsten Spiele</div>';
      return;
    }
    range.textContent = (end === start + 1 ? String(end) : start + 1 + '–' + end) + ' / ' + count;
    const cols = layout === 'tall' ? Math.min(capacity, count) : 1,
      rows = layout === 'wide' ? capacity : 1,
      gap = inner * 0.65;
    box.style.gridTemplateColumns = 'repeat(' + cols + ',minmax(0,1fr))';
    box.style.gridTemplateRows = 'repeat(' + rows + ',minmax(0,1fr))';
    const cw = (box.clientWidth - (cols - 1) * gap) / cols,
      ch = (box.clientHeight - (rows - 1) * gap) / rows;
    let fs = Math.max(2, Math.min(F * 0.86, cw / 8.6, ch / 5.15));
    // Give doubles a single partner line if both names fit at the same size;
    // otherwise keep the two partner lines grouped. Use a uniform font across
    // the current block, and test the rendered content before shrinking.
    function html(m) {
      const max = cw - fs * 1.6;
      function side(p) {
        let inline =
          isDoubles(m.c) && p.every((n) => measure(n.short, fs, 740) < (max - fs * 1.15) / 2);
        return (
          '<div class="tile-side ' +
          (isDoubles(m.c) ? (inline ? 'duo-inline' : 'duo') : '') +
          '">' +
          (inline
            ? p
                .map((n) => renderName([n], (max - fs * 1.15) / 2, fs))
                .join('<span class="partner-join" aria-hidden="true">+</span>')
            : renderName(p, max, fs)) +
          '</div>'
        );
      }
      return (
        '<article class="next-game" style="--competition:' +
        e(m.c.color) +
        ';font-size:' +
        fs +
        'px"><div class="tile-meta"><span class="tile-comp">' +
        e(m.c.name) +
        '</span> · ' +
        e(m.phase) +
        '</div>' +
        side(m.a) +
        '<div class="tile-versus"><span>VS</span></div>' +
        side(m.b) +
        '</article>'
      );
    }
    const block = nextQueue.slice(start, end);
    const overflows = () =>
      Array.from(box.children).some(
        (card) =>
          card.scrollHeight > card.clientHeight + 1 ||
          card.scrollWidth > card.clientWidth + 1 ||
          Array.from(card.children).some(
            (x) =>
              x.scrollWidth > x.clientWidth + 1 ||
              x.getBoundingClientRect().top < card.getBoundingClientRect().top - 1 ||
              x.getBoundingClientRect().bottom > card.getBoundingClientRect().bottom + 1,
          ),
      );
    box.innerHTML = block.map(html).join('');
    for (let i = 0; i < 18 && overflows(); i++) {
      fs *= 0.94;
      box.innerHTML = block.map(html).join('');
    }
  }
  function tableSpecs(item, fs) {
    const p = item.players,
      n = p.length,
      cols = [
        {
          key: 'rank',
          label: 'Pl.',
          w: Math.max(fs * 1.7, measure(String(n), fs, 800) + fs * 0.35),
        },
        { key: 'name', label: 'Spieler', w: fs * 7.7 },
      ];
    const stats = [
      ['p', 'Sp.', (x) => x.played],
      [
        'sn',
        item.sets ? 'S:N' : 'S:U:N',
        (x) => (item.sets ? x.wins + ':' + x.losses : x.wins + ':' + x.draws + ':' + x.losses),
      ],
      ...(item.swiss ? [['bh', 'BH', (x) => x.buchholz]] : []),
      item.sets ? ['sets', 'Sätze', (x) => x.sets] : ['pts', 'Pkt.', (x) => x.points],
      ['balls', item.sets ? 'Bälle' : 'Tore', (x) => x.balls],
    ];
    for (const [key, label, fn] of stats) {
      const mx = Math.max(
        measure(label, fs * 0.79, 750),
        ...p.map((x) => measure(String(fn(x)), fs, 650)),
      );
      cols.push({ key, label, fn, w: Math.max(fs * 1.24, mx) + fs * 0.58 });
    }
    const maxShort = Math.max(...p.flatMap((x) => x.name.map((n) => measure(n.short, fs, 650))));
    const maxFull = Math.max(...p.flatMap((x) => x.name.map((n) => measure(n.full, fs, 650))));
    cols[1].w = clamp(maxShort + fs * 0.45, fs * 8.6, fs * 14.5);
    const total = cols.reduce((sum, c) => sum + c.w, 0) + fs * 2.0;
    return {
      cols,
      maxShort,
      min: total,
      ideal: total + Math.min(fs * 5, Math.max(0, maxFull - cols[1].w)),
      line: Math.ceil(fs * (isDoubles(item.c) ? 2.92 : 1.79)),
      header: Math.ceil(fs * 6.1) + 4,
    };
  }
  function longStanding(item) {
    return item.swiss || item.players.length > 8;
  }
  // Side-by-side full-height tables of the same kind share one semantic column
  // grid. Keep each table's own value functions; only unify column dimensions.
  function harmonizeStandingSpecs(items, specs, fs, includeShort = false) {
    const groups = new Map();
    items.forEach((item, i) => {
      if (!includeShort && !longStanding(item)) return;
      const key = specs[i].cols.map((c) => c.key).join('|');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(i);
    });
    for (const indices of groups.values()) {
      if (indices.length < 2) continue;
      const widths = specs[indices[0]].cols.map((_, k) =>
        Math.max(...indices.map((i) => specs[i].cols[k].w)),
      );
      const idealExtra = Math.max(...indices.map((i) => specs[i].ideal - specs[i].min));
      const min = widths.reduce((a, b) => a + b, 0) + fs * 2.0;
      for (const i of indices) {
        specs[i].cols.forEach((c, k) => (c.w = widths[k]));
        specs[i].min = min;
        specs[i].ideal = min + idealExtra;
      }
    }
  }
  // Aim for a complete Swiss ranking of up to 20 places when it has a
  // full-height column. Compact the row spacing before reducing type size.
  const SWISS_TALL_TARGET = 20;
  function swissCompactLine(item, fs) {
    return Math.ceil(fs * (isDoubles(item.c) ? 2.48 : 1.24)) + 1 + Math.ceil(Math.max(2, fs * 0.1));
  }
  function planTables(items, w, h, allowFallback = false) {
    let best = null,
      fs = F * 1.0;
    const len = items.length;
    for (const factor of [
      1.32,
      1.22,
      1.12,
      1.04,
      0.98,
      0.92,
      0.86,
      0.8,
      ...(allowFallback ? [0.72, 0.64, 0.54, 0.44, 0.34] : []),
    ]) {
      fs = F * factor;
      const specs = items.map((x) => tableSpecs(x, fs));
      if (layout === 'tall') harmonizeStandingSpecs(items, specs, fs);
      const minH = specs.map(
        (s, i) =>
          s.header +
          s.line *
            (items[i].swiss || items[i].players.length > 8
              ? Math.min(allowFallback && factor < 0.76 ? 1 : 3, items[i].players.length)
              : items[i].players.length),
      );
      const idealH = specs.map((s, i) => s.header + s.line * items[i].players.length);
      const distribute = (mins, ideals, total) => {
        const rem = Math.max(0, total - mins.reduce((a, b) => a + b, 0)),
          needs = ideals.map((v, i) => Math.max(1, v - mins[i])),
          sum = needs.reduce((a, b) => a + b, 0);
        return mins.map((m, i) => m + (rem * needs[i]) / sum);
      };
      for (let cols = 1; cols <= Math.min(len, Math.floor(w / (fs * 11))); cols++) {
        // Try chronological and largest-first column assignment. Every column has
        // independent row heights, so a Schweizer table needn't waste the area below it.
        for (const order of [
          Array.from({ length: len }, (_, i) => i),
          Array.from({ length: len }, (_, i) => i).sort((a, b) => idealH[b] - idealH[a]),
        ]) {
          let columns = Array.from({ length: cols }, () => []),
            used = Array(cols).fill(0);
          // A long ranking reserves its entire column. Only short group cards may
          // stack in the remaining columns.
          const longs = order.filter((i) => longStanding(items[i])),
            shorts = order.filter((i) => !longStanding(items[i]));
          if (longs.length > cols || (shorts.length && longs.length === cols)) continue;
          longs.forEach((i, j) => {
            columns[j].push(i);
            used[j] = h;
          });
          for (const i of shorts) {
            let j = longs.length;
            for (let k = j + 1; k < cols; k++) if (used[k] < used[j]) j = k;
            columns[j].push(i);
            used[j] += idealH[i] + inner;
          }
          const widths = columns.map((col) => Math.max(...col.map((i) => specs[i].min))),
            ideals = columns.map((col) => Math.max(...col.map((i) => specs[i].ideal)));
          const usableW = w - (cols - 1) * inner,
            neededW = widths.reduce((a, b) => a + b, 0);
          if (neededW > usableW + 1) continue;
          if (
            columns.some(
              (col) => col.reduce((a, i) => a + minH[i], 0) + (col.length - 1) * inner > h + 1,
            )
          )
            continue;
          const cw = distribute(widths, ideals, usableW),
            rh = Array(len),
            itemW = Array(len);
          columns.forEach((col, j) => {
            const area = h - (col.length - 1) * inner,
              hs = distribute(
                col.map((i) => minH[i]),
                col.map((i) => idealH[i]),
                area,
              );
            if (col.length === 1 && longStanding(items[col[0]])) {
              rh[col[0]] = h;
              itemW[col[0]] = cw[j];
              return;
            }
            let extra = 0;
            col.forEach((i, k) => {
              const cap = idealH[i] + fs * 0.55;
              rh[i] = Math.min(hs[k], cap);
              extra += Math.max(0, hs[k] - cap);
              itemW[i] = cw[j];
            });
            for (const i of col.slice().sort((a, b) => idealH[b] - idealH[a])) {
              const take = Math.min(extra, Math.max(0, idealH[i] + fs * 0.55 - rh[i]));
              rh[i] += take;
              extra -= take;
            }
          });
          let count = 0,
            ratio = 0,
            swissTargetMiss = 0;
          specs.forEach((s, i) => {
            const item = items[i],
              n = item.players.length,
              area = rh[i] - s.header;
            let v = Math.min(n, Math.max(0, Math.floor(area / s.line)));
            if (layout === 'tall' && item.swiss && !isDoubles(item.c)) {
              const target = Math.min(SWISS_TALL_TARGET, n),
                fit = Math.min(
                  target,
                  Math.max(0, Math.floor((area - 6) / swissCompactLine(item, fs))),
                );
              v = Math.max(v, fit);
              swissTargetMiss += Math.max(0, target - v);
            }
            count += v;
            ratio += v / n;
          });
          const score =
            factor * 110 + (ratio / len) * 34 + (count / len) * 0.62 - (swissTargetMiss * 16) / len;
          if (!best || score > best.score)
            best = { score, fs, specs, cw, rh, itemW, columns, cols, visible: count, factor };
        }
      }
    }
    return best;
  }
  // A compact encounter preserves the two sides. Prefer a single line for
  // each double team only if both names fit with at most given-name abbreviations.
  function koRoundComplete(round) {
    // Resolved byes count as completed. An unplayed/open match
    // must never be treated as complete just because its round is early.
    return round.matches.every((m) => m.done || m.omitted || (m.a === 'bye' && m.b === 'bye'));
  }
  function firstVisibleKoRound(item) {
    let r = 0;
    while (
      r < item.rounds.length - 1 &&
      item.rounds[r].matches.length > 8 &&
      koRoundComplete(item.rounds[r])
    )
      r++;
    return r;
  }
  function finalReady(item) {
    const m = item.rounds[item.rounds.length - 1].matches[0];
    return m.done || m.omitted || item.third?.done || (Array.isArray(m.a) && Array.isArray(m.b));
  }
  function koSides(item, start = firstVisibleKoRound(item), end = item.rounds.length) {
    const out = item.rounds
      .slice(start, end)
      .flatMap((r) => r.matches.flatMap((m) => [m.a, m.b].filter(Array.isArray)));
    if (item.third && end === item.rounds.length)
      out.push(...[item.third.a, item.third.b].filter(Array.isArray));
    return out;
  }
  const koWidthCache = new Map();
  function koWidth(name, fs) {
    const key = fs + '|' + name;
    if (!koWidthCache.has(key)) koWidthCache.set(key, measure(name, fs, 800));
    return koWidthCache.get(key);
  }
  function koFitName(p, width, fs) {
    return koWidth(p.full, fs) <= width ? p.full : p.short;
  }
  function koTeamNames(side, area, fs) {
    if (side.length !== 2) return null;
    const [a, b] = side,
      choices = [
        [a.full, b.full],
        [a.full, b.short],
        [a.short, b.full],
        [a.short, b.short],
      ],
      limit = area - fs * 0.95;
    return choices.find((pair) => koWidth(pair[0], fs) + koWidth(pair[1], fs) <= limit) || null;
  }
  function koMatchSpec(item, w, fs, rail = 0, sides = null) {
    const area = Math.max(1, w - fs * (2.45 + rail));
    const people = sides || koSides(item);
    const double = isDoubles(item.c),
      inline = double && people.every((side) => koTeamNames(side, area, fs));
    let lines = 1;
    for (const side of people) {
      if (inline) continue;
      const needed = side.reduce(
        (n, p) => n + Math.max(1, Math.ceil(koWidth(koFitName(p, area, fs), fs) / area)),
        0,
      );
      lines = Math.max(lines, needed);
    }
    const hasNote = item.rounds.some((r) => r.matches.some((m) => m.note)) || item.third?.note;
    const height =
      Math.ceil(
        fs * (Math.max(double && !inline ? 2 : 1, lines) * 2.22 + 0.94 + (hasNote ? 2.15 : 0)),
      ) + 2;
    return { inline, area, height, fs, rail };
  }
  function roundBlocks(item) {
    return item.rounds
      .map((r, i) => {
        const matches = r.matches.map((m, j) => ({ m, r: i, j, third: false }));
        if (i === item.rounds.length - 1 && item.third)
          matches.push({ m: item.third, r: i, j: 1, third: true });
        return {
          r: i,
          label: i === item.rounds.length - 1 && item.third ? 'Finale & Platz 3' : r.label,
          matches,
        };
      })
      .slice(firstVisibleKoRound(item));
  }
  function planRoundPages(item, w, h) {
    const blocks = roundBlocks(item),
      optionalFinal = blocks.length > 1 && !finalReady(item),
      people = koSides(item),
      finalPeople = blocks[blocks.length - 1].matches.flatMap((x) =>
        [x.m.a, x.m.b].filter(Array.isArray),
      );
    let best = null;
    const base = Math.min(F * 0.92, w / 10.5);
    for (const factor of [1, 0.95, 0.9, 0.85, 0.78, 0.7, 0.6, 0.5, 0.42]) {
      // Extra pages are preferable to reducing already readable names further.
      // Smaller sizes are reserved for viewports that cannot hold a single card.
      if (factor < 0.85 && best) break;
      const fs = base * factor;
      const maxCols = Math.max(
        1,
        Math.min(18, Math.floor(w / (fs * (isDoubles(item.c) ? 12.5 : 10.4)))),
      );
      for (let cols = 1; cols <= maxCols; cols++) {
        // Account for panel borders, gutters, round headings and both fixed bars.
        const cellW = (w - fs * 0.8) / cols - fs * 0.78 - 3;
        const spec = koMatchSpec(item, cellW, fs, 1.4, people),
          finalSpec = koMatchSpec(item, cellW, fs, 2.5, finalPeople);
        const gap = fs * 0.26,
          available = h - fs * 6.2 - 12;
        const rows = Math.floor((available + gap) / (spec.height + gap)),
          finalRows = Math.floor((available + gap) / (finalSpec.height + gap));
        if (rows < 1 || (!optionalFinal && finalRows < 1)) continue;
        const pages = [];
        let chunks = [],
          free = cols,
          omittedFinal = false;
        function flush() {
          if (chunks.length) pages.push(chunks);
          chunks = [];
          free = cols;
        }
        for (const block of blocks) {
          let j = 0;
          const isFinal = block.r === item.rounds.length - 1,
            blockRows = isFinal ? finalRows : rows;
          // Do not create an extra page for an as yet unresolved finale, nor
          // split its two final-area encounters over pages just to fill space.
          if (
            isFinal &&
            optionalFinal &&
            (!chunks.length || blockRows < 1 || Math.ceil(block.matches.length / blockRows) > free)
          ) {
            omittedFinal = true;
            break;
          }
          while (j < block.matches.length) {
            if (!free) flush();
            const left = block.matches.length - j,
              needed = Math.ceil(left / blockRows);
            // Keep later rounds intact whenever they fit on a fresh page.
            if (needed <= cols && needed > free && chunks.length) flush();
            const used = Math.min(free, Math.ceil(left / blockRows)),
              take = Math.min(left, used * blockRows);
            chunks.push({
              r: block.r,
              label: block.label,
              from: j,
              to: j + take,
              total: block.matches.length,
              cols: used,
              matches: block.matches.slice(j, j + take),
            });
            free -= used;
            j += take;
            if (free === 0) flush();
          }
        }
        flush();
        const used = pages.reduce((n, p) => n + p.reduce((m, x) => m + x.cols, 0), 0);
        const score =
          pages.length * 100 +
          (1 - factor) * 470 +
          used * 0.65 +
          (spec.inline ? 0 : 4) +
          cols * 0.18 +
          (omittedFinal ? 18 : 0);
        if (!best || score < best.score)
          best = { score, pages, fs, rows, spec, finalSpec, cols, omittedFinal };
      }
      if (best && best.pages.length === 1 && factor >= 0.9 && !best.omittedFinal) break;
    }
    // A severely constrained lab viewport still gets a readable round page,
    // not an omitted bracket. A warning identifies this pathological case.
    if (!best) {
      const fs = Math.max(3, Math.min(base, h / 11, w / 15)),
        spec = koMatchSpec(item, w * 0.95, fs, 2.5, people);
      best = {
        fs,
        rows: 1,
        spec,
        finalSpec: spec,
        cols: 1,
        pages: (optionalFinal ? blocks.slice(0, -1) : blocks).flatMap((block) =>
          block.matches.map((m, j) => [
            {
              r: block.r,
              label: block.label,
              from: j,
              to: j + 1,
              total: block.matches.length,
              cols: 1,
              matches: [m],
            },
          ]),
        ),
      };
    }
    return best.pages.map((chunks, i) => ({
      kind: 'ko',
      roundMode: true,
      item,
      start: chunks[0].r,
      end: chunks[chunks.length - 1].r + 1,
      chunks,
      fs: best.fs,
      rows: best.rows,
      spec: best.spec,
      finalSpec: best.finalSpec,
      part: i + 1,
      partCount: best.pages.length,
    }));
  }
  // A wide, low area is better used by several successive columns of ONE
  // long ranking, not by putting another long competition beside four rows.
  function planWideStanding(item, w, h) {
    let best = null;
    for (const factor of [1.12, 1.04, 0.98, 0.92, 0.86, 0.8, 0.72, 0.64, 0.54, 0.44, 0.34]) {
      if (best && factor < 0.86) break;
      const fs = F * factor,
        spec = tableSpecs(item, fs);
      spec.line = Math.ceil(fs * (isDoubles(item.c) ? 2.4 : 1.4));
      const maxCols = Math.max(1, Math.min(3, Math.floor(w / spec.min)));
      for (let cols = 1; cols <= maxCols; cols++) {
        const cellW = (w - (cols - 1) * 2 - 4) / cols;
        if (cellW < spec.min && factor > 0.35) continue;
        // Shared title/footer, repeated compact column headers.
        const rows = Math.min(10, Math.floor((h - fs * 4.35 - 8) / spec.line));
        if (rows < 1 || cols > Math.ceil(item.players.length / rows)) continue;
        const visible = Math.min(item.players.length, rows * cols);
        const score =
          visible * 3.1 + factor * 40 + Math.min(item.players.length, rows) * 6 - cols * 0.5;
        if (!best || score > best.score)
          best = { score, fs, spec, cols, cellW, factor, visible, rows };
      }
    }
    if (!best) {
      const fs = Math.min(F * 0.34, h / 7, w / 20),
        spec = tableSpecs(item, fs);
      spec.line = Math.ceil(fs * (isDoubles(item.c) ? 2.4 : 1.4));
      best = { fs, spec, cols: 1, cellW: w - 4, factor: fs / F, visible: 1 };
    }
    return best;
  }
  // A group competition reserves a coherent block instead of being interleaved
  // with other competitions. Two slots per column in the tall layout. An eight
  // player group uses one slot, a larger group uses a complete column.
  const GROUP_SLOT_PLAYERS = 8;
  function planGroupGrid(items, w, h, allowFallback = false, fullShorts = false) {
    const wide = layout === 'wide',
      n = items.length;
    const big = items
      .map((a, i) => (a.players.length > GROUP_SLOT_PLAYERS ? i : -1))
      .filter((i) => i >= 0);
    const small = items
      .map((a, i) => (a.players.length <= GROUP_SLOT_PLAYERS ? i : -1))
      .filter((i) => i >= 0);
    if (!n || (wide && big.length) || n > 4) return null;
    let best = null;
    const factors = [
      1.32,
      1.22,
      1.12,
      1.04,
      0.98,
      0.92,
      0.86,
      0.8,
      ...(allowFallback ? [0.72, 0.64, 0.54, 0.44, 0.34] : []),
    ];
    for (const factor of factors) {
      const fs = F * factor,
        specs = items.map((i) => tableSpecs(i, fs));
      harmonizeStandingSpecs(items, specs, fs, true);
      for (let cols = 1; cols <= Math.min(wide ? 4 : 2, n); cols++) {
        if (
          big.length > cols ||
          small.length > 2 * (cols - big.length) ||
          (fullShorts && cols !== n)
        )
          continue;
        const columns = Array.from({ length: cols }, () => []);
        big.forEach((i, j) => columns[j].push(i));
        small.forEach((i, j) => columns[big.length + (j % (cols - big.length))].push(i));
        if (columns.some((c) => c.length === 0 || c.length > 2)) continue;
        const cellW = (w - (cols - 1) * inner) / cols;
        if (specs.some((s) => s.min > cellW + 0.5)) continue;
        const twoSlots = (!wide && !fullShorts) || columns.some((c) => c.length === 2);
        const half = (h - inner) / 2;
        const rh = items.map((item, i) => (big.includes(i) ? h : twoSlots ? half : h));
        // Reserve one complete eight-player card, including headers and footer.
        // Account for wrapping of abbreviated names in this card's actual width.
        const fit = items.map((item, i) => {
          const sp = specs[i],
            available =
              cellW -
              sp.cols.filter((c) => c.key !== 'name').reduce((a, c) => a + c.w, 0) -
              fs * 2.15 -
              3;
          const wrap = sp.maxShort * 1.05 > available ? 2 : 1,
            lines = (isDoubles(item.c) ? 2 : 1) * wrap;
          const pitch = Math.ceil(fs * 1.24 * lines) + 1 + Math.ceil(Math.max(2, fs * 0.1));
          const nameChars = measure(item.c.name, fs * 1.03, 800),
            headExtra = nameChars > cellW - fs * 6 ? fs * 1.13 : 0;
          return Math.max(0, Math.floor((rh[i] - sp.header - headExtra - 6) / pitch));
        });
        if (
          items.some(
            (item, i) =>
              fit[i] <
              (big.includes(i)
                ? Math.min(GROUP_SLOT_PLAYERS, item.players.length)
                : GROUP_SLOT_PLAYERS),
          )
        )
          continue;
        const visible = items.reduce((sum, it, i) => sum + Math.min(it.players.length, fit[i]), 0);
        const score = factor * 110 + (visible / n) * 0.9 + cols * 0.5;
        if (!best || score > best.score)
          best = {
            score,
            fs,
            specs,
            cw: Array(cols).fill(cellW),
            rh,
            itemW: Array(n).fill(cellW),
            columns,
            cols,
            factor,
            visible,
            groupGrid: true,
          };
      }
    }
    // If two-line doubles / unusually long names cannot fit eight ranks
    // in a half-height card, try two full-height cards at the same readable
    // type size before resorting to single-card or reduced-font pages.
    if (!best && !wide && !fullShorts && !big.length && n <= 2)
      best = planGroupGrid(items, w, h, allowFallback, true);
    // The smallest exceptional surface can use the full height for one card.
    // Never silently omit a group because a half-height block does not fit.
    if (!best && allowFallback && n === 1) {
      const p = planTables(items, w, h, true);
      if (p) {
        p.rh = [h];
        p.groupGrid = true;
        return p;
      }
    }
    return best;
  }
  function buildGroupPages(groups, w, h) {
    const result = [];
    let cursor = 0;
    while (cursor < groups.length) {
      const item = groups[cursor];
      if (layout === 'wide' && longStanding(item)) {
        result.push({
          kind: 'tables',
          items: [item],
          wideStanding: true,
          plan: planWideStanding(item, w, h),
        });
        cursor++;
        continue;
      }
      let chosen = null;
      // Prefer all four small groups on one page. If the surface is too narrow
      // use the largest complete block that can still be displayed readably.
      for (let count = Math.min(4, groups.length - cursor); count >= 1; count--) {
        const block = groups.slice(cursor, cursor + count);
        const p = planGroupGrid(block, w, h);
        if (p) {
          chosen = { kind: 'tables', items: block, plan: p };
          break;
        }
      }
      if (!chosen) {
        const p = planGroupGrid([item], w, h, true);
        chosen = { kind: 'tables', items: [item], plan: p };
      }
      result.push(chosen);
      cursor += chosen.items.length;
    }
    return result;
  }
  function buildPages() {
    const b = $('progressBody'),
      w = b.clientWidth - inner * 2,
      h = b.clientHeight - inner * 2;
    const { tables, kos } = model,
      tablePages = [];
    // Group the interleaved source by competition first. A group page gets a
    // dedicated coherent block; Swiss rankings retain their approved packing.
    const buckets = new Map();
    for (const item of tables) {
      if (!buckets.has(item.c.id)) buckets.set(item.c.id, []);
      buckets.get(item.c.id).push(item);
    }
    let pending = [];
    const flushSwiss = () => {
      if (pending.length) {
        tablePages.push({ kind: 'tables', items: pending, plan: planTables(pending, w, h, true) });
        pending = [];
      }
    };
    let swissPlanned = false;
    for (const group of buckets.values()) {
      if (!group[0].swiss) {
        tablePages.push(...buildGroupPages(group, w, h));
        continue;
      }
      if (swissPlanned) continue;
      swissPlanned = true;
      for (const item of tables.filter((i) => i.swiss)) {
        if (layout === 'wide') {
          tablePages.push({
            kind: 'tables',
            items: [item],
            wideStanding: true,
            plan: planWideStanding(item, w, h),
          });
          continue;
        }
        const trial = planTables([...pending, item], w, h);
        if (pending.length && (!trial || trial.factor < 0.92)) flushSwiss();
        pending.push(item);
      }
      flushSwiss();
    }
    const koPages = [];
    for (const item of kos) {
      if (layout === 'wide') {
        koPages.push(planRoundPages(item, w, h));
        continue;
      }
      const segments = [];
      const fs = Math.min(F * 0.92, w / 10.5);
      const minCol = fs * (isDoubles(item.c) ? 10.4 : 10.7);
      const maxCols = Math.max(1, Math.floor(w / minCol));
      for (let start = firstVisibleKoRound(item); start < item.rounds.length; start += maxCols) {
        segments.push({
          kind: 'ko',
          item,
          start,
          end: Math.min(item.rounds.length, start + maxCols),
          fs,
        });
      }
      // The final pair only occupies its own view once the final has actually
      // become relevant. Before that, lack of room means leave it off.
      if (
        segments.length > 1 &&
        segments[segments.length - 1].start === item.rounds.length - 1 &&
        !finalReady(item)
      )
        segments.pop();
      koPages.push(segments);
    }
    // Alternate brackets and table sets. A bracket page remains exclusive.
    const result = [];
    for (let i = 0; i < Math.max(tablePages.length, koPages.length); i++) {
      if (tablePages[i]) result.push(tablePages[i]);
      if (koPages[i]) result.push(...koPages[i]);
    }
    result.unshift(...model.extras.map((item) => ({ kind: 'extra', item })));
    if (!result.length) result.push({ kind: 'empty' });
    return result;
  }
  function labelPage(p) {
    if (p.kind === 'extra') return p.item.c.name + ' · ' + p.item.label;
    if (p.kind === 'empty') return model.idle;
    if (p.kind === 'ko' && p.roundMode)
      return (
        p.item.c.name +
        ' · ' +
        p.chunks[0].label +
        (p.chunks.length > 1 ? ' – ' + p.chunks[p.chunks.length - 1].label : '') +
        (p.partCount > 1 ? ' · ' + p.part + '/' + p.partCount : '')
      );
    if (p.kind === 'ko')
      return (
        p.item.c.name +
        ' · ' +
        p.item.rounds[p.start].label +
        (p.end - p.start > 1 ? ' – ' + p.item.rounds[p.end - 1].label : '')
      );
    if (p.items.length > 1 && p.items.every((i) => !i.swiss && i.c.id === p.items[0].c.id)) {
      const groups = p.items.map((i) => i.group + 1);
      return p.items[0].c.name + ' · Gruppen ' + groups[0] + '–' + groups.at(-1);
    }
    return p.items.map((i) => i.c.name + (i.swiss ? '' : ' G' + (i.group + 1))).join(' + ');
  }
  function standingParts(item, spec, cw, fs, measureNames = false) {
    const s = spec.cols,
      nameW = Math.max(
        s[1].w,
        cw - s.filter((_, i) => i !== 1).reduce((a, c) => a + c.w, 0) - fs * 2.1,
      );
    const columns = s.map((col, i) => (i === 1 ? 'minmax(0,1fr)' : col.w + 'px')).join(' ');
    const fitNames = measureNames || (layout === 'tall' && longStanding(item));
    const final = item.final,
      style =
        '--competition:' +
        e(item.c.color) +
        ';--table-font:' +
        fs +
        'px;--line-height:' +
        spec.line +
        'px;--columns:' +
        columns +
        ';font-size:' +
        fs +
        'px';
    const rows = item.players.map((p, j) => {
      const qual = p.qualified;
      return (
        '<div class="table-row ' +
        (p.withdrawn ? 'out ' : qual ? 'qual ' : '') +
        (qual && final ? 'final' : '') +
        '" data-rank="' +
        (j + 1) +
        '"><span class="rank"><span class="rank-chip">' +
        e(p.rank) +
        '</span></span><span class="player">' +
        (fitNames
          ? p.name
              .map(
                (n) =>
                  '<span title="' +
                  e(n.full) +
                  '" data-short="' +
                  e(n.short) +
                  '">' +
                  e(n.full) +
                  '</span>',
              )
              .join('')
          : renderName(p.name, nameW - fs * 0.2, fs)) +
        '</span>' +
        s
          .slice(2)
          .map((c) => '<span class="number">' + e(c.fn(p)) + '</span>')
          .join('') +
        '</div>'
      );
    });
    const qualifier =
      item.qual > 0 ? (final ? 'Qualifiziert' : 'Grün: vorl. Qualifikation') : 'Rangliste';
    const head =
      '<div class="standing-head"><div class="left"><div class="standing-name">' +
      e(item.c.name) +
      '</div><div class="standing-phase">' +
      e(item.label) +
      (item.c.paused ? ' · Pause' : '') +
      '</div></div><div class="standing-meta"><span class="standing-count">' +
      e(item.progressLabel) +
      '</span><div class="standing-mini-meter" aria-hidden="true"><span style="width:' +
      Math.round((item.completed / Math.max(1, item.total)) * 100) +
      '%"></span></div></div></div>';
    const columnsHead =
      '<div class="table-row header-row">' +
      s
        .map(
          (col, i) =>
            '<span class="' +
            (i === 0 ? 'rank' : i > 1 ? 'number' : '') +
            '">' +
            col.label +
            '</span>',
        )
        .join('') +
      '</div>';
    const foot =
      '<div class="table-foot"><span class="standing-key">' +
      (item.qual > 0 ? '<span class="qual-key"></span>' : '') +
      qualifier +
      '</span><span class="rank-range"></span></div>';
    return { style, rows, head, columnsHead, foot };
  }
  function renderTable(item, plan, i) {
    const parts = standingParts(item, plan.specs[i], plan.itemW[i], plan.fs, plan.groupGrid);
    return (
      '<article class="standing' +
      (plan.groupGrid ? ' group-standing' : '') +
      '" data-long="' +
      longStanding(item) +
      '" data-swiss="' +
      item.swiss +
      '" style="' +
      parts.style +
      '">' +
      parts.head +
      parts.columnsHead +
      '<div class="table-scroll">' +
      parts.rows.join('') +
      '</div>' +
      parts.foot +
      '</article>'
    );
  }
  function renderWideStanding(page) {
    const item = page.items[0],
      { fs, spec, cols, cellW } = page.plan,
      b = $('progressBody'),
      parts = standingParts(item, spec, cellW, fs);
    b.style.gridTemplateColumns = 'minmax(0,1fr)';
    b.style.gridTemplateRows = 'minmax(0,1fr)';
    // Measure one real column before choosing the fixed number of ranks per block.
    b.innerHTML =
      '<article class="standing standing-wide" data-long="true" style="' +
      parts.style +
      '">' +
      parts.head +
      '<div class="wide-rank-columns"><div class="wide-rank-strip"><div class="wide-rank-column" style="width:' +
      100 / cols +
      '%">' +
      parts.columnsHead +
      '<div class="table-scroll">' +
      parts.rows.join('') +
      '</div></div></div></div>' +
      parts.foot +
      '</article>';
    const view = b.querySelector('.wide-rank-columns'),
      strip = view.firstElementChild,
      sc = strip.querySelector('.table-scroll'),
      measured = [...sc.querySelectorAll('.table-row')];
    const unit = Math.max(1, Math.ceil(spec.line), ...measured.map((r) => r.offsetHeight));
    // Ten is the upper limit per column. On pathological low surfaces use fewer
    // whole rows rather than cutting them or reducing legibility excessively.
    const rows = Math.max(1, Math.min(10, Math.floor(sc.clientHeight / unit))),
      total = parts.rows.length,
      blocks = Math.ceil(total / rows);
    const visibleCols = Math.min(cols, blocks, 3),
      colW = Math.max(1, Math.floor(view.clientWidth / visibleCols));
    view.style.width = visibleCols * colW + 'px';
    strip.style.width = blocks * colW + 'px';
    const rowHtml = parts.rows.map((r) =>
      r.replace('data-rank=', 'style="height:' + unit + 'px;min-height:' + unit + 'px" data-rank='),
    );
    strip.innerHTML = Array.from(
      { length: blocks },
      (_, i) =>
        '<div class="wide-rank-column" style="width:' +
        colW +
        'px">' +
        parts.columnsHead +
        '<div class="table-scroll" style="flex:0 0 auto;height:' +
        rows * unit +
        'px">' +
        rowHtml.slice(i * rows, (i + 1) * rows).join('') +
        '</div></div>',
    ).join('');
    // A new reading stop advances exactly one whole rank column to the right.
    // Headers, rank values and all statistics travel with the column itself.
    // No table ever scrolls vertically in the wide layout.
    const offsets = Array.from({ length: blocks - visibleCols + 1 }, (_, i) => i * colW),
      tracker = createTrack(view, offsets, colW / 5);
    tracker.horizontal = true;
    tracker.ranksPerColumn = rows;
    tracker.visibleCols = visibleCols;
    tracker.columnWidth = colW;
    tracker.total = total;
    tracker.range = b.querySelector('.rank-range');
    activeTrackers = [tracker];
    return tracker.offsets.length > 1
      ? Math.max(settings().static, tracker.duration)
      : settings().static;
  }
  function createTrack(el, offsets, unit, labels = null) {
    const read = settings().read,
      speed = settings().speed,
      sorted = Array.from(new Set(offsets.map((o) => Math.max(0, Math.round(o))))).sort(
        (a, b) => a - b,
      );
    if (!sorted.length) sorted.push(0);
    let phases = [],
      t = 0;
    for (let i = 0; i < sorted.length; i++) {
      let from = sorted[i],
        to = sorted[i + 1];
      phases.push({ a: from, b: from, start: t, end: t + read });
      t += read;
      if (to !== undefined && to > from) {
        let dur = Math.max(0.35, (to - from) / Math.max(1, unit) / speed);
        phases.push({ a: from, b: to, start: t, end: t + dur });
        t += dur;
      }
    }
    return { el, offsets: sorted, phases, duration: t, unit, labels };
  }
  function createRowTracker(el, rows, paged = false) {
    const max = Math.max(0, el.scrollHeight - el.clientHeight);
    let heights = rows.map((r) => r.offsetHeight),
      unit = heights.length ? heights.reduce((s, n) => s + n, 0) / heights.length : 1;
    if (max < 2 || !rows.length) return createTrack(el, [0], unit, rows);
    const positions = rows.map((r) => r.offsetTop - rows[0].offsetTop);
    if (paged) {
      const capacity = Math.max(1, Math.floor(el.clientHeight / unit + 0.001));
      const starts = Array.from(
        { length: Math.ceil(rows.length / capacity) },
        (_, i) => i * capacity,
      );
      const offsets = starts.map((i) => positions[i]);
      // Extra blank space in the final viewport is intentional: the last reading
      // interval contains only the remaining places, rather than repeated ranks.
      const bottom = positions.at(-1) + rows.at(-1).offsetHeight;
      const blank = Math.max(0, offsets.at(-1) + el.clientHeight - bottom);
      if (blank > 0) {
        const spacer = document.createElement('div');
        spacer.className = 'reading-spacer';
        spacer.style.height = blank + 'px';
        spacer.setAttribute('aria-hidden', 'true');
        el.append(spacer);
      }
      const track = createTrack(el, offsets, unit, rows);
      track.readCapacity = capacity;
      track.paged = true;
      return track;
    }
    let a = 0,
      offsets = [0],
      i = 0;
    while (a < max - 1 && i++ < rows.length + 3) {
      // Move at whole row boundaries until the last screen, which is bottom-aligned.
      let b = positions.find((y) => y > a + 1 && y >= a + el.clientHeight - unit * 0.6);
      if (b === undefined) b = Math.min(max, a + Math.max(1, el.clientHeight - unit));
      b = Math.min(max, b);
      if (b <= a + 1) b = max;
      offsets.push(b);
      a = b;
    }
    return createTrack(el, offsets, unit, rows);
  }
  function scrollAt(tr, t) {
    if (!tr) return 0;
    t = clamp(t, 0, tr.duration);
    const q = tr.phases.find((p) => t < p.end) || tr.phases[tr.phases.length - 1];
    const frac = clamp((t - q.start) / Math.max(0.001, q.end - q.start), 0, 1);
    return q.a + (q.b - q.a) * frac;
  }
  function trackRows(tr) {
    const rows = tr.labels || [],
      pos = tr.el.scrollTop,
      first = rows.findIndex((x) => x.offsetTop - rows[0].offsetTop + x.offsetHeight > pos + 2);
    if (first < 0) return '';
    let end = first;
    for (let i = first; i < rows.length; i++) {
      if (rows[i].offsetTop - rows[0].offsetTop < pos + tr.el.clientHeight - 2) end = i;
      else break;
    }
    return first + 1 + '–' + (end + 1) + ' / ' + rows.length;
  }
  function koNameSide(p, spec) {
    if (!Array.isArray(p)) return p === 'bye' ? 'Freilos' : 'Noch offen';
    if (spec.inline && p.length === 2) {
      const pair = koTeamNames(p, spec.area, spec.fs) || p.map((n) => n.short);
      return p
        .map((n, i) => '<span title="' + e(n.full) + '">' + e(pair[i]) + '</span>')
        .join('<span class="duo-join" aria-hidden="true">+</span>');
    }
    return p
      .map(
        (n) => '<span title="' + e(n.full) + '">' + e(koFitName(n, spec.area, spec.fs)) + '</span>',
      )
      .join('');
  }
  function koSideHtml(m, i, spec, source = null) {
    const p = i === 0 ? m.a : m.b,
      cls = m.winnerSide === i ? 'win' : !Array.isArray(p) ? 'open' : '';
    const label =
      p === null && source
        ? '<span class="source-ref">' + e(source) + '</span>'
        : koNameSide(p, spec);
    return (
      '<div class="match-side compact-side ' +
      cls +
      '"><span class="name ' +
      (spec.inline && Array.isArray(p) && p.length === 2 ? 'duo-line' : '') +
      '">' +
      label +
      '</span>' +
      (m.scores && Array.isArray(p)
        ? '<span class="score">' + e(m.scores[i]) + '</span>'
        : m.winnerSide === i
          ? '<span class="score" aria-label="Sieger">✓</span>'
          : '') +
      '</div>'
    );
  }
  function sides(m, spec, a = null, b = null) {
    if (m.omitted) return '<div class="omitted">Entfällt</div>';
    return (
      (m.note ? '<span class="ko-note">' + e(m.note) + '</span>' : '') +
      koSideHtml(m, 0, spec, a) +
      koSideHtml(m, 1, spec, b)
    );
  }
  function renderMatch(m, c, x, y, w, h, fs, extraClass = '', spec = null) {
    const ms = spec || { fs, inline: false, area: w - fs * 2.45 };
    return (
      '<div class="match-card ' +
      extraClass +
      ' ' +
      (m.winnerSide < 0 ? 'pending' : '') +
      '" style="left:' +
      x +
      'px;top:' +
      y +
      'px;width:' +
      w +
      'px;height:' +
      h +
      'px;font-size:' +
      fs +
      'px">' +
      sides(m, ms) +
      '</div>'
    );
  }
  function roundShort(label) {
    return label === 'Achtelfinale'
      ? 'AF'
      : label === 'Viertelfinale'
        ? 'VF'
        : label === 'Halbfinale'
          ? 'HF'
          : label === 'Finale'
            ? 'F'
            : label.replace('Runde der ', 'R');
  }
  function renderRoundCard(item, entry, spec) {
    const { m, r, j, third } = entry,
      final = r === item.rounds.length - 1,
      ref = third ? 'Platz 3' : final ? 'Finale' : String(j + 1),
      prev = r > 0 ? roundShort(item.rounds[r - 1].label) : '';
    const source = (i) =>
      r === 0
        ? null
        : (third ? 'Verlierer ' : 'Sieger ') + prev + ' ' + (third ? i + 1 : j * 2 + i + 1);
    return (
      '<div class="round-card ' +
      (m.winnerSide < 0 ? 'pending ' : '') +
      (third ? 'third-match' : final ? 'final-match' : '') +
      '"><div class="round-ref ' +
      (final ? 'final-ref' : '') +
      '"><strong>' +
      ref +
      '</strong></div><div class="round-sides">' +
      sides(m, spec, source(0), source(1)) +
      '</div></div>'
    );
  }
  function renderRoundPage(page) {
    const { item, chunks, fs, spec } = page,
      c = item.c,
      b = $('progressBody'),
      totalCols = chunks.reduce((n, x) => n + x.cols, 0);
    b.style.gridTemplateColumns = 'minmax(0,1fr)';
    b.style.gridTemplateRows = 'minmax(0,1fr)';
    const panels = chunks
      .map((x) => {
        const range = x.from > 0 || x.to < x.total ? x.from + 1 + '–' + x.to + ' / ' + x.total : '';
        const actualRows = Math.ceil(x.matches.length / x.cols),
          panelSpec = x.r === item.rounds.length - 1 ? page.finalSpec : spec;
        return (
          '<section class="round-panel ' +
          (x.r === item.rounds.length - 1 ? 'final-panel' : '') +
          '" style="grid-column:span ' +
          x.cols +
          '"><div class="round-panel-head"><span>' +
          e(x.label) +
          '</span>' +
          (range ? '<small>' + range + '</small>' : '') +
          '</div><div class="round-matches" style="grid-template-columns:repeat(' +
          x.cols +
          ',minmax(0,1fr));grid-template-rows:repeat(' +
          actualRows +
          ',' +
          panelSpec.height +
          'px)">' +
          x.matches.map((m) => renderRoundCard(item, m, panelSpec)).join('') +
          '</div></section>'
        );
      })
      .join('');
    b.innerHTML =
      '<article class="bracket round-overview" style="--competition:' +
      e(c.color) +
      ';font-size:' +
      fs +
      'px"><div class="bracket-head"><span>' +
      e(c.name) +
      (c.paused ? ' · Pause' : '') +
      ' · K.-o.-Phase</span><small>' +
      item.completed +
      ' / ' +
      item.total +
      ' Spiele</small></div><div class="round-board" style="grid-template-columns:repeat(' +
      totalCols +
      ',minmax(0,1fr))">' +
      panels +
      '</div><div class="table-foot"><span>Bestätigte Ergebnisse · Sieger hervorgehoben</span><span class="rank-range">' +
      (page.partCount > 1
        ? 'Rundenübersicht ' + page.part + ' / ' + page.partCount
        : page.start > 0 || page.end < item.rounds.length
          ? 'Sichtbare Runden'
          : 'Alle Runden') +
      '</span></div></article>';
    activeTrackers = [];
    return settings().static;
  }
  function renderBracket(page) {
    const { item, start, end } = page,
      c = item.c,
      b = $('progressBody');
    let fs = page.fs;
    const people = koSides(item, start, end);
    b.style.gridTemplateColumns = 'minmax(0,1fr)';
    b.style.gridTemplateRows = 'minmax(0,1fr)';
    const count = end - start,
      hasThird = !!item.third && end === item.rounds.length,
      finalCol = end === item.rounds.length ? end - 1 : -1,
      firstCount = item.rounds[start].matches.length;
    b.innerHTML =
      '<article class="bracket" style="--competition:' +
      e(c.color) +
      ';font-size:' +
      fs +
      'px"><div class="bracket-head"><span>' +
      e(c.name) +
      (c.paused ? ' · Pause' : '') +
      ' · K.-o.-Phase</span><small>' +
      item.completed +
      ' / ' +
      item.total +
      ' Spiele' +
      (item.rounds.length > count
        ? ' · Runden ' + (start + 1) + '–' + end + ' / ' + item.rounds.length
        : '') +
      '</small></div><div class="bracket-rounds" style="grid-template-columns:repeat(' +
      count +
      ',minmax(0,1fr))">' +
      item.rounds
        .slice(start, end)
        .map((r) => '<span>' + e(r.label) + '</span>')
        .join('') +
      '</div><div class="bracket-scroll"><div class="bracket-canvas"></div></div><div class="table-foot"><span>Bestätigte Ergebnisse · Sieger hervorgehoben</span><span class="rank-range"></span></div></article>';
    const sc = b.querySelector('.bracket-scroll'),
      content = sc.firstElementChild,
      bracket = b.querySelector('.bracket');
    function geometry() {
      const ww = sc.clientWidth,
        hh = sc.clientHeight,
        pad = fs * 0.38,
        space = fs * 0.9,
        cw = (ww - pad * 2) / count,
        mw = cw - space;
      const spec = koMatchSpec(item, mw, fs, 0, people);
      const matchH = spec.height,
        groupGap = fs * 1.35,
        labelH = fs * 1.13;
      return {
        ww,
        hh,
        pad,
        space,
        cw,
        mw,
        matchH,
        groupGap,
        labelH,
        groupH: 2 * matchH + groupGap + labelH,
        spec,
      };
    }
    let g = geometry();
    if (isDoubles(c) && !g.spec.inline) {
      const initialFs = fs,
        initial = g;
      for (const factor of [0.97, 0.94, 0.91, 0.88]) {
        fs = initialFs * factor;
        bracket.style.fontSize = fs + 'px';
        const trial = geometry();
        if (trial.spec.inline) {
          g = trial;
          break;
        }
        fs = initialFs;
        bracket.style.fontSize = fs + 'px';
        g = initial;
      }
    }
    // Pending final/third-place pair must not force all preceding rounds to
    // shrink when it cannot fit. Re-evaluate without the optional final column.
    if (hasThird && end - start > 1 && !finalReady(item) && g.groupH + g.pad * 2 > g.hh) {
      page.end = end - 1;
      return renderBracket(page);
    }
    // Reserve enough height for at least one full encounter and, when possible,
    // the two final-area encounters as a single readable group.
    for (
      let i = 0;
      i < 16 &&
      (g.matchH + g.pad * 2 > g.hh || (hasThird && g.groupH + g.pad * 2 > g.hh)) &&
      fs > Math.max(5, F * 0.42);
      i++
    ) {
      fs *= 0.93;
      bracket.style.fontSize = fs + 'px';
      g = geometry();
    }
    const { ww, hh, pad, space, cw, mw, matchH, groupGap, labelH, groupH, spec } = g;
    const minimumPitch = matchH + fs * 0.46;
    const idealSlots = Math.max(1, Math.floor((hh - pad * 2) / minimumPitch));
    // Spread each block over the complete viewport, not a smaller power-of-two
    // sub-viewport. Prefer even blocks when possible so most pairings stay together.
    let slots = Math.min(firstCount, idealSlots);
    if (slots < firstCount && slots >= 5 && slots % 2) slots--;
    const pitch = Math.max(
      minimumPitch,
      Math.min(
        (hh - pad * 2) / Math.max(1, slots),
        slots === firstCount ? matchH + fs * 2.0 : Infinity,
      ),
    );
    const treePad = Math.max(pad, (hh - firstCount * pitch) / 2);
    const blocks = Math.ceil(firstCount / slots);
    // Every reading stop is exactly one viewport high. Pad a short last
    // section rather than bottom-aligning it, which would repeat prior matches.
    const height =
      blocks > 1
        ? blocks * hh
        : Math.max(hh, treePad + pad + firstCount * pitch, hasThird ? groupH + pad * 2 : 0);
    content.style.height = height + 'px';
    let cards = '',
      paths = '',
      boxes = [];
    function blockOf(logical) {
      return clamp(Math.floor(logical / slots), 0, blocks - 1);
    }
    function logicalCenter(logical) {
      if (blocks === 1) return treePad + logical * pitch;
      const block = blockOf(logical),
        top = block * hh;
      // Later-round matches centered on a page boundary belong to one
      // section only. The original feeder links are kept unchanged.
      return clamp(
        top + pad + (logical - block * slots) * pitch,
        top + pad + matchH / 2,
        top + hh - pad - matchH / 2,
      );
    }
    const finalLogical = 0.5 * Math.pow(2, finalCol - start),
      finalBlock = blockOf(finalLogical),
      finalCenter = blocks === 1 ? treePad + finalLogical * pitch : logicalCenter(finalLogical),
      finalTop = finalBlock * hh,
      finalBottom = blocks === 1 ? height : finalTop + hh;
    const finalY = hasThird
      ? clamp(
          finalCenter - groupH / 2 + labelH,
          finalTop + pad + labelH,
          finalBottom - pad - 2 * matchH - groupGap,
        )
      : 0;
    const thirdY = hasThird ? finalY + matchH + groupGap : 0;
    function center(r, j) {
      return hasThird && r === finalCol
        ? finalY + matchH / 2
        : logicalCenter((j + 0.5) * Math.pow(2, r - start));
    }

    for (let r = start; r < end; r++) {
      const matches = item.rounds[r].matches;
      for (let j = 0; j < matches.length; j++) {
        const x = pad + (r - start) * cw + space / 2,
          y = center(r, j) - matchH / 2;
        const final = r === finalCol;
        if (final && hasThird)
          cards +=
            '<div class="final-label" style="left:' +
            x +
            'px;top:' +
            (y - labelH) +
            'px">Finale · Platz 1</div>';
        cards += renderMatch(matches[j], c, x, y, mw, matchH, fs, final ? 'final-match' : '', spec);
        boxes.push({
          y: final && hasThird ? y - labelH : y,
          h: matchH + (final && hasThird ? labelH : 0),
        });
        if (r + 1 < end) {
          const x1 = x + mw,
            x2 = x + cw,
            ym = center(r + 1, Math.floor(j / 2));
          paths +=
            '<path d="M' +
            x1 +
            ' ' +
            (y + matchH / 2) +
            ' H' +
            (x1 + x2) / 2 +
            ' V' +
            ym +
            ' H' +
            x2 +
            '" fill="none" stroke="#71879b" stroke-width="' +
            Math.max(1, fs * 0.07) +
            '"/>';
        }
      }
    }
    if (hasThird) {
      const x = pad + (count - 1) * cw + space / 2,
        y = thirdY;
      if (groupH <= hh + 1) boxes.push({ y: finalY - labelH, h: groupH });
      boxes.push({ y: y - labelH, h: matchH + labelH });
      cards +=
        '<div class="third-label" style="left:' +
        x +
        'px;top:' +
        (y - labelH) +
        'px">Spiel um Platz 3</div>' +
        renderMatch(item.third, c, x, y, mw, matchH, fs, 'third-match', spec);
    }
    content.innerHTML =
      '<svg class="bracket-lines" viewBox="0 0 ' +
      ww +
      ' ' +
      height +
      '" aria-hidden="true">' +
      paths +
      '</svg>' +
      cards;
    // Never insert intermediate overlapping stops. Each complete block is
    // scrolled away; the next block contains only new encounters.
    const offsets = Array.from({ length: blocks }, (_, i) => i * hh);
    const tracker = createTrack(sc, offsets, pitch);
    tracker.oversize = boxes.some((x) => x.h > hh + 1);
    tracker.range = b.querySelector('.rank-range');
    tracker.bracket = true;
    tracker.total = firstCount;
    tracker.matchPitch = pitch;
    tracker.blockSlots = slots;
    tracker.matchElements = [...content.querySelectorAll('.match-card')].map((el) => {
      const label = el.classList.contains('final-match')
        ? content.querySelector('.final-label')
        : el.classList.contains('third-match')
          ? content.querySelector('.third-label')
          : null;
      const top = label ? Math.min(el.offsetTop, label.offsetTop) : el.offsetTop;
      return { el, label, top, bottom: el.offsetTop + el.offsetHeight };
    });
    activeTrackers = [tracker];
    return tracker.offsets.length > 1
      ? Math.max(settings().static, tracker.duration)
      : settings().static;
  }
  // The previous layout measured the largest row of EACH table independently.
  // One wrapped name thus increased every row in that table, but not its neighbour.
  // Use actual name-cell widths and a SINGLE set of row/header dimensions for the
  // full-height tables on a tall page. Short cards retain their natural height.
  function harmonizeTallStandings(boxes, fs) {
    const longs = boxes.filter((b) => b.dataset.long === 'true');
    if (!longs.length) return null;
    const names = longs.flatMap((b) => [...b.querySelectorAll('.player span[data-short]')]);
    // Read before changing text to avoid repeated layout/reflow of all rows.
    const text = names.map((n) => {
      const full = n.title,
        short = n.dataset.short,
        weight = n.closest('.table-row').classList.contains('qual') ? 800 : 690;
      return measure(full, fs, weight) <= n.clientWidth - 1 ? full : short;
    });
    names.forEach((n, i) => {
      if (n.textContent !== text[i]) n.textContent = text[i];
    });
    const heightOf = (el) => Math.ceil(parseFloat(getComputedStyle(el).height));
    for (const sel of ['.standing-head', '.header-row', '.table-foot']) {
      const els = longs.map((b) => b.querySelector(sel)),
        height = Math.max(...els.map(heightOf));
      els.forEach((el) => {
        el.style.height = height + 'px';
        el.style.minHeight = height + 'px';
      });
    }
    const rows = longs.flatMap((b) => [...b.querySelectorAll('.table-scroll .table-row')]);
    if (!rows.length) return null;
    const naturalPitch = Math.max(...rows.map(heightOf));
    let pitch = naturalPitch;
    const swiss = longs.filter((b) => b.dataset.swiss === 'true');
    if (swiss.length) {
      // Determine the target from the largest simultaneous Swiss field; keep
      // every full-height table on the same row grid.
      const target = Math.max(
        ...swiss.map((b) =>
          Math.min(SWISS_TALL_TARGET, b.querySelectorAll('.table-scroll .table-row').length),
        ),
      );
      const available = Math.min(
        ...longs.map((b) => b.querySelector('.table-scroll').clientHeight),
      );
      const requestedPitch = Math.floor(available / Math.max(1, target));
      if (requestedPitch < naturalPitch) {
        // The actual contents (including wrapped names / two partner names)
        // decide the safe lower bound. Never cut a name or a statistic.
        const contentHeight = Math.max(
          ...rows.flatMap((row) =>
            [...row.children].map((c) => Math.max(heightOf(c), c.scrollHeight)),
          ),
        );
        const minimumPitch = Math.ceil(contentHeight + 1 + Math.max(2, fs * 0.1));
        pitch = Math.min(naturalPitch, Math.max(minimumPitch, requestedPitch));
      }
    }
    rows.forEach((row) => {
      row.style.height = pitch + 'px';
      row.style.minHeight = pitch + 'px';
    });
    return pitch;
  }
  // Eight-place cards are equally tall, even when they have fewer players.
  // Distribute their actual row space across the present ranks, not empty rows.
  function sizeGroupCards(boxes, fs) {
    const names = boxes.flatMap((b) => [...b.querySelectorAll('.player span[data-short]')]);
    const text = names.map((n) =>
      measure(n.title, fs, n.closest('.table-row').classList.contains('qual') ? 800 : 690) <=
      n.clientWidth - 1
        ? n.title
        : n.dataset.short,
    );
    names.forEach((n, i) => {
      if (n.textContent !== text[i]) n.textContent = text[i];
    });
    const heightOf = (el) => Math.ceil(parseFloat(getComputedStyle(el).height));
    for (const sel of ['.standing-head', '.header-row', '.table-foot']) {
      const nodes = boxes.map((b) => b.querySelector(sel)),
        height = Math.max(...nodes.map(heightOf));
      nodes.forEach((el) => {
        el.style.height = height + 'px';
        el.style.minHeight = height + 'px';
      });
    }
    const sizes = boxes.map((box) => {
      const sc = box.querySelector('.table-scroll'),
        rows = [...sc.querySelectorAll('.table-row')];
      const content = Math.max(
        ...rows.flatMap((row) =>
          [...row.children].map((c) => Math.max(heightOf(c), c.scrollHeight)),
        ),
      );
      const minimum = Math.ceil(content + 1 + Math.max(2, fs * 0.1));
      const pitch = Math.max(minimum, Math.floor(sc.clientHeight / Math.max(1, rows.length)));
      return { rows, pitch };
    });
    sizes.forEach(({ rows, pitch }) =>
      rows.forEach((row) => {
        row.style.minHeight = pitch + 'px';
        row.style.height = pitch + 'px';
      }),
    );
  }
  function renderRotationNav() {
    const nav = $('pageNote'),
      count = $('rotationCount');
    if (!pages.length || pages[activePage]?.kind === 'empty') {
      nav.textContent = model.idle;
      count.classList.add('hidden');
      return;
    }
    function slot(page, j) {
      const teams = page.item
        ? [page.item.c]
        : [...new Map(page.items.map((i) => [i.c.id, i.c])).values()];
      return (
        '<div class="rotation-slot" data-rotation-page="' +
        j +
        '">' +
        teams
          .map((c) => {
            const owned = pages.filter((x) =>
              x.item
                ? x.item.c.id === c.id
                : x.kind === 'tables' && x.items.some((i) => i.c.id === c.id),
            );
            const suffix =
              page.kind === 'extra'
                ? ' · ' + page.item.label
                : page.kind === 'ko'
                  ? ' · K.-o.' +
                    (owned.length > 1 ? ' ' + (owned.indexOf(page) + 1) + '/' + owned.length : '')
                  : owned.length > 1 && !page.items[0].swiss
                    ? ' · G' +
                      (page.items[0].group + 1) +
                      (page.items.length > 1 ? '–' + (page.items.at(-1).group + 1) : '')
                    : '';
            const label = c.name + suffix;
            return (
              '<span class="rotation-pill' +
              (j === activePage ? ' active' : '') +
              '"' +
              (j === activePage ? ' aria-current="true"' : '') +
              ' style="--competition:' +
              e(c.color) +
              '" title="' +
              e(labelPage(page)) +
              '"><span class="rotation-name">' +
              e(label) +
              '</span></span>'
            );
          })
          .join('') +
        '</div>'
      );
    }
    count.classList.add('hidden');
    nav.innerHTML = pages.map(slot).join('');
    if (nav.scrollWidth > nav.clientWidth + 2) {
      // On a very crowded display show the active page and its upcoming
      // neighbours in cyclic order, never hide the active competition.
      const order = Array.from({ length: pages.length }, (_, i) => (activePage + i) % pages.length);
      nav.innerHTML = order.map((j) => slot(pages[j], j)).join('');
      count.textContent = activePage + 1 + '/' + pages.length;
      count.classList.remove('hidden');
      const slots = [...nav.children],
        limit = nav.getBoundingClientRect().right;
      // Do not display a cut-off competition tab at the right edge.
      let exhausted = false;
      for (let i = 1; i < slots.length; i++) {
        if (exhausted || slots[i].getBoundingClientRect().right > limit + 0.5) {
          slots[i].classList.add('hidden');
          exhausted = true;
        }
      }
    }
    nav.scrollLeft = 0;
  }
  function renderPage(index, keep = 0) {
    activePage = clamp(index, 0, pages.length - 1);
    const p = pages[activePage],
      b = $('progressBody');
    b.innerHTML = '';
    activeTrackers = [];
    b.style.gridTemplateColumns = 'minmax(0,1fr)';
    b.style.gridTemplateRows = 'minmax(0,1fr)';
    onCompetition(p.item?.c.id ?? p.items?.[0]?.c.id);
    if (p.kind === 'extra') {
      b.innerHTML =
        '<section class="extra"><div class="standing-head" style="--competition:' +
        e(p.item.c.color) +
        '"><strong>' +
        e(p.item.c.name) +
        ' · ' +
        e(p.item.label) +
        '</strong></div><div class="extra-content"><slot name="' +
        e(p.item.slot) +
        '"></slot></div></section>';
      const content = b.querySelector('.extra-content'),
        offsets = [0];
      for (
        let i = content.clientHeight;
        i > 0 && i < content.scrollHeight;
        i += content.clientHeight
      )
        offsets.push(Math.min(i, content.scrollHeight - content.clientHeight));
      const track = createTrack(content, offsets, F * 2);
      activeTrackers = [track];
      pageDuration = Math.max(settings().static, track.duration);
    } else if (p.kind === 'empty') {
      b.innerHTML = '<div class="empty">' + e(model.idle) + '</div>';
      pageDuration = settings().static;
    } else if (p.kind === 'ko') {
      pageDuration = p.roundMode ? renderRoundPage(p) : renderBracket(p);
    } else if (p.wideStanding) {
      pageDuration = renderWideStanding(p);
    } else {
      let plan = p.plan;
      if (!plan) {
        // Even an unusually narrow display retains every column. Use a single
        // fallback size, flagging the reduced legibility in the laboratory.
        let fs = F * 0.3,
          spec = tableSpecs(p.items[0], fs);
        plan = {
          fs,
          specs: [spec],
          cw: [b.clientWidth - inner * 2],
          itemW: [b.clientWidth - inner * 2],
          rh: [b.clientHeight - inner * 2],
          columns: [[0]],
          cols: 1,
          factor: 0.3,
        };
      }
      b.style.gridTemplateColumns = plan.cw.map((x) => x + 'px').join(' ');
      b.style.gridTemplateRows = 'minmax(0,1fr)';
      b.innerHTML = plan.columns
        .map(
          (col) =>
            '<div class="standing-col" style="grid-template-rows:' +
            col.map((i) => plan.rh[i] + 'px').join(' ') +
            '">' +
            col.map((i) => renderTable(p.items[i], plan, i)).join('') +
            '</div>',
        )
        .join('');
      const boxes = [...b.querySelectorAll('.standing')];
      if (plan.groupGrid) sizeGroupCards(boxes, plan.fs);
      const sharedPitch =
        layout === 'tall' && !plan.groupGrid ? harmonizeTallStandings(boxes, plan.fs) : null;
      for (const box of boxes) {
        const sc = box.querySelector('.table-scroll'),
          rows = Array.from(sc.querySelectorAll('.table-row'));
        if (rows.length) {
          const height =
            box.dataset.long === 'true' && sharedPitch
              ? sharedPitch
              : Math.max(...rows.map((x) => x.offsetHeight));
          for (const row of rows) row.style.minHeight = height + 'px';
          const visible = Math.floor(sc.clientHeight / height);
          if (visible >= 1 && visible < rows.length) {
            sc.style.flex = '0 0 auto';
            sc.style.height = visible * height + 'px';
            box.querySelector('.table-foot').style.marginTop = 'auto';
          }
        }
        if (
          rows.length &&
          sc.scrollHeight <= sc.clientHeight + 1 &&
          box.dataset.long !== 'true' &&
          !plan.groupGrid
        ) {
          sc.style.flex = '0 0 auto';
          sc.style.height = sc.scrollHeight + 'px';
          box.style.alignSelf = 'start';
          box.style.height = 'auto';
        }
        const tracker = createRowTracker(
          sc,
          rows,
          layout === 'tall' && box.dataset.long === 'true',
        );
        tracker.range = box.querySelector('.rank-range');
        activeTrackers.push(tracker);
      }
      pageDuration = Math.max(
        settings().static,
        ...activeTrackers.map((t) => (t.offsets.length > 1 ? t.duration : 0)),
      );
    }
    pageElapsed = clamp(keep, 0, Math.max(0, pageDuration - 0.01));
    $('progressSummary').textContent =
      p.kind === 'ko'
        ? p.roundMode
          ? 'K.-o. · Rundenübersicht'
          : 'K.-o.-Baum'
        : p.kind === 'tables'
          ? p.items.length + ' ' + (p.items.length === 1 ? 'Tabelle' : 'Tabellen')
          : '';
    $('meter').classList.toggle(
      'hidden',
      pages.length === 1 && !activeTrackers.some((t) => t.offsets.length > 1),
    );
    renderRotationNav();

    applyProgress();
  }
  function applyProgress() {
    for (const tr of activeTrackers) {
      const t = Math.min(pageElapsed, tr.duration),
        pos = scrollAt(tr, t);
      const reading = tr.bracket && tr.phases.some((p) => t >= p.start && t < p.end && p.a === p.b);
      if (tr.lastPos === pos && tr.reading === reading) continue;
      tr.lastPos = pos;
      tr.reading = reading;
      if (tr.horizontal) tr.el.scrollLeft = pos;
      else tr.el.scrollTop = pos;
      if (tr.range) {
        if (tr.bracket) {
          const phase = tr.phases.find((p) => t < p.end) || tr.phases[tr.phases.length - 1],
            rest = phase.a === phase.b;
          const top = tr.el.scrollTop,
            bottom = top + tr.el.clientHeight;
          // At a reading stop, hide only partial cards at the two viewport edges.
          // During the slow scroll, the original continuous tree stays visible.
          for (const m of tr.matchElements || []) {
            const partial = m.top < top - 2 || m.bottom > bottom + 2;
            const vis =
              rest && partial && m.bottom - m.top <= tr.el.clientHeight ? 'hidden' : 'visible';
            if (m.el.style.visibility !== vis) m.el.style.visibility = vis;
            if (m.label && m.label.style.visibility !== vis) m.label.style.visibility = vis;
          }
          tr.range.textContent =
            tr.offsets.length > 1
              ? 'Abschnitt ' +
                Math.max(1, tr.offsets.findLastIndex((o) => o <= top + 2) + 1) +
                ' / ' +
                tr.offsets.length
              : 'Alle sichtbaren Runden';
        } else if (tr.horizontal) {
          const start = Math.min(
              tr.total,
              Math.floor((tr.el.scrollLeft + 1) / tr.columnWidth) * tr.ranksPerColumn + 1,
            ),
            end = Math.min(
              tr.total,
              Math.ceil((tr.el.scrollLeft + tr.el.clientWidth - 1) / tr.columnWidth) *
                tr.ranksPerColumn,
            );
          tr.range.textContent = 'Plätze ' + start + '–' + end + ' / ' + tr.total;
        } else tr.range.textContent = 'Plätze ' + trackRows(tr);
      }
    }
    const show = pages.length > 1 || activeTrackers.some((tr) => tr.offsets.length > 1);
    $('pageMeter').style.transform =
      'scaleX(' + clamp(pageElapsed / Math.max(1, pageDuration), 0, 1) + ')';
    const remaining = show ? Math.ceil(Math.max(0, pageDuration - pageElapsed)) + ' s' : '';
    if ($('waitText').textContent !== remaining) $('waitText').textContent = remaining;
  }

  function pageKey(p) {
    if (!p) return '';
    const group = p.item ? [p.item] : (p.items ?? []);
    return JSON.stringify([
      p.kind,
      p.start,
      p.part,
      ...group.map((i) => [i.c.id, i.c.stageId, i.group, i.slot]),
    ]);
  }
  function rebuild() {
    if (!model || !host.clientWidth || !host.clientHeight) return;
    const key = pageKey(pages[activePage]),
      old = pageElapsed;
    koWidthCache.clear();
    setScreenSize();
    setLayout();
    renderHall();
    prepareNext();
    pages = buildPages();
    const index = pages.findIndex((p) => pageKey(p) === key);
    renderPage(Math.max(0, index), index < 0 ? 0 : old);
  }
  let last = performance.now(),
    frame,
    lastClock = -1;
  const timeFormat = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' });
  function tick(now) {
    const dt = Math.max(0, Math.min(1, (now - last) / 1000));
    if (dt >= 1 / 30 && pages.length) {
      last = now;
      pageElapsed += dt;
      if (nextQueue.length > nextCapacity) {
        nextElapsed += dt;
        if (nextElapsed >= 5) {
          nextElapsed %= 5;
          nextPage = (nextPage + 1) % Math.ceil(nextQueue.length / nextCapacity);
          renderNext();
        }
      }
      if (pageElapsed >= pageDuration) {
        if (pages.length > 1) renderPage((activePage + 1) % pages.length);
        else if (activeTrackers.some((t) => t.offsets.length > 1)) pageElapsed = 0;
        else pageElapsed = pageDuration;
      }
      if (pages.length > 1 || activeTrackers.some((t) => t.offsets.length > 1)) applyProgress();
      const minute = Math.floor(Date.now() / 60000);
      if (lastClock !== minute) {
        lastClock = minute;
        $('clock').textContent = timeFormat.format(new Date());
      }
    }
    frame = requestAnimationFrame(tick);
  }
  const resize = new ResizeObserver(() => {
    if (host.clientWidth !== W || host.clientHeight !== H) rebuild();
  });
  resize.observe(host);
  frame = requestAnimationFrame(tick);
  return {
    update(data, failed) {
      if (failed && model) return;
      const next = JSON.stringify(data);
      if (next === signature) return;
      model = data;
      signature = next;
      rebuild();
    },
    connection(message) {
      $('offlineBanner').textContent = message;
      $('offlineBanner').classList.toggle('hidden', !message);
    },
    destroy() {
      resize.disconnect();
      cancelAnimationFrame(frame);
      root.replaceChildren();
    },
  };
}
