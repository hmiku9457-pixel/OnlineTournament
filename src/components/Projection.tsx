import { bracketWindows, hallWindows, type HallShape } from '@/domain/projectionLayout';
import { ProjectionTree } from './ProjectionTree';
import { ProjectionPreference } from './ProjectionPreference';
import { podiumRank } from '@/domain/podium';
import { Link } from 'react-router-dom';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { DemoTournament } from '@/data/demoTournaments';
import type { VenueLayout } from '@/domain/venueLayout';
import { competitionColor, projectionPosition } from '@/domain/eventDisplay';
import { getActiveStage, isStageCompleted } from '@/services/mockPhaseLifecycle';
import {
  buildMockBracket,
  buildMockGroups,
  buildRoundRobinStandings,
  buildSwissStandings,
  type MockStanding,
} from '@/services/mockCompetitionViews';
import { getMockConfirmedFinalStandings } from '@/services/mockParticipantProgress';
import { getTournamentStorageError } from '@/services/localTournamentStorage';
import { tieRecords } from '@/services/mockGroupCutoffStore';
import { sportScoring } from '@/domain/sportScoring';
import { TieHistory } from './TieHistory';
import { FinalStandingsList } from './FinalStandingsList';
import { ParticipantName } from './Operations';

function chunks<T>(rows: T[], size: number) {
  return Array.from({ length: Math.ceil(rows.length / size) }, (_, i) =>
    rows.slice(i * size, (i + 1) * size),
  );
}

function sportPages(t: DemoTournament, awards: boolean, shape: HallShape): ReactNode[] {
  const active = getActiveStage(t);
  const stage =
    active && active.type !== 'BREAK'
      ? active
      : t.stages
          .slice()
          .reverse()
          .find((s) => s.type !== 'BREAK' && isStageCompleted(t, s));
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
  if (!stage || awards || !t.hasStarted) return [];
  const tie = tieRecords(t, stage.id).some((r) => r.rounds?.some((r) => !r.retired));
  const pages: ReactNode[] = tie
    ? [<TieHistory key="tie" tournament={t} stageId={stage.id} />]
    : [];
  if (['KNOCKOUT', 'DOUBLE_ELIMINATION', 'PLACEMENT'].includes(stage.type)) {
    const rounds = buildMockBracket(t, stage);
    return pages.concat(
      bracketWindows(rounds).map((section, i) => <ProjectionTree key={i} section={section} />),
    );
  }
  const swiss = stage.type === 'SWISS';
  const sets = sportScoring(t.sport).mode === 'sets';
  const tables =
    stage.type === 'GROUPS'
      ? buildMockGroups(t, stage)
      : [
          {
            label: stage.name,
            standings: swiss ? buildSwissStandings(t, stage) : buildRoundRobinStandings(t, stage),
          },
        ];
  const cards = tables.flatMap((group) =>
    chunks(group.standings, shape === 'vertical' ? 5 : 6).map((rows: MockStanding[], i) => (
      <article key={group.label + i}>
        <strong>{group.label}</strong>
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Name</th>
              <th>Sp.</th>
              <th>S</th>
              {!sets && <th>U</th>}
              <th>N</th>
              {swiss && <th>BH</th>}
              <th>{sets ? 'Sätze' : 'Pkt.'}</th>
              <th>{sets ? 'Bälle' : 'Tore'}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name}>
                <td>{r.rank}</td>
                <td>
                  <ParticipantName name={r.name} />
                </td>
                <td>{r.played}</td>
                <td>{r.wins}</td>
                {!sets && <td>{r.draws}</td>}
                <td>{r.losses}</td>
                {swiss && <td>{r.buchholz}</td>}
                <td>{sets ? r.sets : r.points}</td>
                <td>{r.balls}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </article>
    )),
  );
  return pages.concat(
    chunks(cards, 2).map((cols, i) => (
      <div className="projection-grid" key={i}>
        {cols}
      </div>
    )),
  );
}

export type HallEntry = {
  id: string;
  name: string;
  number?: string | number;
  sides: [string, string];
};
type Data = {
  scope: string;
  name: string;
  ids: string[];
  competitions: DemoTournament[];
  layout?: VenueLayout;
  entries: Map<number, HallEntry>;
  blocked: Set<number>;
  valid: boolean;
  failed?: boolean;
  plan: { id: string; title: string; time: string; status: string }[];
  awards?: boolean;
};

export function Projection({
  scope,
  name,
  ids,
  competitions,
  layout,
  entries,
  blocked,
  valid,
  failed,
  plan,
  awards = false,
}: Data) {
  const [shape, setShape] = useState<HallShape>('square');
  const [start] = useState(Date.now);
  const [now, tick] = useState(Date.now);
  const [last, received] = useState(Date.now);
  const [message, setMessage] = useState('');
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 1000);
    const update = () => {
      if (!getTournamentStorageError()) received(Date.now());
    };
    window.addEventListener('tournament-canonical-refresh', update);
    return () => {
      clearInterval(timer);
      window.removeEventListener('tournament-canonical-refresh', update);
    };
  }, []);
  const seconds = Math.floor((now - start) / 1000);
  const display = useMemo(() => {
    const active = competitions.filter((t) => ['RUNNING', 'PAUSED'].includes(t.status));
    return active.length ? active : competitions.filter((t) => t.status === 'FINISHED');
  }, [competitions]);
  const index = projectionPosition(seconds, display.length, 1).index;
  const t = display[index];
  const pages = useMemo(
    () => (display[index] ? sportPages(display[index], awards, shape) : []),
    [display, index, awards, shape],
  );
  const tree = pages.some(
    (p) => typeof p === 'object' && p !== null && 'type' in p && p.type === ProjectionTree,
  );
  const pos = projectionPosition(seconds, display.length, pages.length, tree);
  const halls = useMemo(() => hallWindows(layout, shape), [layout, shape]);
  const step = Math.max(0, Math.floor(seconds / 15));
  const hall = halls[step % halls.length];
  const schedules = chunks(plan, 5);
  const offline = failed || !navigator.onLine || getTournamentStorageError();
  const phase = useMemo(() => display[index] && getActiveStage(display[index]), [display, index]);
  return (
    <main className={'spectator-shell projection' + (awards ? ' awards' : ' layout-' + shape)}>
      <header>
        <h1>{name}</h1>
        {!awards && <ProjectionPreference scope={scope} onUpdate={setShape} />}
        <time>{new Date(now).toLocaleString('de-DE')}</time>
        <small className={offline ? 'interrupted' : ''}>
          {offline ? 'Verbindung unterbrochen · letzter Stand ' : 'Lokale Anzeige · Stand '}
          {new Date(last).toLocaleTimeString('de-DE')}
        </small>
        {t && !awards && (
          <Link
            className="btn small"
            to={'/live/' + encodeURIComponent(t.id) + '?details=1'}
            target="_blank"
            rel="noopener"
          >
            Details
          </Link>
        )}
        <button
          className="btn small"
          onClick={() => {
            if (!document.documentElement.requestFullscreen)
              setMessage('Vollbild über Browser aktivieren');
            else
              void document.documentElement
                .requestFullscreen()
                .catch(() => setMessage('Vollbild über Browser aktivieren'));
          }}
        >
          {message || 'Vollbild'}
        </button>
      </header>
      {!awards && (
        <div className="projection-top">
          <section>
            <h2>
              Hallenplan{' '}
              {halls.length > 1 &&
                hall &&
                ' · ' +
                  ((step % halls.length) + 1) +
                  '/' +
                  halls.length +
                  ' · ab Reihe ' +
                  (hall.row + 1) +
                  ', Spalte ' +
                  (hall.col + 1)}
            </h2>
            {!hall || !layout ? (
              <p>Kein Hallenplan verfügbar</p>
            ) : (
              <div className={'physical-layout dock-' + layout.deskDock}>
                {layout.deskDock !== 'none' && <small className="event-venue-desk">TL</small>}
                <div
                  className="projection-hall"
                  style={{
                    fontSize:
                      'min(2.2vmin,' + (shape === 'vertical' ? 16 : 7.6) / hall.height + 'vmin)',
                    gridTemplateColumns: 'repeat(' + hall.width + ',minmax(0,1fr))',
                  }}
                >
                  {hall.cells.map((cell, i) => {
                    if (!cell.startsWith('table:'))
                      return <div key={i}>{cell === 'desk' ? 'TL' : ''}</div>;
                    const n = Number(cell.slice(6)),
                      e = valid ? entries.get(n) : undefined;
                    return (
                      <article
                        key={cell}
                        className={
                          'event-live-table ' +
                          (e ? 'occupied' : blocked.has(n) ? 'blocked' : 'free')
                        }
                        style={
                          e ? { borderLeft: '6px solid ' + competitionColor(ids, e.id) } : undefined
                        }
                      >
                        <strong>
                          Tisch {n} {e?.number && ' · #' + e.number}
                        </strong>
                        {e ? (
                          <>
                            <small className="projection-label">{e.name}</small>
                            <ParticipantName name={e.sides[0]} />
                            <ParticipantName name={e.sides[1]} />
                          </>
                        ) : (
                          <span>{!valid ? 'Unbekannt' : blocked.has(n) ? 'Gesperrt' : 'Frei'}</span>
                        )}
                      </article>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
          <section>
            <h2>
              Zeitplan{' '}
              {schedules.length > 1 &&
                ' · ' + ((step % schedules.length) + 1) + '/' + schedules.length}
            </h2>
            {!plan.length && 'Planung offen'}
            {schedules[step % schedules.length]?.map((row, i) => (
              <div
                className="projection-plan"
                key={i}
                style={{ borderColor: competitionColor(ids, row.id) }}
              >
                <ParticipantName name={row.title} />
                <div>
                  <b data-state={row.status}>{row.status}</b> {row.time}
                </div>
              </div>
            ))}
          </section>
        </div>
      )}
      <section className="projection-sport">
        <h2>
          {t?.name}{' '}
          {awards
            ? '· Siegerehrung'
            : t?.status === 'FINISHED'
              ? '· Endplatzierungen'
              : phase
                ? '· ' + phase.name
                : ''}
          {pages.length > 1 && (
            <small>
              {tree ? 'Teilbaum' : 'Seite'} {pos.page + 1}/{pages.length}
            </small>
          )}
          {pos.rotate && <small>Wechsel in {pos.remaining} s</small>}
        </h2>
        {pos.rotate && <progress value={60 - pos.remaining} max={60} />}
        {pages[pos.page] ?? (
          <p>
            {awards
              ? 'Endplatzierungen noch nicht bestätigt.'
              : 'Noch kein bestätigter Turnierstand.'}
          </p>
        )}
      </section>
    </main>
  );
}
