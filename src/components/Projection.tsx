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

function sportPages(t: DemoTournament, awards: boolean): ReactNode[] {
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
    const podium = rows.filter((r) => /^Platz [123]$/.test(r.placement?.split(' · ')[0] ?? ''));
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
    // Group adjacent rounds when possible, retain original positions in larger trees.
    const columns = rounds.flatMap((r) =>
      chunks(r.matches, 4).map((ms, i) => (
        <div key={r.label + i} className="projection-round">
          <strong>{r.label}</strong>
          {ms.map((m, j) =>
            m.omitted ? (
              <b key={m.id}>Entfällt</b>
            ) : (
              <div key={m.id}>
                {m.decidesTitle && <small>Entscheidend für Platz 1 und 2</small>}
                {m.bothWithdrawn && <small>Beidseitiger Rückzug · Kein Sieger</small>}
                <div>
                  <small>{i * 4 + j + 1}</small>
                  <ParticipantName name={m.sideA + ' – ' + m.sideB} />
                  <b>{m.status === 'FINISHED' ? m.score : m.live ? 'Läuft' : ''}</b>
                </div>
              </div>
            ),
          )}
        </div>
      )),
    );
    return pages.concat(
      chunks(columns, 3).map((cols, i) => (
        <div className="projection-grid" key={i}>
          {cols}
        </div>
      )),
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
    chunks(group.standings, 6).map((rows: MockStanding[], i) => (
      <article key={group.label + i}>
        <strong>{group.label}</strong>
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Name</th>
              <th>Sp.</th>
              <th>S</th>
              <th>{swiss ? 'BH' : sets ? 'Sätze' : 'Pkt.'}</th>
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
                <td>{swiss ? r.buchholz : sets ? r.sets : r.points}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </article>
    )),
  );
  return pages.concat(
    chunks(cards, stage.type === 'GROUPS' ? 4 : 2).map((cols, i) => (
      <div className="projection-grid" key={i}>
        {cols}
      </div>
    )),
  );
}

export type HallEntry = { id: string; name: string; number?: string | number; pair: string };
type Data = {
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

function windows(layout?: VenueLayout) {
  const result: { row: number; col: number; cells: string[] }[] = [];
  if (!layout) return result;
  for (let row = 0; row < layout.rows; row += 3)
    for (let col = 0; col < layout.columns; col += 4) {
      const cells: string[] = [];
      for (let r = row; r < Math.min(row + 3, layout.rows); r++) {
        const start = r * layout.columns + col;
        cells.push(...layout.cells.slice(start, start + Math.min(4, layout.columns - col)));
      }
      if (cells.some((c) => c.startsWith('table:') || c === 'desk'))
        result.push({ row, col, cells });
    }
  return result;
}
export function Projection({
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
    () => (display[index] ? sportPages(display[index], awards) : []),
    [display, index, awards],
  );
  const pos = projectionPosition(seconds, display.length, pages.length);
  const halls = useMemo(() => windows(layout), [layout]);
  const step = Math.max(0, Math.floor(seconds / 15));
  const hall = halls[step % halls.length];
  const schedules = chunks(plan, 5);
  const offline = failed || !navigator.onLine || getTournamentStorageError();
  const phase = useMemo(() => display[index] && getActiveStage(display[index]), [display, index]);
  return (
    <main className={'spectator-shell projection' + (awards ? ' awards' : '')}>
      <header>
        <h1>{name}</h1>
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
              <div
                className="projection-hall"
                style={{
                  gridTemplateColumns:
                    'repeat(' + Math.min(4, layout.columns - hall.col) + ',minmax(0,1fr))',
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
                        'event-live-table ' + (e ? 'occupied' : blocked.has(n) ? 'blocked' : 'free')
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
                          <ParticipantName name={e.name} />
                          <ParticipantName name={e.pair} />
                        </>
                      ) : (
                        <span>{!valid ? 'Unbekannt' : blocked.has(n) ? 'Gesperrt' : 'Frei'}</span>
                      )}
                    </article>
                  );
                })}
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
              Seite {pos.page + 1}/{pages.length}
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
