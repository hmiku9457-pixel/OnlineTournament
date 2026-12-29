import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { VenueLayoutEditor, makeVenuePreset } from '@/components/VenueLayout';
import { validateVenueLayout,createVenueLayout, dockVenueDesk, layoutTableNumbers, placeVenueCell, resizeVenueLayout, MAX_VENUE_GRID_CELLS } from '@/domain/venueLayout';

describe('optional hall layout', () => {
  it('starts with a square grid, accommodating larger tournaments', () => {
    const layout = createVenueLayout(19);
    expect(layout.columns).toBe(5);
    expect(layout.rows).toBe(5);
    expect(layout.cells).toHaveLength(25);
    expect(layoutTableNumbers(layout)).toEqual(Array.from({ length: 19 }, (_, i) => i + 1));
  });

  it('uses compact multi-row banks around the middle aisle above 80 surfaces', () => {
    for (const count of [81, 200, 1000]) {
      const venue = makeVenuePreset(count, 'none', 'aisle');
      const middle = Math.floor(venue.columns / 2);
      expect(venue.columns).toBeLessThan(Math.ceil(count / 2));
      expect(venue.rows).toBeGreaterThan(3);
      expect(layoutTableNumbers(venue)).toHaveLength(count);
      for (let row = 0; row < venue.rows; row++) {
        expect(venue.cells[row * venue.columns + middle]).toBe('');
      }
    }
    const html41 = renderToStaticMarkup(createElement(VenueLayoutEditor, {
      layout: createVenueLayout(41), tableCount: 41, sport: 'table_tennis', onChange: () => {},
    }));
    expect(html41).not.toContain('>Eine Reihe<');
    expect(html41).toContain('>Zwei Reihen<');
    const html81 = renderToStaticMarkup(createElement(VenueLayoutEditor, {
      layout: createVenueLayout(81), tableCount: 81, sport: 'table_tennis', onChange: () => {},
    }));
    expect(html81).not.toContain('>Zwei Reihen<');
    expect(html81).toContain('>Mit Mittelgang<');
  });

  it('renders a bounded interactive window even for nearly ten thousand surfaces', () => {
    const layout = createVenueLayout(9999);
    const html = renderToStaticMarkup(createElement(VenueLayoutEditor, {
      layout, tableCount: 9999, sport: 'table_tennis', onChange: () => {},
    }));
    expect((html.match(/class="hall-cell /g) ?? [])).toHaveLength(1200);
    expect(html).toContain('Reihen 1–12 von 100');
    expect(html).toContain('Nächste Reihen');
    expect(html).not.toContain('Spielfläche 9000');
    expect(html.indexOf('hall-grid-page-navigation')).toBeLessThan(html.indexOf('hall-plan-scroller'));
    expect(html).toContain('Zu Spielfläche');
    expect(html).toContain('Springen');
  });

  it('refuses impractically large manual rasters without losing any table', () => {
    const layout = createVenueLayout(9999);
    const wide = resizeVenueLayout(layout, 9999, 1, 9999);
    expect(wide).toBe(layout);
    expect(resizeVenueLayout(layout, 200, 200, 9999)).toBe(layout);
    expect(layout.columns * layout.rows).toBeLessThanOrEqual(MAX_VENUE_GRID_CELLS);
    expect(layoutTableNumbers(wide)).toHaveLength(9999);
    const html = renderToStaticMarkup(createElement(VenueLayoutEditor, {
      layout, tableCount: 9999, sport: 'table_tennis', onChange: () => {},
    }));
    expect((html.match(/class="hall-cell /g) ?? [])).toHaveLength(1200);
    expect(html).toContain('Zu Spielfläche');
    expect(html).toContain('max.');
  });

  it('preserves tables when growing and swapping', () => {
    const initial = createVenueLayout(4);
    const withExtraRow = resizeVenueLayout(initial, 4, 2, 4);
    const moved = placeVenueCell(withExtraRow, 'table:2', 7);
    expect(layoutTableNumbers(moved).sort((a, b) => a - b)).toEqual([1, 2, 3, 4]);
    expect(moved.cells[7]).toBe('table:2');
  });

  it('can use all tables in one row when explicitly requested', () => {
    const oneRow = resizeVenueLayout(createVenueLayout(19), 19, 1, 19);
    expect(oneRow.columns).toBe(19);
    expect(oneRow.rows).toBe(1);
    expect(layoutTableNumbers(oneRow)).toHaveLength(19);
  });

  it('can dock the tournament desk outside and retain empty gaps', () => {
    const base = resizeVenueLayout(createVenueLayout(3), 5, 2, 3);
    const gap = placeVenueCell(base, 'space', 8);
    const desk = dockVenueDesk(placeVenueCell(gap, 'desk', 6), 'right');
    expect(desk.cells).not.toContain('desk');
    expect(desk.cells[8]).toBe('space');
    expect(desk.deskDock).toBe('right');
  });
});

it('EP6.2 · six layouts retain all surface IDs across independent format changes',()=>{
 for(const count of [1,7,8,39])for(const preset of ['square','rows','columns','line','column','aisle'] as const){
  const plan=makeVenuePreset(count,'right',preset)
  for(const surfaceFormat of ['square','horizontal','vertical'] as const){
   const layout={...plan,surfaceFormat}
   expect(validateVenueLayout(layout,count)).toEqual([])
   expect([...layoutTableNumbers(layout)].sort((a,b)=>a-b)).toEqual(Array.from({length:count},(_,i)=>i+1))
   expect(resizeVenueLayout(layout,layout.columns+1,layout.rows,count).surfaceFormat).toBe(surfaceFormat)
  }
 }
})
