import { displayNumber, type NumberBook } from '@/domain/matchNumbering';
import { books } from './workspaceState';
import {
  canEditMockMatch,
  findMockRuntimeMatch,
  getMockRuntimeMatches,
  isActiveTableMatch,
  isMockParticipantWithdrawn,
  getMockStoredResult,
  type MockRuntimeMatch,
} from './mockRuntime';
import { commitResultBatch } from './localTournamentStorage';

export type Circle = { eventId: string } | { tournamentId: string };
export function lookupAssignment(register: NumberBook[], scope: Circle, input: string) {
  const digits = /^#?(\d{1,5})$/.exec(input.trim())?.[1];
  if (!digits || (!Number(digits) && digits !== '00000'))
    throw Error('Bitte eine gültige Spielnummer eingeben.');
  const n = digits === '00000' ? 100000 : Number(digits);
  const book = register.find((b) =>
    'eventId' in scope
      ? b.kind === 'EXPLICIT' && b.id === scope.eventId
      : b.members.includes(scope.tournamentId),
  );
  const a = book?.assignments[n - 1];
  if (
    !book ||
    !a ||
    a.number !== n ||
    !book.members.includes(a.tournamentId) ||
    ('tournamentId' in scope && scope.tournamentId !== a.tournamentId)
  )
    throw Error('Spielnummer in dieser Auswahl unbekannt.');
  if (a.cancelled) throw Error('Spiel #' + displayNumber(n) + ' wurde storniert.');
  return a;
}
export function resolvePaperMatch(scope: Circle, input: string) {
  const a = lookupAssignment(books(), scope, input);
  const found = findMockRuntimeMatch(a.fixture);
  if (
    !found ||
    found.tournament.id !== a.tournamentId ||
    found.match.matchNumber !== displayNumber(a.number) ||
    found.tournament.participantIds?.[found.match.sideA] !== a.a ||
    found.tournament.participantIds?.[found.match.sideB] !== a.b
  )
    throw Error(
      'Die Zuordnung der Spielnummer hat sich geändert. Bitte Nummer und Paarung prüfen.',
    );
  const { tournament, match } = found;
  const finished = match.status === 'FINISHED';
  const active = isActiveTableMatch(match);
  const editable =
    canEditMockMatch(tournament, match.id) &&
    (finished ||
      (tournament.status === 'RUNNING' &&
        !isMockParticipantWithdrawn(tournament, match.sideA) &&
        !isMockParticipantWithdrawn(tournament, match.sideB) &&
        (active || match.status === 'WAITING' || match.status === 'LIVE') &&
        getMockRuntimeMatches(tournament).some((m) => m.id === match.id)));
  return { ...found, editable, finished, active, identity: JSON.stringify([a.matchId, a.a, a.b]) };
}

export function fixtureSnapshot(m: MockRuntimeMatch) {
  return JSON.stringify([
    m.id,
    m.matchNumber,
    m.sideA,
    m.sideB,
    m.status,
    m.bestOf,
    m.sport,
    m.score,
    m.sets ?? [],
    m.table,
    m.startedAt,
    m.eventId,
    m.physicalTable,
    m.decision,
    m.extraTimeProgress,
  ]);
}

export function commitResult<T>(match: MockRuntimeMatch, action: () => T) {
  return commitResultBatch(() => {
    const found = findMockRuntimeMatch(match.id);
    if (!found || fixtureSnapshot(found.match) !== fixtureSnapshot(match))
      throw Error('Begegnung wurde inzwischen geändert. Bitte Spiel und Ergebnis erneut prüfen.');
    if (match.matchNumber) {
      const current = resolvePaperMatch({ tournamentId: found.tournament.id }, match.matchNumber);
      if (!current.active && !current.editable)
        throw Error('Diese Partie ist für die Eingabe gesperrt.');
    }
    const result = action();
    if (match.status === 'FINISHED') {
      const saved = getMockStoredResult(match.id);
      if (
        saved &&
        JSON.stringify([saved.sets, saved.decisionSide, saved.decision]) ===
          JSON.stringify([match.sets, match.decisionSide, match.decision])
      ) {
        throw Error('Dieses Ergebnis ist bereits gespeichert.');
      }
    }
    return result;
  });
}
