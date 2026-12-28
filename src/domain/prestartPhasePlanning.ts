import { parseSavedPlayingDayBreaks, parseSavedRoundPauses, playingRounds, validPlayingDayBreaks, validPlayingRoundPauses } from './playingDays';
import type { DemoTournament } from '@/data/demoTournaments';
import type { StageType } from '@/domain/types';
import {
  estimateTournamentDurationMinutes, hasValidBreakStageOrder, isValidSwissRoundCount,
  hasValidTerminalStageOrder, resizeKnockoutBestOf, knockoutRoundLabels, recommendGroupCount, changedGroupRecommendationMessage,
  recommendedSwissRounds, stageLabel, type TournamentDurationPhaseInput,
} from '@/domain/tournamentCreation';
import { configuredSetMinutes } from '@/domain/sports';
import { isValidLocalDateTime } from '@/domain/tournamentSchedule';
import { sportScoring } from '@/domain/sportScoring';

/** In-memory pre-start draft. Existing stage identities are not reused on save:
 * their pre-start draw configuration must be regenerated for the new plan.
 */
export interface PrestartPhaseDraft {
  id: string;
  type: StageType;
  label: string;
  entrantCount: number;
  bestOf: number;
  groupCount: number;
  swissRounds: number;
  knockoutBestOf: number[];
  breakKind: 'minutes' | 'until' | 'overnight';
  breakMinutes: number;
  nextDayStart: string;
  nextDayDate?: string;
  breakUntil: string;
  breakUntilDate: string;
  note: string;
  inlineBreakAfterRound: number;
  inlineBreakKind: 'minutes' | 'until';
  inlineBreakMinutes: number;
  inlineBreakUntil: string;
  inlineBreakUntilDate: string;
  dayBreaks?: import('./playingDays').PlayingDayBreak[];
  extraInlineBreaks?: import('./playingDays').PlayingRoundPause[];
}

const competitive = (phase: PrestartPhaseDraft) => phase.type !== 'BREAK';
export const isKnockoutPhase = (type: StageType) => type === 'KNOCKOUT' || type === 'DOUBLE_ELIMINATION';

export function initialPrestartPhases(tournament: DemoTournament): PrestartPhaseDraft[] {
  return tournament.stages.map((stage) => ({
    id: stage.id,
    type: stage.type,
    label: stage.name,
    entrantCount: Number(stage.settings.entrants) || tournament.participants,
    bestOf: stage.bestOf,
    groupCount: Number(stage.settings.groups) || 2,
    swissRounds: Number(stage.settings.rounds) || 1,
    knockoutBestOf: String(stage.settings.roundBestOf ?? '').split(',')
      .map(Number).filter((value) => Number.isInteger(value) && value > 0),
    breakKind: stage.settings.breakKind === 'overnight' ? 'overnight' : stage.settings.breakKind === 'until' ? 'until' : 'minutes',
    breakMinutes: Number(stage.settings.breakMinutes) || 15,
    nextDayStart: String(stage.settings.nextDayStart ?? '09:00'),
    nextDayDate: String(stage.settings.nextDayDate ?? ''),
    breakUntil: String(stage.settings.breakUntil ?? '12:00'),
    breakUntilDate: String(stage.settings.breakUntilDate ?? ''),
    note: String(stage.settings.note ?? ''),
    inlineBreakAfterRound: Number(stage.settings.inlineBreakAfterRound) || 0,
    inlineBreakKind: stage.settings.inlineBreakKind === 'minutes' ? 'minutes' : 'until',
    inlineBreakMinutes: Number(stage.settings.inlineBreakMinutes) || 15,
    inlineBreakUntil: String(stage.settings.inlineBreakUntil ?? '13:00'),
    inlineBreakUntilDate: String(stage.settings.inlineBreakUntilDate ?? ''),
    dayBreaks: parseSavedPlayingDayBreaks(stage.settings.dayBreaks),
    extraInlineBreaks: parseSavedRoundPauses(stage.settings.extraInlineBreaks),
  }));
}

/** Adjust only participant-dependent upper bounds; leave round and group choices
 * for the organizer to accept explicitly from the displayed recommendation.
 */
export function normalizePrestartPhases(phases: PrestartPhaseDraft[], activeCount: number): PrestartPhaseDraft[] {
  let available = Math.max(0, Math.floor(activeCount));
  let firstPlayingPhase = true;
  return phases.map((original) => {
    const phase = { ...original, knockoutBestOf: [...original.knockoutBestOf] };
    if (phase.type === 'BREAK') {
      phase.entrantCount = available;
      return phase;
    }
    // The first playing phase takes everyone still registered. Later phases
    // retain their configured cutoffs, bounded by the previous entrants.
    phase.entrantCount = firstPlayingPhase
      ? available
      : Math.max(2, Math.min(available, phase.entrantCount));
    firstPlayingPhase = false;
    available = phase.entrantCount;
    if (phase.type === 'KNOCKOUT') {
      const rounds = knockoutRoundLabels(Math.max(2, phase.entrantCount)).length;
      phase.knockoutBestOf = resizeKnockoutBestOf(phase.knockoutBestOf, rounds, phase.bestOf);
    }
    return phase;
  });
}

export function recommendedPrestartGroupCount(phases: PrestartPhaseDraft[], index: number): number {
  const phase = phases[index];
  const following = phases.slice(index + 1).find(competitive);
  return recommendGroupCount(phase.entrantCount, following?.entrantCount);
}

/**
 * Warn only when a changed roster calls for different settings in the first
 * playing phase. The participant field itself follows registration automatically;
 * its changed number is not by itself a reason to interrupt the director.
 * Use the same recommendations as the pre-start phase editor.
 */
export function getFirstPhaseRecommendationWarning(tournament: DemoTournament, activeCount: number): string | null {
  if (tournament.hasStarted) return null;
  const drafts = normalizePrestartPhases(initialPrestartPhases(tournament), activeCount);
  const index = drafts.findIndex(competitive);
  if (index < 0) return null;
  const plannedEntrants = Number(tournament.stages[index]?.settings.entrants) || tournament.participants;
  if (activeCount === plannedEntrants) return null;
  if (activeCount < 2) return 'Mit weniger als zwei aktiven Teilnehmern kann die erste Phase nicht starten.';

  const phase = drafts[index];
  if (phase.type === 'GROUPS') {
    if (activeCount < 4) return 'Eine Gruppenphase benötigt mindestens vier aktive Teilnehmer.';
    return changedGroupRecommendationMessage(activeCount, phase.groupCount, drafts.slice(index + 1).find(competitive)?.entrantCount);
  }
  if (phase.type === 'SWISS') {
    const recommended = recommendedSwissRounds(activeCount, tournament.minimumMatches ?? 1);
    if (phase.swissRounds !== recommended) {
      return `Für ${activeCount} Teilnehmer werden ${recommended} Schweizer Runden empfohlen (aktuell geplant: ${phase.swissRounds}).`;
    }
  }
  if (phase.type === 'KNOCKOUT') {
    const plannedRounds = knockoutRoundLabels(plannedEntrants).length;
    const recommendedRounds = knockoutRoundLabels(activeCount).length;
    if (plannedRounds !== recommendedRounds) {
      return `Die K.-o.-Phase benötigt jetzt ${recommendedRounds} statt ${plannedRounds} Runden. Bitte prüfe die Rundeneinstellungen.`;
    }
  }
  return null;
}

export function validatePrestartPhases(phases: PrestartPhaseDraft[], activeCount: number, actualDraw = false): string[] {
  const errors: string[] = [];
  if (activeCount < 2) errors.push('Mindestens zwei nicht zurückgezogene Teilnehmer sind erforderlich.');
  if (!phases.some(competitive)) errors.push('Mindestens eine Spielphase ist erforderlich.');
  const types = phases.map((phase) => phase.type);
  if (!hasValidTerminalStageOrder(types)) errors.push('Die K.-o.-Phase muss am Ende stehen.');
  if (!hasValidBreakStageOrder(types)) errors.push('Eine Pause muss zwischen zwei Spielphasen stehen.');
  let available = activeCount;
  let gameIndex = 0;
  phases.forEach((phase, index) => {
    const label = `Phase ${index + 1}`;
    if (!phase.label.trim() || phase.label.length > 80) errors.push(`${label}: Bezeichnung fehlt oder ist zu lang.`);
    if (phase.type === 'BREAK') {
      if (phase.note.length > 600) errors.push(`${label}: Hinweistext darf maximal 600 Zeichen enthalten.`);
      if (phase.breakKind === 'overnight') {
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(phase.nextDayStart)) errors.push(`${label}: Gültige Startzeit (HH:MM) erforderlich.`);
        if (phase.nextDayDate && !isValidLocalDateTime(phase.nextDayDate + 'T12:00')) errors.push(`${label}: Ungültiges Fortsetzungsdatum.`);
      } else if (phase.breakKind === 'until') {
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(phase.breakUntil)) errors.push(`${label}: Für „Pause bis“ ist eine gültige Uhrzeit (HH:MM) erforderlich.`);
        if (phase.breakUntilDate && !isValidLocalDateTime(phase.breakUntilDate + 'T12:00')) errors.push(`${label}: Ungültiges Pausenzieldatum.`);
      } else if (phase.breakKind === 'minutes') {
        if (!Number.isInteger(phase.breakMinutes) || phase.breakMinutes < 1 || phase.breakMinutes > 1440) errors.push(`${label}: Pausendauer muss zwischen 1 und 1440 Minuten liegen.`);
      } else {
        errors.push(`${label}: Unbekannte Unterbrechungsart.`);
      }
      return;
    }
    if (!Number.isInteger(phase.entrantCount) || phase.entrantCount < 2 || phase.entrantCount > available) {
      errors.push(`${label}: Teilnehmerzahl muss zwischen 2 und ${available} liegen.`);
    }
    if (gameIndex === 0 && phase.entrantCount !== activeCount) errors.push('Die erste Spielphase muss alle aktiven Teilnehmer enthalten.');
    if (phase.type === 'GROUPS') {
      const maxGroups = Math.floor(phase.entrantCount / 2);
      if (!Number.isInteger(phase.groupCount) || phase.groupCount < (actualDraw && index === 0 ? 1 : 2) || phase.groupCount > maxGroups) {
        errors.push(`${label}: Die Gruppenanzahl muss zwischen 2 und ${Math.max(2, maxGroups)} liegen (mindestens zwei pro Gruppe).`);
      }
    }
    if ((phase.type === 'SWISS' || phase.type === 'KNOCKOUT') && phase.inlineBreakAfterRound > 0) {
      const rounds = phase.type === 'SWISS' ? phase.swissRounds : knockoutRoundLabels(phase.entrantCount).length;
      if (!Number.isInteger(phase.inlineBreakAfterRound) || phase.inlineBreakAfterRound < 1 || phase.inlineBreakAfterRound >= rounds) {
        errors.push(`${label}: Zwischenpause muss vor der letzten Runde liegen.`);
      }
      if (phase.inlineBreakKind === 'until' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(phase.inlineBreakUntil)) {
        errors.push(`${label}: Gültige Uhrzeit für die Zwischenpause erforderlich.`);
      }
      if (phase.inlineBreakKind === 'until' && phase.inlineBreakUntilDate && !isValidLocalDateTime(phase.inlineBreakUntilDate + 'T12:00')) errors.push(`${label}: Ungültiges Zwischenpausendatum.`);
      if (phase.inlineBreakKind === 'minutes' && (!Number.isInteger(phase.inlineBreakMinutes) || phase.inlineBreakMinutes < 1 || phase.inlineBreakMinutes > 1440)) {
        errors.push(`${label}: Zwischenpause muss zwischen 1 und 1440 Minuten dauern.`);
      }
    }
    if (!validPlayingDayBreaks(phase.dayBreaks, playingRounds(phase))) errors.push(`${label}: Ungültige Spieltagswechsel innerhalb der Phase.`);
    if (!validPlayingRoundPauses(phase.extraInlineBreaks, playingRounds(phase), [
      ...(phase.dayBreaks ?? []).map((item) => item.afterRound),
      ...(phase.inlineBreakAfterRound ? [phase.inlineBreakAfterRound] : []),
    ])) errors.push(`${label}: Ungültige Zwischenpausen innerhalb der Phase.`);
    if (phase.dayBreaks?.some((item) => item.afterRound === phase.inlineBreakAfterRound)) errors.push(`${label}: Spieltagswechsel und Zwischenpause dürfen nicht nach derselben Runde liegen.`);
    if (phase.type === 'SWISS') {
      if (!isValidSwissRoundCount(phase.swissRounds, phase.entrantCount)) {
        errors.push(phase.entrantCount < 3
          ? `${label}: Für das Schweizer System sind mindestens 3 Teilnehmer erforderlich.`
          : `${label}: Schweizer Runden müssen zwischen 2 und ${phase.entrantCount - 1} liegen.`);
      }
    }
    if (!Number.isInteger(phase.bestOf) || phase.bestOf < 1 || phase.bestOf % 2 === 0) {
      errors.push(`${label}: Best-of muss eine positive ungerade Zahl sein.`);
    }
    if (phase.type === 'KNOCKOUT' && phase.knockoutBestOf.some((value) => !Number.isInteger(value) || value < 1 || value % 2 === 0)) {
      errors.push(`${label}: Ungültige Best-of-Auswahl für eine K.-o.-Runde.`);
    }
    available = phase.entrantCount;
    gameIndex += 1;
  });
  return errors;
}

export function estimatePrestartDuration(tournament: DemoTournament, phases: PrestartPhaseDraft[]): number {
  const settings = sportScoring(tournament.sport).mode === 'score'
    ? { matchDurationMinutes: tournament.matchDurationMinutes ?? 90, venueTurnoverMinutes: tournament.venueTurnoverMinutes ?? 0 }
    : { minutesPerSet: configuredSetMinutes(tournament.sport,tournament.matchDurationMinutes) };
  const inputs: TournamentDurationPhaseInput[] = phases.map((phase) => ({
    type: phase.type, entrantCount: phase.entrantCount, bestOf: phase.bestOf, groupCount: phase.groupCount,
    swissRounds: phase.swissRounds, knockoutBestOf: phase.knockoutBestOf,
    breakKind: phase.breakKind, breakMinutes: phase.breakMinutes,
  }));
  return estimateTournamentDurationMinutes(inputs, tournament.tables, settings);
}

export function createPrestartPhase(type: StageType, participants: number, next?: PrestartPhaseDraft): PrestartPhaseDraft {
  const entrants = Math.max(2, participants);
  const bestOf = type === 'KNOCKOUT' ? 5 : 1;
  return {
    id: `prestart-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    type, label: stageLabel(type), entrantCount: entrants, bestOf,
    groupCount: recommendGroupCount(entrants, next?.entrantCount),
    swissRounds: recommendedSwissRounds(entrants),
    knockoutBestOf: Array.from({ length: knockoutRoundLabels(entrants).length }, () => bestOf),
    breakKind: 'minutes', breakMinutes: 15, nextDayStart: '09:00', nextDayDate: '', breakUntil: '12:00', breakUntilDate: '', note: '',
    inlineBreakAfterRound: 0, inlineBreakKind: 'until', inlineBreakMinutes: 15, inlineBreakUntil: '13:00', inlineBreakUntilDate: '', dayBreaks: [], extraInlineBreaks: [],
  };
}

export function hasStartedAnyStage(tournament: DemoTournament, startedIds: string[]): boolean {
  return Boolean(tournament.hasStarted || startedIds.length || !['DRAFT', 'REGISTRATION', 'READY'].includes(tournament.status));
}
