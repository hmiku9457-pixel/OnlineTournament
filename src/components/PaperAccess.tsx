import { useEffect, useRef, useState } from 'react';
import { SportResultEntry } from './SportResultEntry';
import { resolvePaperMatch, type Circle } from '@/services/paperResult';
import {
  getTournamentStorageError,
  isRemoteTournamentStorage,
} from '@/services/localTournamentStorage';
import {
  canEditMockMatch,
  isActiveTableMatch,
  type MockRuntimeMatch,
} from '@/services/mockRuntime';
import type { DemoTournament } from '@/data/demoTournaments';
import './PaperAccess.css';

export function ResultAccess({
  match,
  tournament,
  canChange,
  onSaved,
  onCompleted,
  correction = false,
}: {
  match: MockRuntimeMatch;
  tournament: DemoTournament;
  canChange: boolean;
  onSaved: () => void;
  onCompleted: () => void;
  correction?: boolean;
}) {
  const stage = tournament.stages.find((s) => s.id === match.stageId);
  const finished = match.status === 'FINISHED';
  const active = isActiveTableMatch(match);
  const [accepted, approve] = useState(false);
  const allow = canChange && canEditMockMatch(tournament, match.id);
  const editing = allow && (finished ? correction || accepted : active || accepted);
  const table = match.physicalTable ? 'Hallentisch ' + match.physicalTable : match.table;
  return (
    <>
      <p className="muted">
        {match.matchNumber && '#' + match.matchNumber + ' · '}
        {tournament.name} · {match.phase} · {match.round} · {table}
      </p>
      <p>
        <strong>
          {match.sideA} gegen {match.sideB}
        </strong>{' '}
        ·{' '}
        {finished
          ? 'Gespeichert'
          : match.sets?.length
            ? 'Vorläufig'
            : active
              ? 'Läuft'
              : 'Wartet auf Zuweisung'}
      </p>
      {editing ? (
        <SportResultEntry
          match={match}
          directorEntry
          compact
          allowEditFinished={finished}
          swissAdminEntry={stage?.type === 'SWISS' || stage?.type === 'KNOCKOUT'}
          onSaved={onSaved}
          onCompleted={onCompleted}
        />
      ) : (
        <>
          {finished && <SportResultEntry match={match} compact />}
          {!allow ? (
            <p>Diese Partie ist für die Eingabe gesperrt.</p>
          ) : finished ? (
            <button className="btn" onClick={() => approve(true)}>
              Ergebnis korrigieren
            </button>
          ) : (
            <>
              <p>
                Kein Tisch zugewiesen. Nur nachtragen, wenn die Partie tatsächlich gespielt wurde.
                Spielnummer, Wettbewerb, Runde und Reihenfolge A/B mit dem Zettel abgleichen.
              </p>
              <button className="btn" onClick={() => approve(true)}>
                Paarung geprüft – Ergebnis nachtragen
              </button>
            </>
          )}
        </>
      )}
    </>
  );
}

export function PaperSearch({
  scope,
  disabled = false,
  onSaved,
}: {
  scope: Circle;
  disabled?: boolean;
  onSaved?: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const popup = useRef<HTMLDialogElement>(null);
  const [error, warn] = useState('');
  const [entry, show] = useState<ReturnType<typeof resolvePaperMatch>>();
  const refocus = useRef(false);
  function close() {
    refocus.current = true;
    popup.current?.close();
    show(undefined);
  }
  useEffect(() => {
    if (!entry) {
      if (refocus.current) {
        refocus.current = false;
        input.current?.focus();
        input.current?.select();
      }
      return;
    }
    if (!popup.current?.open) popup.current?.showModal();
    const refresh = () => {
      try {
        const latest = resolvePaperMatch(scope, entry.match.matchNumber!);
        if (entry.identity !== latest.identity)
          throw Error('Paarung geändert. Bitte Nummer erneut prüfen.');
        show(latest);
      } catch (e) {
        close();
        warn(String(e));
      }
    };
    window.addEventListener('tournament-canonical-refresh', refresh);
    return () => window.removeEventListener('tournament-canonical-refresh', refresh);
  }, [entry, scope]);
  if (isRemoteTournamentStorage()) return null;
  return (
    <div className="paper-lookup">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          warn('');
          try {
            show(resolvePaperMatch(scope, input.current!.value));
          } catch (err) {
            warn(err instanceof Error ? err.message : 'Spiel nicht gefunden.');
          }
        }}
      >
        <input
          ref={input}
          aria-label="Spielnummer"
          placeholder="Spielnummer"
          inputMode="numeric"
          autoComplete="off"
          disabled={disabled}
          onChange={() => warn('')}
        />
        <button className="btn small" disabled={disabled}>
          Suchen
        </button>
      </form>
      {error && (
        <small role="alert" className="field-error">
          {error}
        </small>
      )}
      {entry && (
        <dialog
          className="event-action-dialog event-live-dialog paper-result"
          aria-label="Spielnummer prüfen"
          ref={popup}
          onCancel={(e) => {
            e.preventDefault();
            close();
          }}
        >
          <header>
            <h2>Spiel #{entry.match.matchNumber}</h2>
            <button className="btn small" onClick={close}>
              Schließen
            </button>
          </header>
          <ResultAccess
            key={entry.identity}
            match={entry.match}
            tournament={entry.tournament}
            canChange={entry.editable && (!disabled || !!getTournamentStorageError())}
            onSaved={() => {
              onSaved?.();
              try {
                show(resolvePaperMatch(scope, entry.match.matchNumber!));
              } catch {
                close();
              }
            }}
            onCompleted={close}
          />
        </dialog>
      )}
    </div>
  );
}
