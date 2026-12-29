import { stageLabel } from './tournamentCreation';
import type { PrestartPhaseDraft as Draft } from './prestartPhasePlanning';

function settings(p: Draft, i: number) {
  const fields: Record<string, string> = {
    Position: String(i + 1),
    Phasentyp: stageLabel(p.type),
    Bezeichnung: p.label,
  };
  const pause = (kind: string, n: number, d: string, time: string) =>
    kind === 'minutes' ? n + ' Min.' : 'bis ' + d + ' ' + time + ' Uhr';
  if (p.type === 'BREAK') {
    fields.Pause =
      p.breakKind === 'overnight'
        ? 'Spieltagsende · ' + (p.nextDayDate ?? '') + ' ' + p.nextDayStart + ' Uhr'
        : pause(p.breakKind, p.breakMinutes, p.breakUntilDate, p.breakUntil);
  } else {
    fields.Teilnehmer = String(p.entrantCount);
    if (p.type === 'GROUPS') fields.Gruppenanzahl = String(p.groupCount);
    if (p.type === 'SWISS') fields.Runden = String(p.swissRounds);
    fields.Satzmodus = 'Best-of-' + p.bestOf;
    if (['KNOCKOUT', 'DOUBLE_ELIMINATION'].includes(p.type) && p.knockoutBestOf.length)
      fields['Sätze je Runde'] = p.knockoutBestOf
        .map((n, j) => 'R' + (j + 1) + ' · BO' + n)
        .join(', ');
    if (p.inlineBreakAfterRound)
      fields.Zwischenpause =
        'Nach Runde ' +
        p.inlineBreakAfterRound +
        ' · ' +
        pause(p.inlineBreakKind, p.inlineBreakMinutes, p.inlineBreakUntilDate, p.inlineBreakUntil);
    for (const b of p.dayBreaks ?? [])
      fields['Fortsetzung nach Runde ' + b.afterRound] = b.date + ' ' + b.time + ' Uhr';
    for (const b of p.extraInlineBreaks ?? [])
      fields['Pause nach Runde ' + b.afterRound] = pause(b.kind, b.minutes, b.untilDate, b.until);
  }
  if (p.note) fields.Hinweis = p.note;
  return fields;
}
export function phaseChanges(before: Draft[], after: Draft[]) {
  return [...after, ...before.filter((p) => !after.some((x) => x.id === p.id))].flatMap((p) => {
    const a = before.findIndex((x) => x.id === p.id),
      b = after.findIndex((x) => x.id === p.id);
    const old: Record<string, string> = a < 0 ? {} : settings(before[a], a),
      next: Record<string, string> = b < 0 ? {} : settings(after[b], b);
    const rows = [...new Set([...Object.keys(old), ...Object.keys(next)])]
      .filter((k) => old[k] !== next[k])
      .map((k) => [k, old[k] ?? '–', next[k] ?? '–']);
    return rows.length
      ? [
          {
            id: p.id,
            title:
              'Phase ' +
              ((b < 0 ? a : b) + 1) +
              ' · ' +
              p.label +
              (a < 0 ? ' · Hinzugefügt' : b < 0 ? ' · Entfernt' : a !== b ? ' · Verschoben' : ''),
            rows,
          },
        ]
      : [];
  });
}
