import { parseSportSet, validateCompleteResult } from './sportScoring';

export function parseScoreLine(sport: string, bestOf: number, line: string) {
  const sets = line
    .trim()
    .split(/\s*[,;]\s*|\s+/)
    .map((token, i) => {
      const set = /^(?:[+-]?\d+|\d+:\d+)$/.test(token) && parseSportSet(sport, bestOf, i, token);
      if (!set || ![set.sideAScore, set.sideBScore].every(Number.isSafeInteger))
        throw Error('Satz ' + (i + 1) + ' ist ungültig. Beispiel: 7 oder -7.');
      return set;
    });
  const issue = validateCompleteResult(sport, bestOf, sets, false);
  if (issue) throw Error(issue);
  return sets;
}
