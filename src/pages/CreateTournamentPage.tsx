import {phaseChanges} from '@/domain/phaseChanges'
import { resizeKnockoutBestOf } from '@/domain/tournamentCreation';
import {draftKey} from '@/domain/draftProfile'
import {cloud,legacyTest} from '@/services/syncEngine'
import { useAccount } from '@/lib/useAccount';
import { prepareOnlineCreation, commitOnlineCreation, onlineWorkspaceUrl, type OnlineCreationAttempt } from '@/services/onlineTournaments';
import { prestartRecoveryStorageKey } from '@/services/localTournamentStorage';
import { VenueLayoutEditor } from '@/components/VenueLayout';
import { createVenueLayout, resizeVenueLayoutForTableCount, validateVenueLayout } from '@/domain/venueLayout';
import { getVenueTerminology } from '@/domain/venueTerminology';
import { validateTournamentCreation } from '@/domain/validateTournamentCreation';
import { disciplineLabel, disciplineOptionsForSport, planningMinutesPerSet, sportOptions } from '@/domain/sports';
import { sportScoring } from '@/domain/sportScoring';
import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import './CreateTournamentUx.css';
import {listEvents,saveEvent} from '@/domain/eventStore';
import {listOnlineEventDefinitions,saveOnlineEventDefinition} from '@/services/onlineEventDefinitions';
import {
  bestOfOptions,
  createPhaseTemplate,
  defaultBestOfForStage,
  estimatePhaseMetrics,
  estimateKnockoutRoundMinutes,
  estimateRoundRobinRoundMinutes,
  minimumPlayedMatches,
  formatGroupDistribution,
  hasValidTerminalStageOrder,
  hasValidBreakStageOrder,
  isValidSwissRoundCount,
  isTerminalStage,
  knockoutEntrantPresets,
  knockoutRoundLabels,
  recommendGroupCount,
  changedGroupRecommendationMessage,
  recommendedSwissRounds,
  stageLabel,
  tournamentSystemOptions,
  tournamentSystemDescription,
  type CreationPhaseTemplate,
  type TournamentSystemId,
} from '@/domain/tournamentCreation';
import type { Discipline, StageType } from '@/domain/types';
import { recommendTournamentFormats, type FormatRecommendation } from '@/engine/recommendations';
import { createMockTournamentAtomic, findTournamentNameConflict, prestartPlanningFingerprint, updatePrestartTournamentPhasesSafely } from '@/services/mockTournamentStore';
import { hasStartedAnyStage } from '@/domain/prestartPhasePlanning';
import { getPhaseLifecycle } from '@/services/mockPhaseLifecycle';
import type { DemoTournament } from '@/data/demoTournaments';
import { initialPrestartPhases, validatePrestartPhases, type PrestartPhaseDraft } from '@/domain/prestartPhasePlanning';
import { findSportOption } from '@/domain/sports';
import { PlannedScheduleEditor } from '@/components/PlannedScheduleEditor';
import { formatPhaseOverview } from '@/domain/creationOverview';
import { changedPhaseEntrantIds, needsRosterPhaseReview } from '@/domain/phaseReview';
import { CREATION_DRAFT_KEY, loadCreationDraft, saveCreationDraft, clearCreationDraft, highestDraftSequence, type CreationDraft, type SavedCreationDraft } from '@/domain/creationDraft';
import { saveNamedCreationDraftAtomic, removeSavedCreationDraftAtomic } from '@/domain/savedCreationDraftStore';
import { creationRecoveryKey, saveCreationRecoveryAtomic, clearCreationRecoveryAtomic } from '@/domain/creationRecoveryStore';
import { ClockTimePicker, parseClockTime } from '@/components/ClockTimePicker';
import { RecommendationDurationPicker, DEFAULT_RECOMMENDATION_DURATION, MIN_RECOMMENDATION_DURATION, MAX_SINGLE_DAY_DURATION, formatRecommendationDuration } from '@/components/RecommendationDurationPicker';
import { RecommendationNumberStepper } from '@/components/RecommendationNumberStepper';
import { PlayingDayPausePlanner } from '@/components/PlayingDayPausePlanner';
import { SportChangeDialog } from '@/components/SportChangeDialog';
import { DisciplineChangeDialog } from '@/components/DisciplineChangeDialog';
import { TestParticipantsDialog } from '@/components/TestParticipantsDialog';
import { DiscardDraftDialog } from '@/components/DiscardDraftDialog';
import { UnsavedParticipantDialog } from '@/components/UnsavedParticipantDialog';
import { QualificationRuleDialog } from '@/components/QualificationRuleDialog';
import { needsGroupStreichungsregel, recommendedEqualGroupQualifiers } from '@/domain/groupQualification';
import { isAllowedParticipantName, participantNameKey, sanitizeParticipantName, invalidParticipantRosterIndices, MAX_PARTICIPANT_NAME_LENGTH } from '@/domain/participantNames';
import { convertToSingleDay, countConfiguredDayTransitions, countCreationScheduleEntries, MAX_CREATION_SCHEDULE_ENTRIES, reconcileRoundDependentBreaks, phaseBreakLosses, earliestRoundContinuationDate, proposePlayingDayInsertion, proposePlayingDayMove, type PhaseBreakLoss, type ShiftedPlayingDate } from '@/domain/creationPlanTransitions';
import { anchorFixedPauseDates, clearInlinePauseOnTypeChange } from '@/domain/fixedPauseDates';
import { configuredPlayingDays, followingPlayingDate, playingRounds, type PlayingDayBreak, type PlayingRoundPause } from '@/domain/playingDays';
import { assessRecommendationTime, creationPlanScheduleSignature, distributePlayingDays, recommendationEndTimePenalty } from '@/domain/creationPlanRecommendations';
import { initialEarlierDaysMinutes, linkedDurationAt, linkedEndDateTime,
  maximumLinkedActiveDuration, rebalanceEarlierDays } from '@/domain/linkedCreationTime';
import { CalendarDatePicker, nextCalendarDate, parseCalendarDate } from '@/components/CalendarDatePicker';
import { buildPlannedTimeline, formatPlannedDateTime, parseLocalDateTime, isAmbiguousLocalDateTime, isValidLocalDateTime, isStartAtOrAfterNow, plannedActiveBreakMinutes, plannedTimelineConflicts, playingDayOverflowWarnings, toLocalDateTime, validatePlannedSchedule, type PlannedScheduleItem } from '@/domain/tournamentSchedule';

type WizardStep = 1 | 2 | 3 | 4 | 5;

type ParticipantFields = {
  firstName: string;
  lastName: string;
  partnerFirstName: string;
  partnerLastName: string;
  /** Team label lives separately from the person's first and last names. */
  teamName?: string;
};

type ParticipantDraft = ParticipantFields & {
  id: string;
};

type ParticipantField = keyof ParticipantFields;
type ParticipantErrors = Partial<Record<ParticipantField, string>>;

type PhaseDraft = {
  id: string;
  type: StageType;
  label: string;
  bestOf: number;
  groupCount: number;
  swissRounds: number;
  entrantCount: number;
  knockoutBestOf: number[];
  customEntrants: boolean;
  breakKind: 'minutes' | 'until' | 'overnight';
  breakMinutes: number;
  nextDayStart: string;
  nextDayDate: string;
  breakUntil: string;
  breakUntilDate: string;
  note: string;
  inlineBreakAfterRound: number;
  inlineBreakKind: 'minutes' | 'until';
  inlineBreakMinutes: number;
  inlineBreakUntil: string;
  inlineBreakUntilDate: string;
  dayBreaks: PlayingDayBreak[];
  extraInlineBreaks: PlayingRoundPause[];
};

const stepLabels = ['Grunddaten', 'Teilnehmer', 'Turnierform', 'Phasen', 'Zusammenfassung'];
const initialEnabledSystems = Object.fromEntries(
  tournamentSystemOptions.map((option) => [option.id, true]),
) as Record<TournamentSystemId, boolean>;

let participantSequence = 0;
let phaseSequence = 0;

function emptyParticipantFields(): ParticipantFields {
  return {
    firstName: '',
    lastName: '',
    partnerFirstName: '',
    partnerLastName: '',
    teamName: '',
  };
}

function newParticipant(fields: ParticipantFields): ParticipantDraft {
  participantSequence += 1;
  return { id: `participant-${participantSequence}`, ...fields };
}

function participantIsComplete(participant: ParticipantFields, discipline: Discipline): boolean {
  if (discipline === 'TEAMS') return Boolean(participant.teamName?.trim() || displayPersonName(participant.firstName, participant.lastName));
  if (!participant.firstName.trim() || !participant.lastName.trim()) return false;
  if (discipline === 'DOUBLES') {
    return Boolean(participant.partnerFirstName.trim() && participant.partnerLastName.trim());
  }
  return true;
}

function normalizePersonName(firstName: string, lastName: string): string {
  return participantNameKey(displayPersonName(firstName, lastName));
}

function displayPersonName(firstName: string, lastName: string): string {
  return `${firstName.trim()} ${lastName.trim()}`.replace(/\s+/g, ' ').trim();
}

function participantDisplayName(participant: ParticipantFields, discipline: Discipline): string {
  if (discipline === 'TEAMS') return participant.teamName?.trim() || displayPersonName(participant.firstName, participant.lastName);
  const firstPlayer = displayPersonName(participant.firstName, participant.lastName);
  if (discipline === 'SINGLES') return firstPlayer;
  const secondPlayer = displayPersonName(participant.partnerFirstName, participant.partnerLastName);
  return `${firstPlayer} / ${secondPlayer}`;
}

function collectSavedPersonNames(
  participants: ParticipantDraft[],
  discipline: Discipline,
  excludedParticipantId: string | null,
): Set<string> {
  const names = new Set<string>();
  for (const participant of participants) {
    if (participant.id === excludedParticipantId) continue;
    if (discipline === 'TEAMS') {
      const name = participant.teamName?.trim() || displayPersonName(participant.firstName, participant.lastName);
      if (name) names.add(participantNameKey(name));
      continue;
    }
    if (participant.firstName.trim() && participant.lastName.trim()) {
      names.add(normalizePersonName(participant.firstName, participant.lastName));
    }
    if (
      discipline === 'DOUBLES'
      && participant.partnerFirstName.trim()
      && participant.partnerLastName.trim()
    ) {
      names.add(normalizePersonName(participant.partnerFirstName, participant.partnerLastName));
    }
  }
  return names;
}

function validateParticipant(
  participant: ParticipantFields,
  discipline: Discipline,
  participants: ParticipantDraft[],
  editingParticipantId: string | null,
): ParticipantErrors {
  const errors: ParticipantErrors = {};
  if (discipline === 'TEAMS') {
    const teamName = participant.teamName?.trim() || displayPersonName(participant.firstName, participant.lastName);
    if (!teamName) return { firstName: 'Bitte einen Mannschaftsnamen eingeben.' };
    if (teamName.length > MAX_PARTICIPANT_NAME_LENGTH) return { firstName: `Ein Name darf höchstens ${MAX_PARTICIPANT_NAME_LENGTH} Zeichen enthalten.` };
    if (!isAllowedParticipantName(teamName)) return { firstName: 'Buchstaben, Zahlen, Punkte, Klammern, Leerzeichen und Bindestriche sind erlaubt.' };
    const occupied = collectSavedPersonNames(participants, discipline, editingParticipantId);
    return occupied.has(participantNameKey(teamName))
      ? { firstName: 'Diese Mannschaft ist bereits eingetragen.' } : errors;
  }
  if (!participant.firstName.trim()) errors.firstName = 'Vorname fehlt.';
  if (!participant.lastName.trim()) errors.lastName = 'Nachname fehlt.';
  if (discipline === 'DOUBLES') {
    if (!participant.partnerFirstName.trim()) errors.partnerFirstName = 'Vorname von Spieler 2 fehlt.';
    if (!participant.partnerLastName.trim()) errors.partnerLastName = 'Nachname von Spieler 2 fehlt.';
  }

  for (const field of ['firstName', 'lastName', ...(discipline === 'DOUBLES' ? ['partnerFirstName', 'partnerLastName'] : [])] as ParticipantField[]) {
    if ((participant[field] ?? '').trim() && (participant[field] ?? '').trim().length > MAX_PARTICIPANT_NAME_LENGTH) {
      errors[field] = `Ein Name darf höchstens ${MAX_PARTICIPANT_NAME_LENGTH} Zeichen enthalten.`;
    } else if ((participant[field] ?? '').trim() && !isAllowedParticipantName(participant[field] ?? '')) {
      errors[field] = 'Buchstaben, Zahlen, Punkte, Klammern, Leerzeichen und Bindestriche sind erlaubt.';
    }
  }
  if (Object.keys(errors).length > 0) return errors;

  const existingNames = collectSavedPersonNames(participants, discipline, editingParticipantId);
  const playerOneKey = normalizePersonName(participant.firstName, participant.lastName);
  const playerOneDisplay = displayPersonName(participant.firstName, participant.lastName);
  if (existingNames.has(playerOneKey)) {
    const message = `Spieler „${playerOneDisplay}“ ist bereits eingetragen.`;
    errors.firstName = message;
    errors.lastName = message;
  }

  if (discipline === 'DOUBLES') {
    const playerTwoKey = normalizePersonName(participant.partnerFirstName, participant.partnerLastName);
    const playerTwoDisplay = displayPersonName(participant.partnerFirstName, participant.partnerLastName);
    if (playerOneKey === playerTwoKey) {
      const message = 'Ein Doppel kann nicht zweimal aus demselben Spieler bestehen.';
      errors.partnerFirstName = message;
      errors.partnerLastName = message;
    } else if (existingNames.has(playerTwoKey)) {
      const message = `Spieler „${playerTwoDisplay}“ ist bereits eingetragen.`;
      errors.partnerFirstName = message;
      errors.partnerLastName = message;
    }
  }

  return errors;
}

function uniqueErrorMessages(errors: ParticipantErrors): string[] {
  return [...new Set(Object.values(errors).filter((message): message is string => Boolean(message)))];
}

function highestKnockoutPreset(maxParticipants: number): number {
  const presets = knockoutEntrantPresets(maxParticipants);
  return presets[presets.length - 1] ?? 2;
}

function formatDuration(minutes: number): string {
  const safeMinutes = Math.max(0, Math.round(minutes));
  const hours = Math.floor(safeMinutes / 60);
  const remainder = safeMinutes % 60;
  if (hours === 0) return `${remainder} Min.`;
  if (remainder === 0) return `${hours} Std.`;
  return `${hours} Std. ${remainder} Min.`;
}

function formatCompactDuration(minutes: number): string {
  const safeMinutes = Math.max(0, Math.round(minutes));
  const hours = Math.floor(safeMinutes / 60);
  const remainder = safeMinutes % 60;
  if (hours === 0) return `${remainder}min`;
  if (remainder === 0) return `${hours}h`;
  return `${hours}h ${remainder}min`;
}

function phaseBestOfForSport(sport: string, type: StageType) {
  const rules = sportScoring(sport);
  return rules.mode === 'score' ? 1 : rules.shortSetEntry ? defaultBestOfForStage(type) : rules.recommendedBestOf;
}

function phaseDraftFromTemplate(template: CreationPhaseTemplate, participantCount: number, sport = 'table_tennis'): PhaseDraft {
  phaseSequence += 1;
  const entrantCount = Math.max(2, Math.min(participantCount, template.entrantCount ?? participantCount));
  const knockoutRounds = template.type === 'KNOCKOUT' ? knockoutRoundLabels(entrantCount).length : 0;
  return {
    id: `phase-${phaseSequence}`,
    type: template.type,
    label: template.label,
    bestOf: phaseBestOfForSport(sport, template.type),
    groupCount: Math.max(2, template.groupCount ?? Math.min(4, Math.max(2, Math.ceil(participantCount / 4)))),
    swissRounds: Math.max(2, template.swissRounds ?? Math.ceil(Math.log2(Math.max(2, participantCount)))),
    entrantCount,
    knockoutBestOf: Array.from({ length: knockoutRounds }, () => phaseBestOfForSport(sport, template.type)),
    customEntrants: isTerminalStage(template.type) && !knockoutEntrantPresets(participantCount).includes(entrantCount),
    breakKind: 'minutes',
    breakMinutes: 15,
    nextDayStart: '09:00',
    nextDayDate: '',
    breakUntil: '12:00',
    breakUntilDate: '',
    note: '',
    inlineBreakAfterRound: 0, inlineBreakKind: 'minutes', inlineBreakMinutes: 15, inlineBreakUntil: '13:00', inlineBreakUntilDate: '', dayBreaks: [], extraInlineBreaks: [],
  };
}

/** Keep an editable numeric text draft until the field loses focus. */
/** Fixed-height marquee for overlong names; short names remain stationary. */
function ScrollingParticipantName({ name }: { name: string }) {
  const viewport = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLElement>(null);
  const [overflows, setOverflows] = useState(false);
  useEffect(() => {
    const measure = () => setOverflows(Boolean(viewport.current && text.current
      && text.current.scrollWidth > viewport.current.clientWidth + 1));
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    if (viewport.current) observer?.observe(viewport.current);
    return () => observer?.disconnect();
  }, [name]);
  return <div ref={viewport} className="participant-name-marquee-viewport" title={name}>
    <div className={overflows ? 'participant-name-marquee is-running' : 'participant-name-marquee'}
      style={overflows ? { animationDuration: `${Math.max(9, Math.ceil(name.length / 4))}s` } : undefined}>
      <strong ref={text}>{name}</strong>
      {overflows && <strong aria-hidden="true">{name}</strong>}
    </div>
  </div>;
}

function BufferedNumberInput({ id, value, min, max, onCommit }: {
  id?: string; value: number; min: number; max: number; onCommit: (value: number) => void;
}) {
  const [raw, setRaw] = useState(String(value));
  useEffect(() => setRaw(String(value)), [value]);
  function commit() {
    const parsed = Number(raw);
    const next = raw.trim() !== '' && Number.isFinite(parsed)
      ? Math.max(min, Math.min(max, Math.trunc(parsed))) : value;
    setRaw(String(next));
    if (next !== value) onCommit(next);
  }
  return <input id={id} type="number" min={min} max={max} step="1"
    value={raw} onChange={(event) => setRaw(event.target.value)}
    onBlur={commit} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} />;
}

function NumberChoice({
  value,
  presets,
  custom,
  customMinimum,
  customMaximum,
  onPreset,
  onCustom,
  onCustomValue,
  ariaLabel,
}: {
  value: number;
  presets: number[];
  custom: boolean;
  customMinimum: number;
  customMaximum?: number;
  onPreset: (value: number) => void;
  onCustom: () => void;
  onCustomValue: (value: number) => void;
  ariaLabel: string;
}) {
  const [rawValue, setRawValue] = useState(String(value));
  useEffect(() => { setRawValue(String(value)); }, [value, custom]);
  // Do not clamp on each keystroke: clearing the field and typing a
  // multi-digit number must remain possible.
  function commitCustomValue() {
    const parsed = Number(rawValue);
    const proposed = rawValue.trim() !== '' && Number.isFinite(parsed) ? Math.trunc(parsed) : value;
    const normalized = Math.max(customMinimum, customMaximum === undefined
      ? proposed : Math.min(customMaximum, proposed));
    setRawValue(String(normalized));
    if (normalized !== value) onCustomValue(normalized);
  }

  return (
    <div className="number-choice" role="group" aria-label={ariaLabel}>
      <div className="number-choice-buttons">
        {presets.map((preset) => (
          <button
            className={`number-choice-button ${!custom && value === preset ? 'active' : ''}`}
            key={preset}
            type="button"
            aria-pressed={!custom && value === preset}
            title={`${ariaLabel}: ${preset} auswählen`}
            onClick={() => onPreset(preset)}
          >
            {preset}
          </button>
        ))}
        <button
          className={`number-choice-button custom ${custom ? 'active' : ''}`}
          type="button"
          aria-pressed={custom}
          title={`${ariaLabel}: eigenen Wert eingeben`}
          onClick={onCustom}
        >
          Eigene
        </button>
        {custom && (
          <input
            className="custom-number-input"
            type="number"
            min={customMinimum}
            max={customMaximum}
            value={rawValue}
            onChange={(event) => setRawValue(event.target.value)}
            onBlur={commitCustomValue}
            onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
            aria-label={`${ariaLabel} benutzerdefiniert`}
            autoFocus
          />
        )}
      </div>
    </div>
  );
}

function prestartPhaseSignature(phase: PrestartPhaseDraft): unknown[] {
  return [phase.id, phase.type, phase.label, phase.entrantCount, phase.bestOf,
    phase.groupCount, phase.swissRounds, phase.knockoutBestOf, phase.breakKind,
    phase.breakMinutes, phase.nextDayStart, phase.nextDayDate ?? '', phase.breakUntil, phase.breakUntilDate,
    phase.note, phase.inlineBreakAfterRound, phase.inlineBreakKind,
    phase.inlineBreakMinutes, phase.inlineBreakUntil, phase.inlineBreakUntilDate, phase.dayBreaks, phase.extraInlineBreaks];
}

export interface PrestartPhaseMode {
  tournament: DemoTournament;
  activeParticipants: number;
  withdrawnParticipants: number;
  onSaved: () => void;
  onCancel: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

/** The same creation phase editor is used by the pre-start director.
 * Its surrounding wizard and summary card are hidden in pre-start mode. */
export function CreateTournamentPage({ prestart, initialNamedDraft, initialRecoveryDraft }: {
  prestart?: PrestartPhaseMode; initialNamedDraft?: SavedCreationDraft; initialRecoveryDraft?: CreationDraft | null;
} = {}) {
  const navigate = useNavigate();
  const location = useLocation();
  const savedDraftId = new URLSearchParams(location.search).get('draft');
  const creationEventId = !prestart ? new URLSearchParams(location.search).get('event') : null;
  const creationEventUrl = creationEventId ? '/events/schedule?event='+encodeURIComponent(creationEventId) : null;
  const eventOnlineMode = legacyTest&&new URLSearchParams(location.search).get('mode') === 'online';
  const { session } = useAccount();
  const [onlineCreation, setOnlineCreation] = useState(legacyTest&&!prestart && new URLSearchParams(location.search).get('mode') === 'online');
  const onlineAttempt = useRef<OnlineCreationAttempt | null>(null);
  const sessionDraftKey = draftKey(`${CREATION_DRAFT_KEY}:${savedDraftId ?? 'new'}`);
  const recoveryKey = !prestart ? creationRecoveryKey(savedDraftId) : '';
  const [restoredDraft] = useState(() => {
    if (prestart) {
      const t = prestart.tournament;
      const recovered = typeof window !== 'undefined'
        ? loadCreationDraft(window.sessionStorage, prestartRecoveryStorageKey(t.id)) : null;
      if (recovered?.name === t.name && recovered.step === 4) return recovered;
      const phases = initialPrestartPhases(t);
      const sportId = findSportOption(t.sport)?.id ?? 'table_tennis';
      const players = Array.from({ length: prestart.activeParticipants }, (_, index) => ({
        id: `participant-${index + 1}`, firstName: 'Teilnehmer',
        lastName: String(index + 1), partnerFirstName: 'Partner', partnerLastName: String(index + 1),
        teamName: `Mannschaft ${index + 1}`,
      }));
      phaseSequence = Math.max(phaseSequence, phases.length);
      const initial: CreationDraft = {
        step: 4, maxReachedStep: 5, hasVisitedPhaseStep: true,
        name: t.name, scheduledDate: t.scheduledStart?.slice(0, 10) ?? '',
        scheduledTime: t.scheduledStart?.slice(11, 16) ?? '09:00',
        useCurrentTime: false, sport: sportId, discipline: t.discipline,
        ttMinutes:String(t.matchDurationMinutes??7), timedMatchMinutes: String(t.matchDurationMinutes ?? 15),
        venueTurnoverMinutes: String(t.venueTurnoverMinutes ?? 0),
        tables: t.tables, customTables: true, venueLayoutEnabled: Boolean(t.venueLayout),
        venueLayout: t.venueLayout ?? createVenueLayout(t.tables),
        participants: players, participantForm: emptyParticipantFields(), editingParticipantId: null,
        minimumMatches: t.minimumMatches ?? 1, customMinimumMatches: true,
        reviewRequiredPhaseIds: [],
        phaseDrafts: phases.map((phase, index) => ({
          ...phase, nextDayDate: phase.nextDayDate ?? '',
          customEntrants: index > 0 && !knockoutEntrantPresets(phases[index - 1].entrantCount).includes(phase.entrantCount),
        })),
        selectedRecommendationId: null, enabledSystems: initialEnabledSystems,
        maxGroups: null, maxSwissRounds: null, knockoutQualifierCount: null,
        preferredDurationMinutes: DEFAULT_RECOMMENDATION_DURATION,
        tournamentMode: t.tournamentMode ?? 'single', plannedDays: Math.max(2, t.plannedDays ?? 2),
        awardsEnabled: false, awardsAtOverride: null,
      };
      return initial;
    }
    const draft = loadCreationDraft(typeof window !== 'undefined' ? window.sessionStorage : undefined, sessionDraftKey)
      ?? initialRecoveryDraft
      ?? (savedDraftId ? initialNamedDraft?.draft ?? null : null);
    if (draft) {
      participantSequence = Math.max(participantSequence,
        highestDraftSequence(draft.participants, 'participant'),
        highestDraftSequence(draft.pendingDependentChange?.previousRoster ?? [], 'participant'));
      phaseSequence = Math.max(phaseSequence, highestDraftSequence(draft.phaseDrafts, 'phase'),
        highestDraftSequence(draft.pendingDependentChange?.next ?? [], 'phase'));
    }
    return draft;
  });
  const [prestartRecovered] = useState(() => {
    if (!prestart || typeof window === 'undefined') return false;
    return Boolean(loadCreationDraft(window.sessionStorage, prestartRecoveryStorageKey(prestart.tournament.id)));
  });
  const [creationError, setCreationError] = useState<string | null>(null);
  const [draftSaveFailed, setDraftSaveFailed] = useState(false);
  const [namedDraftMessage, setNamedDraftMessage] = useState('');
  const [savedDraftFingerprint, setSavedDraftFingerprint] = useState<string | null>(null);
  const [savingNamedDraft, setSavingNamedDraft] = useState(false);
  // An unsaved recovery snapshot belongs to the revision originally opened,
  // NOT the newest revision fetched after reloading this browser tab. Otherwise
  // choosing "recover" could overwrite changes saved by another tab.
  const savedDraftRevision = useRef<number | null>((() => {
    if (!savedDraftId) return null;
    const fallback = initialNamedDraft?.revision ?? 1;
    const recovery = loadCreationDraft(window.sessionStorage, sessionDraftKey) ?? initialRecoveryDraft;
    if (!recovery) return fallback;
    const stored = Number(window.sessionStorage.getItem(`${sessionDraftKey}:base-revision`));
    return Number.isSafeInteger(stored) && stored >= 1 ? stored : fallback;
  })());
  useEffect(() => {
    if (!savedDraftId || savedDraftRevision.current === null) return;
    try { window.sessionStorage.setItem(`${sessionDraftKey}:base-revision`, String(savedDraftRevision.current)); }
    catch { /* Recoverability is best-effort if browser storage is blocked. */ }
  }, [savedDraftId, sessionDraftKey]);
  const [draftConflictOpen, setDraftConflictOpen] = useState(false);
  const [recoveryChoiceOpen, setRecoveryChoiceOpen] = useState(() => {
    if (prestart || !savedDraftId || typeof window === 'undefined') return false;
    const recovery = initialRecoveryDraft ?? loadCreationDraft(window.sessionStorage, sessionDraftKey);
    const saved = initialNamedDraft?.draft;
    return Boolean(recovery && saved && JSON.stringify(recovery) !== JSON.stringify(saved));
  });
  const [confirmPrestartSave, setConfirmPrestartSave] = useState(false);
  const prestartConfirmationSignature = useRef<string | null>(null);
  const [confirmPrestartDiscard, setConfirmPrestartDiscard] = useState(false);
  const [overwriteTournamentId, setOverwriteTournamentId] = useState<string | null>(null);
  const [createdTournamentWithDraftNotice, setCreatedTournamentWithDraftNotice] = useState<{ id: string; message: string; online?: boolean; attachmentError?:string } | null>(null);
  const [submittingTournament, setSubmittingTournament] = useState(false);
  const [prestartSaveError, setPrestartSaveError] = useState('');
  const [prestartSaveBusy, setPrestartSaveBusy] = useState(false);
  const prestartManualCeremony = prestart?.tournament.plannedSchedule?.find((item) =>
    item.id === 'award-ceremony' && item.autoTime === false);
  const [prestartCeremonyAt, setPrestartCeremonyAt] = useState(
    restoredDraft?.awardsAtOverride ?? prestartManualCeremony?.at ?? '');
  const [step, setStep] = useState<WizardStep>((restoredDraft?.step ?? 1) as WizardStep);
  const [maxReachedStep, setMaxReachedStep] = useState<WizardStep>((restoredDraft?.maxReachedStep ?? 1) as WizardStep);
  const [hasVisitedPhaseStep, setHasVisitedPhaseStep] = useState(restoredDraft?.hasVisitedPhaseStep ?? false);
  const [name, setName] = useState(restoredDraft?.name ?? '');
  const nameCollision = useMemo(() => {
    if (step !== 1 || prestart || onlineCreation || !name.trim() || typeof window === 'undefined') return null;
    try {
      // The wizard can be server-rendered or tested with sessionStorage only.
      if (!window.localStorage) return null;
      return findTournamentNameConflict(name);
    } catch {
      return null;
    }
  }, [name, prestart, onlineCreation, step]);
  const collisionAlreadyStarted = Boolean(nameCollision
    && hasStartedAnyStage(nameCollision, getPhaseLifecycle(nameCollision).startedStageIds));
  // Keep the local time in sync while the wizard is open. Date and time are
  // minute-precise; a live "Jetzt" selection follows minute and day rollovers.
  const [currentLocalMinute, setCurrentLocalMinute] = useState(() => toLocalDateTime(new Date()));
  const [useCurrentTime, setUseCurrentTime] = useState(restoredDraft?.useCurrentTime ?? false);
  const [fixedDate, setFixedDate] = useState(restoredDraft?.scheduledDate ?? '');
  const [fixedTime, setFixedTime] = useState(restoredDraft?.scheduledTime ?? '09:00');
  const scheduledDate = useCurrentTime ? currentLocalMinute.slice(0, 10) : fixedDate;
  const scheduledTime = useCurrentTime ? currentLocalMinute.slice(11, 16) : fixedTime;
  const scheduledStart = `${scheduledDate}T${scheduledTime}`;
  useEffect(() => {
    const refreshClock = () => {
      const minute = toLocalDateTime(new Date());
      setCurrentLocalMinute((old) => old === minute ? old : minute);
    };
    refreshClock();
    const timer = window.setInterval(refreshClock, 1000);
    window.addEventListener('focus', refreshClock);
    document.addEventListener('visibilitychange', refreshClock);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshClock);
      document.removeEventListener('visibilitychange', refreshClock);
    };
  }, []);
  function setScheduledDate(value: string) {
    const clock = toLocalDateTime(new Date());
    setFixedDate(value);
    if (value === clock.slice(0, 10)) {
      // Selecting "Heute" (via the shortcut or its calendar day) means
      // using the live current minute until a fixed time is chosen.
      setCurrentLocalMinute(clock);
      setFixedTime(clock.slice(11, 16));
      setUseCurrentTime(true);
      return;
    }
    // Future dates retain a fixed start time and must not follow the clock.
    setFixedTime(scheduledTime);
    setUseCurrentTime(false);
  }
  function setScheduledTime(value: string) {
    setFixedDate(scheduledDate);
    setFixedTime(value);
    setUseCurrentTime(false);
  }
  function selectCurrentTime() {
    setCurrentLocalMinute(toLocalDateTime(new Date()));
    setUseCurrentTime(true);
  }
  const [awardsEnabled, setAwardsEnabled] = useState(restoredDraft?.awardsEnabled ?? false);
  const [awardsAtOverride, setAwardsAtOverride] = useState<string | null>(restoredDraft?.awardsAtOverride ?? null);
  const [sport, setSport] = useState(restoredDraft?.sport ?? '');
  const [pendingSport, setPendingSport] = useState<string | null>(null);
  const [timeValuesReviewRequired, setTimeValuesReviewRequired] =
    useState(restoredDraft?.timeValuesReviewRequired ?? false);
  const [pendingPhaseRemoval, setPendingPhaseRemoval] = useState<string | null>(null);
  const [pendingConfirmPhaseRemoval, setPendingConfirmPhaseRemoval] = useState<string | null>(null);
  const [pendingPhaseTypeLoss, setPendingPhaseTypeLoss] = useState<{ index: number; type: StageType } | null>(null);
  const [pendingDeleteParticipantId, setPendingDeleteParticipantId] = useState<string | null>(null);
  const [pendingUndoConflict, setPendingUndoConflict] = useState(false);
  const [pendingDiscipline, setPendingDiscipline] = useState<Discipline | null>(null);
  const [testParticipantsDialogOpen, setTestParticipantsDialogOpen] = useState(false);
  const [discardDraftDialogOpen, setDiscardDraftDialogOpen] = useState(false);
  const [pendingStepNavigation, setPendingStepNavigation] = useState<{ target: WizardStep; focusDate: boolean; advance: boolean } | null>(null);
  const [pendingParticipantAction, setPendingParticipantAction] = useState<{ kind: 'edit'; id: string } | { kind: 'test-players' } | null>(null);
  const [qualificationRulePhaseId, setQualificationRulePhaseId] = useState<string | null>(null);
  const [focusStartSettings, setFocusStartSettings] = useState(false);
  const discardDraftButtonRef = useRef<HTMLButtonElement>(null);
  const testParticipantsButtonRef = useRef<HTMLButtonElement>(null);
  const sportSelectRef = useRef<HTMLSelectElement>(null);
  const availableDisciplines = disciplineOptionsForSport(sport);
  const venue = getVenueTerminology(sport);
  const timedSport = sportScoring(sport).mode === 'score';
  const [timedMatchMinutes, setTimedMatchMinutes] = useState(restoredDraft?.timedMatchMinutes ?? '');
  const [venueTurnoverMinutes, setVenueTurnoverMinutes] = useState(restoredDraft?.venueTurnoverMinutes ?? '');
  const [ttMinutes, setTtMinutes] = useState(restoredDraft?.ttMinutes ?? String(planningMinutesPerSet('table_tennis')));
  const isTT=sport==='table_tennis';
  const validMatchDuration = isTT ? Number.isSafeInteger(Number(ttMinutes)) && Number(ttMinutes)>0 && Number(ttMinutes)<=1440 : !timedSport || (timedMatchMinutes.trim() !== '' && Number.isInteger(Number(timedMatchMinutes)) && Number(timedMatchMinutes) > 0 && Number(timedMatchMinutes) <= 1440);
  const validTurnover = !timedSport || venueTurnoverMinutes.trim() === '' || (Number.isInteger(Number(venueTurnoverMinutes)) && Number(venueTurnoverMinutes) >= 0 && Number(venueTurnoverMinutes) <= 240);
  const matchDurationMinutes = timedSport ? Number(timedMatchMinutes) || 15 : isTT ? Number(ttMinutes)||7 : planningMinutesPerSet(sport);
  const breakMinutes = timedSport ? Number(venueTurnoverMinutes) || 0 : 0;
  const [discipline, setDiscipline] = useState<Discipline>(restoredDraft?.discipline ?? 'SINGLES');
  const selectedDisciplineValid = availableDisciplines.some((option) => option.value === discipline);
  const [tables, setTables] = useState(restoredDraft?.tables ?? 8);
  const [customTables, setCustomTables] = useState(restoredDraft?.customTables ?? false);
  const [venueLayoutEnabled, setVenueLayoutEnabled] = useState(restoredDraft?.venueLayoutEnabled ?? false);
  const [venueLayoutEditorOpen, setVenueLayoutEditorOpen] = useState(false);
  const [venueLayout, setVenueLayout] = useState(() => restoredDraft?.venueLayout ?? createVenueLayout(8));
  const [venueLayoutCustomized, setVenueLayoutCustomized] = useState(() =>
    restoredDraft?.venueLayoutCustomized ?? Boolean(restoredDraft
      && JSON.stringify(restoredDraft.venueLayout) !== JSON.stringify(createVenueLayout(restoredDraft.tables))));
  useEffect(() => {
    setVenueLayout((current) => venueLayoutCustomized
      ? resizeVenueLayoutForTableCount(current, tables)
      : createVenueLayout(tables));
  }, [tables, venueLayoutCustomized]);
  const [participants, setParticipants] = useState<ParticipantDraft[]>(restoredDraft?.participants ?? []);
  const [rosterReviewRequired, setRosterReviewRequired] = useState(restoredDraft?.rosterReviewRequired ?? false);
  // Page size is derived from the available viewport, so the roster itself
  // never adds a vertical scrollbar to the creation page.
  const rosterRef = useRef<HTMLElement | null>(null);
  // Absolute start offset remains stable when real card heights change the page size.
  const [rosterFirstIndex, setRosterFirstIndex] = useState(0);
  const [rosterBackStack, setRosterBackStack] = useState<number[]>([]);
  const [rosterPageSize, setRosterPageSize] = useState(8);
  useEffect(() => {
    if (step !== 2 || prestart) return;
    let frame = 0;
    const updatePageSize = () => {
      const roster = rosterRef.current;
      const list = roster?.querySelector<HTMLElement>('.participant-roster-multi');
      const card = roster?.closest<HTMLElement>('.wizard-card');
      if (!roster || !list || !card) return;
      const style = getComputedStyle(list);
      const columns = Math.max(1, style.gridTemplateColumns.split(/\s+/).filter((track) => parseFloat(track) > 0).length);
      // The visible cards have fixed discipline-specific heights. Measure
      // their real border boxes, never the empty-state placeholder.
      const cards = Array.from(list.querySelectorAll<HTMLElement>('.participant-roster-row'));
      const height = cards.length
        ? Math.max(...cards.map((entry) => entry.getBoundingClientRect().height))
        : discipline === 'DOUBLES' ? 76 : 42;
      const gap = parseFloat(style.rowGap) || 0;
      const listBounds = list.getBoundingClientRect();
      // Use document coordinates: scrolling or scroll anchoring must not
      // change the capacity. Only reserve content below THIS roster in
      // its own card, not the unrelated (possibly taller) right sidebar.
      // The difference is independent of the number of rendered grid rows.
      const top = listBounds.top + window.scrollY;
      const below = Math.max(0, card.getBoundingClientRect().bottom - listBounds.bottom);
      const padding = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
      const bottomMargin = Math.max(12, parseFloat(getComputedStyle(card).marginBottom) || 0);
      const available = Math.max(height, window.innerHeight - Math.max(0, top) - below - padding - bottomMargin);
      const rows = Math.max(1, Math.floor((available + gap) / (height + gap)));
      const size = Math.max(1, Math.min(48, rows * columns));
      setRosterPageSize((previous) => previous === size ? previous : size);
    };
    // Batch resize notifications from the cards, warnings, and viewport.
    // Avoid synchronous writes in a ResizeObserver delivery cycle.
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => { frame = 0; updatePageSize(); });
    };
    updatePageSize();
    window.addEventListener('resize', schedule);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
    const roster = rosterRef.current;
    const card = roster?.closest<HTMLElement>('.wizard-card');
    const list = roster?.querySelector('.participant-roster-multi');
    if (roster) observer?.observe(roster);
    if (card) observer?.observe(card);
    if (list) observer?.observe(list);
    return () => {
      window.removeEventListener('resize', schedule);
      observer?.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [step, prestart, discipline]);
  const finalRosterPage = Math.floor(Math.max(0, participants.length - 1) / rosterPageSize) * rosterPageSize;
  // Derive a valid page during render, not after a paint with an invalid
  // offset. Deleting the sole entry on the last page shows its predecessor.
  const visibleRosterStart = Math.min(Math.floor(rosterFirstIndex / rosterPageSize) * rosterPageSize, finalRosterPage);
  useEffect(() => {
    setRosterFirstIndex((start) => Math.min(Math.floor(start / rosterPageSize) * rosterPageSize, finalRosterPage));
    setRosterBackStack((history) => {
      const valid = history.filter((start) => start < finalRosterPage);
      return valid.length === history.length ? history : valid;
    });
  }, [finalRosterPage, rosterPageSize]);
  useEffect(() => {
    setRosterBackStack((history) => history.length ? [] : history);
  }, [rosterPageSize]);
  function rosterNextPage() {
    setRosterBackStack((history) => [...history, visibleRosterStart]);
    setRosterFirstIndex(visibleRosterStart + rosterPageSize);
  }
  function rosterPreviousPage() {
    const previous = rosterBackStack.at(-1) ?? Math.max(0, visibleRosterStart - rosterPageSize);
    setRosterBackStack((history) => history.slice(0, -1));
    setRosterFirstIndex(previous);
  }
  const visibleRoster = participants.slice(visibleRosterStart, visibleRosterStart + rosterPageSize);
  // Keep controls mounted at a stable height even when all entries fit.
  const showRosterNavigation = participants.length > 0;
  type RemovalUndo = {
    participant: ParticipantDraft; index: number;
    before: ParticipantDraft[]; after: ParticipantDraft[];
    beforePhases: PhaseDraft[]; afterPhases: PhaseDraft[];
    beforeReviews: string[]; afterReviews: string[];
  };
  const [removalHistory, setRemovalHistory] = useState<RemovalUndo[]>([]);
  const recentlyRemovedParticipant = removalHistory.at(-1) ?? null;
  const [pendingBulkCleanup, setPendingBulkCleanup] = useState(false);
  const [pendingBulkUndoConflict, setPendingBulkUndoConflict] = useState(false);
  const [bulkCleanupUndo, setBulkCleanupUndo] = useState<{
    before: ParticipantDraft[]; after: ParticipantDraft[]; removed: number;
    beforePhases: PhaseDraft[]; afterPhases: PhaseDraft[];
    beforeReviews: string[]; afterReviews: string[];
  } | null>(null);
  const [undoRemoveError, setUndoRemoveError] = useState('');
  // Keep the preceding roster until dependent phase edits have been accepted.
  const rosterBeforeLastChange = useRef<ParticipantDraft[]>(restoredDraft?.participants ?? []);
  const disciplineBeforeLastChange = useRef<Discipline>(restoredDraft?.discipline ?? 'SINGLES');
  const sportBeforeLastChange = useRef<string>(restoredDraft?.sport ?? '');
  const rosterReviewBeforeLastChange = useRef(restoredDraft?.rosterReviewRequired ?? false);
  const [participantForm, setParticipantForm] = useState<ParticipantFields>(restoredDraft?.participantForm ?? emptyParticipantFields());
  // Registration may change in another director tab while this editor stays
  // mounted. Reconcile the field size without discarding its unsaved plan.
  const prestartParticipantCount=prestart?.activeParticipants;
  useEffect(() => {
    if (prestartParticipantCount===undefined) return;
    setParticipants((current) => current.length === prestartParticipantCount
      ? current : Array.from({ length: prestartParticipantCount }, (_, index) => ({
        id: `participant-${index + 1}`, firstName: 'Teilnehmer', lastName: String(index + 1),
        partnerFirstName: 'Partner', partnerLastName: String(index + 1),
        teamName: `Mannschaft ${index + 1}`,
      })));
  }, [prestartParticipantCount]);
  const [participantErrors, setParticipantErrors] = useState<ParticipantErrors>({});
  const [editingParticipantId, setEditingParticipantId] = useState<string | null>(restoredDraft?.editingParticipantId ?? null);
  const [minimumMatches, setMinimumMatches] = useState(restoredDraft?.minimumMatches ?? 4);
  const [customMinimumMatches, setCustomMinimumMatches] = useState(restoredDraft?.customMinimumMatches ?? false);
  const [assisted,setAssisted] = useState(restoredDraft?.assisted ?? true);
  const [selectedRecommendationId, setSelectedRecommendationId] = useState<string | null>(restoredDraft?.selectedRecommendationId ?? null);
  const [phaseDrafts, setPhaseDrafts] = useState<PhaseDraft[]>(restoredDraft?.phaseDrafts.map((phase) => ({
    ...phase, breakUntilDate: phase.breakUntilDate ?? '', inlineBreakUntilDate: phase.inlineBreakUntilDate ?? '', dayBreaks: phase.dayBreaks ?? [],
    extraInlineBreaks: phase.extraInlineBreaks ?? [],
  })) ?? []);
  const [reviewRequiredPhaseIds, setReviewRequiredPhaseIds] = useState<string[]>(restoredDraft?.reviewRequiredPhaseIds ?? []);
  const [pendingPhaseChange, setPendingPhaseChange] = useState<{
    next: PhaseDraft[];
    losses: PhaseBreakLoss[];
    manuallyEditedId?: string;
    source: 'manual' | 'roster';
    previousRoster?: ParticipantDraft[];
    previousDiscipline?: Discipline;
    previousSport?: string;
    previousRosterReviewRequired?: boolean;
  } | null>(() => restoredDraft?.pendingDependentChange
    ? { ...restoredDraft.pendingDependentChange, next: restoredDraft.pendingDependentChange.next.map((phase) => ({
      ...phase, dayBreaks: phase.dayBreaks ?? [], extraInlineBreaks: phase.extraInlineBreaks ?? [],
      breakUntilDate: phase.breakUntilDate ?? '', inlineBreakUntilDate: phase.inlineBreakUntilDate ?? '',
    })) } : null);
  const [pendingDayInsertion, setPendingDayInsertion] = useState<{
    phaseId: string;
    nextBreaks: PlayingDayBreak[];
    shifted: ShiftedPlayingDate[];
    operation: 'insert' | 'move';
  } | null>(null);
  const [phaseLimitError, setPhaseLimitError] = useState('');
  const [editingPhaseTypeId, setEditingPhaseTypeId] = useState<string | null>(null);
  const [expandedPhaseId, setExpandedPhaseId] = useState<string | null>(null);
  const [expandedInlineBreakIds, setExpandedInlineBreakIds] = useState<string[]>([]);
  const [phaseInsertIndex, setPhaseInsertIndex] = useState<number | null>(null);
  const [draggingPhaseId, setDraggingPhaseId] = useState<string | null>(null);
  const [dropTargetPhaseId, setDropTargetPhaseId] = useState<string | null>(null);
  const [enabledSystems, setEnabledSystems] = useState<Record<TournamentSystemId, boolean>>(restoredDraft?.enabledSystems ?? initialEnabledSystems);
  const [maxGroups, setMaxGroups] = useState<number | null>(restoredDraft?.maxGroups ?? null);
  const [maxSwissRounds, setMaxSwissRounds] = useState<number | null>(restoredDraft?.maxSwissRounds ?? null);
  const [knockoutQualifierCount, setKnockoutQualifierCount] = useState<number | null>(restoredDraft?.knockoutQualifierCount ?? null);
  const [preferredDurationMinutes, setPreferredDurationMinutes] = useState(restoredDraft?.preferredDurationMinutes ?? DEFAULT_RECOMMENDATION_DURATION);
  const [preferredTimePriority, setPreferredTimePriority] = useState<'duration' | 'end'>(restoredDraft?.preferredTimePriority ?? 'duration');
  const [preferredFixedEndAt, setPreferredFixedEndAt] = useState<string | null>(restoredDraft?.preferredFixedEndAt ?? null);
  const [preferredEndError, setPreferredEndError] = useState('');
  const [preferredEarlierDaysMinutes, setPreferredEarlierDaysMinutes] = useState(
    restoredDraft?.preferredEarlierDaysMinutes
      ?? initialEarlierDaysMinutes(restoredDraft?.preferredDurationMinutes ?? DEFAULT_RECOMMENDATION_DURATION,
        restoredDraft?.tournamentMode === 'multi' ? restoredDraft?.plannedDays ?? 2 : 1));
  const [tournamentMode, setTournamentMode] = useState<'single' | 'multi'>(restoredDraft?.tournamentMode ?? (restoredDraft?.phaseDrafts.some((phase) => (phase.dayBreaks?.length ?? 0) > 0 || (phase.type === 'BREAK' && phase.breakKind === 'overnight')) ? 'multi' : 'single'));
  const [plannedDays, setPlannedDays] = useState(restoredDraft?.tournamentMode === 'multi'
    ? restoredDraft.plannedDays ?? 2 : 1);
  useEffect(() => {
    if (tournamentMode === 'single' && preferredDurationMinutes > MAX_SINGLE_DAY_DURATION) {
      setPreferredDurationMinutes(MAX_SINGLE_DAY_DURATION);
    }
  }, [tournamentMode, preferredDurationMinutes]);
  useEffect(() => { setPhaseLimitError(''); },
    [phaseDrafts, participants, plannedDays, tournamentMode, awardsEnabled, step, scheduledDate, scheduledTime]);
  const [pendingAutomaticSplit, setPendingAutomaticSplit] = useState(false);
  // Legacy inline confirmation dialogs share one keyboard/focus contract.
  // Inert the wizard behind them so Tab cannot escape into the form.
  const inlineModalKey = [
    confirmPrestartSave && 'prestart-save', confirmPrestartDiscard && 'prestart-discard',
    overwriteTournamentId && 'overwrite', pendingDeleteParticipantId && 'delete-participant',
    pendingUndoConflict && 'undo', pendingBulkUndoConflict && 'bulk-undo',
    pendingPhaseRemoval && 'remove-phase', pendingConfirmPhaseRemoval && 'confirm-remove-phase', pendingPhaseTypeLoss && 'phase-type',
    pendingPhaseChange && 'dependent-phase',
    pendingAutomaticSplit && 'day-split', pendingDayInsertion && 'day-insert',
    pendingBulkCleanup && 'cleanup',
    draftConflictOpen && 'draft-conflict', recoveryChoiceOpen && 'recovery',
  ].filter(Boolean).join(':');
  // Remember the actual wizard control before a dialog's autoFocus runs.
  const modalReturnFocusRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const trackFocus = (event: FocusEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement && target.closest('.creation-page-container')
        && !target.closest('[role="dialog"], [role="alertdialog"]')) modalReturnFocusRef.current = target;
    };
    document.addEventListener('focusin', trackFocus, true);
    return () => document.removeEventListener('focusin', trackFocus, true);
  }, []);
  useEffect(() => {
    if (!inlineModalKey) return;
    const dialogs = Array.from(document.querySelectorAll<HTMLElement>(
      '.sport-change-dialog[role="alertdialog"], .prototype-modal[role="alertdialog"]'));
    const dialog = dialogs.at(-1);
    if (!dialog) return;
    const previouslyFocused = modalReturnFocusRef.current;
    const background = document.querySelector<HTMLElement>('.creation-page-container');
    background?.setAttribute('inert', '');
    const focusable = () => Array.from(dialog.querySelectorAll<HTMLElement>(
      'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])'))
      .filter((item) => item.getClientRects().length > 0);
    if (!dialog.contains(document.activeElement)) (focusable()[0] ?? dialog).focus();
    const contain = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        const active = inlineModalKey.split(':').at(-1);
        // A dependent roster decision cannot be closed without resolving it.
        if (active === 'dependent-phase' && pendingPhaseChange?.source === 'roster') return;
        event.preventDefault();
        event.stopPropagation();
        switch (active) {
          case 'prestart-save': setConfirmPrestartSave(false); break;
          case 'prestart-discard': setConfirmPrestartDiscard(false); break;
          case 'overwrite': setOverwriteTournamentId(null); break;
          case 'delete-participant': setPendingDeleteParticipantId(null); break;
          case 'undo': setPendingUndoConflict(false); break;
          case 'bulk-undo': setPendingBulkUndoConflict(false); break;
          case 'remove-phase': setPendingPhaseRemoval(null); break;
          case 'confirm-remove-phase': setPendingConfirmPhaseRemoval(null); break;
          case 'phase-type': setPendingPhaseTypeLoss(null); break;
          case 'dependent-phase': setPendingPhaseChange(null); break;
          case 'day-split': setPendingAutomaticSplit(false); break;
          case 'day-insert': setPendingDayInsertion(null); break;
          case 'cleanup': setPendingBulkCleanup(false); break;
          case 'draft-conflict': setDraftConflictOpen(false); break;
          case 'recovery': setRecoveryChoiceOpen(false); break;
        }
        return;
      }
      if (event.key !== 'Tab') return;
      const elements = focusable();
      if (!elements.length) { event.preventDefault(); return; }
      const first = elements[0], last = elements[elements.length - 1];
      if (!dialog.contains(document.activeElement)
        || (event.shiftKey && document.activeElement === first)
        || (!event.shiftKey && document.activeElement === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener('keydown', contain, true);
    return () => {
      document.removeEventListener('keydown', contain, true);
      background?.removeAttribute('inert');
      if (previouslyFocused && document.contains(previouslyFocused)) previouslyFocused.focus();
    };
  }, [inlineModalKey, pendingPhaseChange?.source]);
  /** Changing the planning horizon is immediate, even after Step 4.
   * Keep competition phases; translate dated or overnight pauses into regular
   * 15-minute pauses only when there is an existing day-specific configuration. */
  function applySingleDayConversion() {
    const needsConversion = phaseDrafts.some((phase) =>
      phase.dayBreaks.length > 0
      || (phase.type === 'BREAK' && (phase.breakKind === 'overnight'
        || (phase.breakKind === 'until' && phase.breakUntilDate > scheduledDate)))
      || (phase.type !== 'BREAK' && phase.inlineBreakAfterRound > 0
        && phase.inlineBreakKind === 'until' && phase.inlineBreakUntilDate > scheduledDate)
      || phase.extraInlineBreaks.some((pause) => pause.kind === 'until' && pause.untilDate > scheduledDate));
    if (needsConversion) {
      const adjusted = convertToSingleDay(phaseDrafts, 'convert', scheduledDate);
      const normalized = normalizeAndTrackPhaseChanges(phaseDrafts, adjusted, undefined, true);
      if (!normalized) return;
      setPhaseDrafts(normalized);
      setReviewRequiredPhaseIds((ids) => ids.filter((id) => normalized.some((phase) => phase.id === id)));
      setSelectedRecommendationId(null);
    }
    const settings = { scheduledStart, days: 1, earlierDaysMinutes: 0 };
    const capped = Math.min(displayedPreferredDuration, MAX_SINGLE_DAY_DURATION);
    if (preferredTimePriority === 'end' && preferredEndClock) {
      // A multi-day end date cannot follow a switch to one day. Retain its
      // selected clock when it fits within the next 24 hours.
      const onStartDay = `${scheduledDate}T${preferredEndClock}`;
      const onNextDay = `${followingPlayingDate(scheduledDate, 1)}T${preferredEndClock}`;
      const target = [onStartDay, onNextDay].find((at) => linkedDurationAt(at, settings) !== null);
      if (target) {
        setPreferredFixedEndAt(target);
        setPreferredDurationMinutes(linkedDurationAt(target, settings)!);
      } else {
        setPreferredTimePriority('duration');
        setPreferredFixedEndAt(null);
        setPreferredDurationMinutes(capped);
      }
    } else {
      setPreferredFixedEndAt(null);
      setPreferredDurationMinutes(capped);
    }
    setTournamentMode('single');
    setPlannedDays(1);
    setPreferredEarlierDaysMinutes(0);
    setPreferredEndError('');
    setPhaseLimitError('');
  }

  /** One playing-day counter replaces the former single-/multi-day selector. */
  function changePlannedPlayingDays(next: number) {
    if (!Number.isInteger(next) || next < 1 || next > 14) return;
    if (next === 1) {
      if (tournamentMode === 'multi') applySingleDayConversion();
      return;
    }
    if (tournamentMode === 'multi' && plannedDays === next) return;
    const earlier = initialEarlierDaysMinutes(displayedPreferredDuration, next);
    const nextSettings = { scheduledStart, days: next, earlierDaysMinutes: earlier };
    if (preferredTimePriority === 'end') {
      const target = `${followingPlayingDate(scheduledDate, next - 1)}T${preferredEndClock ?? '14:00'}`;
      const targetDuration = linkedDurationAt(target, nextSettings);
      const endAt = targetDuration !== null
        ? target : linkedEndDateTime(displayedPreferredDuration, nextSettings);
      setPreferredFixedEndAt(endAt);
      if (targetDuration !== null) setPreferredDurationMinutes(targetDuration);
      else setPreferredTimePriority('duration');
    }
    setPreferredEarlierDaysMinutes(earlier);
    setPlannedDays(next);
    setTournamentMode('multi');
    setPreferredEndError('');
  }

  function changePreferredDuration(next: number) {
    const maximum = maximumLinkedActiveDuration(linkedTimeSettings);
    const bounded = Math.max(MIN_RECOMMENDATION_DURATION, Math.min(maximum, next));
    const earlier = rebalanceEarlierDays(bounded, linkedTimeSettings);
    setPreferredEarlierDaysMinutes(earlier);
    setPreferredDurationMinutes(bounded);
    if (preferredTimePriority === 'end') setPreferredFixedEndAt(
      linkedEndDateTime(bounded, { ...linkedTimeSettings, earlierDaysMinutes: earlier }));
  }
  function adjustPreferredDuration(delta: number) {
    changePreferredDuration(displayedPreferredDuration + delta);
  }
  function changePreferredEndTime(clock: string) {
    const at = `${preferredEndDate}T${clock}`;
    const proposed = linkedDurationAt(at, linkedTimeSettings);
    if (proposed !== null) {
      setPreferredDurationMinutes(proposed);
      setPreferredFixedEndAt(at);
      setPreferredEndError('');
    } else {
      setPreferredEndError('Diese Uhrzeit ist am letzten Spieltag nicht erreichbar. Bitte eine spätere Uhrzeit wählen.');
    }
  }
  function changePreferredEndDay(offset: 0 | 1) {
    if (tournamentMode !== 'single') return;
    const date = offset ? followingPlayingDate(scheduledDate, 1) : scheduledDate;
    let at = `${date}T${preferredEndClock ?? '00:00'}`;
    let proposed = linkedDurationAt(at, linkedTimeSettings);
    if (proposed === null) {
      const start = parseLocalDateTime(scheduledStart);
      const midnight = parseLocalDateTime(`${date}T00:00`);
      if (!start || !midnight) return;
      const minimum = Math.max(MIN_RECOMMENDATION_DURATION,
        offset ? Math.ceil((midnight.getTime() - start.getTime()) / 60000) : MIN_RECOMMENDATION_DURATION);
      at = linkedEndDateTime(minimum, linkedTimeSettings) ?? '';
      if (at.slice(0, 10) !== date) return;
      proposed = linkedDurationAt(at, linkedTimeSettings);
    }
    if (proposed !== null) {
      setPreferredDurationMinutes(proposed);
      setPreferredFixedEndAt(at);
    }
  }
  function changePreferredTimePriority(next: 'duration' | 'end') {
    setPreferredEndError('');
    if (next === 'end') setPreferredFixedEndAt(preferredEndDateTime);
    else setPreferredDurationMinutes(displayedPreferredDuration);
    setPreferredTimePriority(next);
  }

  // Temporary recovery stays per tab. Saved, named drafts live separately.
  const draftSnapshot = useMemo<CreationDraft>(() => ({
    step, maxReachedStep, hasVisitedPhaseStep, name, scheduledDate, scheduledTime, useCurrentTime,
    sport, discipline, timedMatchMinutes, venueTurnoverMinutes, tables,
    customTables, venueLayoutEnabled, venueLayout, venueLayoutCustomized, participants, participantForm,
    editingParticipantId, rosterReviewRequired, minimumMatches, customMinimumMatches, phaseDrafts, reviewRequiredPhaseIds,
    ttMinutes, assisted, selectedRecommendationId, enabledSystems, maxGroups, maxSwissRounds,
    knockoutQualifierCount, preferredDurationMinutes, preferredEarlierDaysMinutes,
    preferredTimePriority, preferredFixedEndAt, tournamentMode, plannedDays, awardsEnabled,
    pendingDependentChange: pendingPhaseChange, timeValuesReviewRequired,
    awardsAtOverride: prestartManualCeremony ? prestartCeremonyAt : awardsAtOverride,
  }), [
    step, maxReachedStep, hasVisitedPhaseStep, name, scheduledDate, scheduledTime, useCurrentTime,
    sport, discipline, timedMatchMinutes, venueTurnoverMinutes, tables,
    customTables, venueLayoutEnabled, venueLayout, venueLayoutCustomized, participants, participantForm,
    editingParticipantId, rosterReviewRequired, minimumMatches, customMinimumMatches, phaseDrafts, reviewRequiredPhaseIds,
    ttMinutes, assisted, selectedRecommendationId, enabledSystems, maxGroups, maxSwissRounds,
    knockoutQualifierCount, preferredDurationMinutes, preferredEarlierDaysMinutes,
    preferredTimePriority, preferredFixedEndAt, tournamentMode, plannedDays, awardsEnabled, awardsAtOverride,
    pendingPhaseChange, timeValuesReviewRequired, prestartCeremonyAt, prestartManualCeremony,
  ]);
  const latestDraftSnapshot = useRef(draftSnapshot);
  useEffect(() => { latestDraftSnapshot.current = draftSnapshot; }, [draftSnapshot]);
  useEffect(() => {
    if (prestart) return; // Never save a director's prestart edits as a new tournament draft.
    // Keep a small per-tab session mirror for immediate reloads and the existing
    // browser smoke contract. Large participant lists live only in IndexedDB.
    if (JSON.stringify(draftSnapshot).length <= 200_000) {
      saveCreationDraft(draftSnapshot, window.sessionStorage, sessionDraftKey);
    } else clearCreationDraft(window.sessionStorage, sessionDraftKey);
    let active = true;
    void saveCreationRecoveryAtomic(recoveryKey, draftSnapshot)
      .then(() => { if (active) setDraftSaveFailed(false); })
      .catch(() => { if (active) setDraftSaveFailed(true); });
    return () => { active = false; };
  }, [draftSnapshot, recoveryKey, sessionDraftKey, prestart]);

  const originalPrestartPhases = useRef(prestart ? initialPrestartPhases(prestart.tournament) : []);
  // Recovery is based on the version that was originally edited, never on
  // the latest tournament loaded after a browser refresh.
  const prestartRecoveryKey = prestart ? prestartRecoveryStorageKey(prestart.tournament.id) : '';
  const originalPrestartFingerprint = useRef((() => {
    if (!prestart) return '';
    if (prestartRecovered) {
      try { return window.sessionStorage.getItem(`${prestartRecoveryKey}:fingerprint`) ?? ''; }
      catch { return ''; }
    }
    return prestartPlanningFingerprint(prestart.tournament);
  })());
  const prestartRecoveryConflict = Boolean(prestart && prestartRecovered
    && (!originalPrestartFingerprint.current
      || originalPrestartFingerprint.current !== prestartPlanningFingerprint(prestart.tournament)));
  const prestartPhaseDrafts: PrestartPhaseDraft[] = phaseDrafts.map((phase) => ({
    id: phase.id, type: phase.type, label: phase.label, entrantCount: phase.entrantCount,
    bestOf: phase.bestOf, groupCount: phase.groupCount, swissRounds: phase.swissRounds,
    knockoutBestOf: phase.knockoutBestOf, breakKind: phase.breakKind, breakMinutes: phase.breakMinutes,
    nextDayDate: phase.nextDayDate, nextDayStart: phase.nextDayStart, breakUntil: phase.breakUntil,
    breakUntilDate: phase.breakUntilDate, note: phase.note, inlineBreakAfterRound: phase.inlineBreakAfterRound,
    inlineBreakKind: phase.inlineBreakKind, inlineBreakMinutes: phase.inlineBreakMinutes,
    inlineBreakUntil: phase.inlineBreakUntil, inlineBreakUntilDate: phase.inlineBreakUntilDate,
    dayBreaks: phase.dayBreaks, extraInlineBreaks: phase.extraInlineBreaks,
  }));
  const currentPrestartSignature = JSON.stringify([
    prestartPhaseDrafts.map(prestartPhaseSignature),
    prestartManualCeremony && prestartCeremonyAt !== prestartManualCeremony.at ? prestartCeremonyAt : null,
  ]);
  const differences=prestart?phaseChanges(originalPrestartPhases.current,prestartPhaseDrafts):[]
  if(prestartManualCeremony&&prestartCeremonyAt!==prestartManualCeremony.at)differences.push({id:'ceremony',title:'Siegerehrung',rows:[['Beginn',formatPlannedDateTime(prestartManualCeremony.at),formatPlannedDateTime(prestartCeremonyAt)]]})
  const prestartDirty = Boolean(prestart && differences.length && currentPrestartSignature
    !== JSON.stringify([originalPrestartPhases.current.map(prestartPhaseSignature), null]));
  useEffect(() => {
    if (!confirmPrestartSave) return;
    if (prestartConfirmationSignature.current !== currentPrestartSignature) {
      prestartConfirmationSignature.current = null;
      setConfirmPrestartSave(false);
      setPrestartSaveError('Die Planung wurde nach dem Prüfen geändert. Bitte die Änderungen erneut bestätigen.');
    }
  }, [confirmPrestartSave, currentPrestartSignature]);
  const notifyPrestartDirty=prestart?.onDirtyChange;
  useEffect(() => {
    notifyPrestartDirty?.(prestartDirty);
  }, [prestartDirty, notifyPrestartDirty]);
  // Keep a recoverable snapshot across reloads. A deliberate discard or a
  // successful save removes it; navigating within the director does not.
  const prestartTournamentId=prestart?.tournament.id;
  useEffect(() => {
    if (!prestartTournamentId) return;
    const key = prestartRecoveryStorageKey(prestartTournamentId);
    if (prestartDirty) {
      saveCreationDraft(draftSnapshot, window.sessionStorage, key);
      if (!prestartRecovered && originalPrestartFingerprint.current) {
        try { window.sessionStorage.setItem(`${key}:fingerprint`, originalPrestartFingerprint.current); }
        catch { /* storage unavailable: a later recovery fails safely */ }
      }
    } else {
      clearCreationDraft(window.sessionStorage, key);
      try { window.sessionStorage.removeItem(`${key}:fingerprint`); } catch { /* ignore */ }
    }
  }, [prestartDirty, prestartTournamentId, prestartRecovered, draftSnapshot]);
  function discardPrestartEditing() {
    if (prestart) {
      try {
        window.sessionStorage.removeItem(prestartRecoveryKey);
        window.sessionStorage.removeItem(`${prestartRecoveryKey}:fingerprint`);
      } catch { /* storage disabled */ }
      prestart.onCancel();
    }
  }

  async function savePrestartPhases() {
    if (!prestart || prestartRecoveryConflict || prestartIssues.length || !prestartDirty || prestartSaveBusy) return;
    if (!confirmPrestartSave) {
      prestartConfirmationSignature.current = currentPrestartSignature;
      setConfirmPrestartSave(true);
      return;
    }
    if (prestartConfirmationSignature.current !== currentPrestartSignature) {
      setConfirmPrestartSave(false);
      return;
    }
    setPrestartSaveBusy(true);
    let result: Awaited<ReturnType<typeof updatePrestartTournamentPhasesSafely>>;
    try {
      result = await updatePrestartTournamentPhasesSafely(prestart.tournament.id, prestartPhaseDrafts,
        originalPrestartFingerprint.current,
        prestartManualCeremony && prestartCeremonyAt !== prestartManualCeremony.at ? prestartCeremonyAt : undefined);
    } catch (error) {
      setPrestartSaveError(error instanceof Error ? error.message : 'Der Speichervorgang ist fehlgeschlagen.');
      setConfirmPrestartSave(false);
      return;
    } finally { setPrestartSaveBusy(false); }
    if (!result.ok) {
      setPrestartSaveError(result.error ?? 'Die Phasen konnten nicht gespeichert werden.');
      setConfirmPrestartSave(false);
      return;
    }
    try {
      window.sessionStorage.removeItem(prestartRecoveryKey);
      window.sessionStorage.removeItem(`${prestartRecoveryKey}:fingerprint`);
    } catch { /* storage disabled */ }
    prestart.onSaved();
  }

  async function saveNamedDraft(copy = false) {
    if (savingNamedDraft) return;
    setSavingNamedDraft(true);
    try {
      const copySuffix = ' (Kopie)';
      const copyName = draftSnapshot.name.trim()
        ? draftSnapshot.name.trim().slice(0, 120 - copySuffix.length).trimEnd() + copySuffix
        : 'Turnierentwurf (Kopie)';
      const data = copy ? { ...draftSnapshot, name: copyName } : draftSnapshot;
      let entry = await saveNamedCreationDraftAtomic(data, copy ? null : savedDraftId,
        copy ? undefined : (savedDraftRevision.current ?? undefined));
      // A clock rollover or an already queued edit may have changed the form
      // while IndexedDB was saving. Persist the newest snapshot before leaving.
      const latest = latestDraftSnapshot.current;
      if (JSON.stringify(latest) !== JSON.stringify(draftSnapshot)) {
        const newer = copy ? { ...latest, name: copyName } : latest;
        entry = await saveNamedCreationDraftAtomic(newer, entry.id, entry.revision);
      }
      if (!copy) {
        savedDraftRevision.current = entry.revision ?? 1;
        try { window.sessionStorage.setItem(`${sessionDraftKey}:base-revision`, String(savedDraftRevision.current)); }
        catch { /* Best-effort recovery metadata. */ }
      }
      setSavedDraftFingerprint(JSON.stringify(latestDraftSnapshot.current));
      setNamedDraftMessage(copy ? 'Kopie als neuer Entwurf gespeichert.' : 'Entwurf gespeichert.');
      if (copy || entry.id !== savedDraftId) {
        clearCreationDraft(window.sessionStorage, sessionDraftKey);
        await clearCreationRecoveryAtomic(recoveryKey).catch(() => undefined);
        navigate(`/tournaments/new?draft=${encodeURIComponent(entry.id)}${creationEventId?'&event='+encodeURIComponent(creationEventId)+(eventOnlineMode?'&mode=online':''):''}`, { replace: !copy });
      }
    } catch (error) {
      if (error instanceof Error && error.message === 'DRAFT_CONFLICT') {
        setDraftConflictOpen(true);
      } else {
        setNamedDraftMessage(error instanceof Error ? error.message : 'Entwurf konnte nicht gespeichert werden.');
      }
    } finally { setSavingNamedDraft(false); }
  }

  const editingSavedParticipant = participants.find((participant) => participant.id === editingParticipantId);
  const relevantParticipantFields: ParticipantField[] = discipline === 'TEAMS'
    ? ['teamName'] : discipline === 'DOUBLES'
      ? ['firstName', 'lastName', 'partnerFirstName', 'partnerLastName']
      : ['firstName', 'lastName'];
  const participantEditorDirty = relevantParticipantFields.some((key) =>
    participantForm[key] !== (editingSavedParticipant?.[key] ?? ''));

  const participantCount = participants.filter((participant) => participantIsComplete(participant, discipline)).length;
  const incompleteSavedParticipants = participants.length - participantCount;
  const invalidRosterIndices = useMemo(
    () => invalidParticipantRosterIndices(participants, discipline), [participants, discipline]);
  const savedParticipantNamesValid = invalidRosterIndices.size === 0;
  const participantsValid = participantCount >= 2 && savedParticipantNamesValid && !rosterReviewRequired;
  const participantErrorMessages = uniqueErrorMessages(participantErrors);

  const defaultMaxGroups = Math.max(2, Math.ceil(participantCount / (participantCount >= 20 ? 5 : 4)));
  const defaultMaxSwissRounds = Math.max(minimumMatches + (participantCount % 2), Math.ceil(Math.log2(Math.max(2, participantCount))));
  const defaultKnockoutQualifierCount = Math.max(
    2,
    Math.min(participantCount, participantCount >= 16 ? 8 : 4),
  );
  const effectiveMaxGroups = Math.min(Math.max(2, Math.floor(participantCount / 2)), maxGroups ?? defaultMaxGroups);
  const effectiveMaxSwissRounds = Math.min(Math.max(2, participantCount - 1), Math.max(2, maxSwissRounds ?? defaultMaxSwissRounds));
  const effectiveKnockoutQualifierCount = Math.min(Math.max(2, participantCount), Math.max(2, knockoutQualifierCount ?? defaultKnockoutQualifierCount));

  const linkedTimeSettings = {
    scheduledStart, days: tournamentMode === 'multi' ? plannedDays : 1,
    earlierDaysMinutes: tournamentMode === 'multi' ? preferredEarlierDaysMinutes : 0,
  };
  const preferredDurationMaximum = maximumLinkedActiveDuration(linkedTimeSettings);
  const fixedPreferredDuration = preferredTimePriority === 'end' && preferredFixedEndAt
    ? linkedDurationAt(preferredFixedEndAt, linkedTimeSettings) : null;
  const displayedPreferredDuration = preferredTimePriority === 'end' && preferredFixedEndAt
    ? fixedPreferredDuration ?? preferredDurationMinutes : preferredDurationMinutes;
  const preferredEndDateTime = preferredTimePriority === 'end' && preferredFixedEndAt
    ? preferredFixedEndAt : linkedEndDateTime(displayedPreferredDuration, linkedTimeSettings);
  const preferredEndClock = preferredEndDateTime?.slice(11, 16) ?? null;
  const preferredEndDate = preferredEndDateTime?.slice(0, 10)
    ?? (tournamentMode === 'multi' ? followingPlayingDate(scheduledDate, plannedDays - 1) : scheduledDate);
  const earliestEndAt = linkedEndDateTime(MIN_RECOMMENDATION_DURATION, linkedTimeSettings);
  const latestEndAt = tournamentMode === 'single'
    ? linkedEndDateTime(MAX_SINGLE_DAY_DURATION, linkedTimeSettings) : null;
  const earliestPreferredEnd = tournamentMode === 'multi'
    ? '09:01' : earliestEndAt?.slice(0, 10) === preferredEndDate
      ? earliestEndAt.slice(11, 16) : undefined;
  const latestPreferredEnd = tournamentMode === 'multi'
    ? '23:59' : latestEndAt?.slice(0, 10) === preferredEndDate
      ? latestEndAt.slice(11, 16) : undefined;
  const preferredEndDayOffset = tournamentMode === 'single' && preferredEndDate !== scheduledDate ? 1 : 0;
  const canEndOnStartDay = linkedDurationAt(`${scheduledDate}T23:59`, linkedTimeSettings) !== null;
  const preferredEndTimeValid = Boolean(preferredEndDateTime && parseLocalDateTime(preferredEndDateTime)
    && (preferredTimePriority !== 'end' || !preferredFixedEndAt || fixedPreferredDuration !== null));
  const allRecommendations = useMemo(
    () => recommendTournamentFormats(
      { playerCount: participantCount, tableCount: tables, minimumMatches, sport, matchDurationMinutes, venueTurnoverMinutes: breakMinutes },
      {
        enabledSystems,
        maxGroups: effectiveMaxGroups,
        maxSwissRounds: effectiveMaxSwissRounds,
        knockoutQualifierCount: effectiveKnockoutQualifierCount,
        preferredDurationMinutes: tournamentMode === 'multi'
          ? displayedPreferredDuration : Math.min(displayedPreferredDuration, MAX_SINGLE_DAY_DURATION),
        maxResults: 0,
      },
    ),
    [
      participantCount,
      tables,
      minimumMatches,
      tournamentMode,
      matchDurationMinutes,
      breakMinutes,
      sport,
      enabledSystems,
      effectiveMaxGroups,
      effectiveMaxSwissRounds,
      effectiveKnockoutQualifierCount,
      displayedPreferredDuration,
    ],
  );

  const assessedRecommendations = useMemo(() => {
    const entries = allRecommendations.map((item) => ({
      item, assessment: assessRecommendationTime(item, {
      start: scheduledStart, days: tournamentMode === 'single' ? 1 : plannedDays,
      participants: participantCount, tableCount: tables,
      timing: timedSport ? { matchDurationMinutes, venueTurnoverMinutes: breakMinutes }
        : { minutesPerSet: matchDurationMinutes },
      bestOfFor: (type) => phaseBestOfForSport(sport, type),
      awardsEnabled, awardsAtOverride,
    }),
    }));
    if (!preferredEndTimeValid) return entries;
    return entries.sort((a, b) =>
      (a.item.minimumMatchShortfall ?? 0) - (b.item.minimumMatchShortfall ?? 0)
      || recommendationEndTimePenalty(a.assessment.estimatedEnd, preferredEndDateTime ?? '')
        - recommendationEndTimePenalty(b.assessment.estimatedEnd, preferredEndDateTime ?? ''));
  }, [allRecommendations, tournamentMode, scheduledStart, plannedDays,
    participantCount, tables, timedSport, matchDurationMinutes, breakMinutes, sport,
    awardsEnabled, awardsAtOverride, preferredEndDateTime, preferredEndTimeValid]);
  // Do not discard the sixth viable suggestion before checking the first five.
  const visibleRecommendationChoices = useMemo(() => {
    const feasible = assessedRecommendations.filter(({ assessment }) => assessment.feasible);
    const others = assessedRecommendations.filter(({ assessment }) => !assessment.feasible);
    const selected = [...feasible, ...others].slice(0, 5);
    const rankingFinal = feasible.find(({ item }) => item.phases.length > 1
      && item.phases.at(-1)?.type !== 'KNOCKOUT');
    if (rankingFinal && selected.length && !selected.some(({ item }) => item.phases.length > 1
      && item.phases.at(-1)?.type !== 'KNOCKOUT')) selected[selected.length - 1] = rankingFinal;
    return selected;
  }, [assessedRecommendations]);
  const recommendations = useMemo(() => visibleRecommendationChoices.map(({ item }) => item),
    [visibleRecommendationChoices]);
  const recommendationAssessments = useMemo(() => visibleRecommendationChoices.map(({ assessment }) => assessment),
    [visibleRecommendationChoices]);
  const firstSelectableRecommendationIndex = recommendationAssessments.findIndex((assessment) => assessment.feasible);

  // Selection is only valid while the exact suggestion is still visible and selectable.
  // A filtered, replaced or time-infeasible card must never survive as a hidden selection.
  const selectedRecommendation = useMemo(
    () => visibleRecommendationChoices.find(({ item, assessment }) =>
      item.id === selectedRecommendationId && assessment.feasible)?.item ?? null,
    [visibleRecommendationChoices, selectedRecommendationId],
  );

  /** The editable phase plan is authoritative even when inputs change. */
  const plannedDayMismatch = tournamentMode === 'multi' && configuredPlayingDays(phaseDrafts) !== plannedDays;
  const recommendationStructureMatches = Boolean(selectedRecommendation
    && !plannedDayMismatch && configuredPlayingDays(phaseDrafts) === (tournamentMode === 'multi' ? plannedDays : 1)
    && phaseDrafts.filter((phase) => phase.type !== 'BREAK').length === selectedRecommendation.phases.length
    && phaseDrafts.filter((phase) => phase.type !== 'BREAK').every((phase, index) => {
      const original = selectedRecommendation.phases[index];
      return original && phase.type === original.type
        && phase.entrantCount === (original.entrantCount ?? participantCount)
        && (phase.type !== 'GROUPS' || phase.groupCount === (original.groupCount ?? 2))
        && (phase.type !== 'SWISS' || phase.swissRounds === (original.swissRounds ?? 1));
    }));
  const currentRecommendationAssessment = assessedRecommendations.find(
    ({ item }) => item.id === selectedRecommendationId)?.assessment;
  const recommendationTimeMatches = Boolean(recommendationStructureMatches && currentRecommendationAssessment?.feasible
    && currentRecommendationAssessment.scheduleSignature === creationPlanScheduleSignature(phaseDrafts));
  const recommendationPlanMatches = Boolean(recommendationStructureMatches && recommendationTimeMatches);
  // Changing recommendation settings may remove the chosen card from the top five
  // or make it infeasible. Immediately deselect it without touching manual phases.
  useEffect(() => {
    if (selectedRecommendationId && !selectedRecommendation) setSelectedRecommendationId(null);
  }, [selectedRecommendationId, selectedRecommendation]);

  const phaseOrderValid = hasValidTerminalStageOrder(phaseDrafts.map((phase) => phase.type))
    && hasValidBreakStageOrder(phaseDrafts.map((phase) => phase.type));
  const phaseConfigurationValid = phaseDrafts.some((phase) => phase.type !== 'BREAK') && phaseOrderValid
    && phaseDrafts.every((phase) => {
      if (!phase.label.trim() || phase.label.length > 80) return false;
      if (phase.type === 'SWISS' && !isValidSwissRoundCount(phase.swissRounds, phase.entrantCount)) return false;
      if ((phase.type === 'SWISS' || phase.type === 'KNOCKOUT') && phase.inlineBreakAfterRound > 0) {
        const rounds = phase.type === 'SWISS' ? phase.swissRounds : knockoutRoundLabels(phase.entrantCount).length;
        if (phase.inlineBreakAfterRound >= rounds || phase.inlineBreakAfterRound < 1
          || (phase.inlineBreakKind === 'until'
            ? !/^([01]\d|2[0-3]):[0-5]\d$/.test(phase.inlineBreakUntil)
            : !Number.isInteger(phase.inlineBreakMinutes) || phase.inlineBreakMinutes < 1 || phase.inlineBreakMinutes > 1440)) return false;
      }
      return phase.type !== 'BREAK'
      || (phase.label.trim().length > 0 && phase.note.length <= 600
        && (phase.breakKind === 'minutes'
          ? Number.isInteger(phase.breakMinutes) && phase.breakMinutes >= 1 && phase.breakMinutes <= 1440
          : phase.breakKind === 'until'
            ? /^([01]\d|2[0-3]):[0-5]\d$/.test(phase.breakUntil)
            : phase.breakKind === 'overnight' && /^([01]\d|2[0-3]):[0-5]\d$/.test(phase.nextDayStart)));
    });
  const gameSettingsValid = Number.isInteger(minimumMatches) && minimumMatches >= 1 && minimumMatches <= 100 && validMatchDuration && validTurnover;
  const invalidLocalClock = Boolean(parseCalendarDate(scheduledDate) && parseClockTime(scheduledTime)
    && !isValidLocalDateTime(scheduledStart));
  const ambiguousLocalClock = isAmbiguousLocalDateTime(scheduledStart);
  const startTimeIsAllowed = isStartAtOrAfterNow(scheduledStart, new Date(currentLocalMinute));
  const basicsValid = !collisionAlreadyStarted && !(creationEventId && nameCollision) && Boolean(name.trim()) && name.trim().length <= 120 && Boolean(sport)
    && selectedDisciplineValid && startTimeIsAllowed && (!timedSport || !timeValuesReviewRequired)
    && Number.isSafeInteger(tables) && tables >= 1 && tables <= 9999 && gameSettingsValid;
  const venueLayoutValid = !venueLayoutEnabled || validateVenueLayout(venueLayout, tables).length === 0;
  const phaseEntrantsValid = phaseDrafts.every((phase, index) => {
    const maximum = index === 0 ? participantCount : phaseDrafts[index - 1].entrantCount;
    return phase.entrantCount >= 2 && phase.entrantCount <= maximum
      && (index !== 0 || phase.entrantCount === participantCount)
      && (phase.type !== 'GROUPS' || (phase.groupCount >= 2 && phase.groupCount <= Math.floor(phase.entrantCount / 2)));
  });

  function updateParticipantForm(field: ParticipantField, value: string) {
    setParticipantForm((current) => ({
      ...current,
      [field]: sanitizeParticipantName(value),
    }));
    setParticipantErrors((current) => {
      const next = { ...current };
      if (field === 'firstName' || field === 'lastName' || field === 'teamName') {
        delete next.teamName;
        delete next.firstName;
        delete next.lastName;
      } else {
        delete next.partnerFirstName;
        delete next.partnerLastName;
      }
      return next;
    });
  }

  function resetParticipantEditor() {
    setParticipantForm(emptyParticipantFields());
    setParticipantErrors({});
    setEditingParticipantId(null);
  }

  function saveParticipant() {
    if (discipline === 'TEAMS' && !participantForm.teamName?.trim()) {
      setParticipantErrors({ teamName: 'Bitte einen Mannschaftsnamen eingeben.' });
      return;
    }
    const errors = validateParticipant(participantForm, discipline, participants, editingParticipantId);
    setParticipantErrors(errors);
    if (Object.keys(errors).length > 0) return;

    if (editingParticipantId) {
      setParticipants((current) => current.map((participant) => (
        participant.id === editingParticipantId ? { ...participant, ...participantForm } : participant
      )));
    } else {
      if (participants.length >= 10000) {
        setParticipantErrors({ firstName: 'Maximal 10.000 Teilnehmer möglich. Bitte zuerst einen Eintrag entfernen.' });
        return;
      }
      setRemovalHistory([]);
      setBulkCleanupUndo(null);
      setUndoRemoveError('');
      setRosterBackStack([]);
      setRosterFirstIndex(Math.floor(participants.length / rosterPageSize) * rosterPageSize);
      setParticipants((current) => [...current, newParticipant(participantForm)]);
    }
    resetParticipantEditor();
  }

  function editParticipant(participant: ParticipantDraft) {
    if (participantEditorDirty) {
      setPendingParticipantAction({ kind: 'edit', id: participant.id });
      return;
    }
    openParticipantEditor(participant);
  }

  function openParticipantEditor(participant: ParticipantDraft) {
    setParticipantForm({
      firstName: participant.firstName,
      lastName: participant.lastName,
      partnerFirstName: participant.partnerFirstName,
      partnerLastName: participant.partnerLastName,
      teamName: participant.teamName?.trim() || displayPersonName(participant.firstName, participant.lastName),
    });
    setParticipantErrors({});
    setEditingParticipantId(participant.id);
  }

  function removeParticipant(id: string, confirmed = false) {
    const index = participants.findIndex((participant) => participant.id === id);
    if (index < 0) return;
    // Do not discard the unfinished edit of the very same roster entry.
    if (editingParticipantId === id && participantEditorDirty && !confirmed) {
      setPendingDeleteParticipantId(id);
      return;
    }
    const after = participants.filter((participant) => participant.id !== id);
    setRemovalHistory((history) => [...history.slice(-9), {
      participant: participants[index], index, before: participants, after,
      beforePhases: phaseDrafts, afterPhases: phaseDrafts,
      beforeReviews: reviewRequiredPhaseIds, afterReviews: reviewRequiredPhaseIds,
    }]);
    setBulkCleanupUndo(null);
    setUndoRemoveError('');
    setParticipants(after);
    if (editingParticipantId === id) resetParticipantEditor();
  }

  function undoRemoveParticipant(overrideConflict = false) {
    const entry = removalHistory.at(-1);
    if (!entry) return;
    const rosterMatches = JSON.stringify(participants) === JSON.stringify(entry.after);
    const planMatches = JSON.stringify(phaseDrafts) === JSON.stringify(entry.afterPhases)
      && JSON.stringify(reviewRequiredPhaseIds) === JSON.stringify(entry.afterReviews);
    if ((!rosterMatches || !planMatches) && !overrideConflict) {
      setPendingUndoConflict(true);
      return;
    }
    // Apply the original roster and the phase configuration as one transaction.
    setParticipants(entry.before);
    setPhaseDrafts(entry.beforePhases);
    setReviewRequiredPhaseIds(entry.beforeReviews);
    setRemovalHistory((history) => history.slice(0, -1));
    setPendingUndoConflict(false);
    setUndoRemoveError('');
    setSelectedRecommendationId(null);
  }

  function removeInvalidParticipants() {
    if (!invalidRosterIndices.size) { setPendingBulkCleanup(false); return; }
    const invalidIds = new Set(participants.filter((_, index) => invalidRosterIndices.has(index)).map((entry) => entry.id));
    const next = participants.filter((entry) => !invalidIds.has(entry.id));
    setBulkCleanupUndo({ before: participants, after: next, removed: invalidIds.size,
      beforePhases: phaseDrafts, afterPhases: phaseDrafts,
      beforeReviews: reviewRequiredPhaseIds, afterReviews: reviewRequiredPhaseIds });
    setParticipants(next);
    if (participantEditorDirty || (editingParticipantId && invalidIds.has(editingParticipantId))) resetParticipantEditor();
    setRemovalHistory([]);
    setUndoRemoveError('');
    setPendingBulkCleanup(false);
    setRosterBackStack([]);
    setRosterFirstIndex(0);
  }

  function undoBulkCleanup(overrideConflict = false) {
    if (!bulkCleanupUndo) return;
    const rosterMatches = JSON.stringify(participants) === JSON.stringify(bulkCleanupUndo.after);
    const planMatches = JSON.stringify(phaseDrafts) === JSON.stringify(bulkCleanupUndo.afterPhases)
      && JSON.stringify(reviewRequiredPhaseIds) === JSON.stringify(bulkCleanupUndo.afterReviews);
    if ((!rosterMatches || !planMatches) && !overrideConflict) {
      setPendingBulkUndoConflict(true);
      return;
    }
    // Bulk cleanup and its dependent phase adjustments form one undo transaction.
    participantSequence = Math.max(participantSequence, highestDraftSequence(bulkCleanupUndo.before, 'participant'));
    setParticipants(bulkCleanupUndo.before);
    setPhaseDrafts(bulkCleanupUndo.beforePhases);
    setReviewRequiredPhaseIds(bulkCleanupUndo.beforeReviews);
    setPendingPhaseChange(null);
    setBulkCleanupUndo(null);
    setPendingBulkUndoConflict(false);
    setUndoRemoveError('');
    setSelectedRecommendationId(null);
  }

  function generateTestParticipants() {
    const targetCount = 19;
    // Each generation has its own namespace even across independent drafts
    // and browser tabs. Never recycle the same A/B/C test names per tournament.
    const testNamespace = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
    setRemovalHistory([]);
    setParticipants((current) => {
      const next = [...current];
      // Validate the roster once and maintain a lookup as tests are appended.
      // Revalidating against the growing full array for each candidate is O(n²).
      const invalid = invalidParticipantRosterIndices(next, discipline);
      let completed = next.length - invalid.size;
      const occupied = collectSavedPersonNames(next, discipline, null);
      let sequence = 1;
      while (completed < targetCount && sequence <= 10000 && next.length < 10000) {
        let ordinal = sequence;
        let suffix = '';
        while (ordinal > 0) {
          ordinal -= 1;
          suffix = String.fromCharCode(65 + (ordinal % 26)) + suffix;
          ordinal = Math.floor(ordinal / 26);
        }
        const candidate: ParticipantFields = {
          firstName: discipline === 'TEAMS' ? '' : 'Test',
          lastName: discipline === 'TEAMS' ? '' : `Spieler ${suffix} ${testNamespace}`,
          partnerFirstName: discipline === 'DOUBLES' ? 'Test' : '',
          partnerLastName: discipline === 'DOUBLES' ? `Partner ${suffix} ${testNamespace}` : '',
          teamName: discipline === 'TEAMS' ? `Test Mannschaft ${suffix} ${testNamespace}` : '',
        };
        const keys = discipline === 'TEAMS'
          ? [participantNameKey(candidate.teamName ?? '')]
          : [normalizePersonName(candidate.firstName, candidate.lastName),
            ...(discipline === 'DOUBLES'
              ? [normalizePersonName(candidate.partnerFirstName, candidate.partnerLastName)] : [])];
        if (new Set(keys).size === keys.length && keys.every((key) => !occupied.has(key))) {
          next.push(newParticipant(candidate));
          keys.forEach((key) => occupied.add(key));
          completed += 1;
        }
        sequence += 1;
      }
      return next;
    });
    resetParticipantEditor();
  }

  function toggleSystem(systemId: TournamentSystemId) {
    // Filters affect recommendations only, never an existing customized phase plan.
    setEnabledSystems((current) => ({ ...current, [systemId]: !current[systemId] }));
    setSelectedRecommendationId(null);
  }

  function recommendedPhaseDrafts(recommendation: FormatRecommendation): PhaseDraft[] {
    const created = recommendation.phases.map((phase) => phaseDraftFromTemplate(phase, participantCount, sport));
    if (tournamentMode !== 'multi') return created;
    const timing = timedSport
      ? { matchDurationMinutes, venueTurnoverMinutes: breakMinutes }
      : { minutesPerSet: matchDurationMinutes };
    const proposal = distributePlayingDays(created, plannedDays, scheduledDate, tables, timing,
      (entrants) => {
        const pause = phaseDraftFromTemplate(
          createPhaseTemplate('BREAK', created.length + 1, { entrantCount: entrants }), participantCount, sport);
        pause.label = 'Spieltagsende';
        pause.breakKind = 'overnight';
        return pause;
      }, { scheduledStart, awardsEnabled, awardsAtOverride });
    return proposal.possible ? proposal.phases : created;
  }

  const automaticDayPlan = useMemo(() => {
    if (tournamentMode !== 'multi' || !phaseDrafts.some((phase) => phase.type !== 'BREAK')) return null;
    const timing = timedSport ? { matchDurationMinutes, venueTurnoverMinutes: breakMinutes }
      : { minutesPerSet: matchDurationMinutes };
    const source = phaseDrafts.find((phase) => phase.type !== 'BREAK')!;
    const ids = new Set(phaseDrafts.map((phase) => phase.id));
    let sequence = 0;
    return distributePlayingDays(phaseDrafts, plannedDays, scheduledDate, tables, timing,
      (entrants) => {
        let id: string;
        do { sequence += 1; id = `auto-daybreak-${sequence}`; } while (ids.has(id));
        ids.add(id);
        return { ...source, id, type: 'BREAK' as const, label: 'Spieltagsende',
          entrantCount: entrants, note: '', dayBreaks: [], knockoutBestOf: [],
          breakKind: 'overnight' as const, breakMinutes: 15,
          nextDayDate: '', nextDayStart: '09:00', inlineBreakAfterRound: 0,
          inlineBreakUntilDate: '', breakUntilDate: '' };
      }, { scheduledStart, awardsEnabled, awardsAtOverride });
  }, [tournamentMode, phaseDrafts, plannedDays, scheduledDate, scheduledStart,
    tables, timedSport, matchDurationMinutes, breakMinutes, sport, awardsEnabled, awardsAtOverride]);

  function applyAutomaticPlayingDays() {
    if (!automaticDayPlan?.possible) {
      setPhaseLimitError(automaticDayPlan?.reason || 'Keine gültige Verteilung der Spieltage gefunden.');
      setPendingAutomaticSplit(false);
      return;
    }
    const normalized = normalizeAndTrackPhaseChanges(phaseDrafts, automaticDayPlan.phases, undefined, true);
    setPendingAutomaticSplit(false);
    if (!normalized) return;
    setPhaseDrafts(normalized);
    setPhaseLimitError('');
  }

  function applyRecommendation(recommendation: FormatRecommendation) {
    setPhaseLimitError('');
    setSelectedRecommendationId(recommendation.id);
    setPhaseDrafts(recommendedPhaseDrafts(recommendation));
    setReviewRequiredPhaseIds([]);
    setExpandedPhaseId(null);
    setPhaseInsertIndex(null);
  }

  function selectRecommendation(recommendation: FormatRecommendation) {
    const candidateIndex = recommendations.findIndex((item) => item.id === recommendation.id);
    if (candidateIndex < 0 || !recommendationAssessments[candidateIndex]?.feasible) return;
    // Selection is provisional until the actual transition to Step 4.
    setSelectedRecommendationId((current) => current === recommendation.id ? null : recommendation.id);
  }

  function normalizePhaseEntrants(phases: PhaseDraft[]): PhaseDraft[] {
    const next = phases.map((phase) => ({ ...phase, knockoutBestOf: [...phase.knockoutBestOf] }));
    for (let index = 0; index < next.length; index += 1) {
      const maximum = index === 0 ? participantCount : next[index - 1].entrantCount;
      const minimum = Math.min(2, maximum);
      const entrants = index === 0
        ? participantCount
        : Math.max(minimum, Math.min(maximum, next[index].entrantCount));
      next[index].entrantCount = next[index].type === 'BREAK' ? maximum : entrants;
      if (next[index].type === 'GROUPS') {
        next[index].groupCount = Math.max(2, Math.min(next[index].groupCount, Math.floor(entrants / 2)));
      }
      if (next[index].type === 'KNOCKOUT') {
        next[index].knockoutBestOf = resizeKnockoutBestOf(
          next[index].knockoutBestOf,
          knockoutRoundLabels(entrants).length,
          next[index].bestOf,
        );
      }
      if (isTerminalStage(next[index].type) && index > 0) {
        // Once Custom was explicitly selected, keep that mode even if the entered
        // value happens to equal one of the preset buttons (2/4/8/...).
        next[index].customEntrants = next[index].customEntrants
          || !knockoutEntrantPresets(maximum).includes(entrants);
      }
      next[index] = reconcileRoundDependentBreaks(next[index]).phase;
    }
    return next;
  }

  useEffect(() => {
    if (!phaseDrafts.length || pendingPhaseChange) return;
    const normalized = normalizePhaseEntrants(phaseDrafts);
    const needsReview = phaseDrafts.flatMap((oldPhase, index) => {
      const nextPhase = normalized[index];
      if (!nextPhase) return [];
      // Also mark invalid unchanged Swiss rounds and group counts.
      const altered = needsRosterPhaseReview(oldPhase, nextPhase, index);
      return altered ? [oldPhase.id] : [];
    });
    const losses = phaseBreakLosses(phaseDrafts, normalized);
    if (losses.length) {
      // The roster is already edited; preserve an exact rollback snapshot.
      setPendingPhaseChange({ next: normalized, losses, source: 'roster',
        previousRoster: rosterBeforeLastChange.current,
        ...(disciplineBeforeLastChange.current !== discipline ? {
          previousDiscipline: disciplineBeforeLastChange.current,
          previousRosterReviewRequired: rosterReviewBeforeLastChange.current,
        } : {}),
        ...(sportBeforeLastChange.current !== sport ? { previousSport: sportBeforeLastChange.current } : {}),
      });
      return;
    }
    if (needsReview.length) setReviewRequiredPhaseIds((ids) => [...new Set([...ids, ...needsReview])]);
    if (JSON.stringify(normalized) !== JSON.stringify(phaseDrafts)) setPhaseDrafts(normalized);
    if (JSON.stringify(normalized) !== JSON.stringify(phaseDrafts) || needsReview.length) {
      const nextReviews = [...new Set([...reviewRequiredPhaseIds, ...needsReview])];
      updateRemovalUndoPostPhases(normalized, nextReviews);
      updateBulkCleanupUndoPostPhases(normalized, nextReviews);
    }
  // Die Teilnehmerzahl ist die Quelle für das Startfeld aller Phasen.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [participantCount]);
  useEffect(() => {
    // The roster, discipline and sport form one rollback snapshot.
    rosterBeforeLastChange.current = participants;
    disciplineBeforeLastChange.current = discipline;
    sportBeforeLastChange.current = sport;
    rosterReviewBeforeLastChange.current = rosterReviewRequired;
  }, [participants, discipline, sport, rosterReviewRequired]);

  // Current phase settings determine the hint, never the previously displayed state.
  const groupRecommendationNotice = useMemo(() => {
    const groupIndex = phaseDrafts.findIndex((phase) => phase.type === 'GROUPS');
    if (groupIndex < 0 || participantCount < 4) return null;
    const phase = phaseDrafts[groupIndex];
    const following = phaseDrafts.slice(groupIndex + 1).find((item) => item.type !== 'BREAK');
    if (selectedRecommendation?.phases.some((suggestion) => suggestion.type === 'GROUPS'
      && suggestion.entrantCount === phase.entrantCount && suggestion.groupCount === phase.groupCount)) return null;
    return changedGroupRecommendationMessage(phase.entrantCount, phase.groupCount, following?.entrantCount);
  }, [phaseDrafts, participantCount, selectedRecommendation]);

  function updateBulkCleanupUndoPostPhases(afterPhases: PhaseDraft[], afterReviews: string[]) {
    setBulkCleanupUndo((entry) => entry && JSON.stringify(entry.after) === JSON.stringify(participants)
      ? { ...entry, afterPhases, afterReviews } : entry);
  }

  function updateRemovalUndoPostPhases(afterPhases: PhaseDraft[], afterReviews: string[]) {
    setRemovalHistory((history) => {
      const previous = history.at(-1);
      if (!previous || JSON.stringify(previous.after) !== JSON.stringify(participants)) return history;
      return [...history.slice(0, -1), { ...previous, afterPhases, afterReviews }];
    });
  }

  /** Explicitly acknowledge every participant count changed as a consequence
   * of inserting, removing or reordering phases (not just roster changes). */
  function normalizeAndTrackPhaseChanges(previous: PhaseDraft[], proposed: PhaseDraft[],
    manuallyEditedId?: string, confirmed = false): PhaseDraft[] | null {
    const normalized = normalizePhaseEntrants(proposed);
    const retainedIds = new Set(normalized.map((phase) => phase.id));
    const losses = phaseBreakLosses(previous, normalized).filter((loss) => retainedIds.has(loss.id));
    if (losses.length && !confirmed) {
      setPendingPhaseChange({ next: normalized, losses, manuallyEditedId, source: 'manual' });
      return null;
    }
    const changed = changedPhaseEntrantIds(previous, normalized, manuallyEditedId);
    if (changed.length) setReviewRequiredPhaseIds((current) => [...new Set([...current, ...changed])]);
    setPhaseLimitError('');
    return normalized;
  }

  function approvePhaseChanges() {
    if (!pendingPhaseChange) return;
    const { next, losses, manuallyEditedId, source } = pendingPhaseChange;
    const changedIds = changedPhaseEntrantIds(phaseDrafts, next, manuallyEditedId);
    const needsReview = phaseDrafts.flatMap((original) => {
      const index = next.findIndex((phase) => phase.id === original.id);
      return index >= 0 && needsRosterPhaseReview(original, next[index], index) ? [original.id] : [];
    });
    const affected = [...changedIds, ...losses.map((loss) => loss.id), ...needsReview]
      .filter((id) => source === 'roster' || id !== manuallyEditedId);
    const retained = new Set(next.map((phase) => phase.id));
    setReviewRequiredPhaseIds((ids) => [...new Set([...ids, ...affected])].filter((id) => retained.has(id)));
    const nextReviews = [...new Set([...reviewRequiredPhaseIds, ...affected])].filter((id) => retained.has(id));
    updateRemovalUndoPostPhases(next, nextReviews);
    updateBulkCleanupUndoPostPhases(next, nextReviews);
    setPhaseDrafts(next);
    setSelectedRecommendationId(null);
    setPhaseLimitError('');
    setPendingPhaseChange(null);
    setPhaseInsertIndex(null);
  }

  function restoreRosterBeforeDependentChange() {
    if (!pendingPhaseChange) return;
    const previous = pendingPhaseChange.previousRoster;
    if (pendingPhaseChange.source !== 'roster' || !previous) {
      setPendingPhaseChange(null);
      return;
    }
    setPendingPhaseChange(null);
    participantSequence = Math.max(participantSequence, highestDraftSequence(previous, 'participant'));
    if (pendingPhaseChange.previousSport !== undefined) setSport(pendingPhaseChange.previousSport);
    if (pendingPhaseChange.previousDiscipline !== undefined) {
      setDiscipline(pendingPhaseChange.previousDiscipline);
      setRosterReviewRequired(pendingPhaseChange.previousRosterReviewRequired ?? false);
    }
    setParticipants(previous);
    setRemovalHistory([]);
    setBulkCleanupUndo(null);
    setUndoRemoveError('');
  }

  function dismissPhaseChange() {
    // A roster edit already happened; do not silently dismiss its necessary
    // normalization and strand the user with invalid hidden phase entrants.
    if (pendingPhaseChange?.source === 'roster') return;
    setPendingPhaseChange(null);
  }

  function keepDependentPausesForManualReview() {
    if (!pendingPhaseChange) return;
    if (pendingPhaseChange.source !== 'roster') {
      setPendingPhaseChange(null);
      return;
    }
    // Participant changes have already happened. Normalize entrants but keep
    // every existing pause so the director can remove or reposition it explicitly.
    const oldById = new Map(phaseDrafts.map((phase) => [phase.id, phase]));
    const retained = pendingPhaseChange.next.map((phase) => {
      const before = oldById.get(phase.id);
      return before ? {
        ...phase, dayBreaks: [...before.dayBreaks], inlineBreakAfterRound: before.inlineBreakAfterRound,
      } : phase;
    });
    const affected = [
      ...pendingPhaseChange.losses.map((loss) => loss.id),
      ...changedPhaseEntrantIds(phaseDrafts, retained),
    ];
    if (affected.length) setReviewRequiredPhaseIds((ids) => [...new Set([...ids, ...affected])]);
    const nextReviews = [...new Set([...reviewRequiredPhaseIds, ...affected])];
    updateRemovalUndoPostPhases(retained, nextReviews);
    updateBulkCleanupUndoPostPhases(retained, nextReviews);
    setPhaseDrafts(retained);
    setSelectedRecommendationId(null);
    setPendingPhaseChange(null);
  }

  function insertPhase(insertIndex: number, type: StageType) {
    if (insertIndex < 0 || insertIndex > phaseDrafts.length) return;
    if (type === 'GROUPS' && (insertIndex === 0 ? participantCount : phaseDrafts[insertIndex - 1].entrantCount) < 4) return;
    if (type === 'SWISS' && (insertIndex === 0 ? participantCount : phaseDrafts[insertIndex - 1].entrantCount) < 3) return;
    if (type === 'BREAK' && (insertIndex === 0 || insertIndex === phaseDrafts.length || phaseDrafts[insertIndex - 1]?.type === 'BREAK' || phaseDrafts[insertIndex]?.type === 'BREAK')) return;
    if (isTerminalStage(type) && insertIndex !== phaseDrafts.length) return;
    if (insertIndex === phaseDrafts.length && phaseDrafts.some((phase) => isTerminalStage(phase.type))) return;
    const previousEntrants = insertIndex === 0 ? participantCount : phaseDrafts[insertIndex - 1].entrantCount;
    const entrants = isTerminalStage(type) ? highestKnockoutPreset(previousEntrants) : previousEntrants;
    const template = createPhaseTemplate(type, insertIndex + 1, {
      entrantCount: entrants,
      groupCount: effectiveMaxGroups,
      swissRounds: effectiveMaxSwissRounds,
    });
    const phase = phaseDraftFromTemplate(template, participantCount, sport);
    if (type === 'BREAK') phase.label = 'Pause';
    const following = phaseDrafts.slice(insertIndex).find((candidate) => candidate.type !== 'BREAK');
    if (type === 'GROUPS') {
      phase.groupCount = recommendGroupCount(phase.entrantCount, following?.entrantCount);
    }
    if (type === 'SWISS') {
      phase.swissRounds = recommendedSwissRounds(phase.entrantCount, minimumMatches);
    }
    const candidate = [...phaseDrafts.slice(0, insertIndex), phase, ...phaseDrafts.slice(insertIndex)];
    if (!hasValidTerminalStageOrder(candidate.map((item) => item.type)) || !hasValidBreakStageOrder(candidate.map((item) => item.type))) return;
    if (countCreationScheduleEntries(candidate, awardsEnabled) > MAX_CREATION_SCHEDULE_ENTRIES) {
      setPhaseLimitError(`Maximal ${MAX_CREATION_SCHEDULE_ENTRIES} Zeitplaneinträge möglich. Bitte zuerst eine Phase oder Unterbrechung entfernen.`);
      return;
    }
    setPhaseLimitError('');
    const normalized = normalizeAndTrackPhaseChanges(phaseDrafts, candidate);
    if (!normalized) return;
    setPhaseDrafts(normalized);
    setSelectedRecommendationId(null);
    setPhaseInsertIndex(null);
    setExpandedPhaseId(phase.id);
  }

  function removePhase(id: string, adjacentPauseId?: string, confirmed = false) {
    const phase = phaseDrafts.find((item) => item.id === id);
    if (!phase) return;
    // Newly inserted defaults can be removed directly. Protect customized
    // rounds, annotations, best-of values and interruption dates.
    const customized = phase.type === 'BREAK'
      || phase.dayBreaks.length > 0 || phase.inlineBreakAfterRound > 0
      || phase.label !== stageLabel(phase.type)
      || phase.bestOf !== phaseBestOfForSport(sport, phase.type)
      || (phase.type === 'KNOCKOUT' && phase.knockoutBestOf.some((value) =>
        value !== phaseBestOfForSport(sport, phase.type)))
      || (phase.type === 'GROUPS'
        && phase.groupCount !== recommendGroupCount(phase.entrantCount,
          phaseDrafts.slice(phaseDrafts.indexOf(phase) + 1)
            .find((item) => item.type !== 'BREAK')?.entrantCount))
      || (phase.type === 'SWISS'
        && phase.swissRounds !== recommendedSwissRounds(phase.entrantCount, minimumMatches));
    if (!confirmed && customized) {
      setPendingConfirmPhaseRemoval(id);
      return;
    }
    setPendingConfirmPhaseRemoval(null);
    const candidate = phaseDrafts.filter((phase) => phase.id !== id && phase.id !== adjacentPauseId);
    if (!hasValidBreakStageOrder(candidate.map((phase) => phase.type))
      || !hasValidTerminalStageOrder(candidate.map((phase) => phase.type))) {
      if (!adjacentPauseId) setPendingPhaseRemoval(id);
      return;
    }
    // Close the first confirmation before any dependent phase-change dialog opens.
    setPendingPhaseRemoval(null);
    const normalized = normalizeAndTrackPhaseChanges(phaseDrafts, candidate, id);
    if (!normalized) return;
    setSelectedRecommendationId(null);
    const retainedIds = new Set(normalized.map((phase) => phase.id));
    setReviewRequiredPhaseIds((ids) => ids.filter((candidateId) => retainedIds.has(candidateId)));
    if (editingPhaseTypeId === id) setEditingPhaseTypeId(null);
    if (expandedPhaseId === id) setExpandedPhaseId(null);
    setPhaseInsertIndex(null);
    setPhaseDrafts(normalized);
  }

  function reorderedPhases(fromIndex: number, toIndex: number): PhaseDraft[] | null {
    if (fromIndex < 0 || fromIndex >= phaseDrafts.length || toIndex < 0 || toIndex >= phaseDrafts.length) return null;
    if (fromIndex === toIndex) return null;
    const candidate = [...phaseDrafts];
    const [moved] = candidate.splice(fromIndex, 1);
    candidate.splice(toIndex, 0, moved);
    return hasValidTerminalStageOrder(candidate.map((phase) => phase.type)) && hasValidBreakStageOrder(candidate.map((phase) => phase.type)) ? candidate : null;
  }

  function canMovePhase(index: number, direction: -1 | 1): boolean {
    return reorderedPhases(index, index + direction) !== null;
  }

  function reorderPhase(fromIndex: number, toIndex: number) {
    const candidate = reorderedPhases(fromIndex, toIndex);
    if (!candidate) return;
    const normalized = normalizeAndTrackPhaseChanges(phaseDrafts, candidate);
    if (!normalized) return;
    setSelectedRecommendationId(null);
    setPhaseDrafts(normalized);
    setPhaseInsertIndex(null);
  }

  function movePhase(index: number, direction: -1 | 1) {
    reorderPhase(index, index + direction);
  }

  function onPhaseDragStart(event: DragEvent<HTMLButtonElement>, id: string) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', id);
    setDraggingPhaseId(id);
    setDropTargetPhaseId(null);
  }

  function onPhaseDragOver(event: DragEvent<HTMLDivElement>, targetIndex: number) {
    if (!draggingPhaseId) return;
    const sourceIndex = phaseDrafts.findIndex((phase) => phase.id === draggingPhaseId);
    if (reorderedPhases(sourceIndex, targetIndex)) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      setDropTargetPhaseId(phaseDrafts[targetIndex].id);
    } else {
      setDropTargetPhaseId(null);
    }
  }

  function onPhaseDrop(event: DragEvent<HTMLDivElement>, targetIndex: number) {
    if (!draggingPhaseId) return;
    event.preventDefault();
    const sourceIndex = phaseDrafts.findIndex((phase) => phase.id === draggingPhaseId);
    reorderPhase(sourceIndex, targetIndex);
    setDraggingPhaseId(null);
    setDropTargetPhaseId(null);
  }

  function onPhaseDragEnd() {
    setDraggingPhaseId(null);
    setDropTargetPhaseId(null);
  }


  function updatePhase(id: string, patch: Partial<PhaseDraft>, explicitRemoval = false) {
    const previous = phaseDrafts.find((phase) => phase.id === id);
    if (!previous) return;
    let adjusted = { ...previous, ...patch };
    if (patch.dayBreaks) {
      adjusted = { ...adjusted, dayBreaks: [...patch.dayBreaks].sort((a, b) => a.afterRound - b.afterRound) };
    }
    const result = reconcileRoundDependentBreaks(adjusted);
    const candidate = phaseDrafts.map((phase) => phase.id === id ? result.phase : phase);
    const losses = phaseBreakLosses(phaseDrafts, candidate);
    if (losses.length && !explicitRemoval) {
      setPendingPhaseChange({ next: candidate, losses, manuallyEditedId: id, source: 'manual' });
      return;
    }
    if (countCreationScheduleEntries(candidate, awardsEnabled) > MAX_CREATION_SCHEDULE_ENTRIES) {
      setPhaseLimitError(`Maximal ${MAX_CREATION_SCHEDULE_ENTRIES} Zeitplaneinträge möglich. Bitte zuerst eine andere Unterbrechung entfernen.`);
      return;
    }
    setPhaseLimitError('');
    setSelectedRecommendationId(null);
    setPhaseDrafts(candidate);
  }

  function togglePhaseInlineBreak(phase: PhaseDraft, totalRounds: number) {
    if (totalRounds < 2) return;
    const enable = phase.inlineBreakAfterRound <= 0;
    const availableRound = Array.from({ length: totalRounds - 1 }, (_, index) => index + 1)
      .find((round) => !phase.dayBreaks.some((boundary) => boundary.afterRound === round));
    if (enable && (!availableRound
      || countCreationScheduleEntries(phaseDrafts, awardsEnabled) + 2 > MAX_CREATION_SCHEDULE_ENTRIES)) return;
    updatePhase(phase.id, { inlineBreakAfterRound: enable ? availableRound! : 0 }, !enable);
    setExpandedInlineBreakIds((current) => enable
      ? [...new Set([...current, phase.id])]
      : current.filter((id) => id !== phase.id));
    if (enable) {
      setExpandedPhaseId(phase.id);
      setEditingPhaseTypeId(null);
    }
  }

  function changePhaseType(index: number, type: StageType, confirmed = false) {
    const current = phaseDrafts;
    if (!current[index]) return;
    if (current[index].type === type) return;
    if (current[index].type === 'BREAK' && type !== 'BREAK' && !confirmed) {
      setPendingPhaseTypeLoss({ index, type });
      return;
    }
    if (type === 'SWISS' && current[index].entrantCount < 3) return;
    if (type === 'GROUPS' && current[index].entrantCount < 4) return;
    if (isTerminalStage(type) && index !== current.length - 1) return;
    if (type === 'BREAK' && (index === 0 || index === current.length - 1 || current[index - 1]?.type === 'BREAK' || current[index + 1]?.type === 'BREAK')) return;
    const next = current.map((phase) => ({ ...phase, knockoutBestOf: [...phase.knockoutBestOf] }));
    const phase = { ...clearInlinePauseOnTypeChange(next[index]), dayBreaks: [] };
    next[index] = phase;
    const bestOf = phaseBestOfForSport(sport, type);
    phase.type = type;
    phase.label = stageLabel(type);
    if (current[index].type === 'BREAK' && type !== 'BREAK') {
      // Confirmed break conversion must not leave hidden fixed-deadline
      // metadata or player-facing break notes in the competition stage.
      phase.note = '';
      phase.breakKind = 'minutes';
      phase.breakMinutes = 15;
      phase.breakUntilDate = '';
      phase.nextDayDate = '';
      phase.nextDayStart = '09:00';
    }
    phase.bestOf = bestOf;
    if (type === 'GROUPS') {
      phase.groupCount = recommendGroupCount(phase.entrantCount, next.slice(index + 1).find((candidate) => candidate.type !== 'BREAK')?.entrantCount);
    }
    if (type === 'SWISS') {
      phase.swissRounds = recommendedSwissRounds(phase.entrantCount, minimumMatches);
    }
    phase.customEntrants = isTerminalStage(type)
      ? phase.customEntrants || !knockoutEntrantPresets(index === 0 ? participantCount : next[index - 1].entrantCount).includes(phase.entrantCount)
      : false;
    phase.knockoutBestOf = type === 'KNOCKOUT'
      ? resizeKnockoutBestOf(phase.knockoutBestOf, knockoutRoundLabels(phase.entrantCount).length, bestOf)
      : [];

    const normalized = normalizeAndTrackPhaseChanges(current, next, current[index].id, confirmed);
    if (!normalized) return;
    setSelectedRecommendationId(null);
    setPhaseDrafts(normalized);
    setEditingPhaseTypeId(null);
  }

  function updatePhaseEntrants(index: number, entrantCount: number, customEntrants = false) {
    const next = phaseDrafts.map((phase) => ({ ...phase, knockoutBestOf: [...phase.knockoutBestOf] }));
    if (!next[index] || index === 0) return;
    const maximum = next[index - 1].entrantCount;
    const minimum = next[index].type === 'GROUPS' ? 4 : next[index].type === 'SWISS' ? 3 : 2;
    if (maximum < minimum) return;
    const nextEntrants = Math.max(minimum, Math.min(maximum, entrantCount));
    next[index].entrantCount = nextEntrants;
    next[index].customEntrants = customEntrants;
    if (next[index].type === 'KNOCKOUT') {
      next[index].knockoutBestOf = resizeKnockoutBestOf(next[index].knockoutBestOf,
        knockoutRoundLabels(nextEntrants).length, next[index].bestOf);
    }
    const normalized = normalizeAndTrackPhaseChanges(phaseDrafts, next, next[index].id);
    if (!normalized) return;
    setSelectedRecommendationId(null);
    setPhaseDrafts(normalized);
  }

  function updateKnockoutRoundBestOf(phase: PhaseDraft, roundIndex: number, bestOf: number) {
    const next = [...phase.knockoutBestOf];
    next[roundIndex] = bestOf;
    updatePhase(phase.id, { knockoutBestOf: next });
  }

  const [summaryFocus,setSummaryFocus]=useState<string|null>(null);
  function focusSummaryField(id:string){
    const field=document.getElementById(id);
    if(!field)return;
    field.scrollIntoView({block:'center',behavior:'auto'});
    const target=field.matches('button,input,select,textarea')?field:field.querySelector<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled)');
    (target as HTMLElement|null)?.focus({preventScroll:true});
  }
  function editSummaryField(id:string){
    if(step===1){focusSummaryField(id);return;}
    setSummaryFocus(id);navigateToStep(1);
  }
  useEffect(()=>{
    if(step===1&&summaryFocus){focusSummaryField(summaryFocus);setSummaryFocus(null);}
  },[step,summaryFocus]);

  function applyStepNavigation(target: WizardStep, focusDate = false, advance = false) {
    if (step === 3 && target === 4) setHasVisitedPhaseStep(true);
    if (advance) setMaxReachedStep((current) => Math.max(current, target) as WizardStep);
    setStep(target);
    if (focusDate) setFocusStartSettings(true);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function navigateToStep(target: WizardStep, focusDate = false, advance = false) {
    if ((!advance && target > maxReachedStep) || target === step) return;
    if (step === 2 && participantEditorDirty) {
      setPendingStepNavigation({ target, focusDate, advance });
      return;
    }
    if (step === 3 && target === 4 && selectedRecommendationId) {
      // Explicitly selecting a still-offered recommendation is sufficient consent
      // to use it as the Phase 4 template; the extra confirmation was redundant.
      // Never import a stale/hidden recommendation, even before its effect has run.
      if (selectedRecommendation) {
        if (!recommendationPlanMatches) applyRecommendation(selectedRecommendation);
      } else {
        setSelectedRecommendationId(null);
      }
    }
    applyStepNavigation(target, focusDate, advance);
  }

  function goNext() {
    if (!canContinue) return;
    navigateToStep((step + 1) as WizardStep, false, true);
  }

  function goBack() {
    if (step > 1) navigateToStep((step - 1) as WizardStep);
  }

  function goToDateTimeSettings() {
    navigateToStep(1, true);
  }

  useEffect(() => {
    if (!focusStartSettings || step !== 1) return;
    const dateField = document.getElementById('tournament-date');
    dateField?.scrollIntoView({ behavior: 'auto', block: 'center' });
    dateField?.focus({ preventScroll: true });
    setFocusStartSettings(false);
  }, [step, focusStartSettings]);

  function confirmDisciplineChange() {
    if (!pendingDiscipline) return;
    disciplineBeforeLastChange.current = discipline;
    sportBeforeLastChange.current = sport;
    rosterReviewBeforeLastChange.current = rosterReviewRequired;
    if (participants.length > 0) setRosterReviewRequired(true);
    setDiscipline(pendingDiscipline);
    resetParticipantEditor();
    setPendingDiscipline(null);
  }

  function applySportChange(nextSport: string) {
    const allowed = disciplineOptionsForSport(nextSport);
    const nextDiscipline = allowed.some((option) => option.value === discipline)
      ? discipline : allowed[0]?.value ?? 'SINGLES';
    if (nextDiscipline !== discipline) {
      disciplineBeforeLastChange.current = discipline;
      sportBeforeLastChange.current = sport;
      rosterReviewBeforeLastChange.current = rosterReviewRequired;
      if (participants.length > 0) setRosterReviewRequired(true);
      setDiscipline(nextDiscipline);
      resetParticipantEditor();
      // Keep first name, surname, and both partner fields intact.
    }
    // Retain outstanding time-value review across intervening set-based sports.
    if (sport && sport !== nextSport && sportScoring(nextSport).mode === 'score'
      && (timedMatchMinutes.trim() || venueTurnoverMinutes.trim())) {
      setTimeValuesReviewRequired(true);
    }
    setSport(nextSport);
    setPhaseDrafts((current) => current.map((phase) => ({
      ...phase,
      bestOf: phaseBestOfForSport(nextSport, phase.type),
      knockoutBestOf: phase.knockoutBestOf.map(() => phaseBestOfForSport(nextSport, phase.type)),
    })));
  }

  function cancelSportChange() {
    setPendingSport(null);
    sportSelectRef.current?.focus();
  }

  function confirmSportChange() {
    if (!pendingSport) return;
    applySportChange(pendingSport);
    setPendingSport(null);
    sportSelectRef.current?.focus();
  }

  async function discardCreationDraft() {
    try {
      if (savedDraftId) await removeSavedCreationDraftAtomic(savedDraftId, savedDraftRevision.current ?? undefined);
      clearCreationDraft(window.sessionStorage, sessionDraftKey);
      await clearCreationRecoveryAtomic(recoveryKey).catch(() => undefined);
      if(creationEventUrl)navigate(creationEventUrl,{replace:true});
      else if (savedDraftId) navigate('/tournaments/new', { replace: true });
      else window.location.reload();
    } catch (error) {
      setDiscardDraftDialogOpen(false);
      if (error instanceof Error && error.message === 'DRAFT_CONFLICT') setDraftConflictOpen(true);
      else setNamedDraftMessage(error instanceof Error ? error.message : 'Entwurf konnte nicht verworfen werden.');
    }
  }


  async function attachCreatedEventTournament(tournamentId:string):Promise<string>{
    if(!creationEventId)return '';
    try{
      const owner=session?.user.id&&!session.user.is_anonymous?session.user.id:null;
      const events=[...await listEvents(owner),...(eventOnlineMode&&owner?await listOnlineEventDefinitions(owner):[])];
      const target=events.find(e=>e.id===creationEventId&&(e.cloud||!events.some(x=>x.id===e.id&&x.cloud)));
      if(!target||target.source!==(onlineCreation?'online':'local'))throw new Error('Veranstaltung nicht verfügbar.');
      if(target.members.includes(tournamentId))return '';
      const draft={...target,members:[...target.members,tournamentId]};
      if(target.cloud)await saveOnlineEventDefinition(draft,owner,target.id);else await saveEvent(draft,owner);
      return '';
    }catch(error){return 'Turnier erstellt, aber Zuordnung nicht bestätigt. Bitte das bestehende Turnier in der Veranstaltung hinzufügen. '+(error instanceof Error?error.message:'');}
  }

  async function retryOnlineCreation() {
    const attempt = onlineAttempt.current;
    if (!attempt || submittingTournament) return;
    setSubmittingTournament(true); setCreationError(null);
    try {
      const tournament = await commitOnlineCreation(attempt);
      const attachmentError=await attachCreatedEventTournament(tournament.id);
      clearCreationDraft(window.sessionStorage, sessionDraftKey);
      await clearCreationRecoveryAtomic(recoveryKey).catch(() => undefined);
      if (savedDraftId) {
        try { await removeSavedCreationDraftAtomic(savedDraftId, savedDraftRevision.current ?? undefined); }
        catch { setCreatedTournamentWithDraftNotice({ id: tournament.id, online: true, attachmentError, message: 'Das Online-Turnier wurde gespeichert. Der ursprüngliche Entwurf bleibt zur Sicherheit erhalten.' }); return; }
      }
      if(creationEventUrl){navigate(creationEventUrl,{replace:true,state:attachmentError?{attachmentError}:undefined});return;}
      window.location.assign(onlineWorkspaceUrl(tournament.id));
    } catch (error) {
      setCreationError(error instanceof Error ? error.message : 'Speicherung nicht bestätigt.');
    } finally { setSubmittingTournament(false); }
  }

  async function submitTournament(overwriteExistingId?: string) {
    if (step !== 5 || !canCreate || scheduleIssues.length > 0 || submittingTournament || createdTournamentWithDraftNotice) return;
    if (onlineCreation && !session?.user.id) { setCreationError('Bitte für ein Online-Turnier zuerst anmelden.'); return; }
    const collision = onlineCreation ? null : findTournamentNameConflict(name);
    if (collision && (creationEventId || hasStartedAnyStage(collision, getPhaseLifecycle(collision).startedStageIds))) {
      navigateToStep(1);
      requestAnimationFrame(() => document.getElementById('name')?.focus());
      return;
    }
    if (collision && !overwriteExistingId) {
      setOverwriteTournamentId(collision.id);
      return;
    }
    const submitStart = useCurrentTime ? toLocalDateTime(new Date()) : scheduledStart;
    const finalTimeline = buildPlannedTimeline(submitStart, phaseScheduleProposals);
    const finalAwardsAt = awardsAtOverride ?? finalTimeline.estimatedEnd;
    const finalSchedule: PlannedScheduleItem[] = [
      ...finalTimeline.items,
      ...(awardsEnabled ? [{ id: 'award-ceremony', at: finalAwardsAt, title: 'Siegerehrung',
        type: 'other' as const, autoTime: awardsAtOverride === null }] : []),
    ];
    if (plannedTimelineConflicts(finalTimeline).length || validatePlannedSchedule(finalSchedule).length
      || (awardsEnabled && finalAwardsAt < finalTimeline.estimatedEnd)) {
      setCreationError('Der Zeitplan ist zum tatsächlichen Speicherzeitpunkt nicht mehr gültig. Bitte Pausen und Siegerehrung prüfen.');
      return;
    }
    if (!isStartAtOrAfterNow(submitStart)) {
      setCreationError('Der geplante Turnierstart muss jetzt oder in der Zukunft liegen. Bitte Datum und Uhrzeit korrigieren.');
      return;
    }
    setCreationError(null);
    setSubmittingTournament(true);
    try {
    const eventOwner = session?.user.id&&!session.user.is_anonymous?session.user.id:null;
    const eventCatalog = creationEventId ? [...await listEvents(eventOwner),...(eventOnlineMode&&eventOwner?await listOnlineEventDefinitions(eventOwner):[])] : [];
    const targetEvent = eventCatalog.find(e=>e.id===creationEventId&&(e.cloud||!eventCatalog.some(x=>x.id===e.id&&x.cloud)));
    if(creationEventId&&(!targetEvent||targetEvent.source!==(onlineCreation?'online':'local')))throw new Error('Die Veranstaltung ist nicht verfügbar.');
    const creationInput = {
      name,
      sport,
      discipline,
      scheduledStart: submitStart,
      requireFutureStart: true,
      overwriteTournamentId: onlineCreation ? undefined : overwriteExistingId,
      plannedSchedule: finalSchedule.map((entry) => ({ ...entry, title: entry.title.trim(), note: entry.note?.trim() })),
      tables,
      minimumMatches,
      matchDurationMinutes,
      venueTurnoverMinutes: breakMinutes,
      participantNames: participants.map((participant) => participantDisplayName(participant, discipline)),
      phases: phaseDrafts.map((phase, index) => ({
        type: phase.type,
        label: phase.label,
        bestOf: timedSport ? 1 : phase.bestOf,
        entrantCount: phase.entrantCount,
        groupCount: phase.groupCount,
        swissRounds: phase.swissRounds,
        knockoutBestOf: timedSport ? phase.knockoutBestOf.map(() => 1) : phase.knockoutBestOf,
        breakKind: phase.breakKind,
        breakMinutes: phase.breakMinutes,
        nextDayStart: phase.nextDayStart,
        nextDayDate: phase.nextDayDate,
        breakUntil: phase.breakUntil,
        breakUntilDate: phase.breakUntilDate || finalTimeline.items.find((item) => item.id === `phase-${index + 1}`)?.at.slice(0, 10),
        note: phase.note,
        inlineBreakAfterRound: phase.inlineBreakAfterRound,
        inlineBreakKind: phase.inlineBreakKind,
        inlineBreakMinutes: phase.inlineBreakMinutes,
        inlineBreakUntil: phase.inlineBreakUntil,
        inlineBreakUntilDate: phase.inlineBreakUntilDate || finalTimeline.items.find((item) => item.id === `inline-break-${index + 1}`)?.at.slice(0, 10),
        dayBreaks: phase.dayBreaks, extraInlineBreaks: phase.extraInlineBreaks,
      })),
      tournamentMode,
      plannedDays,
      estimatedDurationMinutes: estimatedPlayingMinutes + plannedActiveBreakMinutes(finalTimeline),
      venueLayout: venueLayoutEnabled ? venueLayout : undefined,
    };
    let tournament;
    if (onlineCreation) {
      // Retrying after an uncertain response must use the original operation ID.
      if (onlineAttempt.current && onlineAttempt.current.inputFingerprint !== JSON.stringify(creationInput)) {
        throw new Error('Eine Online-Erstellung wurde noch nicht bestätigt. Bitte den ursprünglichen Stand erneut speichern oder in der Online-Übersicht prüfen, bevor du ein weiteres Turnier anlegst.');
      }
      onlineAttempt.current ??= await prepareOnlineCreation(creationInput);
      tournament = await commitOnlineCreation(onlineAttempt.current);
    } else {
      tournament = await createMockTournamentAtomic(creationInput,targetEvent?.source==='local'?targetEvent:undefined);
    }
    const attachmentError=await attachCreatedEventTournament(tournament.id);
    clearCreationDraft(window.sessionStorage, sessionDraftKey);
    await clearCreationRecoveryAtomic(recoveryKey).catch(() => undefined);
    if (savedDraftId) {
      try {
        await removeSavedCreationDraftAtomic(savedDraftId, savedDraftRevision.current ?? undefined);
      } catch (error) {
        const conflict = error instanceof Error && error.message === 'DRAFT_CONFLICT';
        setCreatedTournamentWithDraftNotice({
          id: tournament.id,
          online: onlineCreation,
          attachmentError,
          message: conflict
            ? 'Der gespeicherte Entwurf wurde in einem anderen Tab geändert. Deine neue Turniererstellung war erfolgreich, aber der neuere Entwurf wurde zur Sicherheit nicht gelöscht.'
            : 'Das Turnier wurde erstellt. Der bisherige Entwurf konnte jedoch nicht gelöscht werden und bleibt vorerst in deiner Entwurfsliste erhalten.',
        });
        return;
      }
    }
    if(creationEventUrl){navigate(creationEventUrl,{replace:true,state:attachmentError?{attachmentError}:undefined});return;}
    if (onlineCreation) window.location.assign(onlineWorkspaceUrl(tournament.id));
    else navigate(`/tournaments/${tournament.id}/control`, { replace: true });
    } catch (error) {
      setCreationError(error instanceof Error ? error.message : 'Das Turnier konnte nicht gespeichert werden. Bitte Speicherplatz prüfen und erneut versuchen.');
    } finally {
      setSubmittingTournament(false);
    }
  }

  const phaseEstimates = useMemo(
    () => phaseDrafts.map((phase) => estimatePhaseMetrics({
      type: phase.type,
      entrantCount: phase.entrantCount,
      bestOf: phase.bestOf,
      groupCount: phase.groupCount,
      swissRounds: phase.swissRounds,
      knockoutBestOf: phase.knockoutBestOf,
      breakKind: phase.breakKind,
      breakMinutes: phase.breakMinutes,
    }, tables, timedSport
      ? { matchDurationMinutes, venueTurnoverMinutes: breakMinutes }
      : { minutesPerSet: matchDurationMinutes })),
    [phaseDrafts, tables, timedSport, matchDurationMinutes, breakMinutes, sport],
  );

  // The timetable is derived on every phase/date edit. No manual "generate"
  // action or stale copy of the phases can remain in the wizard.
  const phaseScheduleProposals = useMemo(() => phaseDrafts.map((phase, index) => ({
    label: phase.label,
    note: phase.type === 'BREAK' ? phase.note : undefined,
    type: phase.type,
    estimatedMinutes: phaseEstimates[index]?.estimatedDurationMinutes ?? 0,
    breakKind: phase.breakKind,
    breakMinutes: phase.breakMinutes,
    breakUntil: phase.breakUntil,
    breakUntilDate: phase.breakUntilDate || undefined,
    nextDayStart: phase.nextDayStart,
    nextDayDate: phase.nextDayDate,
    roundCount: playingRounds(phase) || undefined,
    roundDurationsMinutes: phase.type === 'KNOCKOUT'
      ? estimateKnockoutRoundMinutes(phase.entrantCount, tables, phase.bestOf, phase.knockoutBestOf,
        timedSport ? { matchDurationMinutes, venueTurnoverMinutes: breakMinutes } : { minutesPerSet: matchDurationMinutes })
      : phase.type === 'GROUPS' || phase.type === 'ROUND_ROBIN'
        ? estimateRoundRobinRoundMinutes(phase.type, phase.entrantCount, phase.groupCount, tables, phase.bestOf,
          timedSport ? { matchDurationMinutes, venueTurnoverMinutes: breakMinutes } : { minutesPerSet: matchDurationMinutes })
        : undefined,
    inlineBreakAfterRound: phase.inlineBreakAfterRound,
    inlineBreakKind: phase.inlineBreakKind,
    inlineBreakMinutes: phase.inlineBreakMinutes,
    inlineBreakUntil: phase.inlineBreakUntil,
    inlineBreakUntilDate: phase.inlineBreakUntilDate || undefined,
    dayBreaks: phase.dayBreaks, extraInlineBreaks: phase.extraInlineBreaks,
  })), [phaseDrafts, phaseEstimates, tables, timedSport, matchDurationMinutes, breakMinutes, sport]);
  const plannedTimeline = useMemo(() => buildPlannedTimeline(scheduledStart, phaseScheduleProposals),
    [scheduledStart, phaseScheduleProposals]);
  useEffect(() => {
    setPhaseDrafts((current) => anchorFixedPauseDates(current, plannedTimeline));
  }, [plannedTimeline]);
  // Only active competition and pauses during tournament days count toward
  // estimated duration. Overnight gaps still shift the preview calendar.
  const estimatedPlayingMinutes = phaseEstimates.reduce((total, estimate, index) =>
    total + (phaseDrafts[index]?.type === 'BREAK' ? 0 : estimate.estimatedDurationMinutes), 0);
  const estimatedBreakMinutes = plannedActiveBreakMinutes(plannedTimeline);
  const estimatedTournamentDurationMinutes = estimatedPlayingMinutes + estimatedBreakMinutes;
  const awardsAt = awardsAtOverride ?? plannedTimeline.estimatedEnd;
  const plannedSchedule: PlannedScheduleItem[] = [
    ...plannedTimeline.items,
    ...(awardsEnabled ? [{ id: 'award-ceremony', at: awardsAt, title: 'Siegerehrung', type: 'other' as const, autoTime: awardsAtOverride === null }] : []),
  ];
  const ceremonyIssue = awardsEnabled && (!isValidLocalDateTime(awardsAt)
    || (plannedTimeline.estimatedEnd && awardsAt < plannedTimeline.estimatedEnd))
    ? 'Die Siegerehrung muss am oder nach dem voraussichtlichen Turnierende liegen.' : null;
  const scheduleIssues = [...validatePlannedSchedule(plannedSchedule), ...plannedTimelineConflicts(plannedTimeline), ...playingDayOverflowWarnings(plannedTimeline, tournamentMode === 'single'), ...(ceremonyIssue ? [ceremonyIssue] : [])];
  const prestartIssues = prestart
    ? [...validatePrestartPhases(prestartPhaseDrafts, prestart.activeParticipants), ...validatePlannedSchedule(plannedTimeline.items), ...plannedTimelineConflicts(plannedTimeline),
      ...(prestartManualCeremony && prestartCeremonyAt < plannedTimeline.estimatedEnd
        ? ['Die manuelle Siegerehrung liegt vor dem neuen Turnierende. Bitte einen späteren Termin angeben.'] : []),
      ...(reviewRequiredPhaseIds.length ? ['Bitte alle automatisch veränderten Phasen als geprüft markieren.'] : [])]
    : [];
  const overnightDatesValid = phaseDrafts.every((phase, index) => {
    if (phase.type !== 'BREAK' || phase.breakKind !== 'overnight') return true;
    const plannedStart = plannedTimeline.items.find((item) => item.id === 'phase-' + (index + 1))?.at;
    return !phase.nextDayDate || (Boolean(parseCalendarDate(phase.nextDayDate)) && Boolean(plannedStart)
      && phase.nextDayDate > plannedStart!.slice(0, 10));
  });
  const centralCreationIssues = !prestart && phaseDrafts.length ? validateTournamentCreation({
    name, sport, discipline, tables, minimumMatches,
    participantNames: participants.map((participant) => participantDisplayName(participant, discipline)),
    phases: phaseDrafts, plannedSchedule, scheduledStart, estimatedEnd: plannedTimeline.estimatedEnd,
    venueLayout: venueLayoutEnabled ? venueLayout : undefined,
    matchDurationMinutes, venueTurnoverMinutes: breakMinutes, tournamentMode, plannedDays,
  }) : [];
  const canCreate = centralCreationIssues.length === 0 && reviewRequiredPhaseIds.length === 0 && basicsValid && participantsValid && venueLayoutValid && gameSettingsValid
    && phaseConfigurationValid && phaseEntrantsValid && overnightDatesValid && hasVisitedPhaseStep
    && scheduleIssues.length === 0;
  const creationBlockers = [...new Set([
    ...(!basicsValid ? ['Grunddaten sind unvollständig oder der Turnierstart ist nicht mehr gültig.'] : []),
    ...(!venueLayoutValid ? ['Der Spielflächenplan ist ungültig.'] : []),
    ...(!participantsValid ? ['Die Teilnehmerliste ist unvollständig, fehlerhaft oder muss erneut bestätigt werden.'] : []),
    ...(!phaseConfigurationValid || !phaseEntrantsValid || !overnightDatesValid
      ? ['Phasenkonfiguration oder Teilnehmerzahlen müssen geprüft werden.'] : []),
    ...(reviewRequiredPhaseIds.length ? ['Automatisch geänderte Phasen müssen als geprüft markiert werden.'] : []),
    ...(!hasVisitedPhaseStep ? ['Bitte die Phasenkonfiguration prüfen.'] : []),
    ...centralCreationIssues, ...scheduleIssues,
  ])];
  const firstCompetition = phaseDrafts.find((phase) => phase.type !== 'BREAK');
  const actualMinimumMatches = firstCompetition ? minimumPlayedMatches(firstCompetition.type, firstCompetition.entrantCount, firstCompetition.groupCount, firstCompetition.swissRounds) : 0;
  const minimumMatchesShortfall = firstCompetition ? Math.max(0, minimumMatches - actualMinimumMatches) : 0;
  const dateIsPast = isValidLocalDateTime(scheduledStart) && !startTimeIsAllowed;
  const prestartActions = prestart && (
        <div className="prestart-editor-actions">
          <button className="btn" type="button" onClick={() => confirmPrestartSave
            ? setConfirmPrestartSave(false) : prestartDirty ? setConfirmPrestartDiscard(true) : discardPrestartEditing()}>
            Abbrechen
          </button>
          <button className="btn primary" type="button" disabled={prestartRecoveryConflict || prestartIssues.length > 0 || !prestartDirty || prestartSaveBusy}
            onClick={savePrestartPhases}>
            {prestartDirty ? 'Änderungen prüfen und speichern' : 'Keine Änderungen vorhanden'}
          </button>
        </div>
  );
  const canContinue =
    (step === 1 && basicsValid) ||
    (step === 2 && participantsValid) ||
    step === 3 ||
    (step === 4 && canCreate);

  return (
    <>
      <div inert={savingNamedDraft} className={prestart ? 'creation-page-container is-prestart-phase-editor' : 'creation-page-container'}>
      {!prestart ? <header className="page-head creation-page-head">
        <div className="creation-page-heading">
          <h1>{savedDraftId ? 'Turnierentwurf bearbeiten' : 'Turnier erstellen'}</h1>
          <button className="ep-info" type="button" popoverTarget="wizard-info" aria-label="Hinweise zur Schrittnavigation">i</button><div className="ep-hint" id="wizard-info" popover="auto">Einstellungen bleiben erhalten und können über die bereits erreichten Schritte geändert werden.</div>
          {draftSaveFailed && (
            <p className="creation-draft-error" role="alert">
              Temporäre Wiederherstellung im aktuellen Tab fehlgeschlagen. Bitte Browser-Speicher prüfen.
            </p>
          )}
        </div>
        <div className="creation-draft-actions">
          <div className="creation-draft-buttons">
            {creationEventUrl&&<button type="button" className="btn" disabled={submittingTournament} onClick={()=>navigate(creationEventUrl)}>Zurück zur Veranstaltung</button>}
            <button className="btn primary" type="button" disabled={savingNamedDraft} onClick={() => { void saveNamedDraft(); }}>{savingNamedDraft ? "Speichere …" : "Entwurf speichern"}</button>
            {savedDraftId && <button className="btn" type="button" disabled={savingNamedDraft} onClick={() => { void saveNamedDraft(true); }}>Entwurf kopieren</button>}
            <button ref={discardDraftButtonRef} className="btn danger creation-discard-button" type="button" onClick={() => setDiscardDraftDialogOpen(true)}>Entwurf verwerfen</button>
          </div>
          {namedDraftMessage && (!namedDraftMessage.includes('gespeichert.') || savedDraftFingerprint === JSON.stringify(draftSnapshot))
            && <span className="field-hint" role="status">{namedDraftMessage}</span>}
        </div>
      </header> : <header className="page-head creation-page-head">
        <div className="creation-page-heading">
          <h1>Phasen vor Turnierstart bearbeiten</h1>
          <p className="muted">Dieselben Einstellungen wie bei der Turniererstellung. Die neue Planung übernimmt alle {prestart.activeParticipants} aktiven Teilnehmer.</p>
          {prestartRecovered && <p className="callout" role="status">Deine zuvor ungespeicherte Phasenplanung wurde aus dieser Browsersitzung wiederhergestellt. Sie ist noch nicht endgültig gespeichert.</p>}
          {prestartRecoveryConflict && <div className="callout" role="alert">
            <strong>Konflikt beim Wiederherstellen:</strong> Die Turnierplanung oder Auslosung wurde seit dem letzten Bearbeiten verändert, oder ihre ursprüngliche Version ist unbekannt.
            Deine ungespeicherten Änderungen bleiben zur Kontrolle sichtbar, dürfen aber die neuere Planung nicht überschreiben.
            <button className="btn small" type="button" onClick={discardPrestartEditing}>Arbeitsfassung verwerfen und aktuelle Planung öffnen</button>
          </div>}
        </div>
        {prestartActions}
      </header>}

      {!prestart && <nav className="wizard-steps" aria-label="Erstellungsschritte">
        {stepLabels.map((label, index) => {
          const stepNumber = (index + 1) as WizardStep;
          const reached = stepNumber <= maxReachedStep;
          const stepValid = [basicsValid, participantsValid, maxReachedStep >= 4 && phaseDrafts.length > 0 && phaseConfigurationValid,
            phaseConfigurationValid && phaseEntrantsValid && scheduleIssues.length === 0, canCreate][index];
          const current = step === stepNumber;
          const complete = reached && !current && stepValid;
          const needsReview = reached && !current && !stepValid;
          const stateLabel = current ? 'Aktuell' : complete ? 'Erledigt' : needsReview ? 'Prüfen' : 'Offen';
          return (
            <button
              className={`wizard-step ${current ? 'active' : complete ? 'completed' : needsReview ? 'needs-attention' : 'upcoming'}`}
              key={label}
              type="button"
              aria-current={step === stepNumber ? 'step' : undefined}
              disabled={stepNumber > maxReachedStep}
              title={stepNumber > maxReachedStep ? 'Diesen Schritt erreichst du über Weiter.' : `Zu ${label} wechseln`}
              onClick={() => navigateToStep(stepNumber)}
            >
              <span className="wizard-step-number">{complete ? '✓' : needsReview ? '!' : stepNumber}</span>
              <span className="wizard-step-content"><strong>{label}</strong><small>{stateLabel}</small></span>
            </button>
          );
        })}
      </nav>}

      {!prestart && dateIsPast && (
        <div className="wizard-start-past-banner" role="alert">
          <span className="wizard-start-past-banner-icon" aria-hidden="true">!</span>
          <div className="wizard-start-past-banner-copy">
            <strong>Der geplante Turnierstart liegt in der Vergangenheit.</strong>
            <p>Bitte wähle einen zukünftigen Termin oder verwende die aktuelle Uhrzeit.</p>
          </div>
          <div className="wizard-start-past-banner-actions">
            <button type="button" className="btn small" onClick={selectCurrentTime}>Stattdessen das aktuelle Datum und Uhrzeit verwenden</button>
            <button type="button" className="btn small" onClick={goToDateTimeSettings}>Zur Datums und Uhrzeiteinstellung</button>
          </div>
        </div>
      )}

      <div className={`wizard-workspace ${step === 5 ? 'wizard-workspace-review' : ''}`}>
      <div className="card wizard-card">
        {step === 1 && (
          <section>
            <h2>Grunddaten</h2>
            <p className="muted">Lege die Eckdaten für dein Turnier fest. Mit <span className="wizard-required-mark" aria-hidden="true">*</span> gekennzeichnete Felder sind Pflichtfelder.</p>
            <div className="form-grid">
              <div className="field full">
                <label htmlFor="name">Turniername <span className="wizard-required-mark" aria-hidden="true">*</span></label>
                <input id="name" aria-describedby={nameCollision ? "name-conflict" : undefined} required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} placeholder="Turniername eingeben" autoFocus />
                {nameCollision && <span id="name-conflict" className={collisionAlreadyStarted || creationEventId ? "field-error" : "field-hint"} role="status">{collisionAlreadyStarted
                  ? 'Dieser Turniername ist bereits von einem gestarteten Turnier belegt.'
                  : creationEventId ? 'Bitte einen eindeutigen Turniernamen verwenden.' : 'Ein nicht gestartetes Turnier mit diesem Namen existiert bereits. Vor dem Erstellen wird eine Überschreibbestätigung angezeigt.'}</span>}
              </div>
              <div className="field">
                <label htmlFor="tournament-date">Turnierdatum <span className="wizard-required-mark" aria-hidden="true">*</span></label>
                <CalendarDatePicker id="tournament-date" label="Turnierdatum" required value={scheduledDate} minDate={currentLocalMinute.slice(0, 10)} onChange={setScheduledDate} />
                <span className="field-hint wizard-date-hint">Geplantes Datum für die Ankündigung und den Zeitplan. Den tatsächlichen Turnierstart legt die Turnierleitung fest.</span>
              </div>
              <div className="field">
                <label htmlFor="tournament-start-time">Geplanter Turnierbeginn <span className="wizard-required-mark" aria-hidden="true">*</span></label>
                <ClockTimePicker id="tournament-start-time" value={scheduledTime} onChange={setScheduledTime}
                  label="Geplanter Turnierbeginn" minTime={scheduledDate === currentLocalMinute.slice(0, 10) ? currentLocalMinute.slice(11, 16) : undefined}
                  nowTime={currentLocalMinute.slice(11, 16)} nowActive={useCurrentTime} onNow={selectCurrentTime} />
                <span className="field-hint wizard-start-hint">Frühere Uhrzeiten sind am heutigen Tag gesperrt. „Jetzt“ übernimmt die aktuelle Uhrzeit und aktualisiert sie fortlaufend. Den tatsächlichen Spielstart löst später die Turnierleitung aus.</span>
                {invalidLocalClock && <span className="field-error" role="alert">{ambiguousLocalClock
                  ? 'Diese Uhrzeit kommt bei der Winterzeitumstellung zweimal vor. Da der Entwurf noch keine eindeutige Zeitzonenkennzeichnung speichert, bitte eine Uhrzeit außerhalb der doppelten Stunde wählen.'
                  : 'Diese Uhrzeit existiert an diesem Datum aufgrund der Zeitumstellung nicht. Bitte eine andere Uhrzeit auswählen.'}</span>}
              </div>
              <div className="field">
                <label htmlFor="sport">Sportart <span className="wizard-required-mark" aria-hidden="true">*</span></label>
                <select id="sport" ref={sportSelectRef} required value={sport} onChange={(event) => {
                  const selectedSport = event.target.value;
                  if (selectedSport === sport) return;
                  if (participants.length > 0 || phaseDrafts.length > 0) {
                    setPendingSport(selectedSport);
                    return;
                  }
                  applySportChange(selectedSport);
                }}>
                  <option value="" disabled>Sportart auswählen</option>
                  {sportOptions.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
                </select>
                <span className="field-hint">Bestimmt die verfügbaren Wettbewerbsarten und die Planungswerte für die Turnierdauer.</span>
              </div>
              <div className="field">
                <label htmlFor="discipline">Wettbewerbsart <span className="wizard-required-mark" aria-hidden="true">*</span></label>
                <select id="discipline" required={availableDisciplines.length > 1} aria-describedby="competition-type-hint" value={sport ? discipline : ''} disabled={availableDisciplines.length <= 1}
                  onChange={(event) => {
                    const nextDiscipline = event.target.value as Discipline;
                    if (nextDiscipline === discipline) return;
                    if (participants.length > 0) {
                      setPendingDiscipline(nextDiscipline);
                      return;
                    }
                    setDiscipline(nextDiscipline);
                    resetParticipantEditor();
                  }}>
                  {!sport && <option value="">Zuerst Sportart auswählen</option>}
                  {availableDisciplines.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
                <span id="competition-type-hint" className="field-hint">
                  {!sport
                    ? 'Wähle zuerst eine Sportart aus. Danach kannst du die Wettbewerbsart festlegen.'
                    : availableDisciplines.length === 1
                      ? `Für diese Sportart ist nur „${availableDisciplines[0].label}“ verfügbar. Die Auswahl erfolgt automatisch.`
                      : 'Wähle zwischen Einzel und Doppel. Die Wettbewerbsart bestimmt, wie du Teilnehmer erfasst.'}
                </span>
              </div>
            </div>
            <div className="wizard-game-settings" id="wizard-game-settings">
              <div className="wizard-game-settings-heading">
                <h3>Spieldaten</h3>
                <p className="muted">Die gewünschte Spielanzahl hilft bei der Turnierempfehlung. Das Best-of-Format legst du später für jede Phase fest.</p>
              </div>
            <div className="spieldaten-layout">
              <div className="field">
                <label>Gewünschte Mindestspiele pro Teilnehmer <span className="wizard-required-mark" aria-hidden="true">*</span></label>
                <NumberChoice
                  ariaLabel="Gewünschte Mindestspiele pro Teilnehmer (Pflichtfeld)"
                  value={minimumMatches}
                  presets={[1, 2, 3, 4, 5]}
                  custom={customMinimumMatches}
                  customMinimum={6}
                  customMaximum={100}
                  onPreset={(value) => { setMinimumMatches(value); setCustomMinimumMatches(false); }}
                  onCustom={() => { setCustomMinimumMatches(true); setMinimumMatches((current) => current > 5 ? current : 6); }}
                  onCustomValue={setMinimumMatches}
                />
                <span className="field-hint">Zielwert für tatsächlich gespielte Begegnungen. Freilose zählen nicht als gespieltes Match. Abweichungen werden in den Empfehlungen angezeigt.</span>
              </div>
              <div className="field match-timing-fields">
                <label htmlFor="match-duration">{timedSport ? <>Spieldauer (Minuten) <span className="wizard-required-mark" aria-hidden="true">*</span></> : 'Satzdauer (Minuten)'}</label>
                <input id="match-duration" type="number" min="1" step="1" required={timedSport} value={timedSport ? timedMatchMinutes : isTT ? ttMinutes : matchDurationMinutes} disabled={!timedSport&&!isTT} placeholder={timedSport ? 'Pflichtfeld – z. B. 12' : undefined} onChange={(event) => isTT?setTtMinutes(event.target.value):setTimedMatchMinutes(event.target.value)} />
                {!timedSport && <span className="field-hint">Planungswert: {matchDurationMinutes} Minuten pro Satz. Dieser Wert wird für die Dauerprognose verwendet.</span>}
                {timedSport && <>
                  <span className="field-hint">Geplante Dauer eines Spiels in vollen Minuten. Sie wird für die Zeitprognose verwendet.</span>
                  <label htmlFor="venue-turnover">Wechselpuffer inklusive Freigabe der Spielfläche (Minuten) <span className="wizard-optional-tag">Optional</span></label>
                  <input id="venue-turnover" type="number" min="0" step="1" placeholder="Optional – z. B. 5" value={venueTurnoverMinutes} onChange={(event) => setVenueTurnoverMinutes(event.target.value)} />
                  <span className="field-hint">Zusätzliche Zeit zum Räumen der Spielfläche nach jeder Partie, auch nach dem letzten Spiel einer Phase. Ein leeres Feld entspricht 0 Minuten.</span>
                  {(Number(timedMatchMinutes) > 240 || Number(venueTurnoverMinutes) > 60) && validMatchDuration && validTurnover && <span className="field-hint" role="status">Ungewöhnlich lange Spieldauer oder Wechselpause – bitte kontrolliere die Zeitangabe.</span>}
                  {(!validMatchDuration || !validTurnover) && <span className="field-error">Die Spieldauer muss zwischen 1 und 1440 Minuten liegen; der Zeitpuffer zwischen 0 und 240 Minuten.</span>}
                  {timeValuesReviewRequired && (
                    <div className="callout" role="alert">
                      <strong>Zeitwerte der vorherigen Sportart übernommen</strong>
                      <p>Bitte kontrolliere die Spieldauer von {timedMatchMinutes || '–'} Minuten und den Wechselpuffer von {venueTurnoverMinutes || '0'} Minuten. Die Werte werden für {sportOptions.find((option) => option.id === sport)?.label || sport} weiterverwendet.</p>
                      <button type="button" className="btn small" onClick={() => setTimeValuesReviewRequired(false)}>Spieldauer und Wechselpuffer geprüft</button>
                    </div>
                  )}
                </>}
              </div>
            </div>
            </div>
              <div className="field full" id="wizard-surface-count">
                <label>Anzahl {sport ? venue.plural : 'Spielflächen'} <span className="wizard-required-mark" aria-hidden="true">*</span></label>
                <NumberChoice
                  ariaLabel={`Anzahl ${sport ? venue.plural : 'Spielflächen'} (Pflichtfeld)`}
                  value={tables}
                  presets={Array.from({ length: 12 }, (_, index) => index + 1)}
                  custom={customTables}
                  customMinimum={13}
                  customMaximum={9999}
                  onPreset={(value) => { setTables(value); setCustomTables(false); }}
                  onCustom={() => { setCustomTables(true); setTables((current) => current > 12 ? current : 13); }}
                  onCustomValue={setTables}
                />
                <span className="field-hint">Wie viele Spielflächen können gleichzeitig genutzt werden? Die Anzahl beeinflusst die geschätzte Turnierdauer.</span>
              </div>
                        <div className="venue-optional wizard-venue-choice" id="wizard-venue-layout">
              <div className="wizard-venue-choice-head">
                <div>
                  <h3>Eigenes Hallenlayout gestalten <span className="wizard-optional-tag">Optional</span></h3>
                  <p className="muted">Ordne deine {venue.plural} individuell in einem grafischen Raster an. Kein Upload erforderlich. Ohne eigenes Layout werden die Spielflächen automatisch nummeriert und zugewiesen.</p>
                </div>
                <label className="format-toggle wizard-venue-toggle" title={venueLayoutEnabled ? 'Individuellen Spielflächenplan deaktivieren' : 'Individuellen Spielflächenplan aktivieren'}>
                  <strong>{venueLayoutEnabled ? 'Aktiviert' : 'Aktivieren'}</strong>
                  <input type="checkbox" role="switch" aria-label="Individueller Spielflächenplan" checked={venueLayoutEnabled} onChange={(event) => { setVenueLayoutEnabled(event.target.checked); if (event.target.checked) setVenueLayoutEditorOpen(true); }} />
                </label>
              </div>
              {venueLayoutEnabled && (
                <>
                  <div className="wizard-venue-choice-actions">
                    <span className="muted">{venue.plural}: {tables} · Raster: {venueLayout.columns} × {venueLayout.rows}</span>
                    <button className="btn small" type="button" aria-expanded={venueLayoutEditorOpen}
                      onClick={() => setVenueLayoutEditorOpen((current) => !current)}>
                      {venueLayoutEditorOpen ? 'Plan einklappen' : 'Plan bearbeiten'}
                    </button>
                  </div>
                  {venueLayoutEnabled && !venueLayoutValid && <p role="alert" className="field-error">{validateVenueLayout(venueLayout, tables).join(' ')}</p>}
                  {venueLayoutEditorOpen && <VenueLayoutEditor layout={venueLayout} tableCount={tables} sport={sport} onChange={(next) => { setVenueLayout(next); setVenueLayoutCustomized(JSON.stringify(next) !== JSON.stringify(createVenueLayout(tables))); }} />}
                </>
              )}
            </div>
          </section>
        )}

        {step === 2 && (
          <section className="participant-step">
            <div className="section-head compact-head participant-step-head">
              <div>
                <h2>Teilnehmer eintragen</h2>
                <p className="muted">
                  {discipline === 'TEAMS' ? `${participantCount} Mannschaften gespeichert.`
                    : discipline === 'SINGLES' ? `${participantCount} Einzelspieler gespeichert.`
                      : `${participantCount} Doppel gespeichert.`}
                </p>
              </div>
            </div>

            {rosterReviewRequired && (
              <div className="callout participant-review-warning" role="alert">
                <strong>Teilnehmer nach Wechsel der Wettbewerbsart prüfen</strong>
                <p>Die bisherigen Einträge werden jetzt als {discipline === 'TEAMS' ? 'Mannschaften' : discipline === 'DOUBLES' ? 'Doppel' : 'Einzelspieler'} interpretiert. Prüfe Namen und Zuordnungen, bevor du fortfährst.</p>
                <button className="btn small" type="button" disabled={!savedParticipantNamesValid || incompleteSavedParticipants > 0}
                  onClick={() => setRosterReviewRequired(false)}>Teilnehmerliste geprüft</button>
              </div>
            )}
            <div className="participant-entry-layout">
              <div className="participant-editor">
                <div className="participant-editor-head">
                  <div className="participant-editor-title">
                    <h3>{discipline === 'TEAMS' ? 'Mannschaft' : discipline === 'SINGLES' ? 'Spieler' : 'Doppel'} erfassen</h3>
                    <span className="badge">{editingParticipantId ? 'Bearbeiten' : 'Neuer Eintrag'}</span>
                  </div>
                  <div className="participant-editor-head-actions">
                    {editingParticipantId && (
                      <button className="btn small danger-outline" type="button" onClick={resetParticipantEditor}>Abbrechen</button>
                    )}
                    <button className="btn small wizard-test-player-button" type="button" ref={testParticipantsButtonRef}
                      onClick={() => setTestParticipantsDialogOpen(true)}
                      disabled={participantCount >= 19 || participants.length >= 10000}
                      title={participants.length >= 10000 ? 'Die Teilnehmerliste enthält bereits 10.000 Einträge.' : participantCount >= 19 ? 'Bereits mindestens 19 Teilnehmer gespeichert.' : 'Nur für Testturniere: Teilnehmerliste mit Testeinträgen auf 19 ergänzen'}>
                      {discipline === 'TEAMS' ? '19 Testmannschaften erzeugen' : discipline === 'SINGLES' ? '19 Testspieler erzeugen' : '19 Testdoppel erzeugen'}
                    </button>
                  </div>
                </div>

                <div className="participant-editor-fields-row">
                  <div className="participant-mask">
                    <div className="field">
                      <label htmlFor="participant-first">{discipline === 'TEAMS' ? 'Mannschaftsname' : discipline === 'DOUBLES' ? 'Spieler 1 · Vorname' : 'Vorname'}</label>
                      <input
                        id="participant-first"
                        className={participantErrors.firstName || participantErrors.teamName ? 'input-error' : ''}
                        value={discipline === 'TEAMS' ? participantForm.teamName : participantForm.firstName}
                        onChange={(event) => updateParticipantForm(discipline === 'TEAMS' ? 'teamName' : 'firstName', event.target.value)}
                        aria-invalid={Boolean(participantErrors.firstName || participantErrors.teamName)}
                        maxLength={MAX_PARTICIPANT_NAME_LENGTH}
                        autoFocus
                      />
                    </div>
                    {discipline !== 'TEAMS' && <div className="field">
                      <label htmlFor="participant-last">{discipline === 'DOUBLES' ? 'Spieler 1 · Nachname' : 'Nachname'}</label>
                      <input
                        id="participant-last"
                        className={participantErrors.lastName ? 'input-error' : ''}
                        value={participantForm.lastName}
                        maxLength={MAX_PARTICIPANT_NAME_LENGTH}
                        onChange={(event) => updateParticipantForm('lastName', event.target.value)}
                        aria-invalid={Boolean(participantErrors.lastName)}
                      />
                    </div>}
                    {discipline === 'DOUBLES' && (
                      <>
                        <div className="field">
                          <label htmlFor="participant-partner-first">Spieler 2 · Vorname</label>
                          <input
                            id="participant-partner-first"
                            className={participantErrors.partnerFirstName ? 'input-error' : ''}
                            value={participantForm.partnerFirstName}
                            maxLength={MAX_PARTICIPANT_NAME_LENGTH}
                            onChange={(event) => updateParticipantForm('partnerFirstName', event.target.value)}
                            aria-invalid={Boolean(participantErrors.partnerFirstName)}
                          />
                        </div>
                        <div className="field">
                          <label htmlFor="participant-partner-last">Spieler 2 · Nachname</label>
                          <input
                            id="participant-partner-last"
                            className={participantErrors.partnerLastName ? 'input-error' : ''}
                            value={participantForm.partnerLastName}
                            maxLength={MAX_PARTICIPANT_NAME_LENGTH}
                            onChange={(event) => updateParticipantForm('partnerLastName', event.target.value)}
                            aria-invalid={Boolean(participantErrors.partnerLastName)}
                          />
                        </div>
                      </>
                    )}
                  </div>

                  <div className="participant-editor-actions">
                    <button className="btn primary" type="button" onClick={saveParticipant}>
                      {editingParticipantId ? 'Änderungen speichern' : discipline === 'TEAMS' ? 'Mannschaft hinzufügen' : discipline === 'SINGLES' ? 'Spieler hinzufügen' : 'Doppel hinzufügen'}
                    </button>
                  </div>
                </div>
                <p className="field-hint">Namen: Buchstaben, Zahlen, Punkte, Bindestriche und Klammern – z. B. Max Müller (TSV) oder 1. FC Köln. Maximal {MAX_PARTICIPANT_NAME_LENGTH} Zeichen je Feld.</p>
                <div className="participant-validation" aria-live="polite">
                  {participantErrorMessages.map((message) => (
                    <span className="field-error" key={message}>{message}</span>
                  ))}
                </div>
              </div>
            </div>

            <aside ref={rosterRef} className="participant-roster participant-roster-grid-card" aria-label="Gespeicherte Teilnehmer">
                <div className="participant-roster-head">
                  <h3>Teilnehmerliste</h3>
                  <span className="badge" aria-label={`${participantCount} Teilnehmer gespeichert`}>{participantCount}</span>
                </div>

                {showRosterNavigation && <nav className="creation-roster-pagination" aria-label="Teilnehmerseiten">
                  <button type="button" className="btn small" disabled={visibleRosterStart === 0}
                    onClick={rosterPreviousPage}>Zurück</button>
                  <span aria-live="polite">Einträge {visibleRosterStart + 1}–{Math.min(participants.length, visibleRosterStart + rosterPageSize)} von {participants.length}</span>
                  <button type="button" className="btn small" disabled={visibleRosterStart + rosterPageSize >= participants.length}
                    onClick={rosterNextPage}>Weiter</button>
                </nav>}

                <div className="participant-roster-list participant-roster-multi">
                  {participants.length === 0 ? (
                    <div className="participant-empty">
                      Noch keine Teilnehmer gespeichert. Neue Einträge erscheinen hier sofort.
                    </div>
                  ) : visibleRoster.map((participant, index) => (
                    <article className={`participant-roster-row ${discipline === 'DOUBLES' ? 'is-double' : 'is-compact'} ${editingParticipantId === participant.id ? 'editing' : ''}`} key={participant.id}>
                      <span className="participant-list-number">{visibleRosterStart + index + 1}</span>
                      <div className="participant-list-name" title={participantDisplayName(participant, discipline)}>
                         {discipline === 'DOUBLES' ? (
                           <div className="participant-double-players">
                             <div className="participant-double-player">
                               <span className="participant-player-number" aria-hidden="true">1</span>
                               <ScrollingParticipantName name={displayPersonName(participant.firstName, participant.lastName)} />
                             </div>
                             <div className="participant-double-player">
                               <span className="participant-player-number" aria-hidden="true">2</span>
                               <ScrollingParticipantName name={displayPersonName(participant.partnerFirstName, participant.partnerLastName)} />
                             </div>
                           </div>
                         ) : (
                           <ScrollingParticipantName name={participantDisplayName(participant, discipline)} />
                         )}
                         {invalidRosterIndices.has(visibleRosterStart + index) && (
                           <span className="participant-incomplete" role="img" aria-label="Eintrag fehlerhaft" title="Unvollständiger, ungültiger oder doppelter Eintrag.">!</span>
                         )}
                       </div>
                       <div className="participant-list-actions">
                         <button className="participant-icon-button" type="button"
                           aria-label={`${participantDisplayName(participant, discipline)} bearbeiten`}
                           title={`${participantDisplayName(participant, discipline)} bearbeiten`}
                           onClick={() => editParticipant(participant)}>
                           <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
                             <path d="M12 20h9" />
                             <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L9 17l-4 1 1-4L16.5 3.5Z" />
                           </svg>
                         </button>
                         <button className="participant-icon-button participant-icon-delete" type="button"
                           aria-label={`${participantDisplayName(participant, discipline)} entfernen`}
                           title={`${participantDisplayName(participant, discipline)} entfernen`}
                           onClick={() => removeParticipant(participant.id)}>
                           <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
                             <path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m5 4v7m4-7v7" />
                           </svg>
                         </button>
                       </div>
                    </article>
                  ))}
                </div>
              </aside>

            {recentlyRemovedParticipant && <div className="creation-undo-remove" role="status">
              <span>„{participantDisplayName(recentlyRemovedParticipant.participant, discipline)}“ wurde entfernt.</span>
              <button className="btn small" type="button" onClick={() => undoRemoveParticipant()}>Rückgängig</button>
            </div>}
            {bulkCleanupUndo && <div className="creation-undo-remove" role="status">
              <span>{bulkCleanupUndo.removed} fehlerhafte Einträge wurden entfernt.</span>
              <button className="btn small" type="button" onClick={() => undoBulkCleanup()}>Gesamte Bereinigung rückgängig</button>
            </div>}
            {undoRemoveError && <p className="field-error" role="alert">{undoRemoveError}</p>}
            {!savedParticipantNamesValid && <p className="field-error" role="alert">Mindestens ein gespeicherter Teilnehmereintrag ist unvollständig, ungültig oder doppelt. Bitte die markierten Einträge überprüfen.</p>}
            {invalidRosterIndices.size > 0 && (
              <div className="wizard-invalid-participants" role="status">
                <span><strong>{invalidRosterIndices.size} fehlerhafte {invalidRosterIndices.size === 1 ? 'Eintragung' : 'Eintragungen'}</strong> · Der erste gültige Eintrag bei einem Namensduplikat bleibt erhalten.</span>
                <button type="button" className="btn small danger-outline" onClick={() => setPendingBulkCleanup(true)}>
                  Alle fehlerhaften Einträge entfernen
                </button>
              </div>
            )}
          </section>
        )}


        {step === 3 && (
          <section className="format-step">
            <div className="format-step-header">
              <div>
                <h2>Turnierform auswählen</h2>
                <p className="muted">Du entscheidest: Übernimm einen Vorschlag oder konfiguriere deine Turnierphasen selbst. Eine Empfehlung ist nicht erforderlich.</p>
              </div>
              <span className="format-info-tag" title="Dieser Planungswert wird zur Schätzung der Turnierdauer verwendet.">
                {timedSport
                  ? `Planungswert: ${matchDurationMinutes} Min./Spiel${breakMinutes ? ` + ${breakMinutes} Min. Wechselzeit` : ''}`
                  : `Planungswert: ${matchDurationMinutes} Min./Satz`}
              </span>
            </div>

            <div className="ep-switch" role="group" aria-label="Konfigurationsmodus">
              <button type="button" aria-pressed={!assisted} onClick={()=>{setAssisted(false);setSelectedRecommendationId(null)}}>Individuell konfigurieren</button>
              <button type="button" aria-pressed={assisted} onClick={()=>setAssisted(true)}>Planungsassistent</button>
            </div>
                <details className="wizard-system-guide"><summary>Turniersysteme erklärt</summary><div>{tournamentSystemOptions.map(system=><p key={system.id}><strong>{system.label}</strong><span>{tournamentSystemDescription(system.stageType)}</span></p>)}</div></details>
            {!assisted ? <p>Im nächsten Schritt legst du die Phasen und ihre Reihenfolge selbst fest.</p> :
            <div className="format-step-layout">
              <aside className="format-settings-panel">
                <div className="format-settings-head">
                  <h3>Vorgaben für Vorschläge</h3>
                  <p className="muted">Diese Einstellungen steuern nur die Empfehlungen – deine manuelle Phasenplanung bleibt unabhängig.</p>
                </div>

                <div className="format-settings-content">
                <div className="tournament-mode-setting">
                  <div className="recommendation-period-column">
                    <div className="field tournament-day-count">
                      <label htmlFor="planned-playing-days">Spieltage
                        <span className="recommendation-day-info" tabIndex={0} role="note"
                          title={tournamentMode === 'multi'
                            ? `Für die Prognose werden ${formatRecommendationDuration(preferredEarlierDaysMinutes)} für die ersten ${plannedDays - 1} Spieltage berücksichtigt. Der letzte Spieltag beginnt rechnerisch um 09:00 Uhr. Die tatsächliche Aufteilung legst du in Schritt 4 fest.`
                            : 'Ein Turnier mit einem Spieltag darf maximal 24 Stunden dauern und kann erst am Folgetag enden.'}
                          aria-label={tournamentMode === 'multi'
                            ? `Planungshinweis: Für die ersten ${plannedDays - 1} Spieltage sind ${formatRecommendationDuration(preferredEarlierDaysMinutes)} berücksichtigt; der letzte beginnt rechnerisch um 09:00 Uhr.`
                            : 'Planungshinweis: Ein Spieltag darf bis zu 24 Stunden dauern, auch über Mitternacht.'}>i</span>
                      </label>
                      <RecommendationNumberStepper id="planned-playing-days" label="Geplante Anzahl an Spieltagen"
                        value={tournamentMode === 'single' ? 1 : plannedDays} min={1} max={14}
                        onChange={changePlannedPlayingDays}/>
                    </div>
                    <span className="field-hint recommendation-period-hint">
                      {tournamentMode === 'single' ? 'Maximal 24 Stunden' : 'Auf mehrere Tage verteilt'}
                    </span>
                  </div>

                  <div className="recommendation-target-choice" role="radiogroup" aria-label="Zeitvorgabe">
                    <span className="recommendation-planning-label">Zeitvorgabe</span>
                    <div className="recommendation-target-options">
                      <label className="tournament-mode-option">
                        <input type="radio" name="preferred-time-priority" checked={preferredTimePriority === 'duration'}
                          onChange={() => changePreferredTimePriority('duration')}/>
                        <span>Turnierdauer</span>
                      </label>
                      <label className="tournament-mode-option">
                        <input type="radio" name="preferred-time-priority" checked={preferredTimePriority === 'end'}
                          onChange={() => changePreferredTimePriority('end')}/>
                        <span>Endzeit</span>
                      </label>
                    </div>
                    <span className="field-hint recommendation-target-hint">Bestimmt den festen Planungswert</span>
                  </div>

                  <div className={`field recommendation-duration-field${preferredTimePriority === 'end' ? ' recommendation-derived-field' : ''}`}>
                    <label htmlFor={preferredTimePriority === 'duration' ? 'preferred-duration' : undefined}>
                      Turnierdauer
                    </label>
                    {preferredTimePriority === 'duration' ? (
                      <div className="recommendation-duration-stepper" role="group" aria-label="Geplante Turnierdauer anpassen">
                        <button type="button" className="recommendation-number-stepper-button"
                          aria-label="Geplante Turnierdauer um 15 Minuten verringern"
                          disabled={displayedPreferredDuration <= MIN_RECOMMENDATION_DURATION}
                          onClick={() => adjustPreferredDuration(-15)}>−</button>
                        <RecommendationDurationPicker value={displayedPreferredDuration}
                          multiDay={tournamentMode === 'multi'} maximumMinutes={preferredDurationMaximum}
                          onChange={changePreferredDuration}/>
                        <button type="button" className="recommendation-number-stepper-button"
                          aria-label="Geplante Turnierdauer um 15 Minuten erhöhen"
                          disabled={displayedPreferredDuration >= preferredDurationMaximum}
                          onClick={() => adjustPreferredDuration(15)}>+</button>
                      </div>
                    ) : (
                      <output id="preferred-derived-duration" className="recommendation-derived-value"
                        aria-label="Automatisch berechnete Turnierdauer">
                        {preferredEndTimeValid ? formatRecommendationDuration(displayedPreferredDuration) : 'Nicht mehr erreichbar'}
                      </output>
                    )}
                    <span className="field-hint">
                      {preferredTimePriority === 'duration' ? 'Festgelegte Spielzeit' : 'Berechnete Spielzeit'}
                    </span>
                  </div>

                  <div className={`field recommendation-end-time-field${preferredTimePriority === 'duration' ? ' recommendation-derived-field' : ''}`}>
                    <label htmlFor={preferredTimePriority === 'end' ? 'preferred-end-time' : undefined}>
                      Endzeit
                    </label>
                    {preferredTimePriority === 'end' ? (
                      <ClockTimePicker id="preferred-end-time" label="Gewünschte Endzeit"
                        value={preferredEndClock ?? '--:--'} minTime={earliestPreferredEnd}
                        maxTime={latestPreferredEnd} onChange={changePreferredEndTime}/>
                    ) : (
                      <output id="preferred-derived-end" className="recommendation-derived-value"
                        aria-label="Automatisch berechnete Endzeit">
                        {preferredEndClock ? `${preferredEndClock} Uhr` : 'Nicht berechenbar'}
                      </output>
                    )}
                    <div className="recommendation-end-subrow">
                      {preferredTimePriority === 'end' && tournamentMode === 'single' ? (
                        <select className="recommendation-end-day-choice" aria-label="Tag der gewünschten Endzeit"
                          value={preferredEndDayOffset} onChange={(event) =>
                            changePreferredEndDay(Number(event.target.value) as 0 | 1)}>
                          <option value={0} disabled={!canEndOnStartDay}>Am Starttag</option>
                          <option value={1}>Am Folgetag ({followingPlayingDate(scheduledDate, 1).slice(8, 10)}.{followingPlayingDate(scheduledDate, 1).slice(5, 7)}.)</option>
                        </select>
                      ) : (
                        <span className="field-hint">
                          {tournamentMode === 'multi' ? 'Letzter Spieltag' : preferredEndDayOffset === 1 ? 'Folgetag' : 'Starttag'}
                          {' · '}{preferredEndDate.slice(8, 10)}.{preferredEndDate.slice(5, 7)}.{preferredEndDate.slice(0, 4)}
                        </span>
                      )}
                    </div>
                    {preferredEndError && <span className="field-error" role="alert">{preferredEndError}</span>}
                  </div>

                  {!preferredEndTimeValid && <p className="field-error recommendation-linked-explanation" role="status">
                    Die festgelegte Endzeit ist für den aktuellen Start nicht mehr erreichbar.
                    Bitte eine spätere Endzeit oder die Turnierdauer wählen.
                  </p>}
                </div>
                <div className="format-setting-fields">
                  <div className="field">
                    <label htmlFor="max-groups" title="Begrenzt ausschließlich die Anzahl der Gruppen in Empfehlungen.">Max. Gruppen</label>
                    <RecommendationNumberStepper id="max-groups" label="Maximale Gruppenanzahl"
                      value={effectiveMaxGroups} min={2} max={Math.max(2, Math.floor(participantCount / 2))}
                      onChange={setMaxGroups} disabled={!enabledSystems.groups}/>
                  </div>

                  <div className="field">
                    <label htmlFor="max-swiss-rounds" title="Maximal Teilnehmerzahl minus 1, ohne Gegnerwiederholung.">Max. Schweizer Runden</label>
                    <RecommendationNumberStepper id="max-swiss-rounds" label="Maximale Schweizer Runden"
                      value={effectiveMaxSwissRounds} min={2} max={Math.max(2, participantCount - 1)}
                      onChange={setMaxSwissRounds} disabled={!enabledSystems.swiss}/>
                  </div>

                  <div className="field">
                    <label htmlFor="knockout-qualifiers" title="Maximale Teilnehmerzahl einer empfohlenen K.-o.-Phase.">K.-o.-Teilnehmer</label>
                    <RecommendationNumberStepper id="knockout-qualifiers" label="Teilnehmer einer empfohlenen K.-o.-Phase"
                      value={effectiveKnockoutQualifierCount} min={2} max={Math.max(2, participantCount)}
                      onChange={setKnockoutQualifierCount} disabled={!enabledSystems.knockout}/>
                  </div>
                </div>

                <fieldset className="format-toggle-group">
                  <legend>Turniersysteme für Empfehlungen</legend>
                  {tournamentSystemOptions.map((system) => (
                    <label className="format-toggle" key={system.id}>
                      <input
                        type="checkbox"
                        checked={enabledSystems[system.id]}
                        aria-label={system.label}
                        onChange={() => toggleSystem(system.id)}
                      />
                      <span className="format-toggle-label" title={tournamentSystemDescription(system.stageType)}>{system.label}</span>
                    </label>
                  ))}
                </fieldset>
                </div>
                <div className="format-settings-bottom">
                  <details className="format-help-details">
                    <summary>Einstellungen erklärt</summary>
                    <div className="format-help-grid">
                      <p><strong>Zeitvorgabe:</strong> Du legst entweder die Turnierdauer oder die Endzeit fest. Der andere Wert wird aus dem geplanten Start berechnet. Bei „Jetzt“ bleibt die gewählte Vorgabe konstant.</p>
                      <p><strong>Spieltage:</strong> Ein Spieltag darf bis zu 24 Stunden dauern – auch über Mitternacht. Bei mehreren Spieltagen gilt die Endzeit für den letzten Tag. Nächte zählen nicht zur aktiven Spielzeit; die Aufteilung erfolgt in Schritt 4.</p>
                      <p><strong>Empfehlungen:</strong> Die Obergrenzen für Gruppen, Schweizer Runden und K.-o.-Teilnehmer gelten nur für Vorschläge. Schweizer Runden sind auf Teilnehmerzahl minus 1 begrenzt. Die Zeitprognosen sind Richtwerte ohne Auswertungsverzögerungen.</p>
                    </div>
                  </details>

                </div>
              </aside>
              <div className="recommendation-list">
                <h3 className="recommendation-section-title">Vorschläge (optional)</h3>
                <p className="field-hint">Erneut klicken zum Abwählen. Die Vorlage wird erst beim Wechsel zu Schritt 4 übernommen.</p>
                {recommendations.length === 0 && (
                  <div className="callout">Mit den aktuellen Vorgaben gibt es keinen sinnvollen automatischen Vorschlag innerhalb des Zeitmodells. Du kannst trotzdem weitergehen und die Phasen manuell anlegen.</div>
                )}
                {recommendations.length > 0 && firstSelectableRecommendationIndex === -1 && (
                  <div className="callout" role="status">
                    {tournamentMode === 'single'
                      ? 'Keine vorgeschlagene Turnierform lässt sich innerhalb von 24 Stunden ab dem geplanten Beginn abschließen. Prüfe Startzeit, Spielflächen oder Spieldauer.'
                      : `Keine Empfehlung ist für ${plannedDays} Spieltage und die geschätzten Spielzeiten plausibel. Prüfe Startzeit, Spielflächen oder die Spieltagszahl.`}
                    Du kannst im nächsten Schritt die Phasen auch selbst zusammenstellen.
                  </div>
                )}
                {recommendations.map((item, index) => {
                  const assessment = recommendationAssessments[index];
                  const daySplitPossible = assessment.daySplitPossible;
                  const recommendationFeasible = assessment.feasible;
                  return <button
                    className={`card recommendation recommendation-select ${selectedRecommendationId === item.id ? 'selected' : ''} ${index === firstSelectableRecommendationIndex ? 'best' : ''}`}
                    key={item.id}
                    type="button"
                    disabled={!recommendationFeasible}
                    aria-pressed={selectedRecommendationId === item.id}
                    title={assessment.reason ?? (selectedRecommendationId === item.id ? 'Erneut klicken, um diese Empfehlung abzuwählen.' : undefined)}
                    onClick={() => selectRecommendation(item)}
                  >
                    <div className="recommendation-heading">
                      <h3 className="recommendation-phase-heading">
                        {item.phases.map((phase, phaseIndex) => {
                          const entrants = phase.entrantCount ?? participantCount;
                          const previousEntrants = phaseIndex > 0
                            ? item.phases[phaseIndex - 1].entrantCount ?? participantCount
                            : null;
                          const phaseName = phase.type === 'GROUPS'
                            ? `${phase.groupCount ?? 2} Gruppen`
                            : phase.type === 'SWISS'
                              ? `${phase.swissRounds ?? 1} Runden Schweizer System`
                              : phase.label;
                          return (
                            <span className="recommendation-phase-segment" key={phase.key}>
                              {phaseIndex > 0 && <span className="recommendation-phase-arrow" aria-hidden="true">→</span>}
                              <span className="recommendation-phase-name" title={tournamentSystemDescription(phase.type)}>{phaseName}</span>
                              <span className="recommendation-phase-count"
                                title={previousEntrants === null
                                  ? `${entrants} Teilnehmer starten in dieser Phase.`
                                  : `${entrants} von ${previousEntrants} Teilnehmern kommen in diese Phase weiter.`}>
                                {previousEntrants === null ? entrants : `${entrants}/${previousEntrants}`}
                              </span>
                            </span>
                          );
                        })}
                      </h3>
                      <div className="recommendation-labels">
                        <span className="badge">{!recommendationFeasible ? 'Nicht verfügbar' : index === firstSelectableRecommendationIndex ? 'Empfohlen' : 'Alternative'}</span>
                        {selectedRecommendationId === item.id && <span className="badge selected-badge">Ausgewählt</span>}
                      </div>
                    </div>
                    <p>{item.description}</p>
                    <div className="recommendation-metrics">
                      <span className="recommendation-metric-tag">{item.estimatedMatches} Spiele</span>
                      <span className="recommendation-metric-tag">ca. {formatDuration(item.estimatedDurationMinutes)}</span>
                      {assessment.estimatedEnd && (
                        <span className="recommendation-metric-tag">
                          Ende ca. {formatPlannedDateTime(assessment.estimatedEnd)}
                        </span>
                      )}
                      {tournamentMode === 'multi' && <span className={`recommendation-metric-tag ${!recommendationFeasible ? 'wizard-metric-warning' : ''}`}>
                        {!daySplitPossible
                          ? 'Nicht wählbar: zu wenige Runden für die gewünschten Spieltage'
                          : !recommendationFeasible
                            ? 'Nicht wählbar: Tagesetappe zeitlich nicht plausibel'
                            : `${plannedDays} Spieltage · geschätzte Tageszeiten geprüft`}
                      </span>}
                      {!recommendationFeasible && assessment.reason && (
                        <span className="recommendation-metric-tag wizard-metric-warning">{assessment.reason}</span>
                      )}
                      <span className={`recommendation-metric-tag ${item.minimumMatchShortfall ? 'wizard-metric-warning' : ''}`}>
                        mindestens {item.minimumGuaranteedMatches} gespielte Begegnungen
                      </span>
                    </div>
                    {index === firstSelectableRecommendationIndex && recommendationFeasible && !item.minimumMatchShortfall && (
                      <p className="recommendation-reason">
                        {item.estimatedDurationMinutes <= displayedPreferredDuration
                          ? `Warum empfohlen: Erfüllt dein Mindestspielziel. Gewünschte Dauer: ${formatRecommendationDuration(displayedPreferredDuration)}, Endzeit: ${preferredEndClock ?? 'nicht möglich'} Uhr; geschätztes Ende: ${assessment.estimatedEnd ? formatPlannedDateTime(assessment.estimatedEnd) : 'noch offen'}.`
                          : `Warum empfohlen: Erfüllt dein Mindestspielziel, überschreitet aber die gewünschte Dauer von ${formatRecommendationDuration(displayedPreferredDuration)} (Endzeit ${preferredEndClock ?? 'nicht möglich'} Uhr).`}
                      </p>
                    )}
                  </button>;
                })}
              </div>

            </div>}
          </section>
        )}

        {step === 4 && (
          <section className="phase-wizard-step">
            <h2 className="planning-heading">Phasen konfigurieren{!selectedRecommendation && <span className="badge ep-individual">Individuelle Planung</span>}</h2>
            <p className="muted">Ordne deine Phasen an und öffne bei Bedarf die Einstellungen.</p>
            <details className="wizard-system-guide"><summary>Turniersysteme erklärt</summary><div>{tournamentSystemOptions.map(system=><p key={system.id}><strong>{system.label}</strong><span>{tournamentSystemDescription(system.stageType)}</span></p>)}</div></details>
            {phaseLimitError && <p className="field-error" role="alert">{phaseLimitError}</p>}
            {!prestart && !canCreate && (
              <div className="wizard-schedule-errors" role="alert">
                <strong>Bitte vor der Zusammenfassung korrigieren:</strong>
                <ul>
                  {[...new Set([...centralCreationIssues, ...scheduleIssues,
                    ...(!phaseConfigurationValid ? ['Prüfe Phasentypen, Phasennamen, Runden und Pauseneinstellungen.'] : []),
                    ...(!phaseEntrantsValid ? ['Die Anzahl der Teilnehmer oder Qualifikationsplätze ist in mindestens einer Phase ungültig.'] : []),
                    ...(!overnightDatesValid ? ['Mindestens ein Fortsetzungsdatum muss nach dem Ende der vorherigen Phase liegen.'] : []),
                    ...(reviewRequiredPhaseIds.length ? ['Teilnehmerzahl geändert. Bitte die markierten Phasen einzeln prüfen und bestätigen.'] : []),
                    ...(!venueLayoutValid ? ['Der Spielflächenplan muss in den Grunddaten korrigiert werden.'] : []),
                    ...(!basicsValid ? ['Bitte die Grunddaten in Schritt 1 prüfen.'] : []),
                    ...(!participantsValid ? ['Bitte die Teilnehmerliste in Schritt 2 prüfen.'] : [])])]
                    .map((issue) => <li key={issue}>{issue}</li>)}
                </ul>
              </div>
            )}
            {groupRecommendationNotice && <details className="ep62-notice"><summary>Abweichende Gruppenempfehlung verfügbar</summary>
            <p>{groupRecommendationNotice} Deine Einstellung bleibt erhalten.</p>
            <button type="button" className="btn small" onClick={()=>{
              const i=phaseDrafts.findIndex(p=>p.type==='GROUPS'),p=phaseDrafts[i]
              updatePhase(p.id,{groupCount:recommendGroupCount(p.entrantCount,phaseDrafts.slice(i+1).find(x=>x.type!=='BREAK')?.entrantCount)})
            }}>Empfehlung übernehmen</button></details>}
            {(prestart || canCreate) && reviewRequiredPhaseIds.length > 0 && <div className="callout" role="alert">
              Einige Qualifikationswerte oder Rundeneinstellungen wurden nach einer Änderung der Teilnehmerzahl verkleinert. Bitte die markierten Phasen kontrollieren und einzeln als geprüft bestätigen.
            </div>}

            <div className="phase-step-layout">
              <div className="phase-step-main">
                {selectedRecommendation && (
                  <div className="selected-format-summary">
                    <span className="badge">{recommendationPlanMatches ? 'Vorlage' : plannedDayMismatch ? 'Spieltage noch anzupassen'
                      : recommendationStructureMatches ? 'Zeitplan abweichend' : 'Individuell angepasst'}</span>
                    <strong>{selectedRecommendation.label}</strong>
                    {!recommendationPlanMatches && <span className="wizard-review-warning">
                      {plannedDayMismatch ? `Für ${plannedDays} Spieltage sind erst ${configuredPlayingDays(phaseDrafts)} eingerichtet. Deine Phasen bleiben erhalten.`
                        : recommendationStructureMatches
                          ? 'Die Turnierstruktur stimmt mit der Empfehlung überein, aber die Spieltags- oder Pausenplanung weicht ab.'
                          : 'Der Phasenplan weicht von der Empfehlung ab. Deine Phasen bleiben erhalten.'}
                    </span>}
                    <span className="muted">Alle Einstellungen unten bleiben frei änderbar.</span>
                  </div>
                )}

                {tournamentMode === 'multi' && phaseDrafts.some((phase) => phase.type !== 'BREAK') && (
                  <div className="callout phase-auto-day-plan">
                    <div>
                      <strong>{plannedDayMismatch
                        ? `Spieltage verteilen: ${configuredPlayingDays(phaseDrafts)} von ${plannedDays} eingerichtet`
                        : `${plannedDays} Spieltage eingerichtet`}</strong>
                      <p className="field-hint">Die Verteilung behält Teilnehmer, Gruppen, Runden und Best-of-Einstellungen bei. Bestehende Unterbrechungen werden vor einer Änderung erläutert.</p>
                    </div>
                    <button type="button" className="btn small"
                      disabled={!automaticDayPlan?.possible}
                      title={automaticDayPlan?.reason || undefined}
                      onClick={() => setPendingAutomaticSplit(true)}>Spieltage automatisch verteilen</button>
                    {!automaticDayPlan?.possible && automaticDayPlan?.reason && (
                      <p className="field-error" role="status">{automaticDayPlan.reason}
                        {awardsEnabled && awardsAtOverride && automaticDayPlan.reason.includes('Siegerehrung')
                          ? ' Die manuell eingestellte Siegerehrungszeit bleibt erhalten. Passe sie in der Zusammenfassung ausdrücklich an.' : ''}
                      </p>
                    )}
                  </div>
                )}

                <div className="phase-add-panel phase-add-compact">
                  <div>
                    <strong>{phaseDrafts.length ? 'Phasenreihenfolge' : 'Erste Phase hinzufügen'}</strong><small title="Pausen und Fortsetzungen eingeschlossen">{countCreationScheduleEntries(phaseDrafts, awardsEnabled)} / {MAX_CREATION_SCHEDULE_ENTRIES} Einträge</small>
                    <span className="muted">{phaseDrafts.length
                      ? 'Per Griff verschieben · Zwischen den Phasen über + einfügen · K.-o. bleibt zuletzt.'
                      : 'Wähle ein Turniersystem für die erste Phase.'}</span>
                  </div>
                  {phaseDrafts.length > 0 && <button className="btn small" type="button"
                    aria-expanded={phaseInsertIndex === 0}
                    onClick={() => setPhaseInsertIndex((current) => current === 0 ? null : 0)}>+ Phase am Anfang</button>}
                </div>
                {(phaseDrafts.length === 0 || phaseInsertIndex === 0) && (
                  <div className="phase-insert-options" role="group" aria-label={phaseDrafts.length ? 'Phase am Anfang auswählen' : 'Erste Phase auswählen'}>
                    {tournamentSystemOptions.map((system) => (
                      <button className="btn small" type="button" key={system.id}
                        disabled={(phaseDrafts.length > 0 && isTerminalStage(system.stageType)) || (system.stageType === 'GROUPS' && participantCount < 4) || (system.stageType === 'SWISS' && participantCount < 3)}
                        onClick={() => insertPhase(0, system.stageType)}>+ {system.label}</button>
                    ))}
                    {phaseInsertIndex === 0 && phaseDrafts.length > 0 && <button className="btn small" type="button" onClick={() => setPhaseInsertIndex(null)}>Abbrechen</button>}
                  </div>
                )}

                {phaseDrafts.length === 0 ? (
                  <div className="callout phase-empty">Noch keine Phase festgelegt. Wähle oben mindestens eine Phase aus.</div>
                ) : (
                  <div className="phase-config-list">
                    {phaseDrafts.map((phase, index) => {
                      const maximumPhaseEntrants = index === 0 ? participantCount : phaseDrafts[index - 1].entrantCount;
                      const previousCompetitionPhaseNumber = phaseDrafts.slice(0, index).reduce((previous, candidate, position) =>
                        candidate.type === 'BREAK' ? previous : position + 1, 0);
                      const knockoutEntrants = knockoutEntrantPresets(maximumPhaseEntrants);
                      const knockoutRounds = phase.type === 'KNOCKOUT' ? knockoutRoundLabels(phase.entrantCount) : [];
                      const inlineBreakRounds = phase.type === 'SWISS' ? phase.swissRounds
                        : phase.type === 'KNOCKOUT' ? knockoutRounds.length : 0;
                      const dayRoundCount = playingRounds(phase);
                      const invalidInlineBreak = phase.inlineBreakAfterRound > 0
                        && (inlineBreakRounds <= 1 || phase.inlineBreakAfterRound >= inlineBreakRounds);
                      const inlineBreakActive = !invalidInlineBreak && inlineBreakRounds > 1 && phase.inlineBreakAfterRound > 0;
                      const inlineBreakExpanded = expandedInlineBreakIds.includes(phase.id);
                      const editingPhaseType = editingPhaseTypeId === phase.id;
                      const isExpanded = expandedPhaseId === phase.id;
                      const nextPhase = phaseDrafts.slice(index + 1).find((candidate) => candidate.type !== 'BREAK');
                      const previousPlaying = phaseDrafts.slice(0, index).reverse().find((candidate) => candidate.type !== 'BREAK');
                      const unequalGroupComparison = previousPlaying?.type === 'GROUPS'
                        && needsGroupStreichungsregel(previousPlaying.entrantCount, previousPlaying.groupCount, phase.entrantCount);
                      const recommendedGroups = phase.type === 'GROUPS'
                        ? recommendGroupCount(phase.entrantCount, nextPhase?.entrantCount) : null;
                      const recommendedRounds = phase.type === 'SWISS'
                        ? recommendedSwissRounds(phase.entrantCount, minimumMatches) : null;
                      const groupQualifiers = nextPhase && nextPhase.entrantCount < phase.entrantCount
                        ? nextPhase.entrantCount : null;
                      const plannedPhaseStart = plannedTimeline.items.find((item) => item.id === `phase-${index + 1}`)?.at;
                      const plannedInlinePause = plannedTimeline.items.find((item) => item.id === `inline-break-${index + 1}`)?.at;
                      // The next phase begins when this phase (including a scheduled pause) ends.
                      const plannedPhaseEnd = plannedTimeline.items.find((item) => item.id === `phase-${index + 2}`)?.at
                        ?? plannedTimeline.estimatedEnd;
                      const estimatedPhaseEnd = plannedPhaseEnd && isValidLocalDateTime(plannedPhaseEnd)
                        ? formatPlannedDateTime(plannedPhaseEnd, plannedPhaseEnd.slice(0, 10) !== scheduledStart.slice(0, 10))
                        : 'noch nicht berechenbar';
                      const estimatedPauseStart = plannedPhaseStart && isValidLocalDateTime(plannedPhaseStart)
                        ? formatPlannedDateTime(plannedPhaseStart) : 'noch nicht berechenbar';
                      const earliestContinuationDate = nextCalendarDate((plannedPhaseStart ?? scheduledStart).slice(0, 10));
                      const estimatedInlinePauseStart = plannedInlinePause && isValidLocalDateTime(plannedInlinePause)
                        ? formatPlannedDateTime(plannedInlinePause) : 'noch nicht berechenbar';
                      return (
                        <div className={`phase-sequence-item${dropTargetPhaseId === phase.id ? ' is-drop-target' : ''}${draggingPhaseId === phase.id ? ' is-being-dragged' : ''}`}
                          key={phase.id}
                          onDragOver={(event) => onPhaseDragOver(event, index)}
                          onDrop={(event) => onPhaseDrop(event, index)}>
                        <div className="phase-sequence-row">
                          {isTerminalStage(phase.type) ? (
                            <span className="phase-drag-fixed" role="img"
                              aria-label="K.-o.-Phase ist am Ende fixiert und nicht verschiebbar"
                              title="K.-o.-Phase ist am Ende fixiert und nicht verschiebbar">🔒</span>
                          ) : (
                            <button type="button" draggable className="phase-drag-handle"
                              title="Phase hier greifen und per Drag & Drop verschieben"
                              aria-label={`Phase ${index + 1}: ${phase.label} ziehen, um sie zu verschieben`}
                              onDragStart={(event) => onPhaseDragStart(event, phase.id)}
                              onDragEnd={onPhaseDragEnd}>
                              <span aria-hidden="true">⠿</span>
                            </button>
                          )}
                        <article className={`phase-config phase-config-expanded ${isExpanded ? 'is-expanded' : 'is-collapsed'}`}
                          role="group" tabIndex={0} aria-label={`Phase ${index + 1}: ${phase.label}. Klicken oder Enter drücken, um Einstellungen ${isExpanded ? 'zu schließen' : 'zu öffnen'}.`}
                          onClick={(event) => {
                            const target = event.target as HTMLElement;
                            if (target.closest('button, input, select, textarea, label, a, .phase-config-body')) return;
                            setExpandedPhaseId(isExpanded ? null : phase.id);
                            setEditingPhaseTypeId(null);
                          }}
                          onKeyDown={(event: KeyboardEvent<HTMLElement>) => {
                            if (event.target !== event.currentTarget) return;
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              setExpandedPhaseId(isExpanded ? null : phase.id);
                              setEditingPhaseTypeId(null);
                            }
                          }}>
                          <div className="phase-config-head">
                            <div className="phase-card-summary">
                              <div className="phase-card-title">
                                <span className="badge">Phase {index + 1}</span>
                                <h3>{phase.label}</h3>
                                {reviewRequiredPhaseIds.includes(phase.id) && <span className="phase-warning-chip" role="status">Prüfung erforderlich</span>}
                                {unequalGroupComparison && (
                                  <button className="phase-qualification-warning-button" type="button"
                                    aria-label={`Streichungsregel für Phase ${index + 1} erläutern`}
                                    title="Ungleiche Gruppen: Streichungsregel und empfohlene Qualifikationsplätze anzeigen"
                                    onClick={() => setQualificationRulePhaseId(phase.id)}>!</button>
                                )}
                              </div>
                              <div className="phase-quick-tags">
                                {phase.type === 'BREAK' ? (
                                  <>
                                    <span className="phase-quick-tag">{phase.breakKind === 'overnight'
                                      ? 'Spieltagsende'
                                      : phase.breakKind === 'until' ? `Pause bis ${phase.breakUntil} Uhr`
                                      : `${phase.breakMinutes} Min. Pause`}</span>
                                    {phase.breakKind === 'overnight' && <span className="phase-quick-tag">Fortsetzung: {estimatedPhaseEnd}</span>}
                                    <span className="phase-quick-tag phase-quick-tag-time">Nach vorheriger Phase: ca. {estimatedPauseStart}</span>
                                  </>
                                ) : (
                                  <>
                                    <span className="phase-quick-tag phase-quick-tag-participants">{phase.entrantCount} Teilnehmer</span>
                                    {phase.type === 'GROUPS' && <span className="phase-quick-tag">{phase.groupCount} Gruppen</span>}
                                    {phase.type === 'SWISS' && <span className="phase-quick-tag">{phase.swissRounds} Runden</span>}
                                    {phase.type === 'KNOCKOUT' && <span className="phase-quick-tag">{knockoutRoundLabels(phase.entrantCount).length} Runden</span>}
                                    <span className="phase-quick-tag">{timedSport ? `${matchDurationMinutes} Min./Spiel`
                                      : phase.type === 'KNOCKOUT' && new Set(phase.knockoutBestOf).size > 1
                                        ? 'Best-of je Runde' : `Best-of-${phase.type === 'KNOCKOUT'
                                          ? phase.knockoutBestOf[0] ?? phase.bestOf : phase.bestOf}`}</span>
                                    {phaseEstimates[index] && <span className="phase-quick-tag phase-quick-tag-time">ca. {formatCompactDuration(phaseEstimates[index].estimatedDurationMinutes)}</span>}
                                  </>
                                )}
                                <span className="phase-quick-tag phase-quick-tag-end">Ende ca. {estimatedPhaseEnd}</span>
                              </div>
                              {plannedTimeline.warnings.some((warning) => warning.phaseIndex === index) &&
                                <span className="phase-warning-chip" role="status">
                                  {phase.breakKind === 'overnight' && phase.type === 'BREAK'
                                    ? '⚠ Fortsetzungsdatum muss nach der vorherigen Phase liegen'
                                    : '⚠ Pausenuhrzeit liegt vor dem geschätzten Pausenbeginn'}
                                </span>}
                              {phase.inlineBreakAfterRound > 0 && (phase.type === 'SWISS' || phase.type === 'KNOCKOUT') &&
                                <span className="phase-inline-break-badge">· Zwischenpause nach Runde {phase.inlineBreakAfterRound} {phase.inlineBreakKind === 'minutes'
                                  ? `für ${phase.inlineBreakMinutes} Minuten`
                                  : `bis ${phase.inlineBreakUntil} Uhr`}</span>}
                            </div>
                            <div className="phase-order-actions">
                              <button
                                className="btn small"
                                type="button"
                                onClick={() => {
                                  setExpandedPhaseId(phase.id);
                                  setEditingPhaseTypeId(editingPhaseType ? null : phase.id);
                                }}
                              >
                                {editingPhaseType ? 'Typ schließen' : 'Typ ändern'}
                              </button>
                              {(tournamentMode === 'multi' ? dayRoundCount > 0 : inlineBreakRounds > 1) && (
                                <button
                                  className={`btn small phase-inline-break-action ${tournamentMode === 'multi'
                                    ? (inlineBreakExpanded ? 'is-active' : '') : (inlineBreakActive ? 'is-active' : '')}`}
                                  type="button"
                                  aria-pressed={tournamentMode === 'multi' ? inlineBreakExpanded : inlineBreakActive}
                                  aria-label={tournamentMode === 'multi'
                                    ? 'Spieltage und Zwischenpausen anzeigen'
                                    : inlineBreakActive ? 'Zwischenpause deaktivieren' : 'Zwischenpause aktivieren'}
                                  disabled={tournamentMode === 'single' && !inlineBreakActive
                                    && (phase.dayBreaks.length + phase.extraInlineBreaks.length >= inlineBreakRounds - 1
                                      || countCreationScheduleEntries(phaseDrafts, awardsEnabled) + 2 > MAX_CREATION_SCHEDULE_ENTRIES)}
                                  onClick={() => {
                                    if (tournamentMode === 'multi') {
                                      setExpandedPhaseId(phase.id);
                                      setExpandedInlineBreakIds((current) => current.includes(phase.id)
                                        ? current.filter((id) => id !== phase.id) : [...current, phase.id]);
                                    } else togglePhaseInlineBreak(phase, inlineBreakRounds);
                                  }}>
                                  {tournamentMode === 'multi' ? 'Spieltage und Zwischenpausen' : 'Zwischenpause'}
                                </button>
                              )}
                              {!isTerminalStage(phase.type) && (
                                <>
                                  <button className="btn small" type="button" disabled={!canMovePhase(index, -1)} onClick={() => movePhase(index, -1)} aria-label="Phase nach oben">↑</button>
                                  <button className="btn small" type="button" disabled={!canMovePhase(index, 1)} onClick={() => movePhase(index, 1)} aria-label="Phase nach unten">↓</button>
                                </>
                              )}
                              <button className="btn small" type="button" onClick={() => removePhase(phase.id)}>Entfernen</button>
                            </div>
                          </div>

                          {reviewRequiredPhaseIds.includes(phase.id) && <div className="phase-review-acknowledgement">
                            <span>Die Teilnehmerkonstellation hat diese Phase verändert. Prüfe Qualifikationsplätze und gegebenenfalls die Rundenanzahl.</span>
                            <button className="btn small" type="button" onClick={() => setReviewRequiredPhaseIds((ids) => ids.filter((id) => id !== phase.id))}>Als geprüft markieren</button>
                          </div>}
                          {isExpanded && <div className="phase-config-body">
                          {editingPhaseType && (
                            <div className="phase-type-editor">
                              <strong>Phasentyp ändern</strong>
                              <div className="phase-type-options">
                                {tournamentSystemOptions
                                  .map((system) => {
                                    const terminalNotAllowed = isTerminalStage(system.stageType) && index !== phaseDrafts.length - 1;
                                    return (
                                      <button
                                        className={`btn small ${phase.type === system.stageType ? 'phase-type-active' : ''}`}
                                        key={system.id}
                                        type="button"
                                        disabled={terminalNotAllowed || (system.stageType === 'SWISS' && phase.entrantCount < 3) || (system.stageType === 'GROUPS' && phase.entrantCount < 4)}
                                        title={terminalNotAllowed ? 'Eine K.-o.-Phase kann nur die letzte Phase des Turniers sein.' : undefined}
                                        onClick={() => changePhaseType(index, system.stageType)}
                                      >
                                        {system.label}
                                      </button>
                                    );
                                  })}
                              </div>
                              {index !== phaseDrafts.length - 1 && (
                                <span className="field-hint">K.-o. steht nur für die letzte Phase zur Verfügung.</span>
                              )}
                            </div>
                          )}

                          {(recommendedGroups !== null || recommendedRounds !== null) && (
                            <div className="phase-configuration-recommendation">
                              {recommendedGroups !== null && (
                                <>
                                  <div>
                                    <strong>Empfehlung: {recommendedGroups} Gruppen</strong>
                                    <span>{formatGroupDistribution(phase.entrantCount, recommendedGroups)}
                                      {groupQualifiers !== null && ` · ${groupQualifiers} weiter in ${nextPhase?.label ?? 'die nächste Phase'}`}
                                      {groupQualifiers !== null && groupQualifiers % recommendedGroups === 0
                                        ? ` · ${groupQualifiers / recommendedGroups} pro Gruppe`
                                        : groupQualifiers !== null ? ' · Weiterkommen nach Platzierung/Quote' : ''}
                                    </span>
                                  </div>
                                  <button type="button" className="btn small"
                                    disabled={phase.groupCount === recommendedGroups}
                                    onClick={() => updatePhase(phase.id, { groupCount: recommendedGroups })}>
                                    {phase.groupCount === recommendedGroups ? 'Bereits übernommen' : 'Empfehlung übernehmen'}
                                  </button>
                                </>
                              )}
                              {recommendedRounds !== null && (
                                <>
                                  <div>
                                    <strong>Empfehlung: {recommendedRounds} Schweizer Runden</strong>
                                    <span>Berücksichtigt {phase.entrantCount} Teilnehmer und mindestens {minimumMatches} gewünschte Spiele.</span>
                                  </div>
                                  <button type="button" className="btn small"
                                    disabled={phase.swissRounds === recommendedRounds}
                                    onClick={() => updatePhase(phase.id, { swissRounds: recommendedRounds })}>
                                    {phase.swissRounds === recommendedRounds ? 'Bereits übernommen' : 'Empfehlung übernehmen'}
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                          {phase.type === 'BREAK' ? (
                            <div className="break-phase-fields">
                              <div className="break-phase-inputs">
                                <label className={phase.breakKind === 'overnight' ? 'field break-overnight-name phase-pause-name' : 'field phase-pause-name'}>Name der Pause
                                  <input type="text" maxLength={80} value={phase.label}
                                    placeholder="z. B. Mittagspause"
                                    onChange={(event) => updatePhase(phase.id, { label: event.target.value })} />
                                </label>
                                {phase.breakKind === 'minutes' ? (
                                  <div className="field phase-pause-minutes">
                                    <label htmlFor={`pause-minutes-${phase.id}`}>Dauer in Minuten</label>
                                    <RecommendationNumberStepper id={`pause-minutes-${phase.id}`}
                                      label="Pausendauer in Minuten" min={1} max={1440} value={phase.breakMinutes}
                                      onChange={(value) => updatePhase(phase.id, { breakMinutes: value })}/>
                                  </div>
                                ) : phase.breakKind === 'until' ? (
                                  <div className="break-phase-datetime-fields">
                                    <label className="field">Pause bis (Datum)
                                      <CalendarDatePicker id={`phase-until-date-${phase.id}`} label="Pausenzieldatum"
                                        value={phase.breakUntilDate || (plannedPhaseStart ?? scheduledStart).slice(0, 10)}
                                        minDate={(plannedPhaseStart ?? scheduledStart).slice(0, 10)}
                                        onChange={(date) => updatePhase(phase.id, { breakUntilDate: date })} />
                                    </label>
                                    <label className="field">Pause bis (Uhrzeit)
                                      <ClockTimePicker id={`phase-until-${phase.id}`} label="Pause bis" value={phase.breakUntil}
                                        onChange={(time) => updatePhase(phase.id, { breakUntil: time })} />
                                    </label>
                                  </div>
                                ) : (
                                  <div className="break-phase-datetime-fields">
                                    <div className="field">
                                      <label htmlFor={`phase-next-day-date-${phase.id}`}>Fortsetzungsdatum</label>
                                      <CalendarDatePicker id={`phase-next-day-date-${phase.id}`} label="Fortsetzungsdatum"
                                        value={phase.nextDayDate || earliestContinuationDate}
                                        minDate={earliestContinuationDate}
                                        onChange={(date) => updatePhase(phase.id, { nextDayDate: date })} />
                                    </div>
                                    <div className="field">
                                      <label htmlFor={`phase-next-day-${phase.id}`}>Fortsetzungsuhrzeit</label>
                                      <ClockTimePicker id={`phase-next-day-${phase.id}`} label="Fortsetzungsuhrzeit" value={phase.nextDayStart}
                                        onChange={(time) => updatePhase(phase.id, { nextDayStart: time })} />
                                    </div>
                                  </div>
                                )}
                                {phase.breakKind === 'until' && (
                                  <p className="field-hint break-phase-time-hint">
                                    Der Zeitpunkt ist eine Planungshilfe und sollte nach dem geschätzten Pausenbeginn liegen. Die Turnierleitung gibt die Fortsetzung tatsächlich frei.
                                  </p>
                                )}
                                {phase.breakKind === 'overnight' && (
                                  <p className="field-hint break-phase-time-hint">
                                    Die Fortsetzung darf auch mehrere Tage später stattfinden. Das Datum muss nach dem Ende der vorherigen Phase liegen.
                                  </p>
                                )}
                              </div>
                              <fieldset className="break-phase-choice break-phase-choice-segmented">
                                <legend>Art der Unterbrechung</legend>
                                <div className="break-phase-choice-options">
                                  <label><input type="radio" name={`break-kind-${phase.id}`} aria-label="Pause in Minuten"
                                    checked={phase.breakKind === 'minutes'}
                                    onChange={() => updatePhase(phase.id, { breakKind: 'minutes' })} /><span>Dauer (Min.)</span></label>
                                  <label><input type="radio" name={`break-kind-${phase.id}`} aria-label="Pause bis"
                                    checked={phase.breakKind !== 'minutes'}
                                    onChange={() => {
                                      if (phase.breakKind === 'minutes') updatePhase(phase.id, { breakKind: 'until' });
                                    }} /><span>Bis Datum/Uhrzeit</span></label>
                                </div>
                                {tournamentMode === 'multi' && phase.breakKind !== 'minutes' && (
                                  <label className="break-phase-next-day"
                                    title="Die Pause beendet den aktuellen Spieltag. Datum und Uhrzeit bestimmen, wann der nächste Spieltag beginnt.">
                                    <input type="checkbox" checked={phase.breakKind === 'overnight'}
                                      onChange={(event) => updatePhase(phase.id,
                                        { breakKind: event.target.checked ? 'overnight' : 'until' })}/>
                                    <span>Als Spieltagsende planen</span>
                                  </label>
                                )}
                              </fieldset>
                              {(phase.breakKind === 'until' || phase.breakKind === 'overnight')
                                && plannedTimeline.warnings.filter((warning) => warning.phaseIndex === index).map((warning) => (
                                <p className="planned-schedule-phase-warning" role="alert" key={warning.message}>{warning.message}</p>
                              ))}
                              <div className="field break-phase-notes">
                                <div className="break-phase-note-heading">
                                  <label htmlFor={`phase-note-${phase.id}`}>Hinweis an Spieler (optional)
                                    <span className="pause-note-info" tabIndex={0} role="note"
                                      title="Diese Information wird im Turnierverlauf angezeigt."
                                      aria-label="Dieser Hinweis erscheint im Turnierverlauf.">i</span>
                                  </label>
                                </div>
                                <textarea id={`phase-note-${phase.id}`} rows={1} maxLength={600} value={phase.note}
                                  placeholder="z. B. Treffpunkt, Verpflegung oder organisatorische Hinweise"
                                  onChange={(event) => updatePhase(phase.id, { note: event.target.value })} />
                              </div>
                            </div>
                          ) : <div className="phase-settings-grid">
                            {index > 0 && isTerminalStage(phase.type) && (
                              <div className="field phase-entrant-choice field-wide">
                                <label>Weiterkommende Teilnehmer aus Phase {previousCompetitionPhaseNumber}</label>
                                <NumberChoice
                                  ariaLabel={`Weiterkommende Teilnehmer für Phase ${index + 1}`}
                                  value={phase.entrantCount}
                                  presets={knockoutEntrants}
                                  custom={phase.customEntrants}
                                  customMinimum={2}
                                  customMaximum={maximumPhaseEntrants}
                                  onPreset={(value) => updatePhaseEntrants(index, value, false)}
                                  onCustom={() => updatePhaseEntrants(index, phase.entrantCount, true)}
                                  onCustomValue={(value) => updatePhaseEntrants(index, value, true)}
                                />
                                <span className="field-hint">Maximal {maximumPhaseEntrants} Teilnehmer können aus der vorherigen Phase weiterkommen.</span>
                              </div>
                            )}

                            {index > 0 && !isTerminalStage(phase.type) && (
                              <div className="field">
                                <label htmlFor={`entrants-${phase.id}`}>Weiterkommende Teilnehmer aus Phase {previousCompetitionPhaseNumber}</label>
                                <BufferedNumberInput id={`entrants-${phase.id}`} min={phase.type === 'GROUPS' ? 4 : phase.type === 'SWISS' ? 3 : 2} max={maximumPhaseEntrants}
                                  value={phase.entrantCount} onCommit={(value) => updatePhaseEntrants(index, value)} />
                              </div>
                            )}

                            {index === 0 && (
                              <div className="phase-start-count">
                                <span className="field-hint">Startfeld</span>
                                <strong>{participantCount} Teilnehmer</strong>
                              </div>
                            )}

                            {phase.type === 'GROUPS' && (
                              <div className="field">
                                <label htmlFor={`groups-${phase.id}`}>Anzahl Gruppen</label>
                                <BufferedNumberInput id={`groups-${phase.id}`} min={2}
                                  max={Math.max(2, Math.floor(phase.entrantCount / 2))}
                                  value={Math.min(phase.groupCount, Math.max(2, Math.floor(phase.entrantCount / 2)))}
                                  onCommit={(value) => updatePhase(phase.id, { groupCount: value })} />
                              </div>
                            )}

                            {phase.type === 'SWISS' && (
                              <div className="field">
                                <label htmlFor={`swiss-rounds-${phase.id}`}>Runden</label>
                                <BufferedNumberInput id={`swiss-rounds-${phase.id}`} min={2}
                                  max={Math.max(2, phase.entrantCount - 1)}
                                  value={phase.swissRounds}
                                  onCommit={(value) => updatePhase(phase.id, { swissRounds: value })} />
                                {!isValidSwissRoundCount(phase.swissRounds, phase.entrantCount) &&
                                  <span className="field-error" role="alert">{phase.entrantCount < 3
                                    ? 'Für das Schweizer System sind mindestens 3 Teilnehmer erforderlich.'
                                    : `Für ${phase.entrantCount} Teilnehmer sind 2 bis ${phase.entrantCount - 1} Schweizer Runden möglich.`}</span>}
                              </div>
                            )}

                            {phase.type !== 'KNOCKOUT' && !timedSport && (
                              <div className="field phase-bestof">
                                <label htmlFor={`best-of-${phase.id}`}>Best-of</label>
                                <select
                                  id={`best-of-${phase.id}`}
                                  value={phase.bestOf}
                                  onChange={(event) => updatePhase(phase.id, { bestOf: Number(event.target.value) })}
                                >
                                  {bestOfOptions.map((bestOf) => <option key={bestOf} value={bestOf}>Best-of-{bestOf}</option>)}
                                </select>
                              </div>
                            )}
                          </div>}

                          {phase.type === 'KNOCKOUT' && !timedSport && (
                            <div className="knockout-round-settings">
                              <div className="knockout-round-head">
                                <strong>Best-of je K.-o.-Runde</strong>
                                <span className="muted">Freilose bei nicht voller Zweierpotenz werden vom Bracket berücksichtigt.</span>
                              </div>
                              <div className="knockout-round-grid">
                                {knockoutRounds.map((roundLabel, roundIndex) => (
                                  <div className="field" key={`${phase.id}-${roundLabel}-${roundIndex}`}>
                                    <label htmlFor={`ko-bestof-${phase.id}-${roundIndex}`}>{roundLabel}</label>
                                    <select
                                      id={`ko-bestof-${phase.id}-${roundIndex}`}
                                      value={phase.knockoutBestOf[roundIndex] ?? phase.bestOf}
                                      onChange={(event) => updateKnockoutRoundBestOf(phase, roundIndex, Number(event.target.value))}
                                    >
                                      {bestOfOptions.map((bestOf) => <option key={bestOf} value={bestOf}>Best-of-{bestOf}</option>)}
                                    </select>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                          </div>}
                          {isExpanded && tournamentMode === 'multi' && phase.type !== 'BREAK'
                            && inlineBreakExpanded && (
                            <PlayingDayPausePlanner
                              phaseId={phase.id} phaseIndex={index} roundCount={dayRoundCount}
                              scheduledStart={scheduledStart} phaseStart={plannedPhaseStart ?? scheduledStart}
                              timeline={plannedTimeline} dayBreaks={phase.dayBreaks}
                              pauses={[
                                ...(inlineBreakActive ? [{
                                  source: 'legacy' as const, index: -1, afterRound: phase.inlineBreakAfterRound,
                                  kind: phase.inlineBreakKind, minutes: phase.inlineBreakMinutes,
                                  until: phase.inlineBreakUntil, untilDate: phase.inlineBreakUntilDate,
                                }] : []),
                                ...phase.extraInlineBreaks.map((pause, position) => ({
                                  ...pause, source: 'extra' as const, index: position,
                                })),
                              ]}
                              maximumDaysReached={configuredPlayingDays(phaseDrafts) >= 14}
                              maximumScheduleReached={countCreationScheduleEntries(phaseDrafts, awardsEnabled) + 2 > MAX_CREATION_SCHEDULE_ENTRIES}
                              onDayEndChange={(dayIndex, round) => {
                                const previous = phase.dayBreaks[dayIndex];
                                const minimumDate = earliestRoundContinuationDate(
                                  scheduledStart, phaseScheduleProposals, index, round);
                                const changed = previous
                                  ? proposePlayingDayMove(phase.dayBreaks, previous.afterRound, round,
                                    (plannedPhaseStart ?? scheduledStart).slice(0, 10), minimumDate)
                                  : proposePlayingDayInsertion(phase.dayBreaks, round,
                                    (plannedPhaseStart ?? scheduledStart).slice(0, 10), '09:00', minimumDate);
                                if (changed.shifted.length) {
                                  setPendingDayInsertion({ phaseId: phase.id, nextBreaks: changed.dayBreaks,
                                    shifted: changed.shifted, operation: previous ? 'move' : 'insert' });
                                } else updatePhase(phase.id, { dayBreaks: changed.dayBreaks });
                              }}
                              onDayRemove={(boundaryIndex) => updatePhase(phase.id, {
                                dayBreaks: phase.dayBreaks.filter((_, position) => position !== boundaryIndex),
                              }, true)}
                              onDayChange={(boundaryIndex, patch) => updatePhase(phase.id, {
                                dayBreaks: phase.dayBreaks.map((boundary, position) =>
                                  position === boundaryIndex ? { ...boundary, ...patch } : boundary),
                              })}
                              onAddPause={(afterRound) => updatePhase(phase.id, {
                                extraInlineBreaks: [...phase.extraInlineBreaks,
                                  { afterRound, kind: 'minutes', minutes: 15, until: '13:00', untilDate: '' }],
                              })}
                              onPauseChange={(pause, patch) => {
                                if (pause.source === 'legacy') {
                                  updatePhase(phase.id, {
                                    ...(patch.afterRound !== undefined ? { inlineBreakAfterRound: patch.afterRound } : {}),
                                    ...(patch.kind ? { inlineBreakKind: patch.kind } : {}),
                                    ...(patch.minutes !== undefined ? { inlineBreakMinutes: patch.minutes } : {}),
                                    ...(patch.until !== undefined ? { inlineBreakUntil: patch.until } : {}),
                                    ...(patch.untilDate !== undefined ? { inlineBreakUntilDate: patch.untilDate } : {}),
                                  });
                                } else updatePhase(phase.id, {
                                  extraInlineBreaks: phase.extraInlineBreaks.map((item, position) =>
                                    position === pause.index ? { ...item, ...patch } : item),
                                });
                              }}
                              onPauseRemove={(pause) => {
                                if (pause.source === 'legacy') updatePhase(phase.id, { inlineBreakAfterRound: 0 }, true);
                                else updatePhase(phase.id, {
                                  extraInlineBreaks: phase.extraInlineBreaks.filter((_, position) => position !== pause.index),
                                }, true);
                              }}
                            />
                          )}
                          {isExpanded && invalidInlineBreak && (
                            <div className="phase-review-acknowledgement" role="alert">
                              <span>Die bisherige Zwischenpause nach Runde {phase.inlineBreakAfterRound} ist nicht mehr möglich:
                                Diese Phase hat keine entsprechende Rundengrenze mehr. Entferne die Pause, um den Plan wieder gültig zu machen.</span>
                              <button type="button" className="btn small danger-outline"
                                onClick={() => updatePhase(phase.id, { inlineBreakAfterRound: 0 }, true)}>
                                Ungültige Zwischenpause entfernen
                              </button>
                            </div>
                          )}
                          {isExpanded && tournamentMode === 'single' && inlineBreakActive && (
                            <section
                              className={`phase-inline-break phase-inline-break-card ${inlineBreakExpanded ? 'is-expanded' : 'is-collapsed'}`}
                              aria-label={`Zwischenpause nach Runde ${phase.inlineBreakAfterRound}`}
                              onClick={(event) => {
                                event.stopPropagation();
                                if ((event.target as HTMLElement).closest('button, input, select, textarea, label, a, .phase-inline-break-settings')) return;
                                setExpandedInlineBreakIds((current) => current.includes(phase.id)
                                  ? current.filter((id) => id !== phase.id) : [...current, phase.id]);
                              }}
                            >
                              <button
                                type="button"
                                className="phase-inline-break-header"
                                aria-expanded={inlineBreakExpanded}
                                aria-controls={`inline-break-settings-${phase.id}`}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  setExpandedInlineBreakIds((current) => current.includes(phase.id)
                                    ? current.filter((id) => id !== phase.id) : [...current, phase.id]);
                                }}
                              >
                                <span className="phase-inline-break-title">Zwischenpause nach Runde {phase.inlineBreakAfterRound} {phase.inlineBreakKind === 'minutes'
                                  ? `für ${phase.inlineBreakMinutes} Minuten`
                                  : `bis ${phase.inlineBreakUntil} Uhr`}</span>
                                <span className="phase-inline-break-summary">
                                  <span className="phase-quick-tag phase-quick-tag-time">Runde endet ca. {estimatedInlinePauseStart}</span>
                                </span>
                                <span className="phase-inline-break-chevron" aria-hidden="true">{inlineBreakExpanded ? '▴' : '▾'}</span>
                              </button>
                              {inlineBreakExpanded && (
                                <div id={`inline-break-settings-${phase.id}`} className="phase-inline-break-settings">
                                  <div className="break-phase-fields">
                                    <div className="break-phase-inputs">
                                      <label className="field phase-inline-round-select">Unterbrechung nach
                                        <select value={Math.min(phase.inlineBreakAfterRound, inlineBreakRounds - 1)}
                                          onChange={(event) => updatePhase(phase.id, { inlineBreakAfterRound: Number(event.target.value) })}>
                                          {Array.from({ length: inlineBreakRounds - 1 }, (_, round) => round + 1)
                                            .filter((round) => round === phase.inlineBreakAfterRound
                                              || !phase.dayBreaks.some((item) => item.afterRound === round))
                                            .map((round) => <option key={round} value={round}>Runde {round}</option>)}
                                        </select>
                                      </label>
                                      {phase.inlineBreakKind === 'minutes' ? (
                                        <div className="field phase-pause-minutes">
                                          <label htmlFor={`inline-break-minutes-${phase.id}`}>Dauer in Minuten</label>
                                          <RecommendationNumberStepper id={`inline-break-minutes-${phase.id}`}
                                            label="Zwischenpausendauer in Minuten" min={1} max={1440} value={phase.inlineBreakMinutes}
                                            onChange={(value) => updatePhase(phase.id, { inlineBreakMinutes: value })}/>
                                        </div>
                                      ) : (
                                        <div className="break-phase-datetime-fields">
                                          <label className="field">Pause bis (Datum)
                                            <CalendarDatePicker id={`inline-break-date-${phase.id}`} label="Zwischenpausendatum"
                                              value={phase.inlineBreakUntilDate || (plannedInlinePause ?? scheduledStart).slice(0, 10)}
                                              minDate={(plannedInlinePause ?? scheduledStart).slice(0, 10)}
                                              onChange={(date) => updatePhase(phase.id, { inlineBreakUntilDate: date })} />
                                          </label>
                                          <label className="field">Pause bis (Uhrzeit)
                                            <ClockTimePicker id={`inline-break-time-${phase.id}`} label="Zwischenpause bis"
                                              value={phase.inlineBreakUntil} onChange={(time) => updatePhase(phase.id, { inlineBreakUntil: time })} />
                                          </label>
                                        </div>
                                      )}
                                      {phase.inlineBreakKind === 'until' && (
                                        <p className="field-hint break-phase-time-hint">
                                          Die geplante Uhrzeit sollte nach dem Rundenende liegen. Die Turnierleitung gibt die Fortsetzung frei.
                                        </p>
                                      )}
                                    </div>
                                    <fieldset className="break-phase-choice break-phase-choice-segmented">
                                      <legend>Art der Unterbrechung</legend>
                                      <div className="break-phase-choice-options">
                                        <label><input type="radio" name={`inline-break-kind-${phase.id}`} aria-label="Pause in Minuten"
                                          checked={phase.inlineBreakKind === 'minutes'}
                                          onChange={() => updatePhase(phase.id, { inlineBreakKind: 'minutes' })} /><span>Dauer (Min.)</span></label>
                                        <label><input type="radio" name={`inline-break-kind-${phase.id}`} aria-label="Pause bis"
                                          checked={phase.inlineBreakKind === 'until'}
                                          onChange={() => updatePhase(phase.id, { inlineBreakKind: 'until' })} /><span>Bis Datum/Uhrzeit</span></label>
                                      </div>
                                    </fieldset>
                                    {plannedTimeline.warnings.filter((warning) => warning.phaseIndex === index).map((warning) =>
                                      <p key={warning.message} className="planned-schedule-phase-warning" role="alert">{warning.message}</p>)}
                                  </div>
                                </div>
                              )}
                            </section>
                          )}
                        </article>
                        </div>
                        {(index < phaseDrafts.length - 1 || !isTerminalStage(phase.type)) && (
                          <div className="phase-insert-bar">
                            <button type="button" className="phase-insert-trigger"
                              aria-expanded={phaseInsertIndex === index + 1}
                              onClick={() => setPhaseInsertIndex((current) => current === index + 1 ? null : index + 1)}>
                              + {index < phaseDrafts.length - 1 ? 'weitere Phase hier einfügen' : 'nächste Phase hinzufügen'}
                            </button>
                            {phaseInsertIndex === index + 1 && (
                              <div className="phase-insert-options" role="group" aria-label={`Phase nach Phase ${index + 1} hinzufügen`}>
                                {tournamentSystemOptions.map((system) => (
                                  <button key={system.id} className="btn small" type="button"
                                    disabled={(isTerminalStage(system.stageType) && index + 1 !== phaseDrafts.length)
                                     || (system.stageType === 'GROUPS' && phase.entrantCount < 4)
                                     || (system.stageType === 'SWISS' && phase.entrantCount < 3)}
                                    onClick={() => insertPhase(index + 1, system.stageType)}>+ {system.label}</button>
                                ))}
                                {index + 1 < phaseDrafts.length && phase.type !== 'BREAK' && phaseDrafts[index + 1]?.type !== 'BREAK' && (
                                  <>
                                    <button className="btn small" type="button" onClick={() => insertPhase(index + 1, 'BREAK')}>+ Pause / Spieltagsende</button>
                                  </>
                                )}
                                <button className="btn small" type="button" onClick={() => setPhaseInsertIndex(null)}>Abbrechen</button>
                              </div>
                            )}
                          </div>
                        )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>


            </div>
          </section>
        )}

        {step === 5 && (
          <section className="schedule-wizard-step">
            <div className="creation-review-heading">
              <div>
                <h2>Zusammenfassung</h2>
                {!legacyTest && <small className="creation-storage-selector">{cloud?'Automatischer Abgleich mit deinem Konto':'Auf diesem Gerät gespeichert'}</small>}
              </div>
              <div className="creation-review-toolbar">
                <div className="creation-review-final-actions">
                  <button className="btn" type="button" onClick={goBack}>← Zurück</button>
                  <button className="btn primary wizard-create-button" type="button" onClick={() => { void submitTournament(); }}
                    title={!canCreate ? 'Die nachfolgenden Erstellungshindernisse müssen zuerst behoben werden.' : undefined}
                    disabled={!canCreate || scheduleIssues.length > 0 || submittingTournament || Boolean(createdTournamentWithDraftNotice) || (onlineCreation && !session)}>Turnier erstellen</button>
                </div>
              </div>
            </div>
            <div className={legacyTest?"creation-storage-selector":"ep-creation-status"}>
              {!legacyTest?null:<>
              <div className="creation-storage-row">
                <span className="creation-storage-label">Speicherort</span>
                <div className="creation-storage-options" role="group" aria-label="Speicherort" aria-describedby="creation-storage-hint">
                  <button type="button" className="btn small" aria-pressed={!onlineCreation} disabled={!!creationEventId||submittingTournament || Boolean(onlineAttempt.current)} onClick={() => setOnlineCreation(false)}>Lokal</button>
                  <button type="button" className="btn small" aria-pressed={onlineCreation} disabled={!!creationEventId||submittingTournament || Boolean(onlineAttempt.current)} onClick={() => {setOnlineCreation(true)}}>Online (Testbetrieb)</button>
                </div>
                <p id="creation-storage-hint" className="creation-storage-hint">{onlineCreation ? 'Privat in Supabase · Internetverbindung erforderlich' : 'Nur in diesem Browser gespeichert'}</p>
              </div>
              {onlineAttempt.current && !submittingTournament && <div className="callout"><p>Eine frühere Online-Erstellung wurde noch nicht bestätigt. Prüfe die ursprüngliche Anfrage, ohne ein zweites Turnier anzulegen.</p><button type="button" className="btn primary" onClick={() => void retryOnlineCreation()}>Ursprüngliche Speicherung erneut versuchen</button></div>}
              {onlineCreation && !session && <p className="creation-storage-login" role="status">Bitte zuerst in einem anderen Tab <a href="#/login" target="_blank" rel="noopener noreferrer">anmelden</a>. Der Entwurf bleibt erhalten.</p>}
            </>}
            </div>
            {minimumMatchesShortfall > 0 && (
              <div className="wizard-review-check" role="status">
                <strong>Mindestspielzahl nicht erreicht</strong>
                <p>Die erste Phase garantiert nur {actualMinimumMatches} tatsächlich gespielte Begegnungen pro Teilnehmer, gewünscht sind {minimumMatches}. Freilose zählen nicht als Spiele.</p>
              </div>
            )}
            {!canCreate && (
              <div className="wizard-schedule-errors" role="alert">
                <strong>Erstellung noch nicht möglich – bitte diese Angaben korrigieren:</strong>
                <ul>{creationBlockers.map((issue) => <li key={issue}>{issue}</li>)}</ul>
                <div className="actions">
                  {(!basicsValid || !venueLayoutValid) && <button type="button" className="btn small" onClick={() => navigateToStep(1)}>Grunddaten korrigieren</button>}
                  {!participantsValid && <button type="button" className="btn small" onClick={() => navigateToStep(2)}>Teilnehmer korrigieren</button>}
                  {(centralCreationIssues.length > 0 || !phaseConfigurationValid || !phaseEntrantsValid || !overnightDatesValid
                    || reviewRequiredPhaseIds.length > 0 || scheduleIssues.length > 0)
                    && <button type="button" className="btn small" onClick={() => navigateToStep(4)}>Phasen und Pausen korrigieren</button>}
                </div>
              </div>
            )}
            {phaseLimitError && <p className="field-error" role="alert">{phaseLimitError}</p>}

            <div className="creation-review-overview" aria-label="Turnierdaten im Überblick">
              <div className="creation-review-identity">
                <span>Dein Turnier</span>
                <strong>{name.trim() || 'Turniername offen'}</strong>
                <small>{sportOptions.find((option) => option.id === sport)?.label ?? 'Sportart offen'} · {disciplineLabel(discipline)}</small>
              </div>
              <dl className="ep-metrics"><div><dt>Teilnehmer</dt><dd>{participantCount} {discipline === 'TEAMS' ? 'Mannschaften' : discipline === 'DOUBLES' ? 'Doppel' : 'Spieler'}</dd></div><div><dt>Geplante Spiele</dt><dd>{phaseEstimates.reduce((total, estimate) => total + estimate.estimatedMatches, 0)}</dd></div><div><dt>{venue.plural}</dt><dd>{tables}</dd></div><div><dt>Dauer inkl. Pausen</dt><dd>{formatDuration(estimatedTournamentDurationMinutes)}</dd></div></dl>
              <dl className="creation-review-facts">
                <div><dt>Hallenlayout</dt><dd>{venueLayoutEnabled ? 'Individueller Plan' : 'Automatische Nummerierung'}</dd></div>
                {timedSport && <div><dt>Wechselpuffer</dt><dd>{breakMinutes} Min. pro Spielfläche</dd></div>}
                <div><dt>Mindestspiele</dt><dd>{minimumMatches} pro Teilnehmer</dd></div>
                <div><dt>Turniermodus</dt><dd>{tournamentMode === 'multi' ? `Mehrtägig · ${plannedDays} Spieltage` : 'Eintägig'}</dd></div>
                {timedSport && <div><dt>Spielzeit je Begegnung</dt><dd>{matchDurationMinutes} Min.</dd></div>}
                <div><dt>Turnierphasen</dt><dd>{phaseDrafts.filter((phase) => phase.type !== 'BREAK').length} Wettkampfphasen · {phaseDrafts.filter((phase) => phase.type === 'BREAK').length} {phaseDrafts.filter((phase) => phase.type === 'BREAK').length === 1 ? 'Pause' : 'Pausen'}</dd></div>
              </dl>
              <div className="creation-review-timing">
                <div><span>Geplante Spieltage</span><strong>{configuredPlayingDays(phaseDrafts)} von {tournamentMode === 'multi' ? plannedDays : 1}</strong></div>
                <div><span>Voraussichtliche Spielzeit</span><strong>ca. {formatDuration(estimatedPlayingMinutes)}</strong></div>
                <div><span>Geplante Unterbrechungen</span><strong>{formatDuration(estimatedBreakMinutes)}</strong></div>
              </div>
              <div className="ep-axis"><div><span>Geplanter Beginn</span><strong>{isValidLocalDateTime(scheduledStart) ? formatPlannedDateTime(scheduledStart) : 'Noch offen'}</strong></div><div><span>Aktive Turnierdauer inkl. Pausen</span><strong>{formatDuration(estimatedTournamentDurationMinutes)}</strong></div><div><span>Voraussichtliches Ende</span><strong>{plannedTimeline.estimatedEnd ? formatPlannedDateTime(plannedTimeline.estimatedEnd) : 'Noch offen'}</strong></div></div>
            </div>
            <PlannedScheduleEditor
              scheduledStart={scheduledStart}
              timeline={plannedTimeline}
              phaseSummaries={phaseDrafts.map((_, index) => formatPhaseOverview(phaseDrafts, index, discipline, !timedSport))}
              awardsEnabled={awardsEnabled}
              awardsAt={awardsAt}
              onToggleAwards={(enabled) => {
                if (enabled && countCreationScheduleEntries(phaseDrafts, true) > MAX_CREATION_SCHEDULE_ENTRIES) {
                  setPhaseLimitError(`Die Siegerehrung würde die Grenze von ${MAX_CREATION_SCHEDULE_ENTRIES} Zeitplaneinträgen überschreiten.`);
                  return;
                }
                setPhaseLimitError('');
                setAwardsEnabled(enabled);
                setAwardsAtOverride(null);
              }}
              onAwardsAtChange={setAwardsAtOverride}
            />
            {creationError && <div className="wizard-schedule-errors" role="alert"><strong>Speichern fehlgeschlagen:</strong> {creationError}</div>}
          </section>
        )}
      </div>

      {prestart && <section className="prestart-phase-save-panel" aria-label="Vorstart-Planung übernehmen">
        <PlannedScheduleEditor
          scheduledStart={scheduledStart} timeline={plannedTimeline}
          phaseSummaries={phaseDrafts.map((_, index) => formatPhaseOverview(phaseDrafts, index, discipline, !timedSport))}
          awardsEnabled={false} awardsAt={plannedTimeline.estimatedEnd}
          showCeremony={false} onToggleAwards={() => {}} onAwardsAtChange={() => {}} />
        {prestartIssues.length > 0 && <div className="prestart-editor-errors" role="alert">
          <strong>Bitte vor dem Speichern korrigieren:</strong>
          <ul>{prestartIssues.map((issue, index) => <li key={index}>{issue}</li>)}</ul>
        </div>}
        {(() => {
          const ceremony = prestart.tournament.plannedSchedule?.find((item) => item.id === 'award-ceremony');
          return ceremony && !ceremony.autoTime
            ? <div className="callout">
                <p>Manuell geplante Siegerehrung: {formatPlannedDateTime(ceremony.at)}. Sie wird nicht ohne Bestätigung verschoben.</p>
                <div className="actions">
                  <label>Datum<input type="date" value={prestartCeremonyAt.slice(0, 10)}
                    onChange={(event) => setPrestartCeremonyAt(event.target.value + 'T' + (prestartCeremonyAt.slice(11, 16) || '12:00'))} /></label>
                  <label>Uhrzeit<input type="time" value={prestartCeremonyAt.slice(11, 16)}
                    onChange={(event) => setPrestartCeremonyAt(prestartCeremonyAt.slice(0, 10) + 'T' + event.target.value)} /></label>
                  <button className="btn small" type="button"
                    onClick={() => setPrestartCeremonyAt(plannedTimeline.estimatedEnd)}>Auf neues Turnierende setzen</button>
                </div>
              </div>
            : null;
        })()}
        <p className="muted">Beim Speichern werden die bisherigen Vorstart-Auslosungen neu erstellt. Teilnehmer, Codes und Rückzüge bleiben erhalten.</p>
        {prestartSaveError && <p role="alert" className="field-error">{prestartSaveError}</p>}

        {prestartActions}
      </section>}
      {!prestart && step !== 5 && <div className="wizard-sidebar-column">
      <aside className="wizard-side-summary" aria-label="Aktuelle Einstellungen">
        <div className="wizard-side-summary-heading">
          <div>
            <h2>Dein Turnier</h2>
          </div>
          <span className="wizard-side-step">{step}/5</span>
        </div>
        <div className="wizard-side-facts">
          <div className="wizard-side-fact wizard-side-basic-fields">
            <span>Grunddaten</span>
            {[
              ['name','Turniername',name.trim()||'Noch kein Name'],
              ['tournament-date','Datum',scheduledDate||'Noch offen'],
              ['tournament-start-time','Beginn',scheduledTime+' Uhr'],
              ['sport','Sportart',sportOptions.find(item=>item.id===sport)?.label??'Auswählen'],
              ['discipline','Wettbewerbsart',sport?disciplineLabel(discipline):'Noch offen'],
              ['wizard-surface-count','Spielflächen',tables+' '+venue.plural],
              ['wizard-venue-layout','Hallenlayout',venueLayoutEnabled?venueLayout.columns+' × '+venueLayout.rows:'Standardlayout'],
              ['wizard-game-settings','Spieldaten','Mindestens '+minimumMatches+' Spiele'],
            ].map(([id,label,value])=><button type="button" className="wizard-summary-field" key={id} onClick={()=>editSummaryField(id)}><span><small>{label}</small><strong>{value}</strong></span><span aria-hidden="true">↗</span></button>)}
          </div>
          <button type="button" className="wizard-side-fact" disabled={maxReachedStep < 2} onClick={() => navigateToStep(2)}>
            <span>Teilnehmer <span aria-hidden="true">{maxReachedStep>=2?'↗':'🔒'}</span></span>
            <strong>{participantCount} {discipline === 'TEAMS' ? 'Mannschaften' : discipline === 'SINGLES' ? 'Spieler' : 'Doppel'}</strong>
            <small>{participantsValid ? 'Teilnehmerliste vollständig' : 'Mindestens 2 vollständige Einträge erforderlich'}</small>
          </button>
          {!phaseDrafts.length&&<button type="button" className="wizard-side-fact" disabled={maxReachedStep < 3} onClick={() => navigateToStep(3)}>
            <span>Turnierform <span aria-hidden="true">{maxReachedStep>=3?'↗':'🔒'}</span></span>
            <strong>{phaseDrafts.length ? `${phaseDrafts.length} ${phaseDrafts.length === 1 ? 'Phase' : 'Phasen'} konfiguriert` : 'Noch keine Form gewählt'}</strong>
            <small>{selectedRecommendation ? recommendationPlanMatches ? 'Empfehlung übernommen – frei anpassbar'
                : recommendationStructureMatches ? 'Turnierstruktur stimmt – Zeitplan bitte überprüfen'
                  : 'Individuell angepasst – ursprüngliche Empfehlung weicht ab' : 'Individuelle Phasenauswahl'}</small>
          </button>}
        </div>
        <div className="wizard-side-phase-summary">
          <div className="wizard-side-phase-heading">
            <strong>Phasenplan</strong>
            {!!phaseDrafts.length&&maxReachedStep>=3&&<button type="button" className="wizard-side-link" onClick={()=>navigateToStep(3)}>System wählen</button>}
            {maxReachedStep >= 4 && <button className="wizard-side-link" type="button" onClick={() => navigateToStep(4)}>Bearbeiten</button>}
          </div>
          {phaseDrafts.length === 0
            ? <p className="muted">Noch keine Phasen eingestellt.</p>
            : <ol className="wizard-side-phase-list">
              {phaseDrafts.map((phase, index) => (
                <li key={phase.id}>
                  <span className="wizard-side-phase-index">{index + 1}</span>
                  <div>
                    <strong>{phase.label}</strong>
                    <small>{phase.type === 'BREAK'
                    ? phase.breakKind === 'overnight' ? `Spieltagsende · Fortsetzung ${formatPlannedDateTime(plannedTimeline.items.find((item) => item.id === `phase-${index + 2}`)?.at ?? '')}` : phase.breakKind === 'until' ? `Pause bis ${phase.breakUntil} Uhr` : `${phase.breakMinutes} Minuten`
                    : `${phase.type === 'GROUPS' ? `${phase.groupCount} Gruppen` : phase.type === 'SWISS' ? `${phase.swissRounds} Runden` : `${phase.entrantCount} Teilnehmer`} · ${phaseEstimates[index]?.estimatedMatches ?? 0} Spiele · ca. ${formatCompactDuration(phaseEstimates[index]?.estimatedDurationMinutes ?? 0)}`}</small>
                  </div>
                </li>
              ))}
            </ol>}
        </div>
        {maxReachedStep >= 5 && <button className="wizard-side-fact wizard-side-schedule" type="button" onClick={() => navigateToStep(5)}>
          <span>Zeitplan <span aria-hidden="true">↗</span></span>
          <strong>{phaseDrafts.length} Phasen automatisch geplant{awardsEnabled ? ' · mit Siegerehrung' : ''}</strong>
        </button>}
        <div className="wizard-side-duration">
          <span>Voraussichtliche Spielzeit</span>
          <strong>{phaseDrafts.length > 0 ? `ca. ${formatDuration(estimatedPlayingMinutes)}` : 'Noch offen'}</strong>
          {phaseDrafts.length > 0 && (
            <div className="wizard-side-duration-breakdown">
              <span>Geplante Pausen <strong>{formatDuration(estimatedBreakMinutes)}</strong></span>
              <span>Gesamtdauer <strong>{formatDuration(estimatedTournamentDurationMinutes)}</strong></span>
              {plannedTimeline.estimatedEnd && <span>Turnierende <strong>{formatPlannedDateTime(plannedTimeline.estimatedEnd)}</strong></span>}
            </div>
          )}
          {phaseDrafts.length > 0 && <small title="Unverbindliche Planung. Zusätzliche Verzögerungen bei der Rundenfreigabe sind nicht enthalten.">Prognose · {timedSport ? `${matchDurationMinutes} Min. je Spiel` : `${matchDurationMinutes} Min. je Satz`} ⓘ</small>}
          {plannedTimeline.warnings.length > 0 && <small>⚠ Die Pausenplanung enthält einen Zeitkonflikt, der vor Erstellung korrigiert werden muss.</small>}
        </div>
        {minimumMatchesShortfall > 0 && (
          <div className="wizard-side-minimum-warning" role="status" aria-label="Warnung zur Mindestspielzahl">
            <span className="wizard-side-minimum-warning-icon" aria-hidden="true">!</span>
            <div className="wizard-side-minimum-warning-content">
              <strong>Mindestspielzahl nicht erreicht</strong>
              <p>Garantiert <b>{actualMinimumMatches}</b> von gewünschten <b>{minimumMatches}</b> Spielen pro Teilnehmer.</p>
              <small>Freilose zählen nicht als gespielte Begegnungen.</small>
              {maxReachedStep >= 4 && (
                <button type="button" onClick={() => navigateToStep(4)}>Phasenplanung prüfen</button>
              )}
            </div>
          </div>
        )}
        {maxReachedStep >= 4 && !canCreate && (
          <div className="wizard-side-validation" role="status">
            <strong>Noch nicht bereit zur Erstellung</strong>
            {!basicsValid && <button type="button" onClick={() => navigateToStep(1)}>Grunddaten vervollständigen</button>}
            {!participantsValid && <button type="button" onClick={() => navigateToStep(2)}>Teilnehmer überprüfen</button>}
            
            {(!phaseConfigurationValid || !phaseEntrantsValid) && <button type="button" onClick={() => navigateToStep(4)}>Phasen prüfen</button>}
          </div>
        )}
        <p className="wizard-side-footnote">Grunddaten direkt anklicken. Weitere Schritte werden nach und nach freigeschaltet.</p>
      </aside>
      <div className="wizard-side-actions">
        {step === 2 && !participantsValid && (
          <span className="wizard-validation-message">
            {incompleteSavedParticipants > 0
              ? 'Alle gespeicherten Teilnehmer müssen vollständig sein.'
              : `Mindestens 2 ${discipline === 'TEAMS' ? 'Mannschaften' : discipline === 'SINGLES' ? 'Spieler' : 'Doppel'} für ein Turnier.`}
          </span>
        )}
        {step === 3 && <span className="muted wizard-optional-note">Eine Empfehlung ist optional.</span>}
        <div className="wizard-side-navigation">
          <button className="btn" type="button" onClick={goBack} disabled={step === 1}>← Zurück</button>
        <button className="btn primary wizard-continue-button" type="button" onClick={goNext} disabled={!canContinue}>{step === 4 ? 'Weiter zur Zusammenfassung →' : 'Weiter →'}</button>
        </div>
      </div>
      </div>}
      </div>
      </div>
      {confirmPrestartSave && prestart && <div className="prototype-modal-backdrop" role="presentation">
        <section className="prototype-modal" role="alertdialog" aria-modal="true" aria-labelledby="prestart-save-confirm-title">
          <h2 id="prestart-save-confirm-title">Phasenänderungen übernehmen?</h2>
          <div className="prestart-confirm-summary ep62-diff">
           {differences.map(change=><section key={change.id}><h3>{change.title}</h3>
            <table><thead><tr><th>Einstellung</th><th>Bisher</th><th>Neu</th></tr></thead>
            <tbody>{change.rows.map(([label,old,next])=><tr key={label}><th>{label}</th><td>{old}</td><td><strong>{next}</strong></td></tr>)}</tbody></table>
           </section>)}
          </div>
          <p className="callout">Die bisherige Auslosung wird zurückgesetzt. Teilnehmer, Codes und dokumentierte Rückzüge bleiben erhalten.</p>
          <div className="actions">
            <button type="button" className="btn primary" disabled={prestartSaveBusy} onClick={() => { void savePrestartPhases(); }}>
              {prestartSaveBusy ? 'Speichern …' : 'Änderungen übernehmen'}</button>
            <button type="button" className="btn" onClick={() => { setConfirmPrestartSave(false); prestartConfirmationSignature.current = null; }}>Weiter bearbeiten</button>
          </div>
        </section>
      </div>}
      {createdTournamentWithDraftNotice && <div className="prototype-modal-backdrop" role="presentation">
        <section className="prototype-modal" role="alertdialog" aria-modal="true" aria-labelledby="created-draft-notice-title">
          <h2 id="created-draft-notice-title">Turnier erstellt – Entwurf bleibt erhalten</h2>
          <p>{createdTournamentWithDraftNotice.message}</p>{createdTournamentWithDraftNotice.attachmentError&&<p role="alert">{createdTournamentWithDraftNotice.attachmentError}</p>}
          <p>Das neu erstellte Turnier wurde erfolgreich gespeichert. Du kannst es jetzt unabhängig vom weiterhin vorhandenen Entwurf verwalten.</p>
          <div className="actions">
            <button type="button" className="btn primary" onClick={() => creationEventUrl?navigate(creationEventUrl,{replace:true,state:createdTournamentWithDraftNotice.attachmentError?{attachmentError:createdTournamentWithDraftNotice.attachmentError}:undefined}):createdTournamentWithDraftNotice.online ? window.location.assign(onlineWorkspaceUrl(createdTournamentWithDraftNotice.id)) : navigate(`/tournaments/${createdTournamentWithDraftNotice.id}/control`, { replace: true })}>
              {creationEventUrl?'Zur Veranstaltung':'Zur Turnierleitung'}
            </button>
          </div>
        </section>
      </div>}
      {draftConflictOpen && savedDraftId && <div className="prototype-modal-backdrop" role="presentation">
        <section className="prototype-modal" role="alertdialog" aria-modal="true" aria-labelledby="draft-conflict-title">
          <h2 id="draft-conflict-title">Dieser Entwurf wurde zwischenzeitlich geändert</h2>
          <p>Ein anderer Browser-Tab hat diesen Entwurf bereits gespeichert oder gelöscht. Deine aktuelle Bearbeitung bleibt erhalten und wird nicht automatisch überschrieben.</p>
          <div className="actions">
            <button className="btn primary" type="button" onClick={() => { setDraftConflictOpen(false); saveNamedDraft(true); }}>Meine Fassung als Kopie speichern</button>
            <button className="btn" type="button" onClick={() => {
              clearCreationDraft(window.sessionStorage, sessionDraftKey);
              try { window.sessionStorage.removeItem(`${sessionDraftKey}:base-revision`); } catch { /* ignored */ }
              void clearCreationRecoveryAtomic(recoveryKey).finally(() => window.location.reload());
            }}>Aktuellen Speicherstand laden</button>
            <button className="btn" type="button" onClick={() => setDraftConflictOpen(false)}>Weiter bearbeiten</button>
          </div>
        </section>
      </div>}
      {recoveryChoiceOpen && savedDraftId && <div className="prototype-modal-backdrop" role="presentation">
        <section className="prototype-modal" role="alertdialog" aria-modal="true" aria-labelledby="draft-recovery-title">
          <h2 id="draft-recovery-title">Ungespeicherte Änderungen gefunden</h2>
          <p>Für diesen Entwurf existiert eine neuere Bearbeitungsfassung in diesem Browser-Tab. Du kannst sie wiederherstellen oder stattdessen den zuletzt ausdrücklich gespeicherten Stand laden.</p>
          <div className="actions">
            <button className="btn primary" type="button" onClick={() => setRecoveryChoiceOpen(false)}>Ungespeicherte Änderungen wiederherstellen</button>
            <button className="btn" type="button" onClick={() => {
              clearCreationDraft(window.sessionStorage, sessionDraftKey);
              try { window.sessionStorage.removeItem(`${sessionDraftKey}:base-revision`); } catch { /* ignored */ }
              void clearCreationRecoveryAtomic(recoveryKey).finally(() => window.location.reload());
            }}>Gespeicherten Stand laden</button>
          </div>
        </section>
      </div>}
      {overwriteTournamentId && <div className="prototype-modal-backdrop" role="presentation">
        <section className="prototype-modal" role="alertdialog" aria-modal="true" aria-labelledby="overwrite-tournament-title">
          <h2 id="overwrite-tournament-title">Vorhandenes Turnier überschreiben?</h2>
          <p>Ein noch nicht gestartetes Turnier mit dem Namen „{name.trim()}“ ist bereits gespeichert. Beim Überschreiben wird das alte Turnier durch ein <strong>neues Turnier mit neuer Kennung</strong> ersetzt.</p>
          <p>Die alte Teilnehmerliste, individuell vergebenen Spielercodes, Auslosungen, gespeicherten Vorstart-Einstellungen und der bisherige Direktlink werden dabei nicht übernommen. Alte lokale Turnierdaten werden bereinigt. Andere Turniere bleiben unverändert.</p>
          <div className="actions">
            <button className="btn danger" type="button" onClick={() => {
              const id = overwriteTournamentId;
              setOverwriteTournamentId(null);
              submitTournament(id);
            }}>Vorhandenes Turnier überschreiben</button>
            <button className="btn" type="button" onClick={() => setOverwriteTournamentId(null)}>Abbrechen</button>
          </div>
        </section>
      </div>}
      {confirmPrestartDiscard && prestart && <div className="prototype-modal-backdrop" role="presentation">
        <section className="prototype-modal" role="alertdialog" aria-modal="true" aria-label="Ungespeicherte Phasenänderungen">
          <h2>Ungespeicherte Phasenänderungen verwerfen?</h2>
          <p>Die Einstellungen bleiben beim Wechsel zwischen den Turnierleitungs-Tabs erhalten. Beim Schließen ohne Speichern gehen sie jedoch verloren.</p>
          <div className="actions">
            <button className="btn danger" type="button" onClick={discardPrestartEditing}>Änderungen verwerfen</button>
            <button className="btn" type="button" onClick={() => setConfirmPrestartDiscard(false)}>Weiter bearbeiten</button>
          </div>
        </section>
      </div>}
      {qualificationRulePhaseId && (() => {
        const phaseIndex = phaseDrafts.findIndex((phase) => phase.id === qualificationRulePhaseId);
        const previous = phaseDrafts.slice(0, phaseIndex).reverse().find((phase) => phase.type !== 'BREAK');
        const current = phaseDrafts[phaseIndex];
        if (!previous || previous.type !== 'GROUPS' || !current) return null;
        return (
          <QualificationRuleDialog
            groupCount={previous.groupCount} groupEntrants={previous.entrantCount}
            qualifiers={current.entrantCount}
            recommended={recommendedEqualGroupQualifiers(previous.entrantCount, previous.groupCount, current.entrantCount)}
            onCancel={() => setQualificationRulePhaseId(null)}
            onApply={(count) => { updatePhaseEntrants(phaseIndex, count); setQualificationRulePhaseId(null); }}
          />
        );
      })()}
      {(pendingStepNavigation || pendingParticipantAction) && (
        <UnsavedParticipantDialog
          onStay={() => { setPendingStepNavigation(null); setPendingParticipantAction(null); }}
          onDiscard={() => {
            const requested = pendingStepNavigation;
            const action = pendingParticipantAction;
            setPendingStepNavigation(null);
            setPendingParticipantAction(null);
            resetParticipantEditor();
            if (requested) applyStepNavigation(requested.target, requested.focusDate, requested.advance);
            else if (action?.kind === 'edit') {
              const participant = participants.find((entry) => entry.id === action.id);
              if (participant) openParticipantEditor(participant);
            } else if (action?.kind === 'test-players') generateTestParticipants();
          }}
        />
      )}
      {pendingDeleteParticipantId && (
        <div className="sport-change-backdrop" role="presentation">
          <section className="sport-change-dialog" role="alertdialog" aria-modal="true"
            aria-label="Ungespeicherte Teilnehmeränderungen verwerfen?">
            <h2>Bearbeitung und Teilnehmer löschen?</h2>
            <p>Die Änderungen im gerade geöffneten Teilnehmereditor sind noch nicht gespeichert. Beim Löschen würden auch diese Eingaben verloren gehen.</p>
            <div className="sport-change-dialog-actions">
              <button className="btn" type="button" autoFocus onClick={() => setPendingDeleteParticipantId(null)}>Bearbeitung fortsetzen</button>
              <button className="btn danger" type="button" onClick={() => {
                const id = pendingDeleteParticipantId;
                setPendingDeleteParticipantId(null);
                removeParticipant(id, true);
              }}>Ungespeicherte Änderungen verwerfen und löschen</button>
            </div>
          </section>
        </div>
      )}
      {pendingBulkUndoConflict && (
        <div className="sport-change-backdrop" role="presentation">
          <section className="sport-change-dialog" role="alertdialog" aria-modal="true"
            aria-label="Gesamte Teilnehmerbereinigung mit Phasen zurücksetzen?">
            <h2>Turnierplanung seit der Bereinigung geändert</h2>
            <p>Die vollständige Wiederherstellung setzt die Teilnehmerliste, alle Phasen und ihre Prüfmarkierungen zurück. Neuere Änderungen gehen dabei verloren.</p>
            <div className="sport-change-dialog-actions">
              <button className="btn" type="button" autoFocus onClick={() => setPendingBulkUndoConflict(false)}>Aktuellen Stand behalten</button>
              <button className="btn danger" type="button" onClick={() => undoBulkCleanup(true)}>Teilnehmer und Phasen wiederherstellen</button>
            </div>
          </section>
        </div>
      )}
      {pendingUndoConflict && (
        <div className="sport-change-backdrop" role="presentation">
          <section className="sport-change-dialog" role="alertdialog" aria-modal="true"
            aria-label="Geänderte Turnierplanung zurücksetzen?">
            <h2>Turnierplanung wurde seit der Löschung geändert</h2>
            <p>„Rückgängig“ stellt Teilnehmerliste und Phasen gemeinsam wieder her. Du hast inzwischen weitere Änderungen vorgenommen. Wenn du fortfährst, werden auch diese neueren Änderungen zurückgesetzt.</p>
            <div className="sport-change-dialog-actions">
              <button className="btn" type="button" autoFocus onClick={() => setPendingUndoConflict(false)}>Aktuellen Stand behalten</button>
              <button className="btn danger" type="button" onClick={() => undoRemoveParticipant(true)}>Teilnehmer und Phasen wiederherstellen</button>
            </div>
          </section>
        </div>
      )}
      {pendingPhaseRemoval && (() => {
        const index = phaseDrafts.findIndex((phase) => phase.id === pendingPhaseRemoval);
        const before = phaseDrafts[index - 1];
        const after = phaseDrafts[index + 1];
        const pauses = [before, after].filter((phase): phase is PhaseDraft =>
          Boolean(phase && phase.type === 'BREAK'));
        return (
          <div className="sport-change-backdrop" role="presentation">
            <section className="sport-change-dialog phase-replacement-dialog" role="alertdialog" aria-modal="true"
              aria-label="Benachbarte Pause beim Entfernen berücksichtigen?">
              <h2>Welche Pause soll erhalten bleiben?</h2>
              <p>Beim Löschen von „{phaseDrafts[index]?.label}“ würden Pausen unmittelbar aufeinanderfolgen oder am Anfang beziehungsweise Ende stehen. Wähle ausdrücklich, welche benachbarte Pause zusätzlich entfernt werden soll.</p>
              <ul className="wizard-confirm-details">{pauses.map((phase) =>
                <li key={phase.id}>„{phase.label}“{phase.note ? ` · ${phase.note}` : ''}
                  {phase.breakKind === 'until' ? ` · bis ${phase.breakUntil} Uhr`
                    : phase.breakKind === 'overnight' ? ` · Spieltagsende bis ${phase.nextDayDate} ${phase.nextDayStart}`
                      : ` · ${phase.breakMinutes} Minuten`}</li>)}</ul>
              <div className="sport-change-dialog-actions">
                <button className="btn" type="button" autoFocus onClick={() => setPendingPhaseRemoval(null)}>Nicht löschen</button>
                {pauses.map((phase) => <button key={phase.id} type="button" className="btn danger-outline"
                  onClick={() => removePhase(pendingPhaseRemoval, phase.id, true)}>„{phase.label}“ zusätzlich entfernen</button>)}
              </div>
            </section>
          </div>
        );
      })()}
      {pendingPhaseTypeLoss && (() => {
        const phase = phaseDrafts[pendingPhaseTypeLoss.index];
        return (
          <div className="sport-change-backdrop" role="presentation">
            <section className="sport-change-dialog" role="alertdialog" aria-modal="true"
              aria-label="Pauseneinstellungen beim Phasentypwechsel verlieren?">
              <h2>Pause in Wettkampfphase umwandeln?</h2>
              <p>„{phase?.label}“ wird durch die neue Wettkampfphase ersetzt. Der Pausenname, Hinweise und der bisherige Termin werden nicht übernommen.</p>
              <p className="modal-mode-warning">{phase?.note && `Hinweis: ${phase.note}. `}
                {phase?.breakKind === 'minutes' ? `${phase.breakMinutes} Minuten`
                  : phase?.breakKind === 'until' ? `Pause bis ${phase.breakUntilDate || 'Tag der Pause'} ${phase.breakUntil} Uhr`
                    : `Spieltagsende bis ${phase?.nextDayDate} ${phase?.nextDayStart} Uhr`}</p>
              <div className="sport-change-dialog-actions">
                <button className="btn" type="button" autoFocus onClick={() => setPendingPhaseTypeLoss(null)}>Pause beibehalten</button>
                <button className="btn danger" type="button" onClick={() => {
                  const choice = pendingPhaseTypeLoss;
                  setPendingPhaseTypeLoss(null);
                  changePhaseType(choice.index, choice.type, true);
                }}>Pauseneinstellungen verwerfen und Typ ändern</button>
              </div>
            </section>
          </div>
        );
      })()}
      {pendingConfirmPhaseRemoval && (() => {
        const phase = phaseDrafts.find((item) => item.id === pendingConfirmPhaseRemoval);
        if (!phase) return null;
        return <div className="sport-change-backdrop" role="presentation"
          onMouseDown={(event) => { if (event.target === event.currentTarget) setPendingConfirmPhaseRemoval(null); }}>
          <section className="sport-change-dialog" role="alertdialog" aria-modal="true" aria-label="Phase entfernen bestätigen">
            <h2>Phase „{phase.label}“ entfernen?</h2>
            <p>Die Konfiguration dieser Phase einschließlich Best-of, Gruppeneinstellungen, Pausen und Fortsetzungsterminen wird gelöscht. Dieser Schritt kann nicht rückgängig gemacht werden.</p>
            <div className="sport-change-dialog-actions">
              <button className="btn" type="button" autoFocus onClick={() => setPendingConfirmPhaseRemoval(null)}>Phase behalten</button>
              <button className="btn danger" type="button" onClick={() => removePhase(phase.id, undefined, true)}>Phase endgültig entfernen</button>
            </div>
          </section>
        </div>;
      })()}
      {pendingPhaseChange && (
        <div className="sport-change-backdrop" role="presentation"
          onMouseDown={(event) => { if (event.target === event.currentTarget) dismissPhaseChange(); }}>
          <section className="sport-change-dialog phase-replacement-dialog" role="alertdialog" aria-modal="true"
            aria-label="Abhängige Phasenänderungen bestätigen?"
            onKeyDown={(event) => { if (event.key === 'Escape') dismissPhaseChange(); }}>
            <h2>Pausen in mehreren Phasen anpassen?</h2>
            <p>{pendingPhaseChange.source === 'roster'
              ? 'Die Teilnehmerliste wurde geändert. Der daraus folgende Phasenplan benötigt diese Anpassungen:'
              : 'Die Änderung hat Auswirkungen auf folgende Phasen und Unterbrechungen:'}</p>
            <ul className="wizard-confirm-details">
              {pendingPhaseChange.losses.map((loss) =>
                <li key={loss.id}><strong>{loss.label}</strong>
                  {loss.removedRounds.length > 0 && ` · Spieltagsende nach Runde ${loss.removedRounds.join(', ')} entfällt`}
                  {loss.removedInlineBreak && ' · Zwischenpause entfällt'}
                  {Boolean(loss.removedKnockoutBestOf?.length) && ` · K.-o.-Runden entfallen: ${loss.removedKnockoutBestOf?.map((value) => `Best-of-${value}`).join(', ')}`}
                </li>)}
            </ul>
            <p className="field-hint">Weitere gültige Einstellungen bleiben erhalten. Betroffene Folgephasen müssen anschließend als geprüft bestätigt werden. Frühere Best-of-Werte können durch Zurücknehmen der Teilnehmeränderung wiederhergestellt werden.</p>
            <div className="sport-change-dialog-actions">
              {pendingPhaseChange.source === 'roster' && (
                <button className="btn" type="button" autoFocus onClick={restoreRosterBeforeDependentChange}>
                  Teilnehmeränderung zurücknehmen
                </button>
              )}
              <button className="btn" type="button" autoFocus={pendingPhaseChange.source !== 'roster'}
                onClick={keepDependentPausesForManualReview}>
                {pendingPhaseChange.source === 'roster' ? 'Pausen beibehalten und manuell korrigieren' : 'Änderung abbrechen'}
              </button>
              <button className="btn primary" type="button" onClick={approvePhaseChanges}>
                Änderung und Pausenanpassung übernehmen
              </button>
            </div>
          </section>
        </div>
      )}
      {pendingAutomaticSplit && (
        <div className="sport-change-backdrop" role="presentation"
          onMouseDown={(event) => { if (event.target === event.currentTarget) setPendingAutomaticSplit(false); }}>
          <section className="sport-change-dialog phase-replacement-dialog" role="alertdialog" aria-modal="true"
            aria-label="Spieltage automatisch verteilen?"
            onKeyDown={(event) => { if (event.key === 'Escape') setPendingAutomaticSplit(false); }}>
            <h2>Spieltage automatisch verteilen?</h2>
            <p>Die bestehenden Wettkampfphasen und ihre Einstellungen bleiben erhalten. Die Rundengrenzen werden neu auf {plannedDays} Spieltage verteilt und alle bisherigen Spieltagswechsel ersetzt.</p>
            {countConfiguredDayTransitions(phaseDrafts) > 0 && (
              <p className="modal-mode-warning">{countConfiguredDayTransitions(phaseDrafts)} vorhandene Spieltagswechsel werden neu angeordnet. Bereits geplante Fortsetzungsdaten können sich ändern.</p>
            )}
            <p>Bestehende Pausen behalten ihre Namen und Hinweise. Pausenart, feste Endzeiten und individuell eingestellte Fortsetzungszeiten können sich jedoch ändern. Diese Änderungen stehen hier vor der Übernahme:</p>
            <ul className="wizard-confirm-details">
              {(automaticDayPlan?.changes ?? []).map((description, index) =>
                <li key={index}>{description}</li>)}
            </ul>
            {!automaticDayPlan?.changes?.length && <p className="field-hint">Es sind keine zusätzlichen Einstellungen zu ändern.</p>}
            <div className="sport-change-dialog-actions">
              <button className="btn" type="button" autoFocus onClick={() => setPendingAutomaticSplit(false)}>Bisherige Verteilung behalten</button>
              <button className="btn primary" type="button" onClick={applyAutomaticPlayingDays}>Neue Spieltage übernehmen</button>
            </div>
          </section>
        </div>
      )}
      {pendingDayInsertion && (
        <div className="sport-change-backdrop" role="presentation"
          onMouseDown={(event) => { if (event.target === event.currentTarget) setPendingDayInsertion(null); }}>
          <section className="sport-change-dialog" role="alertdialog" aria-modal="true"
            aria-label="Folgetermine für Spieltage anpassen?"
            onKeyDown={(event) => { if (event.key === 'Escape') setPendingDayInsertion(null); }}>
            <h2>Folgetermine der Spieltage anpassen?</h2>
            <p>Damit die {pendingDayInsertion.operation === 'insert' ? 'neu eingefügte' : 'verschobene'} Unterbrechung in der richtigen Reihenfolge liegt, müssen folgende Fortsetzungstermine angepasst werden:</p>
            <ul className="wizard-confirm-details">
              {pendingDayInsertion.shifted.map((item) =>
                <li key={item.afterRound}>Nach Runde {item.afterRound}: {item.previousDate} → {item.nextDate}</li>)}
            </ul>
            <div className="sport-change-dialog-actions">
              <button type="button" className="btn" autoFocus onClick={() => setPendingDayInsertion(null)}>Nicht einfügen</button>
              <button type="button" className="btn primary" onClick={() => {
                const { phaseId, nextBreaks } = pendingDayInsertion;
                setPendingDayInsertion(null);
                updatePhase(phaseId, { dayBreaks: nextBreaks });
              }}>{pendingDayInsertion.operation === 'insert' ? 'Spieltagswechsel einfügen' : 'Spieltagswechsel verschieben'} und Folgetermine übernehmen</button>
            </div>
          </section>
        </div>
      )}
      {pendingBulkCleanup && (
        <div className="sport-change-backdrop" role="presentation"
          onMouseDown={(event) => { if (event.target === event.currentTarget) setPendingBulkCleanup(false); }}>
          <section className="sport-change-dialog" role="alertdialog" aria-modal="true"
            aria-label="Fehlerhafte Teilnehmer entfernen?"
            onKeyDown={(event) => { if (event.key === 'Escape') setPendingBulkCleanup(false); }}>
            <h2>{invalidRosterIndices.size} fehlerhafte Einträge entfernen?</h2>
            <p>Diese Einträge werden aus der Teilnehmerliste entfernt. Der erste gültige Eintrag eines Duplikats bleibt bestehen.</p>
            {participantEditorDirty && <p className="modal-mode-warning" role="alert">
              Achtung: Die ungespeicherten Änderungen im Teilnehmereditor werden bei der Bereinigung verworfen. Speichere deine Korrektur vorher oder bestätige den Verlust ausdrücklich.
            </p>}
            <ul className="wizard-confirm-details">
              {participants.filter((_, index) => invalidRosterIndices.has(index)).slice(0, 25).map((participant) =>
                <li key={participant.id}>{participantDisplayName(participant, discipline) || 'Unvollständiger Eintrag'}</li>)}
            </ul>
            {invalidRosterIndices.size > 25 && <p className="field-hint">Weitere {invalidRosterIndices.size - 25} Einträge sind ebenfalls betroffen.</p>}
            <p className="field-hint">Nach der Bereinigung kannst du die gesamte Aktion rückgängig machen.</p>
            <div className="sport-change-dialog-actions">
              <button className="btn" type="button" autoFocus onClick={() => setPendingBulkCleanup(false)}>Abbrechen</button>
              <button className="btn danger" type="button" onClick={removeInvalidParticipants}>
                {participantEditorDirty ? 'Änderungen verwerfen und Einträge entfernen' : 'Fehlerhafte Einträge entfernen'}
              </button>
            </div>
          </section>
        </div>
      )}
      {discardDraftDialogOpen && (
        <DiscardDraftDialog
          onCancel={() => {
            setDiscardDraftDialogOpen(false);
            discardDraftButtonRef.current?.focus();
          }}
          onConfirm={discardCreationDraft}
        />
      )}
      {testParticipantsDialogOpen && (
        <TestParticipantsDialog
          discipline={discipline}
          existingCount={participantCount}
          incompleteCount={incompleteSavedParticipants}
          onCancel={() => {
            setTestParticipantsDialogOpen(false);
            testParticipantsButtonRef.current?.focus();
          }}
          onConfirm={() => {
            setTestParticipantsDialogOpen(false);
            if (participantEditorDirty) setPendingParticipantAction({ kind: 'test-players' });
            else generateTestParticipants();
          }}
        />
      )}
      {pendingDiscipline && (
        <DisciplineChangeDialog
          previousDiscipline={disciplineLabel(discipline)}
          nextDiscipline={disciplineLabel(pendingDiscipline)}
          currentDiscipline={discipline}
          nextDisciplineId={pendingDiscipline}
          onCancel={() => { setPendingDiscipline(null); document.getElementById('discipline')?.focus(); }}
          onConfirm={confirmDisciplineChange}
        />
      )}
      {pendingSport && (
        <SportChangeDialog
          previousSport={sportOptions.find((option) => option.id === sport)?.label ?? sport}
          nextSport={sportOptions.find((option) => option.id === pendingSport)?.label ?? pendingSport}
          hasParticipants={participants.length > 0}
          hasPhases={phaseDrafts.length > 0}
          onCancel={cancelSportChange}
          onConfirm={confirmSportChange}
        />
      )}
    </>
  );
}
