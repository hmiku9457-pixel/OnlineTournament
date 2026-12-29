import { Projection, type HallEntry } from '@/components/Projection';
import { eventTime } from '@/domain/eventDisplay';
import { buildEventForecast } from '@/services/eventForecast';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { listEvents, type TournamentEvent } from '@/domain/eventStore';
import { getAllMockTournaments } from '@/services/mockTournamentStore';
import { getMockRuntimeMatches } from '@/services/mockRuntime';
import { getActiveStage } from '@/services/mockPhaseLifecycle';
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
    return { competitions, state, all, active, physical, valid };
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
  for (const [number, [{ t, match }]] of data.physical)
    entries.set(number, {
      id: t.id,
      name: t.name+' · '+match.round,
      number: match.matchNumber,
      sides: [match.sideA,match.sideB],
    });
  const plan = buildEventForecast(event).rows.map((row) => {
    const t = data.competitions.find((t) => t.id === row.id);
    const stage = t && getActiveStage(t);
    const status =
      row.status === 'FINISHED'
        ? 'Beendet'
        : row.status === 'ABORTED'
          ? 'Abgebrochen'
          : stage?.type === 'BREAK' || row.status === 'PAUSED'
            ? 'Pause'
            : row.status === 'RUNNING'
              ? 'Aktiv'
              : 'Geplant';
    return {
      id: row.id,
      status,
      title: row.name + (stage ? ' · ' + stage.name : ''),
      time: row.actualEnd
        ? 'Ende ' + eventTime(row.actualEnd)
        : row.actualStart
          ? 'Prognose ' + eventTime(row.reason ? null : row.forecastEnd)
          : 'Start ' + eventTime(row.plannedStart),
    };
  });
  for (const t of data.competitions) {
    const ceremony = t.plannedSchedule?.find((x) => x.id === 'award-ceremony');
    if (ceremony)
      plan.push({
        id: t.id,
        title: t.name,
        status: 'Siegerehrung',
        time: 'Plan ' + eventTime(Date.parse(ceremony.at)),
      });
  }
  return (
    <Projection scope={"event:"+event.id}
      name={event.name}
      ids={event.members}
      competitions={data.competitions}
      layout={venue?.layout}
      entries={entries}
      blocked={new Set(venue?.tables.filter((t) => t.blocked).map((t) => t.number))}
      valid={data.valid}
      plan={plan}
      failed={!!error}
    />
  );
}
