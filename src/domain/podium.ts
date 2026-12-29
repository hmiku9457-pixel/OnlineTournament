/** A shared bronze range retains its original label and every qualified participant. */
export function podiumRank(placement?: string): number | undefined {
  const match = /^Platz ([123])(?:\s*[–-]\s*(\d+))?$/.exec(placement?.split(' · ')[0] ?? '');
  if (!match || (match[2] && (match[1] !== '3' || Number(match[2]) < 3))) return;
  return Number(match[1]);
}
