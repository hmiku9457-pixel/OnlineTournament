export const competitionPalette = [
  '#315b88',
  '#12746e',
  '#76528e',
  '#a34d25',
  '#4b6685',
  '#39774c',
  '#8d4666',
  '#546d34',
];
export function competitionColor(members: readonly string[], id: string) {
  const index = Math.max(0, members.indexOf(id));
  return competitionPalette[index] ?? 'hsl(' + Math.round((index * 137.508) % 360) + ' 57% 33%)';
}
export const eventTime = (stamp: number | null) =>
  stamp === null || !Number.isFinite(stamp)
    ? 'Offen'
    : new Date(stamp).toLocaleString('de-DE', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });

// A tournament keeps its page cursor across slots, including lists > 4 pages.
export function projectionPosition(
  elapsedSeconds: number,
  competitionCount: number,
  pages: number,
  tree = false,
) {
  const elapsed = Math.max(0, Math.floor(elapsedSeconds));
  const slot = Math.floor(elapsed / 60);
  const n = Math.max(1, competitionCount);
  return {
    index: slot % n,
    page: tree
      ? Math.floor(slot / n) % Math.max(1, pages)
      : (Math.floor(slot / n) * 4 + Math.floor((elapsed % 60) / 15)) % Math.max(1, pages),
    remaining: 60 - (elapsed % 60),
    rotate: n > 1 || (tree && pages > 1),
  };
}
