import { buildTestTournament } from '@/domain/eventTestCopy';
import { rescheduleEventTournament } from '@/domain/eventSchedule';
import { localTournamentStorage, flushPendingLocalTournamentWrites, runLocalEventBatch, isRemoteTournamentStorage } from '@/services/localTournamentStorage';
import { buildPlannedTimeline, plannedActiveBreakMinutes, validatePlannedSchedule, isValidLocalDateTime, isStartAtOrAfterNow, type PlannedScheduleItem } from '@/domain/tournamentSchedule';
import { getPhaseLifecycle, resetPrestartPhaseLifecycle } from '@/services/mockPhaseLifecycle';
import { generatePlayerCodes, generateUniquePlayerCode } from '@/services/mockPlayerCodes';
import { recordMockAudit } from '@/services/mockAudit';
import { hasStartedAnyStage, validatePrestartPhases, estimatePrestartDuration, normalizePrestartPhases, initialPrestartPhases, type PrestartPhaseDraft } from '@/domain/prestartPhasePlanning';
import { newParticipantId, newParticipantIds } from '@/domain/participantIdentity';
import { isAllowedParticipantName, participantNameKey } from '@/domain/participantNames';
import { getRuntimeParticipantNames } from '@/services/mockParticipants';
import { isParticipantWithdrawn } from '@/services/mockWithdrawals';
import { reconcilePrestartDraws, clearPrestartTournamentDraws } from '@/services/mockDrawStore';
import type { VenueLayout } from '@/domain/venueLayout';
import { validateTournamentCreation } from '@/domain/validateTournamentCreation';
import { disciplineLabel, getSportLabel, planningMinutesPerSet } from '@/domain/sports';
import { sportScoring } from '@/domain/sportScoring';
import { estimatePhaseMetrics, estimateKnockoutRoundMinutes } from '@/domain/tournamentCreation';
import { playingRounds } from '@/domain/playingDays';
import { TOURNAMENT_TIME_ZONE } from '@/domain/tournamentLocalTime';

import { type DemoTournament } from '@/data/demoTournaments';
import type { Discipline, StageType, TournamentStage, TournamentStatus } from '@/domain/types';

const STORAGE_KEY = 'online-tournament:local-prototype-tournaments:v1';

export interface MockPhaseInput {
  type: StageType;
  label: string;
  bestOf: number;
  entrantCount: number;
  groupCount: number;
  swissRounds: number;
  knockoutBestOf: number[];
  breakKind?: 'minutes' | 'until' | 'overnight';
  breakMinutes?: number;
  nextDayStart?: string;
  nextDayDate?: string;
  breakUntil?: string;
  breakUntilDate?: string;
  note?: string;
  inlineBreakAfterRound?: number;
  inlineBreakKind?: 'minutes' | 'until';
  inlineBreakMinutes?: number;
  inlineBreakUntil?: string;
  inlineBreakUntilDate?: string;
  dayBreaks?: import('@/domain/playingDays').PlayingDayBreak[];
  extraInlineBreaks?: import('@/domain/playingDays').PlayingRoundPause[];
}

export interface CreateMockTournamentInput {
  name: string;
  sport: string;
  discipline: Discipline;
  tables: number;
  minimumMatches: number;
  participantNames: string[];
  phases: MockPhaseInput[];
  estimatedDurationMinutes: number;
  scheduledStart?: string;
  /** Check the current-time boundary for interactive creations. */
  requireFutureStart?: boolean;
  plannedSchedule?: PlannedScheduleItem[];
  venueLayout?: VenueLayout;
  matchDurationMinutes?: number;
  venueTurnoverMinutes?: number;
  tournamentMode?: 'single' | 'multi';
  plannedDays?: number;
  /** Allowed only after the user confirms replacing an unstarted tournament. */
  overwriteTournamentId?: string;
}

// Only current-development records are supported. There is no import of
// pre-sharding tournament arrays and no special handling for old test fixtures.
const TOURNAMENT_RECORD_PREFIX = `${STORAGE_KEY}:record:`;
const TOURNAMENT_INDEX_KEY = `${STORAGE_KEY}:index:v3`;
type StoredTournament = { tournament: DemoTournament; sortOrder: number };
let previousTournamentRead = new Map<string, string>();

function recordKey(id: string): string { return TOURNAMENT_RECORD_PREFIX + id; }

function readTournamentIds(): string[] {
  const data: unknown = JSON.parse(localTournamentStorage.getItem(TOURNAMENT_INDEX_KEY) ?? '[]');
  if (!Array.isArray(data) || !data.every((id) => typeof id === 'string')) {
    throw new Error('Ungültiger Turnierindex. Bitte den aktuellen Browser-Speicher prüfen.');
  }
  return data;
}

function readLocalTournaments(): DemoTournament[] {
  if (typeof window === 'undefined') return [];
  const entries: StoredTournament[] = [];
  for (const id of readTournamentIds()) {
    const raw = localTournamentStorage.getItem(recordKey(id));
    if (!raw) throw new Error('Ein Turnierdatensatz fehlt. Bitte den Browser-Speicher prüfen.');
    const parsed: StoredTournament = JSON.parse(raw);
    if (!parsed?.tournament || parsed.tournament.id !== id || !Number.isFinite(parsed.sortOrder)) {
      throw new Error('Ungültiger Turnierdatensatz. Bitte den Browser-Speicher prüfen.');
    }
    entries.push(parsed);
  }
  entries.sort((a, b) => b.sortOrder - a.sortOrder);
  const tournaments = entries.map((entry) => entry.tournament);
  previousTournamentRead = new Map(tournaments.map((t) => [t.id, JSON.stringify(t)]));
  return tournaments;
}

function writeLocalTournaments(tournaments: DemoTournament[]) {
  if (typeof window === 'undefined') return;
  const storage = localTournamentStorage;
  const desired = new Map(tournaments.map((t) => [t.id, t]));
  const beforeIds = readTournamentIds();
  const existingIds = new Set(beforeIds);
  const newRecords: string[] = [];
  // Save new records before modifying/removing the old ones. In a failure
  // the old tournament and the existing index remain available.
  try {
    for (const [id, next] of desired) {
      if (existingIds.has(id)) continue;
      const key = recordKey(id);
      if (storage.getItem(key)) throw new Error('Ein Turnier mit dieser Kennung existiert bereits.');
      storage.setItem(key, JSON.stringify({ tournament: next, sortOrder: Date.now() } satisfies StoredTournament));
      newRecords.push(key);
    }
    for (const [id, oldJson] of previousTournamentRead) {
      const next = desired.get(id);
      if (!next || JSON.stringify(next) === oldJson) continue;
      const key = recordKey(id);
      const raw = storage.getItem(key);
      const existing: StoredTournament | null = raw ? JSON.parse(raw) as StoredTournament : null;
      if (!existing || JSON.stringify(existing.tournament) !== oldJson) {
        throw new Error('Das Turnier wurde in einem anderen Tab geändert. Bitte die Seite aktualisieren.');
      }
      storage.setItem(key, JSON.stringify({ tournament: next, sortOrder: existing.sortOrder } satisfies StoredTournament));
    }
    const desiredIds = [...desired.keys()];
    if (JSON.stringify(desiredIds) !== JSON.stringify(beforeIds)) {
      storage.setItem(TOURNAMENT_INDEX_KEY, JSON.stringify(desiredIds));
    }
    for (const id of beforeIds) {
      if (!desired.has(id)) {
        // Once the new index is committed, failure to physically remove an
        // obsolete record is non-fatal. The record is unreachable through the
        // current catalog; reverting the new record would corrupt the index.
        try { storage.removeItem(recordKey(id)); }
        catch { /* Orphaned storage bytes can be removed during a full reset. */ }
      }
    }
  } catch (error) {
    for (const key of newRecords) {
      try { storage.removeItem(key); } catch { /* Keep the old indexed records authoritative. */ }
    }
    throw error;
  }
  previousTournamentRead = new Map(tournaments.map((t) => [t.id, JSON.stringify(t)]));
}

function durationLabel(minutes: number) {
  const rounded = Math.max(0, Math.round(minutes));
  const hours = Math.floor(rounded / 60);
  const remainder = rounded % 60;
  if (hours === 0) return `ca. ${remainder}min`;
  if (remainder === 0) return `ca. ${hours}h`;
  return `ca. ${hours}h ${remainder}min`;
}

function phaseLabel(phases: MockPhaseInput[]) {
  return phases.map((phase) => phase.label).join(' → ');
}

function toStage(tournamentId: string, phase: MockPhaseInput, index: number, nextEntrants?: number): TournamentStage {
  const settings: Record<string, string | number | boolean> = { entrants: phase.entrantCount };
  if (phase.type === 'GROUPS') settings.groups = phase.groupCount;
  if (phase.type === 'BREAK') {
    settings.breakKind = phase.breakKind ?? 'minutes';
    settings.breakMinutes = phase.breakMinutes ?? 15;
    settings.nextDayStart = phase.nextDayStart ?? '09:00';
    settings.nextDayDate = phase.nextDayDate ?? '';
    settings.breakUntil = phase.breakUntil ?? '12:00';
    settings.breakUntilDate = phase.breakUntilDate ?? '';
    settings.note = phase.note ?? '';
  }
  if (phase.dayBreaks?.length) settings.dayBreaks = JSON.stringify(phase.dayBreaks);
  if (phase.extraInlineBreaks?.length) settings.extraInlineBreaks = JSON.stringify(phase.extraInlineBreaks);
  if ((phase.type === 'SWISS' || phase.type === 'KNOCKOUT') && phase.inlineBreakAfterRound) {
    settings.inlineBreakAfterRound = phase.inlineBreakAfterRound;
    settings.inlineBreakKind = phase.inlineBreakKind ?? 'until';
    settings.inlineBreakMinutes = phase.inlineBreakMinutes ?? 15;
    settings.inlineBreakUntil = phase.inlineBreakUntil ?? '13:00';
    settings.inlineBreakUntilDate = phase.inlineBreakUntilDate ?? '';
  }
  if (phase.type === 'SWISS') settings.rounds = phase.swissRounds;
  if (phase.type === 'KNOCKOUT') {
    settings.avoidPriorOpponents = true;
    settings.roundBestOf = phase.knockoutBestOf.join(',');
  }

  return {
    id: `${tournamentId}-phase-${index + 1}`,
    tournamentId,
    name: phase.label,
    type: phase.type,
    orderIndex: index,
    bestOf: phase.bestOf,
    settings,
    advancement: nextEntrants
      ? { type: 'top_n', value: nextEntrants }
      : { type: 'manual', value: 0 },
  };
}

function createId() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `local-${crypto.randomUUID()}`;
  }
  return `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** A started tournament has priority over any older unstarted duplicate.
 * Used to decide whether the creation wizard must show an overwrite modal. */
export function findTournamentNameConflict(name: string): DemoTournament | null {
  const normalized = name.trim().toLocaleLowerCase('de-DE');
  if (!normalized) return null;
  const matches = readLocalTournaments().filter((item) => item.name.trim().toLocaleLowerCase('de-DE') === normalized);
  return matches.find((item) => hasStartedAnyStage(item, getPhaseLifecycle(item).startedStageIds))
    ?? matches[0] ?? null;
}

/** Remove stale local-only data linked to the replaced *unstarted* event.
 * Only known tournament-scoped keys are touched; every other tournament's
 * results, fixtures and director settings remain unchanged. */
export function cleanupReplacedTournamentData(tournamentId: string): void {
  if (typeof window === 'undefined') return;
  const arraysWithTournamentId = [
    'online-tournament:mock-draw-config:v1',
    'online-tournament:mock-phase-lifecycle:v1',
    'online-tournament:swiss-round-fixtures:v1',
    'online-tournament:mock-audit:v1',
    'online-tournament:mock-inline-breaks:v2',
    'online-tournament:group-cutoff-decisions:v1',
  ];
  const arraysWithMatchId = [
    'online-tournament:mock-match-results:v2',
    'online-tournament:mock-match-runtime:v1',
  ];
  const mapsByTournament = [
    'online-tournament:withdrawn-participants:v1',
    'online-tournament:withdrawal-timing:v1',
    'online-tournament:withdrawal-restore:v1',
    'online-tournament:mock-blocked-tables:v1',
  ];
  // Swiss decisions and additional Swiss rounds use composite
  // "tournamentId:stageId" dictionary keys rather than tournamentId fields.
  const mapsByCompositeKey = [
    'online-tournament:swiss-cutoff-decisions:v1',
    'online-tournament:swiss-round-robin-history:v1',
    'online-tournament:swiss-extra-rounds:v1',
  ];
  for (const key of arraysWithTournamentId) {
    try {
      const raw = localTournamentStorage.getItem(key);
      if (!raw) continue;
      const entries: unknown = JSON.parse(raw);
      if (!Array.isArray(entries)) continue;
      const remaining = entries.filter((record) => !record || typeof record !== 'object'
        || (record as { tournamentId?: unknown }).tournamentId !== tournamentId);
      if (remaining.length !== entries.length) localTournamentStorage.setItem(key, JSON.stringify(remaining));
    } catch { /* Preserve unreadable storage rather than deleting unrelated records. */ }
  }
  for (const key of arraysWithMatchId) {
    try {
      const raw = localTournamentStorage.getItem(key);
      if (!raw) continue;
      const entries: unknown = JSON.parse(raw);
      if (!Array.isArray(entries)) continue;
      const remaining = entries.filter((record) => !record || typeof record !== 'object'
        || typeof (record as { matchId?: unknown }).matchId !== 'string'
        || !(record as { matchId: string }).matchId.startsWith(`${tournamentId}-phase-`));
      if (remaining.length !== entries.length) localTournamentStorage.setItem(key, JSON.stringify(remaining));
    } catch { /* Do not mutate malformed user data. */ }
  }
  for (const key of mapsByCompositeKey) {
    try {
      const raw = localTournamentStorage.getItem(key);
      if (!raw) continue;
      const records: unknown = JSON.parse(raw);
      if (!records || typeof records !== 'object' || Array.isArray(records)) continue;
      const remaining = { ...(records as Record<string, unknown>) };
      let changed = false;
      for (const name of Object.keys(remaining)) {
        if (!name.startsWith(`${tournamentId}:`)) continue;
        delete remaining[name];
        changed = true;
      }
      if (changed) localTournamentStorage.setItem(key, JSON.stringify(remaining));
    } catch { /* Do not mutate malformed data. */ }
  }
  for (const key of mapsByTournament) {
    try {
      const raw = localTournamentStorage.getItem(key);
      if (!raw) continue;
      const records: unknown = JSON.parse(raw);
      if (!records || typeof records !== 'object' || Array.isArray(records)
        || !Object.prototype.hasOwnProperty.call(records, tournamentId)) continue;
      const remaining = { ...(records as Record<string, unknown>) };
      delete remaining[tournamentId];
      localTournamentStorage.setItem(key, JSON.stringify(remaining));
    } catch { /* Do not delete other tournaments' records. */ }
  }
}

function validateCreationInput(input: CreateMockTournamentInput): void {
  // Programmatic fixtures may omit a planned start time.
  if (input.scheduledStart !== undefined && !isValidLocalDateTime(input.scheduledStart)) {
    throw new Error('Ungültiges Turnierdatum oder Startzeit.');
  }
  if (input.requireFutureStart && !isStartAtOrAfterNow(input.scheduledStart ?? '')) {
    throw new Error('Der geplante Turnierstart darf nicht in der Vergangenheit liegen.');
  }
  const scheduleIssues = validatePlannedSchedule(input.plannedSchedule ?? []);
  if (scheduleIssues.length) throw new Error(scheduleIssues[0]);
  if (input.requireFutureStart) {
    const creationIssues = validateTournamentCreation(input);
    if (creationIssues.length) throw new Error(creationIssues[0]);
  }
}

/** Build a new event without touching any storage. Both persistence modes share validation. */
export function buildNewTournament(input: CreateMockTournamentInput): DemoTournament {
  validateCreationInput(input);
  const id = createId();
  const stages = input.phases.map((phase, index) => {
    const nextCompetition = input.phases.slice(index + 1).find((next) => next.type !== 'BREAK');
    return toStage(id, phase, index, nextCompetition?.entrantCount);
  });
  const tournament: DemoTournament = {
    id,
    name: input.name.trim(),
    subtitle: `${disciplineLabel(input.discipline)} · ${phaseLabel(input.phases)}`,
    status: 'READY',
    visibility: 'PRIVATE',
    sport: getSportLabel(input.sport),
    discipline: input.discipline,
    participants: input.participantNames.length,
    tables: input.tables,
    activeTables: 0,
    runningMatches: 0,
    openConfirmations: 0,
    phasesLabel: phaseLabel(input.phases),
    estimatedDuration: durationLabel(input.estimatedDurationMinutes),
    lastUpdate: 'gerade erstellt',
    stages,
    areas: [{ name: 'Standardbereich', tables: `1–${input.tables}`, preferred: 'Automatische Zuweisung', mode: 'offen' }],
    participantNames: input.participantNames,
    participantIds: newParticipantIds(input.participantNames),
    participantCodes: generatePlayerCodes(input.participantNames),
    isLocalPrototype: true,
    hasStarted: false,
    venueLayout: input.venueLayout,
    matchDurationMinutes: input.matchDurationMinutes ?? 15,
    venueTurnoverMinutes: input.venueTurnoverMinutes ?? 0,
    minimumMatches: input.minimumMatches,
    tournamentMode: input.tournamentMode ?? 'single',
    plannedDays: input.tournamentMode === 'multi' ? input.plannedDays ?? 2 : 1,
    timeZone: TOURNAMENT_TIME_ZONE,
    scheduledStart: input.scheduledStart,
    plannedSchedule: input.plannedSchedule?.map((entry) => ({ ...entry })) ?? [],
  };

  return tournament;
}

export function createMockTournament(input: CreateMockTournamentInput): DemoTournament {
  const tournament = buildNewTournament(input);
  const id = tournament.id;
  const existing = readLocalTournaments();
  const normalizedName = input.name.trim().toLocaleLowerCase('de-DE');
  const nameMatches = existing.filter((item) => item.name.trim().toLocaleLowerCase('de-DE') === normalizedName);
  const protectedMatch = nameMatches.find((item) => hasStartedAnyStage(item, getPhaseLifecycle(item).startedStageIds));
  if (input.requireFutureStart && protectedMatch) throw new Error('Ein bereits gestartetes oder abgeschlossenes Turnier trägt diesen Namen. Bitte einen anderen Turniernamen wählen.');
  if (input.requireFutureStart && nameMatches.length && (!input.overwriteTournamentId
    || !nameMatches.some((item) => item.id === input.overwriteTournamentId))) {
    throw new Error('Ein nicht gestartetes Turnier trägt diesen Namen. Bitte das Überschreiben bestätigen.');
  }
  if (input.requireFutureStart && input.overwriteTournamentId && (nameMatches.length !== 1
    || nameMatches[0].id !== input.overwriteTournamentId)) {
    throw new Error('Das zuvor ausgewählte Turnier wurde zwischenzeitlich verändert. Bitte den Namenskonflikt erneut prüfen.');
  }
  // Replace the unstarted record with a NEW identity; old prestart draws and
  // lifecycle snapshots cannot accidentally attach to the replacement.
  writeLocalTournaments([tournament, ...existing.filter((item) => item.id !== id && item.id !== input.overwriteTournamentId)]);
  if (input.overwriteTournamentId) cleanupReplacedTournamentData(input.overwriteTournamentId);
  return tournament;
}

/** Interactive creations wait for the canonical multi-key IndexedDB commit
 * before the wizard clears its draft or navigates away. */
export async function createMockTournamentAtomic(input: CreateMockTournamentInput): Promise<DemoTournament> {
  const tournament = createMockTournament(input);
  await flushPendingLocalTournamentWrites();
  return tournament;
}

/** Reconstruct all planned phase timestamps from the actual phase plan.
 * The plan is indicative and remains separate from live phase lifecycle.
 * A custom awards time is retained unless the rebuilt program would finish
 * later than the ceremony; an automatic ceremony follows the new finish. */
function recalculatedPrestartPlan(tournament: DemoTournament, phases: PrestartPhaseDraft[]) {
  if (!tournament.scheduledStart || !isValidLocalDateTime(tournament.scheduledStart)
    || !tournament.plannedSchedule?.length) return null;
  const scoring = sportScoring(tournament.sport);
  const timed = scoring.mode === 'score';
  const timing = timed
    ? { matchDurationMinutes: tournament.matchDurationMinutes ?? 15, venueTurnoverMinutes: tournament.venueTurnoverMinutes ?? 0 }
    : { minutesPerSet: planningMinutesPerSet(tournament.sport) };
  const scheduleFor = (stages: PrestartPhaseDraft[]) => {
    // A saved baseline never changes just because a director drags players
    // between groups. Actual differences are applied on phase start in the
    // live projection, retaining the original schedule for comparison.
    const minutes = stages.map((phase) =>
      estimatePhaseMetrics(phase, tournament.tables, timing).estimatedDurationMinutes);
    const timeline = buildPlannedTimeline(tournament.scheduledStart!, stages.map((phase, index) => ({
      label: phase.label, note: phase.type === 'BREAK' ? phase.note : undefined,
      type: phase.type, estimatedMinutes: minutes[index],
      breakKind: phase.breakKind, breakMinutes: phase.breakMinutes,
      breakUntil: phase.breakUntil, breakUntilDate: phase.breakUntilDate || undefined,
      nextDayStart: phase.nextDayStart,
      nextDayDate: phase.nextDayDate,
      roundCount: playingRounds(phase) || undefined,
      roundDurationsMinutes: phase.type === 'KNOCKOUT'
        ? estimateKnockoutRoundMinutes(phase.entrantCount, tournament.tables, phase.bestOf, phase.knockoutBestOf, timing)
        : undefined,
      inlineBreakAfterRound: phase.inlineBreakAfterRound,
      inlineBreakKind: phase.inlineBreakKind,
      inlineBreakMinutes: phase.inlineBreakMinutes, inlineBreakUntil: phase.inlineBreakUntil,
      inlineBreakUntilDate: phase.inlineBreakUntilDate || undefined,
      dayBreaks: phase.dayBreaks, extraInlineBreaks: phase.extraInlineBreaks,
    })));
    const playing = minutes.reduce((total, value, index) => total + (stages[index].type === 'BREAK' ? 0 : value), 0);
    return { timeline, duration: playing + plannedActiveBreakMinutes(timeline) };
  };
  const recalculated = scheduleFor(phases);
  const awards = tournament.plannedSchedule.find((entry) => entry.id === 'award-ceremony');
  const oldWasAutomatic = awards?.autoTime === true;
  const ceremonyAt = oldWasAutomatic ? recalculated.timeline.estimatedEnd : awards?.at;
  const otherEntries = tournament.plannedSchedule.filter((entry) =>
    entry.type === 'other' && entry.id !== 'award-ceremony');
  const plannedSchedule = [
    ...recalculated.timeline.items,
    ...otherEntries,
    ...(awards && ceremonyAt ? [{ ...awards, at: ceremonyAt }] : []),
  ];
  if (awards && !oldWasAutomatic && ceremonyAt && ceremonyAt < recalculated.timeline.estimatedEnd) {
    recalculated.timeline.warnings.push({ phaseIndex: -1,
      message: `Die manuell gewählte Siegerehrung um ${ceremonyAt} liegt vor dem neu prognostizierten Turnierende ${recalculated.timeline.estimatedEnd}. Bitte die Uhrzeit ausdrücklich korrigieren.` });
  }
  return { ...recalculated, plannedSchedule };
}

/** Persist the effective number of groups once a phase actually starts.
 * Empty groups cease to exist, so all downstream grouping views see the
 * same compact stage and no dangling empty group columns. */
export function persistStartedGroupCount(tournamentId: string, stageId: string, count: number) {
  const all = readLocalTournaments();
  const tournament = all.find((item) => item.id === tournamentId);
  if (!tournament || count < 1) return;
  const stage = tournament.stages.find((item) => item.id === stageId);
  if (!stage || stage.type !== 'GROUPS') return;
  stage.settings.groups = count;
  writeLocalTournaments(all);
}

/** Call after a pre-start registration or withdrawal changes the active field.
 * No tournament format, group setting, or Swiss round count is rewritten. */
export function refreshPrestartSchedule(tournamentId: string): void {
  const all = readLocalTournaments();
  const tournament = all.find((item) => item.id === tournamentId);
  if (!tournament || tournament.hasStarted) return;
  const activeCount = getRuntimeParticipantNames(tournament)
    .filter((name) => !isParticipantWithdrawn(tournament, name)).length;
  const phases = normalizePrestartPhases(initialPrestartPhases(tournament), activeCount);
  const plan = recalculatedPrestartPlan(tournament, phases);
  if (!plan || plan.timeline.warnings.length) return;
  const updated = { ...tournament, plannedSchedule: plan.plannedSchedule,
    estimatedDuration: durationLabel(plan.duration) };
  writeLocalTournaments(all.map((item) => item.id === tournamentId ? updated : item));
}

/** Warn the director when registrations/withdrawals invalidate a fixed date,
 * without silently rewriting the planned deadline. */
export function getPrestartScheduleIssues(tournament: DemoTournament): string[] {
  if (tournament.hasStarted) return [];
  const activeCount = getRuntimeParticipantNames(tournament)
    .filter((name) => !isParticipantWithdrawn(tournament, name)).length;
  if (activeCount < 2) return [];
  const phases = normalizePrestartPhases(initialPrestartPhases(tournament), activeCount);
  return recalculatedPrestartPlan(tournament, phases)?.timeline.warnings.map((warning) => warning.message) ?? [];
}

/** Current calculated forecast, including conflicts, without overwriting the
 * last confirmed public timetable. A warning means this is unconfirmed. */
export function getPrestartScheduleProjection(tournament: DemoTournament): {
  estimatedEnd: string; issues: string[];
} | null {
  if (tournament.hasStarted) return null;
  const activeCount = getRuntimeParticipantNames(tournament)
    .filter((name) => !isParticipantWithdrawn(tournament, name)).length;
  if (activeCount < 2) return null;
  const phases = normalizePrestartPhases(initialPrestartPhases(tournament), activeCount);
  const projection = recalculatedPrestartPlan(tournament, phases);
  return projection ? { estimatedEnd: projection.timeline.estimatedEnd,
    issues: projection.timeline.warnings.map((warning) => warning.message) } : null;
}

/** Reconfigure a local tournament only until its very first start.
 * Active participants are computed again at save-time to reject stale edits.
 * Draws and lifecycle snapshots are discarded, but registration/codes/withdrawals
 * and other tournaments are untouched.
 */
/** The opened director plan's concurrency stamp covers stages, roster and
 * prepared draws, not just the tournament status. This prevents stale editor
 * tabs from deleting group assignments entered elsewhere. */
export function prestartPlanningFingerprint(tournament: DemoTournament): string {
  let draws: unknown = [];
  try {
    const value: unknown = JSON.parse(localTournamentStorage.getItem('online-tournament:mock-draw-config:v1') ?? '[]');
    draws = Array.isArray(value) ? value.filter((entry) => entry && typeof entry === 'object'
      && (entry as { tournamentId?: string }).tournamentId === tournament.id) : [];
  } catch { /* Leave malformed draws out of the stamp; writes still validate. */ }
  const roster = getRuntimeParticipantNames(tournament);
  const active = roster.filter((name) => !isParticipantWithdrawn(tournament, name));
  return JSON.stringify([tournament.stages, tournament.plannedSchedule ?? [], tournament.participantIds ?? {}, roster, active, draws]);
}

/** Compare only sporting settings. Cosmetic/generated stage IDs do not
 * represent a change to the director's plan. */
function samePrestartPlan(tournament: DemoTournament, drafts: PrestartPhaseDraft[]): boolean {
  const before = initialPrestartPhases(tournament);
  if (before.length !== drafts.length) return false;
  const canonical = (phase: PrestartPhaseDraft) => JSON.stringify({
    type: phase.type, label: phase.label.trim(), entrantCount: phase.entrantCount,
    bestOf: phase.type === 'BREAK' ? null : phase.bestOf,
    groups: phase.type === 'GROUPS' ? phase.groupCount : null,
    swissRounds: phase.type === 'SWISS' ? phase.swissRounds : null,
    knockoutBestOf: phase.type === 'KNOCKOUT' ? phase.knockoutBestOf : null,
    breakKind: phase.type === 'BREAK' ? phase.breakKind : null,
    breakMinutes: phase.type === 'BREAK' && phase.breakKind === 'minutes' ? phase.breakMinutes : null,
    nextDayStart: phase.type === 'BREAK' && phase.breakKind === 'overnight' ? phase.nextDayStart : null,
    nextDayDate: phase.type === 'BREAK' && phase.breakKind === 'overnight' ? phase.nextDayDate ?? '' : null,
    breakUntil: phase.type === 'BREAK' && phase.breakKind === 'until' ? phase.breakUntil : null,
    breakUntilDate: phase.type === 'BREAK' && phase.breakKind === 'until' ? phase.breakUntilDate : null,
    note: phase.type === 'BREAK' ? phase.note : null,
    inlineBreakAfterRound: phase.type === 'SWISS' || phase.type === 'KNOCKOUT' ? phase.inlineBreakAfterRound : null,
    inlineBreakKind: phase.inlineBreakAfterRound ? phase.inlineBreakKind : null,
    inlineBreakMinutes: phase.inlineBreakAfterRound && phase.inlineBreakKind === 'minutes' ? phase.inlineBreakMinutes : null,
    inlineBreakUntil: phase.inlineBreakAfterRound && phase.inlineBreakKind === 'until' ? phase.inlineBreakUntil : null,
    inlineBreakUntilDate: phase.inlineBreakAfterRound && phase.inlineBreakKind === 'until' ? phase.inlineBreakUntilDate : null,
    dayBreaks: phase.dayBreaks ?? [],
    extraInlineBreaks: phase.extraInlineBreaks ?? [],
  });
  return before.every((phase, index) => canonical(phase) === canonical(drafts[index]));
}

/** LocalStorage has no multi-key transaction. Keep byte-for-byte snapshots of
 * every key changed by a director phase save, including its audit record.
 * On failure restore the complete previous state or flag restoration failure. */
const PRESTART_SHARED_RECORD_KEYS = [
  'online-tournament:mock-draw-config:v1',
  'online-tournament:mock-phase-lifecycle:v1',
  'online-tournament:mock-audit:v1',
] as const;

function withPrestartRollback(tournamentId: string, action: () => void): { ok: boolean; rollbackFailed: boolean } {
  const storage = localTournamentStorage;
  const tournamentKey = recordKey(tournamentId);
  const originalTournament = storage.getItem(tournamentKey);
  const snapshots = PRESTART_SHARED_RECORD_KEYS.map((key) => {
    const original = storage.getItem(key);
    const parsed: unknown = JSON.parse(original ?? '[]');
    if (!Array.isArray(parsed)) throw new Error('Ungültiger gespeicherter Turnierzustand.');
    return {
      key, original, previous: parsed.filter((item) =>
        item && typeof item === 'object' && (item as { tournamentId?: string }).tournamentId === tournamentId),
    };
  });
  try {
    action();
    return { ok: true, rollbackFailed: false };
  } catch {
    let rollbackFailed = false;
    try {
      if (originalTournament === null) storage.removeItem(tournamentKey);
      else storage.setItem(tournamentKey, originalTournament);
    } catch { rollbackFailed = true; }
    // Restore only the affected tournament's draw/lifecycle/audit records.
    // Another tournament's records must survive a rollback.
    for (const { key, original, previous } of snapshots) {
      try {
        const latest: unknown = JSON.parse(storage.getItem(key) ?? '[]');
        if (!Array.isArray(latest)) throw new Error('Invalid storage records');
        const unaffected = latest.filter((item) =>
          !item || typeof item !== 'object'
          || (item as { tournamentId?: string }).tournamentId !== tournamentId);
        if (original === null && previous.length === 0 && unaffected.length === 0) {
          storage.removeItem(key);
        } else {
          storage.setItem(key, JSON.stringify([...previous, ...unaffected]));
        }
      } catch { rollbackFailed = true; }
    }
    window.dispatchEvent(new Event('mock-runtime-change'));
    window.dispatchEvent(new Event('mock-draw-change'));
    window.dispatchEvent(new Event('mock-phase-change'));
    return { ok: false, rollbackFailed };
  }
}

export function updatePrestartTournamentPhases(
  tournamentId: string,
  drafts: PrestartPhaseDraft[],
  expectedFingerprint?: string,
  manuallyConfirmedCeremonyAt?: string,
): { ok: boolean; error?: string; tournament?: DemoTournament; unchanged?: boolean } {
  const all = readLocalTournaments();
  const previous = all.find((item) => item.id === tournamentId);
  if (!previous) return { ok: false, error: 'Turnier nicht gefunden.' };
  if (hasStartedAnyStage(previous, getPhaseLifecycle(previous).startedStageIds)) {
    return { ok: false, error: 'Die Phasen lassen sich nur vor dem ersten Turnierstart ändern.' };
  }
  if (expectedFingerprint !== undefined && expectedFingerprint !== prestartPlanningFingerprint(previous)) {
    return { ok: false, error: 'Die Turnierplanung, die Teilnehmer oder die Auslosung wurden in einem anderen Tab geändert. Bitte die aktuelle Planung neu öffnen und deine Änderungen überprüfen.' };
  }
  const sportingPhasesChanged = !samePrestartPlan(previous, drafts);
  if (!sportingPhasesChanged && manuallyConfirmedCeremonyAt === undefined)
    return { ok: true, tournament: previous, unchanged: true };

  const active = getRuntimeParticipantNames(previous).filter((name) => !isParticipantWithdrawn(previous, name));
  const errors = validatePrestartPhases(drafts, active.length);
  if (errors.length) return { ok: false, error: errors[0] };

  const newPlan = recalculatedPrestartPlan(previous, drafts);
  if (newPlan && manuallyConfirmedCeremonyAt !== undefined) {
    const ceremony = newPlan.plannedSchedule.find((item) => item.id === 'award-ceremony');
    if (!ceremony || ceremony.autoTime) return { ok: false, error: 'Keine manuelle Siegerehrung vorhanden.' };
    if (!isValidLocalDateTime(manuallyConfirmedCeremonyAt)
      || manuallyConfirmedCeremonyAt < newPlan.timeline.estimatedEnd) {
      return { ok: false, error: 'Die neue Uhrzeit der Siegerehrung muss am oder nach dem Turnierende liegen.' };
    }
    ceremony.at = manuallyConfirmedCeremonyAt;
    newPlan.timeline.warnings = newPlan.timeline.warnings.filter((warning) => warning.phaseIndex !== -1);
  }
  if (newPlan?.timeline.warnings.length) return { ok: false, error: newPlan.timeline.warnings[0].message };
  if (newPlan) {
    const scheduleIssues = validatePlannedSchedule(newPlan.plannedSchedule);
    if (scheduleIssues.length) return { ok: false, error: scheduleIssues[0] };
  }

  // A ceremony-only update must never replace stage identities or erase
  // pre-start group/bracket draws. Only the itinerary is changed.
  if (!sportingPhasesChanged && newPlan) {
    const updated: DemoTournament = { ...previous, plannedSchedule: newPlan.plannedSchedule,
      lastUpdate: 'gerade eben' };
    let ceremonyTransaction: { ok: boolean; rollbackFailed: boolean };
    try {
      ceremonyTransaction = withPrestartRollback(tournamentId, () => {
        writeLocalTournaments(all.map((item) => item.id === tournamentId ? updated : item));
        recordMockAudit({ tournamentId, actor: 'Turnierleitung (lokal)', action: 'PRESTART_CEREMONY_CHANGED',
          description: 'Zeitpunkt der Siegerehrung manuell angepasst; Auslosung und Phasen unverändert.' });
      });
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'Siegerehrung konnte nicht gespeichert werden.' };
    }
    if (!ceremonyTransaction.ok) return { ok: false, error: ceremonyTransaction.rollbackFailed
      ? 'Speicherfehler: Wiederherstellung der Siegerehrung nicht vollständig. Bitte neu laden.'
      : 'Speicherfehler: Die Siegerehrung wurde nicht verändert.' };
    window.dispatchEvent(new CustomEvent('mock-runtime-change'));
    return { ok: true, tournament: updated };
  }

  const phases: MockPhaseInput[] = drafts.map((phase, index) => ({
    type: phase.type, label: phase.label.trim(), entrantCount: phase.entrantCount,
    groupCount: phase.groupCount, swissRounds: phase.swissRounds,
    bestOf: phase.bestOf, knockoutBestOf: [...phase.knockoutBestOf],
    breakKind: phase.breakKind, breakMinutes: phase.breakMinutes,
    nextDayStart: phase.nextDayStart, nextDayDate: phase.nextDayDate, breakUntil: phase.breakUntil,
    breakUntilDate: phase.breakUntilDate || newPlan?.timeline.items.find((item) => item.id === `phase-${index + 1}`)?.at.slice(0, 10),
    note: phase.note, inlineBreakAfterRound: phase.inlineBreakAfterRound, inlineBreakKind: phase.inlineBreakKind,
    inlineBreakMinutes: phase.inlineBreakMinutes, inlineBreakUntil: phase.inlineBreakUntil,
    inlineBreakUntilDate: phase.inlineBreakUntilDate || newPlan?.timeline.items.find((item) => item.id === `inline-break-${index + 1}`)?.at.slice(0, 10),
    dayBreaks: phase.dayBreaks, extraInlineBreaks: phase.extraInlineBreaks,
  }));
  const stages = phases.map((phase, index) => {
    const nextPlaying = phases.slice(index + 1).find((item) => item.type !== 'BREAK');
    return toStage(previous.id, phase, index, nextPlaying?.entrantCount);
  });
  const label = phaseLabel(phases);
  const updated: DemoTournament = {
    ...previous,
    stages,
    phasesLabel: label,
    subtitle: `${disciplineLabel(previous.discipline)} · ${label}`,
    estimatedDuration: durationLabel(newPlan?.duration ?? estimatePrestartDuration(previous, drafts)),
    ...(newPlan ? { plannedSchedule: newPlan.plannedSchedule } : {}),
    lastUpdate: 'gerade eben',
  };

  let transaction: { ok: boolean; rollbackFailed: boolean };
  try {
    transaction = withPrestartRollback(tournamentId, () => {
      writeLocalTournaments(all.map((item) => item.id === tournamentId ? updated : item));
      clearPrestartTournamentDraws(tournamentId);
      resetPrestartPhaseLifecycle(previous);
      recordMockAudit({
        tournamentId, actor: 'Turnierleitung (lokal)', action: 'PRESTART_PHASES_CHANGED',
        description: `Phasenplanung vor Turnierstart angepasst: ${active.length} aktive Teilnehmer; neue Auslosung erforderlich.`,
        before: previous.phasesLabel, after: label,
      });
    });
  } catch {
    return { ok: false, error: 'Der vorherige Turnierstand konnte nicht gesichert werden. Es wurden keine Änderungen vorgenommen.' };
  }
  if (!transaction.ok) return { ok: false, error: transaction.rollbackFailed
    ? 'Speicherfehler: Die Wiederherstellung war nicht vollständig möglich. Bitte den Browser-Speicher prüfen und die Seite neu laden.'
    : 'Speicherfehler: Der ursprüngliche Turnierstand einschließlich der Auslosung wurde wiederhergestellt.' };
  window.dispatchEvent(new CustomEvent('mock-runtime-change'));
  return { ok: true, tournament: updated };
}

/** Serialize prestart writes to shared draw/lifecycle/audit arrays across all
 * tournaments. Tourneys have independent records, but these ancillary arrays
 * still require a global cross-tab guard. */
export async function updatePrestartTournamentPhasesSafely(
  tournamentId: string, drafts: PrestartPhaseDraft[], expectedFingerprint: string,
  manuallyConfirmedCeremonyAt?: string,
): Promise<ReturnType<typeof updatePrestartTournamentPhases>> {
  const perform = () => updatePrestartTournamentPhases(tournamentId, drafts, expectedFingerprint, manuallyConfirmedCeremonyAt);
  if (typeof navigator !== 'undefined' && navigator.locks?.request) {
    return navigator.locks.request('online-tournament:prestart:shared-storage', { mode: 'exclusive' }, async () => {
      const result = perform();
      if (result.ok) await flushPendingLocalTournamentWrites();
      return result;
    });
  }
  if (typeof indexedDB === 'undefined') {
    return { ok: false, error: 'Die sichere Speichersperre ist in diesem Browser nicht verfügbar.' };
  }
  return new Promise<ReturnType<typeof updatePrestartTournamentPhases>>((resolve) => {
    const request = indexedDB.open('online-tournament:prestart-locks:v1', 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains('locks')) request.result.createObjectStore('locks');
    };
    request.onerror = () => resolve({ ok: false, error: 'Die Speichersperre konnte nicht geöffnet werden.' });
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('locks', 'readwrite');
      const store = tx.objectStore('locks');
      let result: ReturnType<typeof updatePrestartTournamentPhases> = {
        ok: false, error: 'Die Speichersperre wurde abgebrochen.',
      };
      const read = store.get('shared-storage');
      read.onsuccess = () => {
        result = perform();
        store.put((Number(read.result) || 0) + 1, 'shared-storage');
      };
      tx.oncomplete = () => { db.close(); resolve(result); };
      tx.onerror = () => { db.close(); resolve({ ok: false, error: 'Fehler beim Sperren des Turnierspeichers.' }); };
      tx.onabort = () => { db.close(); resolve({ ok: false, error: 'Die Speichersperre wurde abgebrochen.' }); };
    };
  }).then(async (result) => {
    if (result.ok) await flushPendingLocalTournamentWrites();
    return result;
  });
}

/** Create independent, unstarted test competitions in one local storage batch.
 * Do not copy runtime keys, withdrawals, manually prepared draws or access codes. */
export async function copyLocalEventTournaments(ids:string[]):Promise<DemoTournament[]> {
 await flushPendingLocalTournamentWrites();
 const all=readLocalTournaments();
 const originals=ids.map(id=>all.find(t=>t.id===id));
 if(new Set(ids).size!==ids.length||originals.some(t=>!t||hasStartedAnyStage(t,getPhaseLifecycle(t).startedStageIds)))
  throw new Error('Mindestens ein Wettbewerb fehlt oder wurde bereits gestartet.');
 const usedNames=new Set(all.map(t=>t.name.trim().toLocaleLowerCase('de-DE')));
 const usedCodes=new Set(all.flatMap(t=>Object.values(t.participantCodes??{})));
 const copies=originals.map(t=>{
  const original=t!;
  const base=original.name+' (Testkopie)';
  let name=base,n=2;
  while(usedNames.has(name.toLocaleLowerCase('de-DE')))name=base+' '+n++;
  usedNames.add(name.toLocaleLowerCase('de-DE'));
  return buildTestTournament(original,createId(),name,usedCodes);
 });
 writeLocalTournaments([...copies,...all]);
 await flushPendingLocalTournamentWrites();
 window.dispatchEvent(new Event('mock-runtime-change'));
 return copies;
}

/** Compensate for a rejected event save, without touching originals or any
 * test competition that has already been changed or started elsewhere. */
export async function removeUnchangedEventCopies(copies:DemoTournament[]):Promise<void>{
 await flushPendingLocalTournamentWrites();
 const all=readLocalTournaments(),expected=new Map(copies.map(t=>[t.id,JSON.stringify(t)]));
 if(copies.some(t=>{const current=all.find(v=>v.id===t.id);return !current||JSON.stringify(current)!==expected.get(t.id)||hasStartedAnyStage(current,getPhaseLifecycle(current).startedStageIds);}))
  throw new Error('Testturniere wurden inzwischen verändert; sie bleiben zur manuellen Zuordnung erhalten.');
 writeLocalTournaments(all.filter(t=>!expected.has(t.id)));
 await flushPendingLocalTournamentWrites();
 window.dispatchEvent(new Event('mock-runtime-change'));
}

export interface EventPlaceholderRow {
 id:string;name:string;discipline:Discipline;current:number;add:number;reason?:string;
}
export function localEventPlaceholderPlan(ids:readonly string[],target:number):EventPlaceholderRow[]{
 if(!Number.isInteger(target)||target<2||target>200)throw new Error('Zielanzahl muss zwischen 2 und 200 liegen.');
 const all=readLocalTournaments();
 return [...new Set(ids)].map(id=>{
  const t=all.find(t=>t.id===id);
  if(!t)return {id,name:'Nicht verfügbares Turnier',discipline:'SINGLES',current:0,add:0,reason:'Turnier fehlt'};
  const current=t.participantNames?.length??0;
  const reason=hasStartedAnyStage(t,getPhaseLifecycle(t).startedStageIds)||!['DRAFT','REGISTRATION','READY'].includes(t.status)
   ?'Bereits gestartet oder abgeschlossen'
   :current!==t.participants?'Teilnehmerbestand nicht vollständig verfügbar':undefined;
  return {id,name:t.name,discipline:t.discipline,current,add:reason?0:Math.max(0,target-current),reason};
 });
}
/** Fill, never replace, existing participants. Names and codes are unique
 * across the local catalog so independent test entries do not cause false
 * event-wide name collisions. One canonical commit for the entire operation. */
export async function fillLocalEventPlaceholders(ids:readonly string[],target:number,expected:readonly EventPlaceholderRow[]):Promise<number>{
 await flushPendingLocalTournamentWrites();
 if(isRemoteTournamentStorage())throw new Error('Platzhalter sind nur für lokale Turniere verfügbar.');
 let count=0;
 runLocalEventBatch(()=>{
  const plan=localEventPlaceholderPlan(ids,target);
  if(JSON.stringify(plan)!==JSON.stringify(expected))throw new Error('Teilnehmerbestand wurde geändert. Bitte Vorschau prüfen und erneut bestätigen.');
  if(plan.some(row=>row.reason==='Turnier fehlt'))throw new Error('Mindestens ein zugeordnetes Turnier fehlt.');
  const all=readLocalTournaments();
  const names=new Set(all.flatMap(t=>(t.participantNames??[]).flatMap(name=>name.split(/\s+\/\s+/))).map(participantNameKey));
  const codes=new Set(all.flatMap(t=>Object.values(t.participantCodes??{})));
  let serial=1;
  function nextName(prefix:string){
   let name:string;do{name=prefix+' '+String(serial++).padStart(3,'0');}while(names.has(participantNameKey(name)));
   names.add(participantNameKey(name));return name;
  }
  const additions=new Map<string,string[]>();
  const updated=all.map(t=>{
   const row=plan.find(p=>p.id===t.id);
   if(!row?.add)return t;
   const participantNames=[...(t.participantNames??[])],participantIds={...(t.participantIds??{})},participantCodes={...(t.participantCodes??{})};
   const added:string[]=[];
   for(let i=0;i<row.add;i++){
    const name=t.discipline==='TEAMS'?nextName('Testmannschaft'):t.discipline==='DOUBLES'?nextName('Testspieler')+' / '+nextName('Testspieler'):nextName('Testspieler');
    participantNames.push(name);added.push(name);
    participantIds[name]=newParticipantId();
    const code=generateUniquePlayerCode(codes);codes.add(code);participantCodes[name]=code;
   }
   additions.set(t.id,added);count+=added.length;
   return {...t,participantNames,participantIds,participantCodes,participants:participantNames.length,lastUpdate:'gerade eben'};
  });
  if(!count)return;
  writeLocalTournaments(updated);
  for(const [id,added] of additions){
   refreshPrestartSchedule(id);
   const t=readLocalTournaments().find(t=>t.id===id)!;
   reconcilePrestartDraws(t);
   recordMockAudit({tournamentId:id,actor:'Turnierleitung (lokal)',action:'PARTICIPANT_ADDED',description:added.length+' Platzhalter-Teilnehmer hinzugefügt',after:added.join(', ')});
  }
 });
 await flushPendingLocalTournamentWrites();
 if(count)window.dispatchEvent(new Event('mock-runtime-change'));
 return count;
}

export async function rescheduleLocalTournament(id:string,expected:DemoTournament,newStart:string):Promise<DemoTournament>{
 await flushPendingLocalTournamentWrites();
 const all=readLocalTournaments(),current=all.find(t=>t.id===id);
 if(!current||JSON.stringify(current)!==JSON.stringify(expected))throw new Error('Turnierstand geändert. Bitte Planung neu laden.');
 const next=rescheduleEventTournament(current,newStart,getPhaseLifecycle(current).startedStageIds);
 writeLocalTournaments(all.map(t=>t.id===id?next:t));
 await flushPendingLocalTournamentWrites();
 window.dispatchEvent(new Event('mock-runtime-change'));
 return next;
}
export function getAllMockTournaments(): DemoTournament[] {
  return readLocalTournaments();
}

export function getMockTournament(tournamentId?: string): DemoTournament {
  const local = readLocalTournaments().find((item) => item.id === tournamentId);
  if (local) return local;
  // A supplied but unknown ID must never silently open a different event.
  const firstLocal = tournamentId ? undefined : readLocalTournaments()[0];
  if (firstLocal) return firstLocal;
  return {
    id: tournamentId ?? 'local-empty',
    name: 'Noch kein Turnier erstellt',
    subtitle: 'Erstelle zuerst ein lokales Testturnier.',
    status: 'DRAFT',
    visibility: 'PRIVATE',
    sport: 'Tischtennis',
    discipline: 'SINGLES',
    participants: 0,
    tables: 1,
    activeTables: 0,
    runningMatches: 0,
    openConfirmations: 0,
    phasesLabel: 'Keine Phasen',
    estimatedDuration: '–',
    lastUpdate: '–',
    stages: [],
    areas: [{ name: 'Standardbereich', tables: '1', preferred: '–', mode: 'offen' }],
    participantNames: [],
    isLocalPrototype: true,
    hasStarted: false,
  };
}

export function updateMockTournamentStatus(tournamentId: string, status: TournamentStatus): DemoTournament {
  const local = readLocalTournaments();
  const localTournament = local.find((item) => item.id === tournamentId);
  if (localTournament) {
    if (['ABORTED', 'FINISHED'].includes(localTournament.status) && status !== localTournament.status) return localTournament;
    const updated = {
      ...localTournament,
      status,
      hasStarted: localTournament.hasStarted || status === 'RUNNING',
      lastUpdate: 'gerade eben',
    };
    writeLocalTournaments(local.map((item) => item.id === tournamentId ? updated : item));
    if (localTournament.status !== status && (status === 'PAUSED' || (status === 'RUNNING' && localTournament.status === 'PAUSED'))) {
      recordMockAudit({ tournamentId, actor: 'Turnierleitung (lokal)', action: status === 'PAUSED' ? 'TOURNAMENT_PAUSED' : 'TOURNAMENT_RESUMED', description: status === 'PAUSED' ? 'Turnier pausiert – neue Zuweisungen gesperrt' : 'Turnier fortgesetzt', before: localTournament.status, after: status });
    }
    window.dispatchEvent(new CustomEvent('mock-runtime-change'));
    return updated;
  }

  const demo = getMockTournament(tournamentId);
  return { ...demo, status, lastUpdate: 'gerade eben' };
}

export function updateMockParticipantName(tournamentId: string, oldName: string, firstName: string, lastName: string, code: string, partnerFirstName = '', partnerLastName = '') {
  const first = firstName.trim();
  const last = lastName.trim();
  const tournaments = readLocalTournaments();
  const tournament = tournaments.find((item) => item.id === tournamentId);
  if (!tournament || !tournament.participantNames?.includes(oldName)) return false;
  const teamMode = tournament.discipline === 'TEAMS';
  const isDouble = tournament.discipline === 'DOUBLES';
  const partnerFirst = partnerFirstName.trim();
  const partnerLast = partnerLastName.trim();
  const person = teamMode ? first : `${first} ${last}`;
  const partner = `${partnerFirst} ${partnerLast}`;
  const name = isDouble ? `${person} / ${partner}` : person;
  if (!first || (!teamMode && !last) || !/^\d{4,8}$/.test(code.trim())) return false;
  if (!isAllowedParticipantName(first) || (!teamMode && !isAllowedParticipantName(last))) return false;
  if (isDouble) {
    if (!partnerFirst || !partnerLast || !isAllowedParticipantName(partnerFirst)
      || !isAllowedParticipantName(partnerLast) || participantNameKey(person) === participantNameKey(partner)) return false;
    const otherPeople = new Set(tournament.participantNames.filter((entry) => entry !== oldName)
      .flatMap((entry) => entry.split(/\s+\/\s+/)).map(participantNameKey));
    if (otherPeople.has(participantNameKey(person)) || otherPeople.has(participantNameKey(partner))) return false;
  }
  if (name !== oldName && tournament.participantNames.some((other) =>
    other !== oldName && participantNameKey(other) === participantNameKey(name))) return false;
  // Ein Spielercode darf immer nur einem Teilnehmer des Turniers gehören.
  if (Object.entries(tournament.participantCodes ?? {}).some(([participant, existingCode]) =>
    participant !== oldName && existingCode === code.trim())) return false;

  // Für den lokalen Prototypen verwenden die Auslosungsdaten Namen als IDs.
  // Deshalb müssen bei Umbenennung auch die bereits gespeicherten Referenzen
  // in den Phasenzuordnungen und Schweizer Runden konsistent bleiben.
  if (name !== oldName) {
    const configKeys = ['online-tournament:mock-draw-config:v1', 'online-tournament:mock-phase-lifecycle:v1', 'online-tournament:swiss-round-fixtures:v1'];
    const renameValue = (value: unknown): unknown => {
      if (typeof value === 'string') {
        if (value === oldName) return name;
        // Swiss cutoff fingerprints are JSON strings containing participant
        // names. Keep their saved decision keys aligned after renaming.
        if (value.startsWith('{') || value.startsWith('[')) {
          try { return JSON.stringify(renameValue(JSON.parse(value) as unknown)); }
          catch { /* Ordinary text is not a serialized fingerprint. */ }
        }
        return value;
      }
      if (Array.isArray(value)) return value.map(renameValue);
      if (value && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [key === oldName ? name : key, renameValue(item)]));
      }
      return value;
    };
    configKeys.forEach((key) => {
      try {
        const parsed: unknown = JSON.parse(localTournamentStorage.getItem(key) ?? '[]');
        if (!Array.isArray(parsed)) return;
        const renamed = parsed.map((entry: { tournamentId?: string }) => entry.tournamentId === tournamentId ? renameValue(entry) : entry);
        localTournamentStorage.setItem(key, JSON.stringify(renamed));
      } catch { /* Alte, fehlerhafte Testdaten nicht übernehmen. */ }
    });

    // Match IDs stay unchanged, but walkover winners contain the display name.
    const resultKey = 'online-tournament:mock-match-results:v2';
    try {
      const results: unknown = JSON.parse(localTournamentStorage.getItem(resultKey) ?? '[]');
      if (Array.isArray(results)) {
        const prefixes = tournament.stages.map((stage) => `${stage.id}-`);
        localTournamentStorage.setItem(resultKey, JSON.stringify(results.map((result: { matchId?: string }) =>
          prefixes.some((prefix) => result.matchId?.startsWith(prefix)) ? renameValue(result) : result)));
      }
    } catch { /* Broken local test records are ignored. */ }

    // Unlike draw arrays, cutoff decisions and their archived round robins
    // are keyed by tournamentId:stageId.
    for (const key of ['online-tournament:swiss-cutoff-decisions:v1', 'online-tournament:swiss-round-robin-history:v1']) {
      try {
        const all: unknown = JSON.parse(localTournamentStorage.getItem(key) ?? '{}');
        if (!all || typeof all !== 'object' || Array.isArray(all)) continue;
        const records = all as Record<string, unknown>;
        for (const recordKey of Object.keys(records)) {
          if (recordKey.startsWith(`${tournamentId}:`)) records[recordKey] = renameValue(records[recordKey]);
        }
        localTournamentStorage.setItem(key, JSON.stringify(records));
      } catch { /* Broken local test records are ignored. */ }
    }
  }

  if (name !== oldName) {
    try {
      const withdrawn = JSON.parse(localTournamentStorage.getItem('online-tournament:withdrawn-participants:v1') ?? '{}') as Record<string, string[]>;
      if (withdrawn[tournamentId]) {
        withdrawn[tournamentId] = withdrawn[tournamentId].map((entry) => entry === oldName ? name : entry);
        localTournamentStorage.setItem('online-tournament:withdrawn-participants:v1', JSON.stringify(withdrawn));
      }
    } catch { /* Keine gespeicherten Rückzüge vorhanden. */ }
  }
  if (name !== oldName) {
    try {
      const timingKey = 'online-tournament:withdrawal-timing:v1';
      const timings = JSON.parse(localTournamentStorage.getItem(timingKey) ?? '{}') as Record<string, Record<string, unknown>>;
      if (timings[tournamentId]?.[oldName]) {
        timings[tournamentId][name] = timings[tournamentId][oldName];
        delete timings[tournamentId][oldName];
        localTournamentStorage.setItem(timingKey, JSON.stringify(timings));
      }
    } catch { /* No recorded withdrawal timing. */ }
  }
  if (name !== oldName) {
    try {
      const key = 'online-tournament:withdrawal-restore:v1';
      const records = JSON.parse(localTournamentStorage.getItem(key) ?? '{}') as Record<string, Record<string, unknown>>;
      const current = records[tournamentId];
      if (current?.[oldName]) {
        current[name] = current[oldName];
        delete current[oldName];
        localTournamentStorage.setItem(key, JSON.stringify(records));
      }
    } catch { /* Ignore broken legacy mock data. */ }
  }
  const oldCodes = tournament.participantCodes ?? {};
  const { [oldName]: _oldCode, ...restCodes } = oldCodes;
  void _oldCode;
  const { [oldName]: previousId, ...otherIds } = tournament.participantIds ?? {};
  const updated: DemoTournament = {
    ...tournament,
    participantNames: tournament.participantNames.map((entry) => entry === oldName ? name : entry),
    participantIds: { ...otherIds, [name]: previousId ?? newParticipantId() },
    participantCodes: { ...restCodes, [name]: code.trim() },
  };
  writeLocalTournaments(tournaments.map((entry) => entry.id === tournamentId ? updated : entry));
  if (oldName !== name || oldCodes[oldName] !== code.trim()) {
    recordMockAudit({ tournamentId, actor: 'Turnierleitung (lokal)', action: 'PARTICIPANT_UPDATED',
      description: oldName !== name ? `Teilnehmer umbenannt: ${oldName} → ${name}` : `Teilnehmercode von ${name} geändert`,
      before: oldName, after: name });
  }
  window.dispatchEvent(new CustomEvent('mock-runtime-change'));
  return true;
}

/** Local prototype: registration closes permanently with the first tournament start. */
export function addMockParticipant(
  tournamentId: string,
  firstName: string,
  lastName: string,
  partnerFirstName = '',
  partnerLastName = '',
): { ok: boolean; error?: string } {
  const tournaments = readLocalTournaments();
  const tournament = tournaments.find((item) => item.id === tournamentId);
  if (!tournament) return { ok: false, error: 'Turnier nicht gefunden.' };
  if (tournament.hasStarted || getPhaseLifecycle(tournament).startedStageIds.length > 0
    || !['DRAFT', 'REGISTRATION', 'READY'].includes(tournament.status)) {
    return { ok: false, error: 'Nachmeldungen sind nur vor dem ersten Turnierstart möglich.' };
  }
  const first = firstName.trim();
  const last = lastName.trim();
  const teamMode = tournament.discipline === 'TEAMS';
  if (!first || (!teamMode && !last)) return {
    ok: false, error: teamMode ? 'Ein Mannschaftsname ist erforderlich.' : 'Vorname und Nachname sind erforderlich.',
  };
  if (!isAllowedParticipantName(first) || (!teamMode && !isAllowedParticipantName(last))) {
    return { ok: false, error: 'Der Teilnehmername enthält unzulässige Zeichen.' };
  }
  const person = teamMode ? first : `${first} ${last}`;
  let displayName = person;
  if (tournament.discipline === 'DOUBLES') {
    const partnerFirst = partnerFirstName.trim();
    const partnerLast = partnerLastName.trim();
    if (!partnerFirst || !partnerLast) return { ok: false, error: 'Für Doppel werden beide vollständigen Namen benötigt.' };
    if (!isAllowedParticipantName(partnerFirst) || !isAllowedParticipantName(partnerLast)) {
      return { ok: false, error: 'Der Partnername enthält unzulässige Zeichen.' };
    }
    const partner = `${partnerFirst} ${partnerLast}`;
    const normalize = participantNameKey;
    if (normalize(person) === normalize(partner)) return { ok: false, error: 'Ein Spieler kann nicht sein eigener Doppelpartner sein.' };
    const registered = new Set((tournament.participantNames ?? []).flatMap((pair) => pair.split(/\s+\/\s+/)).map(normalize));
    if (registered.has(normalize(person)) || registered.has(normalize(partner))) {
      return { ok: false, error: 'Einer der beiden Spieler ist bereits angemeldet.' };
    }
    displayName = `${person} / ${partner}`;
  } else if ((tournament.participantNames ?? []).some((name) =>
    participantNameKey(name) === participantNameKey(person))) {
    return { ok: false, error: teamMode ? 'Diese Mannschaft ist bereits angemeldet.' : 'Dieser Spieler ist bereits angemeldet.' };
  }

  const occupied = new Set(Object.values(tournament.participantCodes ?? {}));
  const code = generateUniquePlayerCode(occupied);
  const updated: DemoTournament = {
    ...tournament,
    participantNames: [...(tournament.participantNames ?? []), displayName],
    participantIds: { ...(tournament.participantIds ?? {}), [displayName]: newParticipantId() },
    participantCodes: { ...(tournament.participantCodes ?? {}), [displayName]: code },
    participants: (tournament.participantNames ?? []).length + 1,
    lastUpdate: 'gerade eben',
  };
  writeLocalTournaments(tournaments.map((entry) => entry.id === tournamentId ? updated : entry));
  refreshPrestartSchedule(tournamentId);
  reconcilePrestartDraws(updated);
  recordMockAudit({ tournamentId, actor: 'Turnierleitung (lokal)', action: 'PARTICIPANT_ADDED',
    description: `Teilnehmer nachgemeldet: ${displayName}`, after: displayName });
  window.dispatchEvent(new CustomEvent('mock-runtime-change'));
  return { ok: true };
}

export function removeLocalPrototypeTournaments() {
  if (typeof window === 'undefined') return;
  // Clear all current record keys, including unindexed orphans from a
  // best-effort replacement cleanup. The browser storage API supports this.
  const store = localTournamentStorage;
  if (typeof store.key === 'function' && typeof store.length === 'number') {
    const recordKeys: string[] = [];
    for (let index = 0; index < store.length; index++) {
      const key = store.key(index);
      if (key?.startsWith(TOURNAMENT_RECORD_PREFIX)) recordKeys.push(key);
    }
    for (const key of recordKeys) store.removeItem(key);
  } else {
    for (const id of readTournamentIds()) store.removeItem(recordKey(id));
  }
  previousTournamentRead.clear();
  store.removeItem(TOURNAMENT_INDEX_KEY);
  localTournamentStorage.removeItem('online-tournament:mock-audit:v1');
  localTournamentStorage.removeItem('online-tournament:mock-match-results:v2');
  localTournamentStorage.removeItem('online-tournament:mock-match-runtime:v1');
  localTournamentStorage.removeItem('online-tournament:mock-blocked-tables:v1');
  localTournamentStorage.removeItem('online-tournament:mock-draw-config:v1');
  localTournamentStorage.removeItem('online-tournament:mock-phase-lifecycle:v1');
  localTournamentStorage.removeItem('online-tournament:mock-inline-breaks:v2');
  localTournamentStorage.removeItem('online-tournament:group-cutoff-decisions:v1');
  localTournamentStorage.removeItem('online-tournament:withdrawn-participants:v1');
  localTournamentStorage.removeItem('online-tournament:withdrawal-restore:v1');
  localTournamentStorage.removeItem('online-tournament:withdrawal-timing:v1');
  localTournamentStorage.removeItem('online-tournament:swiss-round-fixtures:v1');
  localTournamentStorage.removeItem('online-tournament:swiss-cutoff-decisions:v1');
  localTournamentStorage.removeItem('online-tournament:swiss-extra-rounds:v1');
  localTournamentStorage.removeItem('online-tournament:swiss-round-robin-history:v1');
  window.dispatchEvent(new CustomEvent('mock-runtime-change'));
}

export function countActiveMockTournaments() {
  return getAllMockTournaments().filter((item) => ['REGISTRATION', 'READY', 'RUNNING', 'PAUSED'].includes(item.status)).length;
}
