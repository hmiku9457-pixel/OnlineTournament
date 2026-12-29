import { Projection } from '@/components/Projection';
import { eventPreview, type HallEntry } from '@/services/projectionData';
import { getEventRuntimeSnapshot } from '@/services/mockRuntime';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { listEvents, type TournamentEvent } from '@/domain/eventStore';
import { getAllMockTournaments } from '@/services/mockTournamentStore';
import { getMockRuntimeMatches } from '@/services/mockRuntime';

import { eventControlState } from '@/services/eventControlState';
import { useEventLiveRefresh } from '@/components/EventForecastPanel';
import '@/pages/EventSchedulePage.css';
import '@/components/EventLivePanel.css';
export function EventSpectatorPage() {
  const { eventId } = useParams(),
    rev = useEventLiveRefresh();
  const [event, setEvent] = useState<TournamentEvent | null | undefined>(undefined),
    [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    listEvents(null)
      .then((rows) => {
        if (alive) {
          setEvent(rows.find((e) => e.id === eventId && e.source === 'local') ?? null);
          setError('');
        }
      })
      .catch(() => {
        if (alive) setError('Veranstaltung nicht verfügbar.');
      });
    return () => {
      alive = false;
    };
  }, [eventId, rev]);
  const data = useMemo(() => {
    const competitions = event
      ? getAllMockTournaments().filter((t) => event.members.includes(t.id))
      : [];
    const state = event ? eventControlState(event.id) : undefined;
    const all = competitions.flatMap((t) =>
      getMockRuntimeMatches(t).map((match) => ({ t, match })),
    );
    const active = all.filter(
      ({ match }) =>
        ['LIVE', 'READY', 'CONFIRMATION'].includes(match.status) &&
        match.table.startsWith('Tisch '),
    );
    const assigned = active.filter(
      ({ match }) => state && match.eventId === state.eventId && match.physicalTable !== undefined,
    );
    const physical = new Map<number, typeof assigned>();
    for (const e of assigned) {
      const n = e.match.physicalTable!;
      physical.set(n, [...(physical.get(n) ?? []), e]);
    }
    const valid =
      !!state &&
      state.eventRevision === event?.revision &&
      competitions.length === event?.members.length &&
      assigned.length === active.length &&
      [...physical.entries()].every(
        ([n, es]) =>
          es.length === 1 &&
          state.venue.tables.some(
            (t) =>
              t.number === n &&
              !t.blocked &&
              (t.reservedFor === null || t.reservedFor === es[0].t.id),
          ),
      );
    const snapshot = state ? getEventRuntimeSnapshot(state) : null;
    const reliable = valid && !snapshot?.issues.length;
    return {
      competitions,
      state,
      physical,
      valid:
        reliable || (!state && !active.length && competitions.length === event?.members.length),
      upcoming: reliable && state && snapshot ? eventPreview(state, snapshot) : [],
    };
  }, [event, rev]);
  if (error && !event)
    return (
      <main className="spectator-shell">
        <p role="alert">{error}</p>
      </main>
    );
  if (event === undefined)
    return (
      <main className="spectator-shell">
        <p role="status">Veranstaltung wird geladen …</p>
      </main>
    );
  if (!event)
    return (
      <main className="spectator-shell">
        <h1>Veranstaltung nicht gefunden</h1>
        <p>Lokale Zuschaueransichten sind nur im selben Browserprofil verfügbar.</p>
        <Link to="/events">Zur Übersicht</Link>
      </main>
    );
  const venue = data.state?.venue ?? event.venue;
  const entries = new Map<number, HallEntry>();
  for (const [number, [{ t, match }]] of data.physical) entries.set(number, { id: t.id, match });
  return (
    <Projection
      key={event.id}
      name={event.name}
      ids={event.members}
      competitions={data.competitions}
      layout={venue?.layout}
      entries={entries}
      blocked={new Set(venue?.tables.filter((t) => t.blocked).map((t) => t.number))}
      valid={data.valid}
      upcoming={data.upcoming}
      failed={!!error}
    />
  );
}
