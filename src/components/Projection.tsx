import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { podiumRank } from '@/domain/podium';
import type { DemoTournament } from '@/data/demoTournaments';
import { getMockConfirmedFinalStandings } from '@/services/mockParticipantProgress';
import { getTournamentStorageError } from '@/services/localTournamentStorage';
import { tieRecords } from '@/services/mockGroupCutoffStore';
import { TieHistory } from './TieHistory';
import { FinalStandingsList } from './FinalStandingsList';
import { ParticipantName } from './Operations';
import { projectionData, projectionStage, type ProjectionInput } from '@/services/projectionData';
import { createDisplay, type DisplayData } from './beamer/display.js';
import './beamer/controls.css';

function chunks<T>(rows: T[], size: number) {
  return Array.from({ length: Math.ceil(rows.length / size) }, (_, i) =>
    rows.slice(i * size, (i + 1) * size),
  );
}

function placements(t: DemoTournament, awards: boolean): ReactNode[] {
  if (t.status === 'FINISHED') {
    const rows = getMockConfirmedFinalStandings(t);
    const podium = rows.filter((r) => podiumRank(r.placement) !== undefined);
    const others = rows.filter((r) => !podium.includes(r));
    return [
      ...(podium.length
        ? [
            <FinalStandingsList
              key="podium"
              standings={podium}
              phaseNames={t.stages.map((s) => s.name)}
            />,
          ]
        : []),
      ...chunks(others, awards ? 12 : 6).map((page, i) => (
        <div key={i}>
          {page.map((r) => (
            <div className="projection-place" key={r.name}>
              <b>{r.placement ?? r.status}</b>
              <ParticipantName name={r.name} />
              <span>{r.status}</span>
            </div>
          ))}
        </div>
      )),
    ];
  }

  return [];
}

function Fullscreen() {
  const [message, setMessage] = useState('');
  return (
    <button
      className="btn small"
      onClick={(event) => {
        if (event.detail) event.currentTarget.blur();
        const fallback = () => setMessage('Vollbild über Browser aktivieren');
        if (document.fullscreenElement) void document.exitFullscreen().catch(fallback);
        else if (document.documentElement.requestFullscreen)
          void document.documentElement.requestFullscreen().catch(fallback);
        else fallback();
      }}
    >
      {message || 'Vollbild'}
    </button>
  );
}

function useConnection(failed = false) {
  const [message, setMessage] = useState('');
  const lastUpdate = useRef(new Date());
  useEffect(() => {
    const last = lastUpdate;
    const refresh = (event?: Event) => {
      const storageFailed = failed || !!getTournamentStorageError();
      if (!storageFailed && event && event.type !== 'online' && event.type !== 'offline')
        last.current = new Date();
      setMessage(
        storageFailed || !navigator.onLine
          ? 'Verbindung unterbrochen · letzter Stand ' + last.current.toLocaleTimeString('de-DE')
          : '',
      );
    };
    const events = [
      'offline',
      'online',
      'tournament-canonical-refresh',
      'mock-runtime-change',
      'mock-phase-change',
      'tournament-events-change',
    ];
    events.forEach((event) => window.addEventListener(event, refresh));
    refresh();
    const timer = setInterval(refresh, 1000);
    return () => {
      events.forEach((event) => window.removeEventListener(event, refresh));
      clearInterval(timer);
    };
  }, [failed]);
  return message;
}

function Awards({ t }: { t: DemoTournament }) {
  const message = useConnection();
  const [now, tick] = useState(Date.now);
  const [start] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const pages = placements(t, true),
    index = Math.floor((now - start) / 15000) % Math.max(1, pages.length);
  return (
    <main className="spectator-shell projection awards">
      <header>
        <h1>{t.name}</h1>
        <time>{new Date(now).toLocaleString('de-DE')}</time>
        {message && <small className="interrupted">{message}</small>}
        <Fullscreen />
      </header>
      <section className="projection-sport">
        <h2>
          {t.name} · Siegerehrung{' '}
          {pages.length > 1 && (
            <small>
              Seite {index + 1}/{pages.length}
            </small>
          )}
        </h2>
        {pages[index] ?? <p>Endplatzierungen noch nicht bestätigt.</p>}
      </section>
    </main>
  );
}

function Dashboard(input: ProjectionInput) {
  const data = projectionData(input);
  const extras: DisplayData['extras'] = [];
  const slots: ReactNode[] = [];
  for (const t of input.competitions) {
    const c = data.comps.find((c) => c.id === t.id)!;
    const add = (label: string, node: ReactNode) => {
      const slot = 'supplement-' + extras.length;
      extras.push({ c, slot, label });
      slots.push(
        <div slot={slot} key={slot} className="beamer-extra">
          {node}
        </div>,
      );
    };
    if (t.status === 'FINISHED' && !data.tables.length && !data.kos.length) {
      const pages = placements(t, false);
      pages.forEach((page, i) =>
        add(
          'Endplatzierungen' + (pages.length > 1 ? ' ' + (i + 1) + '/' + pages.length : ''),
          page,
        ),
      );
    }
    const stage = projectionStage(t);
    if (
      stage &&
      ['RUNNING', 'PAUSED'].includes(t.status) &&
      tieRecords(t, stage.id).some((r) => r.rounds?.some((r) => !r.retired))
    )
      add('Stichentscheid', <TieHistory tournament={t} stageId={stage.id} />);
  }
  return (
    <Screen data={{ ...data, extras }} failed={!!input.failed}>
      {slots}
    </Screen>
  );
}

function Screen({
  data,
  failed,
  children,
}: {
  data: DisplayData;
  failed: boolean;
  children: ReactNode;
}) {
  const message = useConnection(failed);
  const host = useRef<HTMLDivElement>(null);
  const display = useRef<ReturnType<typeof createDisplay> | null>(null);
  const [selected, select] = useState<string>();
  const [tools, showTools] = useState(true);
  useLayoutEffect(() => {
    const screen = createDisplay(host.current!, select);
    display.current = screen;
    return () => {
      screen.destroy();
      display.current = null;
    };
  }, []);
  useLayoutEffect(() => {
    display.current?.update(data, failed || !!getTournamentStorageError());
  }, [data, failed]);
  useLayoutEffect(() => {
    display.current?.connection(message);
  }, [message, data]);
  useEffect(() => {
    let timer = window.setTimeout(() => showTools(false), 3000);
    const reveal = () => {
      showTools(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => showTools(false), 2500);
    };
    window.addEventListener('pointermove', reveal);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointermove', reveal);
    };
  }, []);
  return (
    <main className="spectator-shell beamer">
      <div ref={host} className="beamer-host">
        {children}
      </div>
      <div className={'beamer-tools' + (tools ? ' visible' : '')}>
        <small>Lokale Anzeige</small>
        {selected && (
          <Link
            className="btn small"
            to={'/live/' + encodeURIComponent(selected) + '?details=1'}
            target="_blank"
            rel="noopener"
          >
            Details
          </Link>
        )}
        <Fullscreen />
      </div>
    </main>
  );
}
export function Projection(input: ProjectionInput) {
  if (input.awards && input.competitions[0]) return <Awards t={input.competitions[0]} />;
  return <Dashboard {...input} />;
}
