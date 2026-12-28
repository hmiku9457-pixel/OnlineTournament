import { describe, expect, it, vi } from 'vitest';
import { forecastFixtures, type FixtureInput } from '@/domain/eventForecast';
import { projectionPosition, competitionColor } from '@/domain/eventDisplay';
import { configuredSetMinutes } from '@/domain/sports';
import {
  elapsedLabel,
  operatingRate,
  assignmentStarts,
  savingFeedback,
} from '@/domain/operationalTime';
import type { MockAuditEntry } from '@/services/mockAudit';

const minute = 60000;
const player = (id: string) => ({ minutes: 12, people: [id] });
const job = (id: string, person: string, settings: Partial<FixtureInput> = {}): FixtureInput => ({
  id,
  name: id,
  readyAt: 0,
  limit: 2,
  reserved: 0,
  priority: 0,
  steps: [{ games: [player(person)] }],
  ...settings,
});

describe('projector cycle', () => {
  it('uses 60 s per competition and 15 s per page without starving pages', () => {
    const pages = [0, 15, 30, 45, 120, 135, 150].map((s) => projectionPosition(s, 2, 6).page);
    expect(pages).toEqual([0, 1, 2, 3, 4, 5, 0]);
    expect(projectionPosition(59, 2, 6)).toMatchObject({ index: 0, remaining: 1 });
    expect(projectionPosition(60, 2, 6)).toEqual({
      index: 1,
      remaining: 60,
      page: 0,
      rotate: true,
    });
  });
  it('keeps pages advancing with one competition and no progress bar', () => {
    expect(projectionPosition(75, 1, 6)).toMatchObject({ rotate: false, page: 5, index: 0 });
    expect(projectionPosition(0, 0, 0).page).toBe(0);
    expect(competitionColor(['a', 'b'], 'a')).not.toBe(competitionColor(['a', 'b'], 'b'));
  });
});
describe('operating time', () => {
  const entry = (action: MockAuditEntry['action'], at: number): MockAuditEntry => ({
    id: String(at),
    matchId: 'm',
    action,
    at,
    tournamentId: 't',
    description: '',
    actor: 'test',
  });
  it('takes only the current assignment and preserves the audit', () => {
    const audit = [entry('MATCH_MOVED', 4000), entry('MATCH_ASSIGNED', 1000)];
    expect(assignmentStarts(audit).get('m')).toBe(4000);
    expect(assignmentStarts([entry('MATCH_UNASSIGNED', 5000), ...audit]).get('m')).toBeUndefined();
    expect(audit[1].at).toBe(1000);
    expect(elapsedLabel(4000, 69000)).toBe('01:05');
    expect(elapsedLabel(1000, 3662000)).toBe('01:01:01');
    expect(elapsedLabel(undefined, 2000)).toBe('–');
    expect(elapsedLabel(3000, 2000)).toBe('–');
  });
  it('preserves explicit values and isolates table tennis', () => {
    expect(configuredSetMinutes('Tischtennis')).toBe(7);
    expect(configuredSetMinutes('table_tennis', 5)).toBe(5);
    expect(configuredSetMinutes('badminton', 7)).toBe(15);
  });
  it('blends comparable observations only and resists delayed slips', () => {
    expect(operatingRate(7, [9, 8, NaN, 0, -1])).toBe(7);
    expect(operatingRate(7, [4, 5, 300])).toBe(6);
    expect(operatingRate(7, [9, 10, 8, 7])).toBeCloseTo(55 / 7);
  });
});
describe('discrete hall forecast', () => {
  it('never double schedules a confirmed partner, without blocking others', () => {
    const a = job('a', 'P', { steps: [{ games: [{ minutes: 15, people: ['Q', 'P'] }] }] });
    const result = forecastFixtures([a, job('b', 'P'), job('c', 'R')], 2, 0);
    expect(result.map((r) => r.start)).toEqual([0, 15 * minute, 0]);
    expect(result.map((r) => r.end)).toEqual([15 * minute, 27 * minute, 12 * minute]);
    expect(forecastFixtures([a], 1, 0, ['Q'])[0].end).toBeNull();
  });
  it('gives occupied tables precedence over priority and respects dedicated seats', () => {
    const busy = job('z', 'P', { steps: [{ games: [{ ...player('P'), occupied: 'shared' }] }] });
    const rows = forecastFixtures(
      [busy, job('a', 'Q', { priority: 5 }), job('b', 'X', { reserved: 1 })],
      1,
      0,
    );
    expect(rows.find((r) => r.id === 'a')?.start).toBe(12 * minute);
    expect(rows.find((r) => r.id === 'b')?.start).toBe(0);
    expect(forecastFixtures([job('b', 'X')], 0, 0)[0].end).toBeNull();
  });
  it('respects round barriers, pauses, manual start and limited capacity', () => {
    const a = job('a', 'P', {
      readyAt: 5 * minute,
      limit: 1,
      steps: [
        { games: [player('A'), player('B')] },
        { minutes: 10 },
        { games: [player('A')] },
        { minutes: 0, until: 72 * minute },
      ],
    });
    expect(forecastFixtures([a], 4, 0)[0]).toMatchObject({
      start: 5 * minute,
      end: 72 * minute,
      peakTables: 1,
    });
    expect(forecastFixtures([{ ...a, held: true }], 4, 0)[0].end).toBeNull();
  });
});
it('delays only the feedback, cancels short saves and isolates subsequent transactions', () => {
  vi.useFakeTimers();
  try {
    let pending = true;
    const show = vi.fn();
    const feedback = savingFeedback(() => pending, show);
    feedback.refresh();
    vi.advanceTimersByTime(999);
    expect(show).not.toHaveBeenCalled();
    pending = false;
    feedback.refresh();
    pending = true;
    feedback.refresh();
    vi.advanceTimersByTime(999);
    expect(show).not.toHaveBeenCalledWith(true);
    feedback.refresh();
    vi.advanceTimersByTime(1);
    expect(show).toHaveBeenLastCalledWith(true);
    pending = false;
    feedback.refresh();
    expect(show).toHaveBeenLastCalledWith(false);
    pending = true;
    feedback.refresh();
    feedback.dispose();
    vi.advanceTimersByTime(1000);
    expect(show).toHaveBeenLastCalledWith(false);
  } finally {
    vi.useRealTimers();
  }
});
