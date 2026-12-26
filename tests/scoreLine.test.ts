import { it, expect } from 'vitest';
import { parseScoreLine } from '@/domain/scoreLine';
import { formatShortSet } from '@/domain/shortSetNotation';

it.each(['7 -0 10', '11:7,0:11,12:10', '7; -0; +10'])(
  'verarbeitet ein vollständiges Spiel (%s)',
  (line) => {
    expect(parseScoreLine('table_tennis', 3, line).map(formatShortSet)).toEqual(['7', '-0', '10']);
  },
);
it.each(['', '-7 8', '5 7 -9', '7,,8', '11:9:1 7', '7.5 9', '11:10 3'])(
  'lehnt ungültige Zeile ab (%s)',
  (line) => {
    expect(() => parseScoreLine('table_tennis', 3, line)).toThrow();
  },
);
