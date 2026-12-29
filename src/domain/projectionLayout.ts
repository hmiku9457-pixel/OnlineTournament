import type { MockBracketRound } from '@/services/mockCompetitionViews';
import type { VenueLayout } from './venueLayout';

export type HallShape = 'square' | 'horizontal' | 'vertical';
export function hallWindows(layout: VenueLayout | undefined, shape: HallShape) {
  const result: { row: number; col: number; cells: string[]; width: number; height: number }[] = [];
  if (!layout) return result;
  const [cols, rows] = shape === 'vertical' ? [3, 8] : shape === 'horizontal' ? [8, 3] : [5, 3];
  for (let row = 0; row < layout.rows; row += rows)
    for (let col = 0; col < layout.columns; col += cols) {
      const width = Math.min(cols, layout.columns - col),
        height = Math.min(rows, layout.rows - row),
        cells: string[] = [];
      for (let i = 0; i < height; i++) {
        const start = (row + i) * layout.columns + col;
        cells.push(...layout.cells.slice(start, start + width));
      }
      if (cells.some((c) => c.startsWith('table:') || c === 'desk'))
        result.push({ row, col, cells, width, height });
    }
  return result;
}

export function bracketWindows(rounds: MockBracketRound[]) {
  const regular = rounds.filter((r) => r.label !== 'Spiel um Platz 3');
  const bronze = rounds.find((r) => r.label === 'Spiel um Platz 3' && r.matches.length);
  if (!regular.length) return [];
  const open = regular.findIndex((r) =>
    r.matches.some((m) => !m.omitted && m.status !== 'FINISHED'),
  );
  const start = open < 0 ? Math.max(0, regular.length - 3) : open;
  const visible = regular.slice(start, start + 3);
  return Array.from({ length: Math.ceil(visible[0].matches.length / 4) }, (_, page) => ({
    rounds: visible.map((r, i) => {
      const count = 4 / 2 ** i;
      return {
        ...r,
        offset: page * count,
        matches: r.matches.slice(page * count, (page + 1) * count),
      };
    }),
    bronze: start + visible.length === regular.length ? bronze : undefined,
  }));
}
