import { useEffect, useRef, useState } from 'react';
import type { TournamentEvent } from '@/domain/eventStore';
import { confirmedEventIdentity } from '@/domain/eventPeople';

import { identityVersion, identityPreview, editIdentity } from '@/services/eventIdentity';
import { competitionColor } from '@/domain/eventDisplay';
import { isMockParticipantWithdrawn } from '@/services/mockRuntime';
import { IdentityCorrection } from './IdentityCorrection';
import { ask } from './ask';

import { reviewState } from '@/services/eventIdentity';
export function IdentityReview({
  event,
  close,
  manual = false,
  disabled = false,
}: {
  event: TournamentEvent;
  close: () => void;
  manual?: boolean;
  disabled?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  const { people, tournaments, links, questions } = reviewState(event);
  const [initial] = useState(questions.length);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [custom, setCustom] = useState(manual);
  const q = questions[0],
    locked = busy || disabled;
  const title = custom ? 'Teilnehmer verknüpfen' : 'Namensgleiche Spieler prüfen';
  async function answer(distinct: boolean) {
    if (locked || !q) return;
    const version = identityVersion(event);
    setBusy(true);
    setError('');
    try {
      const games = identityPreview(event, q.a.key, q.b.key);
      if (
        games.length ||
        tournaments.some(
          (t) =>
            [q.a.tournamentId, q.b.tournamentId].includes(t.id) &&
            (t.hasStarted || ['FINISHED', 'ABORTED'].includes(t.status)),
        )
      ) {
        if (
          !(await ask(
            [
              q.a.name + ' · ' + q.a.tournamentName,
              q.b.name + ' · ' + q.b.tournamentName,
              ...games,
              'Ergebnisse und Platzierungen bleiben erhalten.',
            ].join(' · '),
            'Zuordnung speichern',
            distinct ? 'Als verschiedene Personen führen?' : 'Als dieselbe Person führen?',
          ))
        )
          return;
      }
      await editIdentity(event, version, q.a.key, q.b.key, distinct ? 'different' : 'same');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Zuordnung nicht gespeichert.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      className="event-action-dialog ep-roster-dialog"
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button className="btn small" disabled={busy} onClick={close}>
          Schließen
        </button>
      </header>
      {custom ? (
        <>
          <IdentityCorrection
            event={event}
            people={people}
            links={links}
            disabled={locked}
            onBusy={setBusy}
            onHall={close}
          />
          {q && (
            <button className="btn" disabled={busy} onClick={() => setCustom(false)}>
              Zum geführten Namensabgleich ({questions.length})
            </button>
          )}
        </>
      ) : q ? (
        <>
          <p>
            {questions.length} {questions.length === 1 ? 'offener Vergleich' : 'offene Vergleiche'}{' '}
            · Vergleich {Math.max(1, initial - questions.length + 1)} von{' '}
            {Math.max(initial, questions.length)}
          </p>
          <progress
            style={{ width: '100%' }}
            value={Math.max(0, initial - questions.length)}
            max={Math.max(initial, questions.length)}
          />
          <div className="event-identity-compare">
            {[q.a, q.b].map((p) => {
              const t = tournaments.find((t) => t.id === p.tournamentId)!,
                entry = p.entryName ?? p.name;
              const id = confirmedEventIdentity(p, links);
              return (
                <div key={p.key} className="event-identity-person">
                  <b style={{ color: competitionColor(event.members, t.id) }}>{t.name}</b>
                  <strong>{p.name}</strong>
                  {p.entryName && <small>Doppel · {p.entryName}</small>}
                  <small>
                    Spielercode {t.participantCodes?.[entry] ?? '–'} ·{' '}
                    {isMockParticipantWithdrawn(t, entry)
                      ? 'Zurückgezogen'
                      : t.status === 'ABORTED'
                        ? 'Abgebrochen'
                        : t.status === 'FINISHED'
                          ? 'Beendet'
                          : 'Aktiv'}
                  </small>
                  {id &&
                    people
                      .filter(
                        (other) =>
                          other.key !== p.key && confirmedEventIdentity(other, links) === id,
                      )
                      .map((other) => (
                        <small key={other.key}>
                          Verknüpft mit {other.name} · {other.tournamentName}
                        </small>
                      ))}
                </div>
              );
            })}
          </div>
          <h3>Handelt es sich um dieselbe Person?</h3>
          <div className="event-identity-answer">
            <button className="btn primary" disabled={locked} onClick={() => void answer(false)}>
              Dieselbe Person
            </button>
            <button className="btn" disabled={locked} onClick={() => void answer(true)}>
              Verschiedene Personen
            </button>
          </div>
          <div className="event-identity-secondary">
            <button className="btn small" disabled={busy} onClick={() => setCustom(true)}>
              Manuelle Zuordnung
            </button>
            <button className="btn small" disabled={busy} onClick={close}>
              Später prüfen
            </button>
          </div>
        </>
      ) : (
        <p role="status">Alle Vergleiche abgeschlossen.</p>
      )}
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
    </dialog>
  );
}
