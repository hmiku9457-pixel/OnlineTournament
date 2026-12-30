import { useEffect, useRef, type ReactNode } from 'react';
import { ParticipantName } from './Operations';
import { ResultAccess } from './PaperAccess';
import {
  getMockStageMatches,
  getTieMatches,
  getMockRuntimeMatches,
  isMockParticipantWithdrawn,
  withdrawMockParticipant,
  canWithdrawMockParticipant,
} from '@/services/mockRuntime';
import { isStageStarted, getActiveStage } from '@/services/mockPhaseLifecycle';
import { competitionColor } from '@/domain/eventDisplay';
import { runLocalEventBatch } from '@/services/localTournamentStorage';
function RosterDialog({
  title,
  children,
  close,
  busy,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  busy: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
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
      {children}
    </dialog>
  );
}
import { IdentityReview } from './IdentityReview';
import { reviewState, type RosterChange } from '@/services/eventIdentity';
import { ask } from './ask';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { DemoTournament } from '@/data/demoTournaments';
import { listEvents, type TournamentEvent } from '@/domain/eventStore';
import {
  reconcileEventRoster,
  splitRosterName,
  randomRosterPairs,
  doublePool,
  changePending,
  type EventRosterPerson,
} from '@/domain/eventRoster';
import { eventPeople, eventSidePeople } from '@/domain/eventPeople';
import { participantNameKey, isAllowedParticipantName } from '@/domain/participantNames';
import { hasStartedAnyStage } from '@/domain/prestartPhasePlanning';
import { getPhaseLifecycle } from '@/services/mockPhaseLifecycle';
import {
  addMockParticipant,
  removeMockParticipantPrestart,
  updateMockParticipantName,
  getAllMockTournaments,
} from '@/services/mockTournamentStore';
import { editIdentity, identityVersion } from '@/services/eventIdentity';
import { flushPendingLocalTournamentWrites } from '@/services/localTournamentStorage';

import { onlineWorkspaceUrl } from '@/services/onlineTournaments';

const editable = (t: DemoTournament) =>
  !hasStartedAnyStage(t, getPhaseLifecycle(t).startedStageIds) &&
  ['DRAFT', 'REGISTRATION', 'READY'].includes(t.status);
export function EventParticipantsPanel({
  event,
  tournaments,
  locked,
  onSave,
}: {
  event: TournamentEvent;
  tournaments: DemoTournament[];
  locked: boolean;
  onSave: (roster: RosterChange) => Promise<void>;
}) {
  const [first, setFirst] = useState(''),
    [last, setLast] = useState(''),
    [query, setQuery] = useState(''),
    [message, setMessage] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const [review, setReview] = useState<'' | 'manual' | 'guided'>(''),
    [partnerSearch, searchPartners] = useState('');
  const pending = event.source === 'local' ? reviewState(event).questions.length : 0;
  const [selected, setSelected] = useState<string[]>([]),
    [doubleId, setDoubleId] = useState(''),
    [mergeId, setMergeId] = useState(''),
    [editId, setEditId] = useState('');
  const [panel, setPanel] = useState<'data' | 'matches' | 'withdraw' | ''>(''),
    [choices, choose] = useState<string[]>([]),
    [game, setGame] = useState('');
  const [competition, setCompetition] = useState(''),
    [status, setStatus] = useState('');
  const roster = reconcileEventRoster(event.roster ?? [], tournaments);
  const membershipCount = (p: EventRosterPerson) => p.keys.length + (p.pendingDoubles?.length ?? 0);
  const entries = eventPeople(tournaments.filter((t) => t.discipline !== 'TEAMS'));
  const columns = tournaments.filter((t) => t.discipline !== 'TEAMS'),
    doubles = tournaments.filter((t) => t.discipline === 'DOUBLES');
  const double = doubles.find((t) => t.id === doubleId) ?? doubles[0];

  const disabled = locked || busy || event.source !== 'local';
  const entryFor = (p: EventRosterPerson, t: DemoTournament) =>
    entries.find((e) => e.tournamentId === t.id && p.keys.includes(e.key));
  const current = () => getAllMockTournaments().filter((t) => event.members.includes(t.id));
  const fresh = () => reconcileEventRoster(event.roster ?? [], current());
  function assertWrite() {
    if (disabled) throw new Error('Teilnehmerbearbeitung gesperrt.');
  }
  async function execute(action: () => Promise<void>, success: string) {
    if (disabled) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      assertWrite();
      const persisted = (await listEvents(null)).find(
        (e) => e.id === event.id && e.source === 'local',
      );
      if (!persisted || persisted.revision !== event.revision)
        throw new Error('Veranstaltung wurde geändert. Bitte neu laden.');
      assertWrite();
      await action();
      setMessage(success);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Speicherung nicht bestätigt.');
    } finally {
      setBusy(false);
    }
  }
  async function mutate(action: RosterChange) {
    await flushPendingLocalTournamentWrites();
    assertWrite();
    await onSave(action);
  }
  function register(person: EventRosterPerson, id: string) {
    const t = current().find((t) => t.id === id);
    if (!t || !editable(t) || t.discipline === 'TEAMS') throw Error('Wettbewerb nicht mehr offen.');
    if (t.discipline === 'DOUBLES') {
      if (eventPeople([t]).some((e) => person.keys.includes(e.key)))
        throw Error('Bereits im Doppel gemeldet.');
      changePending(person, id, true);
      return;
    }
    const [f, l] = splitRosterName(person.name),
      result = addMockParticipant(t.id, f, l);
    if (!result.ok) throw Error(result.error ?? 'Meldung nicht möglich.');
    person.keys.push(
      eventSidePeople(
        current().find((x) => x.id === t.id)!,
        f + ' ' + l,
      )[0].key,
    );
  }
  function assign(p: EventRosterPerson, t: DemoTournament) {
    void execute(
      async () =>
        mutate(() => {
          const rows = fresh(),
            person = rows.find((x) => x.id === p.id);
          if (!person) throw Error('Teilnehmer fehlt.');
          register(person, t.id);
          return rows;
        }),
      'Teilnehmer zugeordnet.',
    );
  }
  async function confirmNamesakes([a, b]: [EventRosterPerson, EventRosterPerson]) {
    if (!double || !canPair) return;
    if (!(await ask(
      `Sind „${a.name}“ und „${b.name}“ zwei verschiedene Personen? Sie werden für ${double.name} als Doppel gemeldet und in allen Wettbewerben getrennt geführt.`,
      'Zwei Personen bestätigen und Doppel bilden',
      'Gleichnamige Doppelpartner prüfen',
    ))) return;
    await execute(
      () => mutate(() => ({ tournamentId: double.id, confirmedNamesakes: [a.id, b.id] })),
      'Doppel gebildet. Beide Personen werden getrennt geführt.',
    );
  }
  function addPairs(pairs: [string, string][]) {
    if (!double || !pairs.length) return;
    void execute(
      async () =>
        mutate(() => {
          const rows = fresh();
          for (const [a, b] of pairs) {
            const p = rows.find((x) => x.id === a),
              q = rows.find((x) => x.id === b),
              latest = current().find((t) => t.id === double.id);
            if (!p || !q || p.id === q.id || !latest || !editable(latest))
              throw new Error('Doppelpartner oder bearbeitbares Turnier fehlt.');
            const pool = doublePool(rows, latest).available;
            if (!pool.includes(p) || !pool.includes(q))
              throw Error(
                'Doppelmeldung geändert oder Name nicht eindeutig. Bitte Auswahl prüfen.',
              );
            changePending(p, latest.id, false);
            changePending(q, latest.id, false);
            const [f, l] = splitRosterName(p.name),
              [pf, pl] = splitRosterName(q.name);
            const result = addMockParticipant(latest.id, f, l, pf, pl);
            if (!result.ok) throw new Error(result.error ?? 'Doppel konnte nicht gebildet werden.');
            const updated = current().find((t) => t.id === latest.id)!;
            const keys = eventSidePeople(updated, f + ' ' + l + ' / ' + pf + ' ' + pl);
            p.keys = [...p.keys, keys[0].key];
            q.keys = [...q.keys, keys[1].key];
          }
          return rows;
        }),
      pairs.length + ' Doppel gebildet.',
    );
    setSelected([]);
  }
  async function removeEntry(t: DemoTournament, name: string, remove?: EventRosterPerson) {
    const pair = t.discipline === 'DOUBLES' && !!name;
    const withdrawn = pair && isMockParticipantWithdrawn(t, name);
    const detail = withdrawn
      ? 'Zurückgezogene Spieler werden nicht erneut angemeldet.'
      : remove
        ? 'Der Partner bleibt für die Doppelbildung gemeldet.'
        : 'Beide Spieler bleiben zur Doppelbildung gemeldet.';
    const info = [
      t.name,
      remove?.name,
      pair && 'Doppel ' + name + ' wird aufgelöst. ' + detail,
      'Andere Wettbewerbe und Veranstaltungsdaten bleiben erhalten.',
    ]
      .filter(Boolean)
      .join(' · ');
    if (
      !(await ask(
        info,
        remove ? 'Meldung entfernen' : 'Doppel auflösen',
        remove ? 'Wettbewerbsmeldung entfernen?' : 'Doppel auflösen?',
        true,
      ))
    )
      return;
    setSelected([]);
    void execute(
      async () =>
        mutate(() => {
          const rows = fresh(),
            latest = current().find((x) => x.id === t.id);
          if (!latest || !editable(latest))
            throw Error('Meldung kann nur vor dem Turnierstart aufgelöst werden.');
          const keys = new Set(name ? eventSidePeople(latest, name).map((p) => p.key) : []);
          const affected = rows.filter((p) => p.keys.some((k) => keys.has(k)));
          if (
            (name && affected.length !== keys.size) ||
            (remove &&
              !rows.some(
                (p) =>
                  p.id === remove.id &&
                  (name ? affected.includes(p) : p.pendingDoubles?.includes(t.id)),
              )) ||
            (pair && withdrawn !== isMockParticipantWithdrawn(latest, name))
          )
            throw Error('Meldung geändert. Bitte nochmals prüfen.');
          if (name) removeMockParticipantPrestart(latest.id, name);
          for (const p of rows) {
            if (affected.includes(p)) {
              p.keys = p.keys.filter((k) => !keys.has(k));
              if (pair && !withdrawn) changePending(p, t.id, true);
            }
            if (p.id === remove?.id) changePending(p, t.id, false);
          }
          return rows;
        }),
      remove ? 'Meldung entfernt.' : 'Doppel aufgelöst.',
    );
  }
  function merge(a: EventRosterPerson, b: EventRosterPerson) {
    void execute(async () => {
      const all = fresh(),
        x = all.find((p) => p.id === a.id),
        y = all.find((p) => p.id === b.id);
      if (!x || !y || x.id === y.id || participantNameKey(x.name) !== participantNameKey(y.name))
        throw new Error('Nur ausdrücklich identische Namensmeldungen zusammenführen.');
      const keys = [...x.keys, ...y.keys],
        members = eventPeople(current())
          .filter((e) => keys.includes(e.key))
          .map((e) => e.tournamentId);
      if (new Set(members).size !== members.length)
        throw new Error('Eine Person darf nicht zweimal im selben Wettbewerb gemeldet sein.');
      const pendingDoubles = [...(x.pendingDoubles ?? []), ...(y.pendingDoubles ?? [])];
      if (new Set([...members, ...pendingDoubles]).size !== members.length + pendingDoubles.length)
        throw Error('Doppelte Wettbewerbszuordnung.');
      if (x.keys.length && y.keys.length)
        await editIdentity(event, identityVersion(event), x.keys[0], y.keys[0], 'same');
      else
        await onSave(() =>
          all
            .filter((p) => p.id !== y.id)
            .map((p) => (p.id === x.id ? { ...p, keys, pendingDoubles } : p)),
        );
      setMergeId('');
    }, 'Personen verknüpft.');
  }
  function saveName() {
    const name = first.trim() + ' ' + last.trim();
    if (!first.trim() || !last.trim() || !isAllowedParticipantName(name)) {
      setError('Bitte gültigen Vor- und Nachnamen eingeben.');
      return;
    }
    void execute(
      async () => {
        const rows = fresh(),
          old = rows.find((p) => p.id === editId);
        if (!old) {
          if (editId) throw Error('Teilnehmer fehlt.');
          await mutate(() => {
            const latest = fresh(),
              created: EventRosterPerson = { id: crypto.randomUUID(), name, keys: [] };
            for (const id of choices) register(created, id);
            return [...latest, created];
          });
        } else {
          await mutate(() => {
            const latestRows = fresh(),
              person = latestRows.find((p) => p.id === editId);
            if (!person) throw new Error('Teilnehmer fehlt.');
            if (current().some((t) => person.pendingDoubles?.includes(t.id) && !editable(t)))
              throw Error('Name nach Wettbewerbsstart geschützt.');
            for (const e of eventPeople(current()).filter((e) => person.keys.includes(e.key))) {
              const t = current().find((t) => t.id === e.tournamentId)!;
              if (!editable(t))
                throw new Error(
                  'Name kann nach Turnierstart nicht veranstaltungsweit geändert werden.',
                );
              const entry = e.entryName ?? e.name,
                parts = entry.split(/\s+\/\s+/);
              if (t.discipline === 'DOUBLES') parts[eventSidePeople(t, entry).findIndex(slot => slot.key === e.key)] = name;
              else parts[0] = name;
              const [f, l] = splitRosterName(parts[0]),
                [pf, pl] = parts[1] ? splitRosterName(parts[1]) : ['', ''];
              if (
                !updateMockParticipantName(
                  t.id,
                  entry,
                  f,
                  l,
                  t.participantCodes?.[entry] ?? '',
                  pf,
                  pl,
                )
              )
                throw new Error('Name ist in einem Wettbewerb ungültig oder bereits vergeben.');
            }
            return latestRows.map((p) => (p.id === person.id ? { ...p, name } : p));
          });
        }
        closePanel();
      },
      editId ? 'Teilnehmer geändert.' : 'Teilnehmer angelegt.',
    );
  }
  const pool = double ? doublePool(roster, double) : { available: [], pending: [], namesakes: [], count: 0 };
  const available = pool.available;
  const canPair = double && !disabled && editable(double);
  const activeSelection = selected.filter((id) => available.some((p) => p.id === id));
  const pendingLocked = (p: EventRosterPerson) =>
    columns.some((t) => p.pendingDoubles?.includes(t.id) && !editable(t));
  const liveNames = new Map(
    columns.map((t) => [
      t.id,
      new Set(
        getMockRuntimeMatches(t)
          .filter(
            (m) =>
              ['LIVE', 'READY', 'CONFIRMATION'].includes(m.status) && m.table.startsWith('Tisch '),
          )
          .flatMap((m) => [m.sideA, m.sideB]),
      ),
    ]),
  );
  function stateFor(person: EventRosterPerson, t: DemoTournament) {
    const e = entryFor(person, t);
    if (!e) return person.pendingDoubles?.includes(t.id) ? 'Ohne Partner' : 'Nicht gemeldet';
    const name = e.entryName ?? e.name;
    return isMockParticipantWithdrawn(t, name)
      ? 'Zurückgezogen'
      : liveNames.get(t.id)?.has(name)
        ? 'Spielt gerade'
        : t.status === 'FINISHED'
          ? 'Beendet'
          : t.status === 'ABORTED'
            ? 'Abgebrochen'
            : 'Aktiv';
  }
  const visible = roster.filter(
    (p) =>
      participantNameKey(p.name).includes(participantNameKey(query)) &&
      ((!competition && !status) ||
        columns.some(
          (t) =>
            (!competition || t.id === competition) &&
            (status ? stateFor(p, t) === status : stateFor(p, t) !== 'Nicht gemeldet'),
        )),
  );
  const person = roster.find((p) => p.id === editId);
  const memberEntries = person
    ? columns.flatMap((t) => {
        const e = entryFor(person, t);
        return e
          ? [{ t, name: e.entryName ?? e.name, key: e.key, phase: getActiveStage(t)?.id }]
          : [];
      })
    : [];
  function closePanel() {
    setPanel('');
    setFirst('');
    setLast('');
    setEditId('');
    setGame('');
    choose([]);
    setError('');
  }
  function openPanel(kind: typeof panel, p?: EventRosterPerson) {
    closePanel();
    if (p) {
      setEditId(p.id);
      if (kind === 'data') {
        const [f, ...rest] = p.name.split(' ');
        setFirst(f);
        setLast(rest.join(' '));
      }
    }
    setPanel(kind);
  }
  async function withdraw() {
    if (!person || !choices.length || locked || busy || event.source !== 'local') return;
    setBusy(true);
    setError('');
    try {
      await flushPendingLocalTournamentWrites();
      const saved = (await listEvents(null)).find((e) => e.id === event.id);
      if (
        !saved ||
        saved.revision !== event.revision ||
        identityVersion(saved) !== identityVersion(event)
      )
        throw Error('Zuordnung geändert. Bitte neu öffnen.');
      runLocalEventBatch(() => {
        const latest = current(),
          confirmed = reconcileEventRoster(saved.roster ?? [], latest).find(
            (p) => p.id === person.id,
          );
        for (const id of choices) {
          const original = memberEntries.find((e) => e.t.id === id),
            t = latest.find((t) => t.id === id);
          const e = eventPeople(latest).find((x) => x.key === original?.key);
          if (
            !original ||
            !t ||
            !e ||
            !confirmed?.keys.includes(e.key) ||
            (e.entryName ?? e.name) !== original.name ||
            t.status !== original.t.status ||
            getActiveStage(t)?.id !== original.phase ||
            !canWithdrawMockParticipant(t, original.name) ||
            !withdrawMockParticipant(t, original.name)
          )
            throw Error('Rückzug nicht mehr zulässig. Auswahl erneut prüfen.');
        }
      });
      await flushPendingLocalTournamentWrites();
      closePanel();
      setMessage('Rückzug gespeichert.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Rückzug nicht bestätigt.');
    } finally {
      setBusy(false);
    }
  }
  const games =
    panel === 'matches'
      ? memberEntries.flatMap(({ t, name }) =>
          t.stages
            .filter((s) => isStageStarted(t, s))
            .flatMap((s) => [...getMockStageMatches(t, s), ...getTieMatches(t, s)])
            .filter((m) => m.sideA === name || m.sideB === name)
            .map((m) => ({ t, m })),
        )
      : [];
  const currentGame = games.find((x) => x.m.id === game);
  const mergeCandidates = roster.filter(
    (p) =>
      p.id !== mergeId &&
      participantNameKey(p.name) ===
        participantNameKey(roster.find((x) => x.id === mergeId)?.name ?? ''),
  );
  return (
    <section
      className="card event-participants"
      aria-label="Veranstaltungsweite Teilnehmerverwaltung"
    >
      <header>
        <h2>Teilnehmer</h2>
        <p className="muted">
          {roster.length} Personen · {tournaments.length} Wettbewerbe ·{' '}
          {roster.filter((p) => membershipCount(p) > 1).length} Mehrfachmeldungen
        </p>
      </header>
      {event.source === 'online' && (
        <p className="callout">
          Online-Meldungen sind hier vorerst schreibgeschützt. Änderungen im jeweiligen
          Online-Turnier vornehmen.
        </p>
      )}
      {!!pending && (
        <div className="ep62-head callout">
          <strong>
            {pending} {pending === 1 ? 'offener Vergleich' : 'offene Vergleiche'}
          </strong>
          <button
            className="btn primary small"
            disabled={disabled}
            onClick={() => setReview('guided')}
          >
            Jetzt prüfen
          </button>
        </div>
      )}
      {review && (
        <IdentityReview
          event={event}
          manual={review === 'manual'}
          disabled={disabled}
          close={() => setReview('')}
        />
      )}
      {event.source === 'local' && (
        <div className="ep62-head">
          <button
            className="btn small"
            disabled={disabled || !entries.length}
            onClick={() => setReview('manual')}
          >
            Teilnehmer verknüpfen
          </button>
          <button
            className="btn primary small"
            disabled={disabled}
            onClick={() => openPanel('data')}
          >
            + Teilnehmer anlegen
          </button>
        </div>
      )}
      <div className="event-people-toolbar">
        <input
          aria-label="Teilnehmer suchen"
          type="search"
          placeholder="Teilnehmer suchen …"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select
          aria-label="Wettbewerbsfilter"
          value={competition}
          onChange={(e) => setCompetition(e.target.value)}
        >
          <option value="">Alle Wettbewerbe</option>
          {columns.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Teilnahmestatus"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="">Jeder Status</option>
          {[
            'Aktiv',
            'Spielt gerade',
            'Zurückgezogen',
            'Ohne Partner',
            'Nicht gemeldet',
            'Beendet',
            'Abgebrochen',
          ].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </div>
      {!panel && error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
      <div className="ep-matrix">
        <table>
          <thead>
            <tr>
              <th>Teilnehmer</th>
              {columns.map((t) => (
                <th key={t.id} style={{ color: competitionColor(event.members, t.id) }}>
                  {t.name}
                  <small>
                    {editable(t)
                      ? 'Vor Start'
                      : t.status === 'PAUSED'
                        ? 'Pausiert'
                        : t.status === 'FINISHED'
                          ? 'Beendet'
                          : t.status === 'ABORTED'
                            ? 'Abgebrochen'
                            : 'Läuft'}
                  </small>
                </th>
              ))}
              <th>Aktionen</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((p) => (
              <tr key={p.id} className="ep-person">
                <td>
                  <ParticipantName name={p.name} />
                  {membershipCount(p) > 1 && (
                    <small title="Mehrfachmeldung"> ×{membershipCount(p)}</small>
                  )}
                </td>
                {columns.map((t) => {
                  const e = entryFor(p, t),
                    state = stateFor(p, t);
                  return (
                    <td key={t.id} data-state={state}>
                      {state !== 'Nicht gemeldet' ? (
                        <>
                          <span className="membership-tag">{state}</span>
                          {editable(t) && (
                            <button
                              className="btn small"
                              aria-label={'Meldung ' + p.name + ' für ' + t.name + ' entfernen'}
                              disabled={disabled}
                              onClick={() => void removeEntry(t, e?.entryName ?? e?.name ?? '', p)}
                            >
                              ×
                            </button>
                          )}
                        </>
                      ) : (
                        editable(t) && (
                          <button
                            className="btn small"
                            aria-label={p.name + ' zu ' + t.name + ' zuordnen'}
                            title="Zuordnen"
                            disabled={disabled}
                            onClick={() => assign(p, t)}
                          >
                            +
                          </button>
                        )
                      )}
                    </td>
                  );
                })}
                <td>
                  {event.source === 'local' && (
                    <div className="ep-roster-actions">
                      <button className="btn small" onClick={() => openPanel('data', p)}>
                        Daten
                      </button>
                      <button className="btn small" onClick={() => openPanel('matches', p)}>
                        Spiele
                      </button>
                      <button
                        className="btn small danger-outline"
                        disabled={
                          busy ||
                          locked ||
                          !p.keys.length ||
                          columns.every(
                            (t) =>
                              !entryFor(p, t) ||
                              stateFor(p, t) === 'Zurückgezogen' ||
                              ['FINISHED', 'ABORTED'].includes(t.status),
                          )
                        }
                        onClick={() => openPanel('withdraw', p)}
                      >
                        Zurückziehen
                      </button>
                      {roster.some(
                        (x) =>
                          x.id !== p.id &&
                          participantNameKey(x.name) === participantNameKey(p.name),
                      ) && (
                        <button
                          className="btn small"
                          disabled={disabled}
                          onClick={() => {
                            setError('');
                            setMergeId(p.id);
                          }}
                        >
                          Identität prüfen
                        </button>
                      )}
                      {!p.keys.length && !p.pendingDoubles?.length && (
                        <button
                          className="btn small danger-outline"
                          disabled={disabled}
                          onClick={() =>
                            void execute(
                              async () => onSave(() => fresh().filter((x) => x.id !== p.id)),
                              'Teilnehmer entfernt.',
                            )
                          }
                        >
                          Entfernen
                        </button>
                      )}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {panel && (
        <RosterDialog
          busy={busy}
          close={closePanel}
          title={
            (panel === 'data'
              ? person
                ? 'Teilnehmerdaten'
                : 'Teilnehmer anlegen'
              : panel === 'matches'
                ? 'Spielübersicht'
                : 'Rückzug') + (person ? ' · ' + person.name : '')
          }
        >
          {error && (
            <p role="alert" className="field-error">
              {error}
            </p>
          )}
          {panel === 'data' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveName();
              }}
            >
              <fieldset
                disabled={
                  disabled ||
                  memberEntries.some(({ t }) => !editable(t)) ||
                  (!!person && pendingLocked(person))
                }
                className="ep62-form"
              >
                <label>
                  Vorname
                  <input
                    autoFocus
                    aria-label="Vorname"
                    value={first}
                    onChange={(e) => setFirst(e.target.value)}
                    required
                  />
                </label>
                <label>
                  Nachname
                  <input
                    aria-label="Nachname"
                    value={last}
                    onChange={(e) => setLast(e.target.value)}
                    required
                  />
                </label>
                {!person && (
                  <section>
                    <h3>Wettbewerbszuordnung</h3>
                    <small>Optional · Mehrfachauswahl möglich</small>
                    {columns.map((t) => (
                      <label
                        key={t.id}
                        style={{ borderLeftColor: competitionColor(event.members, t.id) }}
                      >
                        <input
                          type="checkbox"
                          disabled={!editable(t)}
                          checked={choices.includes(t.id)}
                          onChange={(e) =>
                            choose(
                              e.target.checked
                                ? [...choices, t.id]
                                : choices.filter((id) => id !== t.id),
                            )
                          }
                        />
                        <strong>{t.name}</strong>
                        <small>
                          {t.discipline === 'DOUBLES' ? 'Doppel' : 'Einzel'} · {t.participants}{' '}
                          {t.discipline === 'DOUBLES' ? 'Paare' : 'Teilnehmer'}
                        </small>
                        <b>{editable(t) ? 'Offen' : 'Geschlossen'}</b>
                      </label>
                    ))}
                  </section>
                )}
              </fieldset>
              {(memberEntries.some(({ t }) => !editable(t)) ||
                (!!person && pendingLocked(person))) && (
                <p>Name nach Wettbewerbsstart geschützt.</p>
              )}
              <div className="actions">
                <button type="button" className="btn" disabled={busy} onClick={closePanel}>
                  Abbrechen
                </button>
                <button
                  disabled={
                    disabled ||
                    memberEntries.some(({ t }) => !editable(t)) ||
                    (!!person && pendingLocked(person))
                  }
                  className="btn primary"
                >
                  {person ? 'Änderung speichern' : 'Teilnehmer anlegen'}
                </button>
              </div>
              {memberEntries.map(({ t, name }) => (
                <p key={t.id}>
                  {t.name} · Spielercode {t.participantCodes?.[name] ?? '–'} ·{' '}
                  <Link to={'/tournaments/' + t.id + '/control?participants=1'}>
                    Im Turnier bearbeiten
                  </Link>
                </p>
              ))}
            </form>
          )}
          {panel === 'matches' &&
            (currentGame ? (
              <>
                <button className="btn small" onClick={() => setGame('')}>
                  Alle Spiele
                </button>
                <ResultAccess
                  match={currentGame.m}
                  tournament={currentGame.t}
                  canChange={
                    !locked &&
                    !busy &&
                    currentGame.m.status !== 'CANCELLED' &&
                    (currentGame.m.status === 'FINISHED' ||
                      (currentGame.t.status === 'RUNNING' &&
                        getMockRuntimeMatches(currentGame.t).some(
                          (m) => m.id === currentGame.m.id,
                        )))
                  }
                  onCompleted={() => setGame('')}
                  onSaved={() => setGame('')}
                />
              </>
            ) : (
              <>
                {!games.length && <p>Keine Spiele vorhanden.</p>}
                {games.map(({ m, t }) => (
                  <div className="ep-activity" key={m.id}>
                    <span>
                      {t.name} · {m.phase} · {m.round} {m.matchNumber && '#' + m.matchNumber}
                      <br />
                      {m.sideA} – {m.sideB} ·{' '}
                      {(
                        {
                          LIVE: 'Läuft',
                          WAITING: 'Wartet',
                          READY: 'Bereit',
                          CONFIRMATION: 'Prüfung',
                          FINISHED: 'Gespeichert',
                          CANCELLED: 'Entfallen',
                        } as Record<string, string>
                      )[m.status] ?? m.status}
                    </span>
                    <button className="btn small" onClick={() => setGame(m.id)}>
                      Ergebnis anzeigen · {m.score}
                    </button>
                  </div>
                ))}
              </>
            ))}
          {panel === 'withdraw' && (
            <>
              <p>Für welche Wettbewerbe gilt der Rückzug?</p>
              {memberEntries.map(({ t, name, phase }) => (
                <label key={t.id} className="ep-withdraw">
                  <input
                    type="checkbox"
                    disabled={busy || !canWithdrawMockParticipant(t, name)}
                    checked={choices.includes(t.id)}
                    onChange={(e) =>
                      choose(
                        e.target.checked ? [...choices, t.id] : choices.filter((id) => id !== t.id),
                      )
                    }
                  />
                  {t.name} · {name}
                  {!phase && (
                    <strong>
                      {t.hasStarted
                        ? 'Keine Teilnahme an den weiteren Phasen.'
                        : 'Wird von der Auslosung ausgenommen.'}
                    </strong>
                  )}
                  {phase && (
                    <strong>
                      Laufende Phase · nicht rückgängig zu machen. Betroffene Spiele werden kampflos
                      gewertet.
                    </strong>
                  )}
                  {t.discipline === 'DOUBLES' && (
                    <strong>Das gesamte Doppel wird zurückgezogen.</strong>
                  )}
                </label>
              ))}
              <button
                className="btn danger"
                disabled={!choices.length || busy || locked}
                onClick={() => void withdraw()}
              >
                Zurückziehen
              </button>
            </>
          )}
        </RosterDialog>
      )}
      {!visible.length && <p className="muted">Keine Teilnehmer vorhanden.</p>}
      {mergeId && (
        <RosterDialog busy={busy} title="Identität prüfen" close={() => setMergeId('')}>
          <div className="event-identity-compare">
            <p>
              Ist {roster.find((x) => x.id === mergeId)?.name} dieselbe Person wie eine dieser
              Meldungen? Nur bei sicherer Identität zusammenführen.
            </p>
            {mergeCandidates.map((p) => (
              <button
                key={p.id}
                className="btn small"
                disabled={disabled}
                onClick={() => {
                  const a = roster.find((x) => x.id === mergeId);
                  if (a)
                    void ask(
                      'Bisherige Ergebnisse und Platzierungen bleiben erhalten.',
                      'Verknüpfen',
                      'Diese Meldungen derselben Person zuordnen?',
                    ).then((ok) => {
                      if (ok) merge(a, p);
                    });
                }}
              >
                {p.name} ·{' '}
                {entries
                  .filter((e) => p.keys.includes(e.key))
                  .map((e) => e.tournamentName)
                  .join(', ') ||
                  columns
                    .filter((t) => p.pendingDoubles?.includes(t.id))
                    .map((t) => t.name)
                    .join(', ') ||
                  'Noch ohne Wettbewerb'}
              </button>
            ))}
          </div>
          {error && (
            <p role="alert" className="field-error">
              {error}
            </p>
          )}
        </RosterDialog>
      )}
      {double && (
        <section className="event-double-section" aria-label="Doppelpartnerverwaltung">
          <h2>Doppel</h2>
          <div className="ep62-head">
            <label>
              Wettbewerb{' '}
              <select
                value={double.id}
                onChange={(e) => {
                  setDoubleId(e.target.value);
                  setSelected([]);
                  searchPartners('');
                }}
              >
                {doubles.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="btn primary small"
              disabled={
                !canPair || available.length < 2 || pool.pending.length !== available.length
              }
              onClick={() => addPairs(randomRosterPairs(available.map((p) => p.id)).pairs)}
            >
              Doppelpartner zulosen
            </button>
          </div>
          <div className="ep62-stats">
            <b>{pool.count} Gemeldete Spieler</b>
            <b>{pool.pending.length} Ohne Partner</b>
            <b>{double.participantNames?.length ?? 0} Gebildete Doppel</b>
          </div>
          {pool.pending.length !== available.length && (
            <p className="callout">
              Gleichnamige Meldungen sind von der Auslosung ausgenommen. Bitte die Personen prüfen.
              {pool.namesakes.map(([a, b]) => (
                <button key={a.id} className="btn small" disabled={!canPair}
                  onClick={() => confirmNamesakes([a, b])}>
                  {a.name} / {b.name} als Doppel prüfen
                </button>
              ))}
            </p>
          )}
          <div className="event-double-columns">
            <div>
              <h3>Verfügbare Spieler ({available.length})</h3>
              <input
                type="search"
                placeholder="Spieler suchen …"
                aria-label="Doppelpartner suchen"
                value={partnerSearch}
                onChange={(e) => searchPartners(e.target.value)}
              />
              {available
                .filter((p) =>
                  participantNameKey(p.name).includes(participantNameKey(partnerSearch)),
                )
                .map((p) => (
                  <label key={p.id} className="ep62-choice">
                    <input
                      type="checkbox"
                      checked={selected.includes(p.id)}
                      disabled={
                        !canPair ||
                        (activeSelection.length === 2 && !activeSelection.includes(p.id))
                      }
                      onChange={(e) =>
                        setSelected(
                          e.target.checked
                            ? [...activeSelection, p.id]
                            : activeSelection.filter((id) => id !== p.id),
                        )
                      }
                    />
                    {p.name}
                  </label>
                ))}
              <button
                className="btn"
                disabled={!canPair || activeSelection.length !== 2}
                onClick={() => addPairs([[activeSelection[0], activeSelection[1]]])}
              >
                Doppel bilden · {activeSelection.length}/2
              </button>
            </div>
            <div>
              <h3>Gebildete Doppel ({double.participantNames?.length ?? 0})</h3>
              {double.participantNames?.map((name) => (
                <div key={name} className="event-double-pair">
                  <strong>{name.replace(' / ', ' · ')}</strong>
                  <button
                    className="btn small danger-outline"
                    disabled={!canPair}
                    onClick={() => void removeEntry(double, name)}
                  >
                    Auflösen
                  </button>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}
      <details>
        <summary>Teilnehmerverwaltung der Einzelwettbewerbe</summary>
        {tournaments.map((t) => (
          <p key={t.id}>
            {event.source === 'online' ? (
              <a href={onlineWorkspaceUrl(t.id)}>{t.name}</a>
            ) : (
              <Link
                to={
                  '/tournaments/' +
                  encodeURIComponent(t.id) +
                  '/control?event=' +
                  encodeURIComponent(event.id)
                }
              >
                {t.name}
              </Link>
            )}
          </p>
        ))}
      </details>
    </section>
  );
}
