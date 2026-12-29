import type { DemoTournament } from '@/data/demoTournaments';
import { competitionColor } from '@/domain/eventDisplay';
import { eligibleEventTables } from '@/domain/eventVenue';
import { getGroupQualificationHints } from '@/domain/groupQualification';
import { decodeMatchSlot } from '@/domain/matchSlots';
import { sportScoring } from '@/domain/sportScoring';
import type { VenueLayout } from '@/domain/venueLayout';
import type { EventControlState } from './eventControlState';
import {
  buildMockBracket,
  buildMockGroups,
  buildRoundRobinStandings,
  buildSwissStandings,
  type MockBracketMatch,
} from './mockCompetitionViews';
import {
  getActiveStage,
  getNextCompetitionStage,
  getStageEntrants,
  isStageCompleted,
} from './mockPhaseLifecycle';
import {
  eventAssignmentReason,
  getEventRuntimeSnapshot,
  getMockQueueAssignableTables,
  getMockStageMatches,
  getTotalSwissRoundCount,
  type EventRuntimeEntry,
  type MockRuntimeMatch,
} from './mockRuntime';
import { getStageWithdrawalLabel } from './mockWithdrawals';

export type HallEntry = { id: string; match: MockRuntimeMatch };
export type ProjectionInput = {
  name: string;
  ids: string[];
  competitions: DemoTournament[];
  layout?: VenueLayout;
  entries: Map<number, HallEntry>;
  blocked: Set<number>;
  valid: boolean;
  failed?: boolean;
  awards?: boolean;
  upcoming: HallEntry[];
};
export function orderedWaiting(
  entries: readonly EventRuntimeEntry[],
  priorities: Record<string, number>,
) {
  return [...entries].sort(
    (a, b) =>
      (priorities[b.tournament.id] ?? 0) - (priorities[a.tournament.id] ?? 0) ||
      Number(!!b.match.startedAt) - Number(!!a.match.startedAt) ||
      a.tournament.name.localeCompare(b.tournament.name, 'de-DE'),
  );
}
export function eventPreview(
  state: EventControlState,
  snapshot = getEventRuntimeSnapshot(state),
): HallEntry[] {
  if (snapshot.issues.length) return [];
  const occupied = new Set(snapshot.active.map((e) => e.match.physicalTable));
  const free = new Map(
    state.members.map((id) => [
      id,
      eligibleEventTables(state.venue, id).find((n) => !occupied.has(n)),
    ]),
  );
  return orderedWaiting(snapshot.waiting, state.priorities).flatMap((entry) => {
    const id = entry.tournament.id,
      table = free.get(id);
    return table && !eventAssignmentReason(state, snapshot, entry, table)
      ? [{ id, match: entry.match }]
      : [];
  });
}
export function singlePreview(t: DemoTournament, matches: MockRuntimeMatch[]): HallEntry[] {
  if (t.status !== 'RUNNING') return [];
  const eligible = getMockQueueAssignableTables(t);
  return matches
    .filter((m) => m.status === 'WAITING' && eligible.get(m.id)?.length)
    .map((match) => ({ id: t.id, match }));
}

type Name = { full: string; short: string };
function splitName(name: string, double: boolean) {
  return double ? name.split(/\s+\/\s+/) : [name];
}
// Abbreviate given names only where the resulting label remains unique.
export function projectionNames(t: Pick<DemoTournament, 'discipline' | 'participantNames'>) {
  const double = t.discipline === 'DOUBLES';
  const names = new Set(t.participantNames?.flatMap((n) => splitName(n, double)));
  const short = (full: string) => full.replace(/^(\S)\S*\s+(.+)$/u, '$1. $2');
  const counts = new Map<string, number>();
  for (const name of names) counts.set(short(name), (counts.get(short(name)) ?? 0) + 1);
  return (name: string): Name[] =>
    splitName(name, double).map((full) => ({
      full,
      short: counts.get(short(full)) === 1 ? short(full) : full,
    }));
}
type Names = ReturnType<typeof projectionNames>;
export function confirmedGame(m: MockBracketMatch, names: Names) {
  const side = (value: string) => {
    const slot = decodeMatchSlot(value);
    return slot.kind === 'participant' ? names(slot.name) : slot.kind === 'bye' ? 'bye' : null;
  };
  const done = m.status === 'FINISHED',
    score = done ? m.score?.match(/^(\d+)\s*:\s*(\d+)$/) : null;
  return {
    a: side(m.sideA),
    b: side(m.sideB),
    done,
    omitted: !!m.omitted,
    scores: score ? [score[1], score[2]] : null,
    winnerSide: done && m.winner ? (m.winner === m.sideA ? 0 : m.winner === m.sideB ? 1 : -1) : -1,
    note: m.decidesTitle
      ? 'Entscheidend für Platz 1 und 2'
      : m.bothWithdrawn
        ? 'Beidseitiger Rückzug · Kein Sieger'
        : done && m.score === 'Beide Platz 3'
          ? 'Beide Platz 3'
          : done && m.score === 'W.O.'
            ? 'Kampflos'
            : '',
  };
}
export function projectionStage(t: DemoTournament) {
  const active = getActiveStage(t);
  return active && active.type !== 'BREAK'
    ? active
    : t.stages
        .slice()
        .reverse()
        .find((s) => s.type !== 'BREAK' && isStageCompleted(t, s));
}
function competition(t: DemoTournament, ids: string[]) {
  const stage = projectionStage(t);
  return {
    id: t.id,
    name: t.name,
    color: competitionColor(ids, t.id),
    discipline: t.discipline === 'DOUBLES' ? 'double' : 'single',
    paused: t.status === 'PAUSED' || getActiveStage(t)?.type === 'BREAK',
    stageId: stage?.id,
  };
}
type Competition = ReturnType<typeof competition>;
function sportItems(t: DemoTournament, c: Competition, names: Names) {
  const stage = projectionStage(t);
  if (!stage || !t.hasStarted) return { tables: [], kos: [] };
  if (['KNOCKOUT', 'DOUBLE_ELIMINATION', 'PLACEMENT'].includes(stage.type)) {
    const all = buildMockBracket(t, stage).map((r) => ({
      label: r.label,
      matches: r.matches.map((m) => confirmedGame(m, names)),
    }));
    const rounds = all.filter((r) => r.label !== 'Spiel um Platz 3');
    const third = all.find((r) => r.label === 'Spiel um Platz 3')?.matches[0];
    const games = all
      .flatMap((r) => r.matches)
      .filter((m) => !m.omitted && m.a !== 'bye' && m.b !== 'bye');
    return {
      tables: [],
      kos: rounds.length
        ? [{ c, rounds, third, completed: games.filter((m) => m.done).length, total: games.length }]
        : [],
    };
  }
  const swiss = stage.type === 'SWISS',
    sets = sportScoring(t.sport).mode === 'sets';
  const next = getNextCompetitionStage(t, stage);
  const qual = next
    ? stage.advancement.type === 'top_n' && stage.advancement.value > 0
      ? stage.advancement.value
      : Math.max(1, Number(next.settings.entrants) || 1)
    : 0;
  const completedStage = isStageCompleted(t, stage);
  const groups =
    stage.type === 'GROUPS'
      ? buildMockGroups(t, stage)
      : [
          {
            label: stage.name,
            standings: swiss ? buildSwissStandings(t, stage) : buildRoundRobinStandings(t, stage),
            matches: getMockStageMatches(t, stage).map((m) => ({
              status:
                m.status === 'FINISHED'
                  ? 'played'
                  : m.status === 'CANCELLED'
                    ? 'cancelled'
                    : 'open',
              round: m.round,
            })),
          },
        ];
  const withdrawn = new Set(
    groups.flatMap((g) =>
      g.standings.filter((r) => getStageWithdrawalLabel(t, r.name, stage.id)).map((r) => r.name),
    ),
  );
  const qualified =
    completedStage && next
      ? new Set(getStageEntrants(t, next))
      : getGroupQualificationHints(groups, qual, withdrawn).projected;
  const tables = groups
    .map((g, group) => {
      const matches = g.matches.filter((m) => m.status !== 'cancelled');
      const played = matches.filter((m) => m.status === 'played').length;
      const total = swiss ? getTotalSwissRoundCount(t, stage) : matches.length;
      const round = swiss
        ? Math.max(
            0,
            ...matches.map((m) =>
              'round' in m ? Number(String(m.round).match(/\d+/)?.[0]) || 0 : 0,
            ),
          )
        : 0;
      return {
        c,
        swiss,
        sets,
        group,
        qual,
        final: completedStage,
        label: g.label,
        completed: swiss ? round : played,
        total,
        progressLabel: swiss
          ? 'Runde ' + round + ' / ' + total
          : played + ' / ' + total + ' Spiele',
        players: g.standings.map((row) => ({
          ...row,
          name: names(row.name),
          withdrawn: withdrawn.has(row.name),
          qualified:
            !!qual &&
            (completedStage || played > 0) &&
            !withdrawn.has(row.name) &&
            qualified.has(row.name),
        })),
      };
    })
    .filter((g) => g.players.length);
  return { tables, kos: [] };
}
export function projectionData(input: ProjectionInput) {
  const { ids, competitions, valid, entries, layout, blocked } = input;
  const comps = competitions.map((t) => competition(t, ids));
  const names = new Map(competitions.map((t) => [t.id, projectionNames(t)]));
  const byId = new Map(comps.map((c) => [c.id, c]));
  const encounter = ({ id, match }: HallEntry) => {
    const c = byId.get(id),
      side = names.get(id);
    if (
      !c ||
      !side ||
      [match.sideA, match.sideB].some((n) => decodeMatchSlot(n).kind !== 'participant')
    )
      return null;
    return {
      id: match.id,
      c,
      a: side(match.sideA),
      b: side(match.sideB),
      phase: match.round,
      assigned: match.status === 'READY',
    };
  };
  const items = competitions
    .filter((t) => ['RUNNING', 'PAUSED'].includes(t.status))
    .map((t) => sportItems(t, byId.get(t.id)!, names.get(t.id)!));
  const hall = layout?.cells.map((cell) => {
    if (!cell.startsWith('table:')) return { cell };
    const number = Number(cell.slice(6)),
      entry = valid ? entries.get(number) : undefined;
    return { cell, number, game: entry ? encounter(entry) : null, blocked: blocked.has(number) };
  });
  return {
    name: input.name,
    valid,
    comps,
    layout: layout && { columns: layout.columns, rows: layout.rows, deskDock: layout.deskDock },
    hall,
    upcoming: valid
      ? input.upcoming.flatMap((entry) => {
          const game = encounter(entry);
          return game && entry.match.status === 'WAITING' ? [game] : [];
        })
      : [],
    tables: items.flatMap((i) => i.tables),
    kos: items.flatMap((i) => i.kos),
    idle: competitions.some((t) => t.status === 'PAUSED')
      ? 'Pause'
      : competitions.some((t) => t.status === 'RUNNING')
        ? 'Warte auf bestätigte Ergebnisse'
        : competitions.length && competitions.every((t) => t.status === 'FINISHED')
          ? 'Beendet'
          : competitions.some((t) => t.status === 'ABORTED')
            ? 'Abgebrochen'
            : competitions.length
              ? 'Geplant'
              : 'Noch keine Wettbewerbe',
  };
}
export type ProjectionModel = ReturnType<typeof projectionData>;
