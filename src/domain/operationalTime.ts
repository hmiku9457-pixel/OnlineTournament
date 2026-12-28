import type { MockAuditEntry } from '@/services/mockAudit';

// Audit is newest first. Moving to a different table restarts the table clock,
// while the sporting start time and previous assignments stay intact.
export function assignmentStarts(entries: readonly MockAuditEntry[]) {
  const starts = new Map<string, number | undefined>();
  for (const entry of entries) {
    if (!entry.matchId || starts.has(entry.matchId)) continue;
    if (entry.action === 'MATCH_UNASSIGNED') starts.set(entry.matchId, undefined);
    if (entry.action === 'MATCH_ASSIGNED' || entry.action === 'MATCH_MOVED')
      starts.set(entry.matchId, entry.at);
  }
  return starts;
}

export function elapsedLabel(start: number | undefined, now: number) {
  if (!start || !Number.isSafeInteger(start) || start < 0 || now < start) return '–';
  const seconds = Math.floor((now - start) / 1000);
  const parts = [Math.floor(seconds / 60) % 60, seconds % 60];
  if (seconds >= 3600) parts.unshift(Math.floor(seconds / 3600));
  return parts.map((n) => String(n).padStart(2, '0')).join(':');
}

// A median resists an isolated delayed slip. Blend in observations gradually,
// retaining the configured prior for sparse samples.
export function operatingRate(planned: number, samples: readonly number[]) {
  const valid = samples.filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b);
  if (valid.length < 3) return planned;
  const i = Math.floor(valid.length / 2);
  const median = valid.length % 2 ? valid[i] : (valid[i - 1] + valid[i]) / 2;
  return (planned * 3 + median * valid.length) / (3 + valid.length);
}

// Only the visual feedback is delayed. Locks and persistence track the
// underlying transaction immediately, even when it lasts less than a second.
export function savingFeedback(pending: () => boolean, show: (visible: boolean) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  function dispose() {
    clearTimeout(timer);
    timer = undefined;
  }
  function refresh() {
    if (!pending()) {
      dispose();
      show(false);
    } else if (timer === undefined) timer = setTimeout(() => show(pending()), 1000);
  }
  return { refresh, dispose };
}
