import type { StageType } from './types';

export type TournamentSystemId =
  | 'round-robin'
  | 'groups'
  | 'swiss'
  | 'knockout';

export interface TournamentSystemOption {
  id: TournamentSystemId;
  label: string;
  stageType: StageType;
}

export interface CreationPhaseTemplate {
  key: string;
  label: string;
  type: StageType;
  defaultBestOf: number;
  groupCount?: number;
  swissRounds?: number;
  entrantCount?: number;
}



export interface PhaseEstimate {
  estimatedMatches: number;
  estimatedDurationMinutes: number;
  approximate: boolean;
}

export interface SwissScoreProjection {
  wins: number;
  losses: number;
  approximatePlayers: number;
}

export interface TournamentDurationPhaseInput {
  type: StageType;
  entrantCount: number;
  bestOf: number;
  groupCount?: number;
  /** Actual pre-start group sizes after manual draw adjustments. */
  groupSizes?: number[];
  swissRounds?: number;
  knockoutBestOf?: number[];
  breakMinutes?: number;
  breakKind?: 'minutes' | 'until' | 'overnight';
}

const MINUTES_PER_SET = 15;

function averageSetsForBestOf(bestOf: number): number {
  const normalized = Math.max(1, Math.trunc(bestOf));
  const winsNeeded = Math.floor(normalized / 2) + 1;
  return (winsNeeded + normalized) / 2;
}

function roundRobinMatchCount(entrantCount: number): number {
  const entrants = Math.max(2, Math.trunc(entrantCount));
  return (entrants * (entrants - 1)) / 2;
}

/** Minimum number of actual matches per participant; a Swiss bye is a
 * ranking credit, not a played match. In an odd-sized field, any player
 * might receive a bye in the planned rounds. */
export function minimumPlayedMatches(type: StageType, entrants: number, groupCount = 2, swissRounds = 1): number {
  const count = Math.max(2, Math.trunc(entrants));
  if (type === 'ROUND_ROBIN') return count - 1;
  if (type === 'GROUPS') return Math.max(0, Math.floor(count / Math.max(2, groupCount)) - 1);
  if (type === 'SWISS') return Math.max(0, swissRounds - (count % 2));
  if (type === 'KNOCKOUT') return 1;
  return 0;
}

/** Number of sequential competition waves in a round robin.
 * Each group contributes at most floor(groupSize / 2) simultaneous games.
 * Consecutive rounds cannot be collapsed merely because tables are free:
 * participants would be scheduled to play two matches at once.
 * Group rounds can run side by side on separate tables.
 */
export function roundRobinPlayingWaves(groupSizes: readonly number[], tableCount: number): number {
  const tables = Math.max(1, Math.trunc(tableCount));
  const rounds = Math.max(0, ...groupSizes.map((size) => size % 2 === 0 ? size - 1 : size));
  let waves = 0;
  for (let round = 0; round < rounds; round += 1) {
    const matches = groupSizes.reduce((count, size) =>
      count + (round < (size % 2 === 0 ? size - 1 : size) ? Math.floor(size / 2) : 0), 0);
    waves += Math.ceil(matches / tables);
  }
  return waves;
}

function waveMinutes(matchCount: number, tableCount: number, bestOf: number, minutesPerSet = MINUTES_PER_SET): number {
  if (matchCount <= 0) return 0;
  const waves = Math.ceil(matchCount / Math.max(1, Math.trunc(tableCount)));
  return waves * averageSetsForBestOf(bestOf) * minutesPerSet;
}

function knockoutRoundMatchCounts(entrantCount: number): number[] {
  const entrants = Math.max(2, Math.trunc(entrantCount));
  const bracketSize = 2 ** Math.ceil(Math.log2(entrants));
  const counts: number[] = [];
  const firstRoundMatches = entrants - bracketSize / 2;
  counts.push(Math.max(0, firstRoundMatches));

  let matches = bracketSize / 4;
  while (matches >= 1) {
    counts.push(matches);
    matches /= 2;
  }

  return counts;
}

/** Shared creation/pre-start constraint: Swiss pairings need distinct possible opponents. */
export function isValidSwissRoundCount(rounds: number, entrantCount: number): boolean {
  return Number.isInteger(rounds) && Number.isInteger(entrantCount)
    && entrantCount >= 3 && rounds >= 2 && rounds <= entrantCount - 1;
}

export function recommendedSwissRounds(entrantCount: number, minimumMatches = 1): number {
  const entrants = Math.max(2, Math.trunc(entrantCount));
  const desired = Math.max(Math.ceil(Math.log2(entrants)),
    Math.max(1, Math.trunc(minimumMatches)) + entrants % 2);
  // Repeated pairings become unavoidable past n-1 rounds; no artificial 30-round cap.
  return Math.max(2, Math.min(entrants - 1, desired));
}

/** A practical group count balances short groups with fair, per-group qualification.
 * When a following phase has a smaller field, prefer a count that allows
 * the same number of qualifiers from every group whenever possible.
 */
export function recommendGroupCount(entrants: number, followingEntrants?: number): number {
  const count = Math.max(2, Math.trunc(entrants));
  const maximumGroups = Math.max(2, Math.floor(count / 2));
  const qualifying = followingEntrants === undefined
    ? null
    : Math.max(2, Math.min(count, Math.trunc(followingEntrants)));
  let best = 2;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let groups = 2; groups <= maximumGroups; groups += 1) {
    const averageSize = count / groups;
    // 4–5 per group generally keeps the round-robin stage manageable.
    let score = Math.abs(averageSize - 4.5) * 2;
    if (averageSize > 6) score += (averageSize - 6) * 4;
    if (averageSize < 3) score += (3 - averageSize) * 5;
    if (qualifying !== null && qualifying < count) {
      // Avoid a format where some groups cannot qualify anyone.
      if (groups > qualifying) score += (groups - qualifying) * 25;
      if (qualifying % groups !== 0) score += 7;
      // Do not reward qualifying more players from a group than it contains.
      if (Math.ceil(qualifying / groups) > Math.floor(count / groups)) score += 8;
    }
    if (score < bestScore) {
      best = groups;
      bestScore = score;
    }
  }
  return best;
}

/** Shared guidance for changes to the participant field. Neither the creation
 * wizard nor the pre-start editor silently overwrites a chosen group count. */
export function changedGroupRecommendationMessage(
  entrants: number, currentGroups: number, followingEntrants?: number,
): string | null {
  const suggested = recommendGroupCount(entrants, followingEntrants);
  return suggested === currentGroups ? null
    : `Für ${entrants} Teilnehmer werden ${suggested} Gruppen empfohlen (aktuell geplant: ${currentGroups}).`;
}

/** Describe the actual distribution of entrants across groups, without 4–4 ranges. */
export function formatGroupDistribution(entrantCount: number, groupCount: number): string {
  const groups = Math.max(1, Math.trunc(groupCount));
  const entrants = Math.max(0, Math.trunc(entrantCount));
  const smallerSize = Math.floor(entrants / groups);
  const largerGroups = entrants % groups;

  if (largerGroups === 0) {
    return `${groups} ${groups === 1 ? 'Gruppe' : 'Gruppen'} mit je ${smallerSize} ${smallerSize === 1 ? 'Spieler' : 'Spielern'}`;
  }

  const smallerGroups = groups - largerGroups;
  const describe = (count: number, size: number) =>
    `${count} × ${size}er-${count === 1 ? 'Gruppe' : 'Gruppen'}`;
  return [describe(largerGroups, smallerSize + 1), describe(smallerGroups, smallerSize)].join(' und ');
}

function combination(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  const effectiveK = Math.min(k, n - k);
  let result = 1;
  for (let index = 1; index <= effectiveK; index += 1) {
    result = (result * (n - effectiveK + index)) / index;
  }
  return result;
}

export function projectSwissTopScores(entrantCount: number, rounds: number): SwissScoreProjection[] {
  const entrants = Math.max(2, Math.trunc(entrantCount));
  const normalizedRounds = Math.max(1, Math.trunc(rounds));
  const minimumWins = Math.max(0, normalizedRounds - 2);
  const projections: SwissScoreProjection[] = [];

  for (let wins = normalizedRounds; wins >= minimumWins; wins -= 1) {
    const probability = combination(normalizedRounds, wins) / (2 ** normalizedRounds);
    let approximatePlayers = Math.round(entrants * probability);
    if (wins === normalizedRounds) approximatePlayers = Math.max(1, approximatePlayers);
    if (approximatePlayers <= 0) continue;
    projections.push({
      wins,
      losses: normalizedRounds - wins,
      approximatePlayers,
    });
  }

  return projections;
}

export function knockoutByeCount(entrantCount: number): number {
  const entrants = Math.max(2, Math.trunc(entrantCount));
  const bracketSize = 2 ** Math.ceil(Math.log2(entrants));
  return bracketSize - entrants;
}

export interface TimedMatchSettings { matchDurationMinutes?: number; venueTurnoverMinutes?: number; minutesPerSet?: number }

/** Individual knockout rounds are not equally long when Best-of varies.
 * Keep cumulative rounding so the breakdown sums to the phase estimate. */
export function estimateKnockoutRoundMinutes(
  entrantCount: number, tableCount: number, bestOf: number,
  knockoutBestOf?: number[], timing?: TimedMatchSettings,
): number[] {
  const tables = Math.max(1, Math.trunc(tableCount));
  let cumulative = 0;
  let previousRounded = 0;
  return knockoutRoundMatchCounts(entrantCount).map((matches, index) => {
    const sets = knockoutBestOf?.[index] ?? bestOf;
    const waveMinutes = timing?.matchDurationMinutes
      ? Math.ceil(matches / tables) * (Math.max(1, timing.matchDurationMinutes) + Math.max(0, timing.venueTurnoverMinutes ?? 0))
      : Math.ceil(matches / tables) * averageSetsForBestOf(sets) * (timing?.minutesPerSet ?? MINUTES_PER_SET);
    cumulative += waveMinutes;
    const rounded = Math.round(cumulative);
    const minutes = rounded - previousRounded;
    previousRounded = rounded;
    return minutes;
  });
}

/** Per-round durations keep the exact fixture waves rather than assigning an
 * equal fraction of a group/round-robin phase to every calendar round. */
export function estimateRoundRobinRoundMinutes(
  type: 'GROUPS' | 'ROUND_ROBIN', entrantCount: number, groupCount: number,
  tableCount: number, bestOf: number, timing?: TimedMatchSettings, groupSizes?: number[],
): number[] {
  const entrants = Math.max(2, Math.trunc(entrantCount));
  const groups = type === 'ROUND_ROBIN' ? 1
    : Math.max(2, Math.min(Math.floor(entrants / 2), Math.trunc(groupCount)));
  const balanced = Array.from({ length: groups }, (_, index) =>
    Math.floor(entrants / groups) + (index < entrants % groups ? 1 : 0));
  const sizes = groupSizes?.length === groups
    && groupSizes.every((size) => Number.isInteger(size) && size >= 0)
    && groupSizes.reduce((sum, size) => sum + size, 0) === entrants ? groupSizes : balanced;
  const rounds = Math.max(0, ...sizes.map((size) => size % 2 === 0 ? size - 1 : size));
  const tables = Math.max(1, Math.trunc(tableCount));
  const minutesPerWave = timing?.matchDurationMinutes
    ? Math.max(1, timing.matchDurationMinutes) + Math.max(0, timing.venueTurnoverMinutes ?? 0)
    : averageSetsForBestOf(bestOf) * (timing?.minutesPerSet ?? MINUTES_PER_SET);
  let cumulative = 0;
  let rounded = 0;
  return Array.from({ length: rounds }, (_, index) => {
    const matches = sizes.reduce((total, size) => total +
      (index < (size % 2 === 0 ? size - 1 : size) ? Math.floor(size / 2) : 0), 0);
    cumulative += Math.ceil(matches / tables) * minutesPerWave;
    const next = Math.round(cumulative);
    const duration = next - rounded;
    rounded = next;
    return duration;
  });
}

export function estimatePhaseMetrics(
  phase: TournamentDurationPhaseInput,
  tableCount: number,
  timing?: TimedMatchSettings,
): PhaseEstimate {
  const tables = Math.max(1, Math.trunc(tableCount));
  const entrants = Math.max(2, Math.trunc(phase.entrantCount));
  if (phase.type === 'BREAK') return { estimatedMatches: 0, estimatedDurationMinutes: phase.breakKind === 'minutes' || !phase.breakKind ? Math.max(0, Math.round(phase.breakMinutes ?? 0)) : 0, approximate: phase.breakKind === 'until' };
  // Timed sports use one match duration per fixture, plus a preparation break between slots.
  // The turnover buffer deliberately remains after the last game in each wave:
  // participants still clear the playing area and often talk with opponents.
  const gameMinutes = timing?.matchDurationMinutes ? Math.max(1, timing.matchDurationMinutes) + Math.max(0, timing.venueTurnoverMinutes ?? 0) : 0;
  const waveDurationForPhase = (count: number, bo: number) => timing?.matchDurationMinutes
    ? Math.ceil(count / tables) * gameMinutes
    : waveMinutes(count, tables, bo, timing?.minutesPerSet ?? MINUTES_PER_SET);

  switch (phase.type) {
    case 'ROUND_ROBIN': {
      const matches = roundRobinMatchCount(entrants);
      const durations = estimateRoundRobinRoundMinutes('ROUND_ROBIN', entrants, 1, tables, phase.bestOf, timing);
      return { estimatedMatches: matches, estimatedDurationMinutes: durations.reduce((sum, value) => sum + value, 0), approximate: true };
    }
    case 'GROUPS': {
      const groups = Math.max(1, Math.min(entrants, Math.trunc(phase.groupCount ?? 2)));
      const balanced = Array.from({ length: groups }, (_, i) => Math.floor(entrants / groups) + (i < entrants % groups ? 1 : 0));
      const actual = phase.groupSizes?.length === groups && phase.groupSizes.every((count) => Number.isInteger(count) && count >= 0)
        && phase.groupSizes.reduce((total, count) => total + count, 0) === entrants ? phase.groupSizes : balanced;
      const durations = estimateRoundRobinRoundMinutes('GROUPS', entrants, groups, tables, phase.bestOf, timing, actual);
      const matches = actual.reduce((sum, count) => sum + count * (count - 1) / 2, 0);
      return { estimatedMatches: matches, estimatedDurationMinutes: durations.reduce((sum, value) => sum + value, 0), approximate: true };
    }
    case 'SWISS': {
      const matchesPerRound = Math.floor(entrants / 2);
      const rounds = Math.max(1, Math.trunc(phase.swissRounds ?? 1));
      return {
        estimatedMatches: matchesPerRound * rounds,
        estimatedDurationMinutes: Math.round(rounds * waveDurationForPhase(matchesPerRound, phase.bestOf)),
        approximate: entrants % 2 !== 0,
      };
    }
    case 'KNOCKOUT': {
      const roundMatches = knockoutRoundMatchCounts(entrants);
      const minutes = estimateKnockoutRoundMinutes(entrants, tables, phase.bestOf, phase.knockoutBestOf, timing);
      return {
        estimatedMatches: roundMatches.reduce((sum, matches) => sum + matches, 0),
        estimatedDurationMinutes: minutes.reduce((sum, value) => sum + value, 0),
        approximate: false,
      };
    }
    case 'DOUBLE_ELIMINATION': {
      const approximateMatches = Math.ceil(Math.max(1, entrants * 2 - 2) * 1.25);
      return {
        estimatedMatches: approximateMatches,
        estimatedDurationMinutes: Math.round(waveMinutes(approximateMatches, tables, phase.bestOf, timing?.minutesPerSet ?? MINUTES_PER_SET)),
        approximate: true,
      };
    }
    case 'PLACEMENT': {
      const matches = Math.floor(entrants / 2);
      return { estimatedMatches: matches, estimatedDurationMinutes: Math.round(waveDurationForPhase(matches, phase.bestOf)), approximate: true };
    }
  }
}

export function estimateTournamentDurationMinutes(
  phases: TournamentDurationPhaseInput[],
  tableCount: number,
  timing?: TimedMatchSettings,
): number {
  return Math.round(
    phases.reduce(
      (total, phase) => total + estimatePhaseMetrics(phase, tableCount, timing).estimatedDurationMinutes,
      0,
    ),
  );
}

export const tournamentSystemOptions: TournamentSystemOption[] = [
  { id: 'round-robin', label: 'Jeder gegen jeden', stageType: 'ROUND_ROBIN' },
  { id: 'groups', label: 'Gruppenphase', stageType: 'GROUPS' },
  { id: 'swiss', label: 'Schweizer System', stageType: 'SWISS' },
  { id: 'knockout', label: 'K.-o.-Phase', stageType: 'KNOCKOUT' },
];

export function tournamentSystemDescription(type:StageType):string{
  switch(type){
    case 'GROUPS': return 'Die Teilnehmer werden in Gruppen aufgeteilt und spielen innerhalb ihrer Gruppe gegeneinander.';
    case 'SWISS': return 'Alle spielen mehrere Runden. Ab der zweiten Runde treffen möglichst ähnlich erfolgreiche Teilnehmer aufeinander.';
    case 'KNOCKOUT': return 'Die Gewinner kommen weiter. Wer verliert, scheidet aus dem Hauptwettbewerb aus.';
    case 'ROUND_ROBIN': return 'Jeder Teilnehmer spielt einmal gegen jeden anderen Teilnehmer.';
    default: return '';
  }
}

export const bestOfOptions = [1, 3, 5, 7] as const;
export const knockoutEntrantOptions = [2, 4, 8, 16, 32, 64] as const;

export function defaultBestOfForStage(type: StageType): number {
  return type === 'GROUPS' || type === 'ROUND_ROBIN' ? 1 : 5;
}

export function stageLabel(type: StageType): string {
  switch (type) {
    case 'BREAK': return 'Pause';
    case 'ROUND_ROBIN': return 'Jeder gegen jeden';
    case 'GROUPS': return 'Gruppenphase';
    case 'SWISS': return 'Schweizer System';
    case 'KNOCKOUT': return 'K.-o.-Phase';
    case 'DOUBLE_ELIMINATION': return 'Doppel-K.-o.';
    case 'PLACEMENT': return 'Platzierungs-/Trostrunde';
  }
}

export function systemIdForStage(type: StageType): TournamentSystemId {
  switch (type) {
    case 'BREAK': return 'groups';
    case 'ROUND_ROBIN': return 'round-robin';
    case 'GROUPS': return 'groups';
    case 'SWISS': return 'swiss';
    case 'KNOCKOUT': return 'knockout';
    // Frühere experimentelle Formate werden nicht mehr angeboten.
    case 'DOUBLE_ELIMINATION': return 'knockout';
    case 'PLACEMENT': return 'groups';
  }
}

export function createPhaseTemplate(
  type: StageType,
  sequence: number,
  settings: Partial<CreationPhaseTemplate> = {},
): CreationPhaseTemplate {
  return {
    key: `${type.toLowerCase()}-${sequence}`,
    label: stageLabel(type),
    type,
    defaultBestOf: defaultBestOfForStage(type),
    ...settings,
  };
}

export function knockoutRoundLabels(entrantCount: number): string[] {
  const entrants = Math.max(2, Math.trunc(entrantCount));
  const bracketSize = 2 ** Math.ceil(Math.log2(entrants));
  const rounds = Math.log2(bracketSize);
  const labels: string[] = [];

  for (let round = rounds; round >= 1; round -= 1) {
    const playersInRound = 2 ** round;
    if (playersInRound === 2) labels.push('Finale');
    else if (playersInRound === 4) labels.push('Halbfinale');
    else if (playersInRound === 8) labels.push('Viertelfinale');
    else if (playersInRound === 16) labels.push('Achtelfinale');
    else if (playersInRound === 32) labels.push('Sechzehntelfinale');
    else labels.push(`Runde der ${playersInRound}`);
  }

  return labels;
}

export function knockoutEntrantPresets(maxParticipants: number): number[] {
  const maximum = Math.max(2, Math.trunc(maxParticipants));
  return knockoutEntrantOptions.filter((count) => count <= maximum);
}

export function isTerminalStage(type: StageType): boolean {
  return type === 'KNOCKOUT' || type === 'DOUBLE_ELIMINATION';
}

export function hasValidTerminalStageOrder(types: StageType[]): boolean {
  const terminalIndex = types.findIndex(isTerminalStage);
  return terminalIndex === -1 || terminalIndex === types.length - 1;
}

/** A break needs a competition before and after it; two breaks cannot overlap. */
export function hasValidBreakStageOrder(types: StageType[]): boolean {
  return types.every((type, index) => type !== 'BREAK' ||
    (index > 0 && index < types.length - 1 &&
      types[index - 1] !== 'BREAK' && types[index + 1] !== 'BREAK'));
}

export function resizeKnockoutBestOf(current: number[], nextLength: number, fallback: number): number[] {
  const next = Array.from({ length: nextLength }, () => fallback);
  const copyCount = Math.min(current.length, nextLength);
  for (let offset = 1; offset <= copyCount; offset += 1) {
    next[nextLength - offset] = current[current.length - offset];
  }
  return next;
}
