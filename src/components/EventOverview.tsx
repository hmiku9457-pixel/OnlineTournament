import {reviewState} from '@/services/eventIdentity'
import {IdentityReview} from './IdentityReview'
import { useState,useContext, useMemo } from 'react';
import { Link } from 'react-router-dom';
import type { TournamentEvent } from '@/domain/eventStore';
import { competitionColor, eventTime } from '@/domain/eventDisplay';
import { getAllMockTournaments } from '@/services/mockTournamentStore';
import { getActiveStage } from '@/services/mockPhaseLifecycle';
import { eventControlState, eventConfigMatches } from '@/services/eventControlState';
import {
  getMockRuntimeMatches,
  getEventRuntimeSnapshot,
  eventAssignmentReason,
  getPendingMockApproval,
} from '@/services/mockRuntime';
import { buildEventForecast } from '@/services/eventForecast';
import { buildDashboardTournament } from '@/domain/tournamentDashboard';
import { useEventLiveRefresh } from './EventForecastPanel';
import { WorkspaceView } from './workspaceView';

export function EventOverview({
  event,
  preparing = false,
}: {
  event: TournamentEvent;
  preparing?: boolean;
}) {
  const [review,setReview]=useState(false)
  const pending=reviewState(event).questions.length
  const rev = useEventLiveRefresh();
  const sync = useContext(WorkspaceView);
  const { items, plan, control, snapshot } = useMemo(() => {
    const control = eventControlState(event.id);
    const all = getAllMockTournaments().filter((t) => event.members.includes(t.id));
    const items = all.map((t, i) => ({
      t,
      matches: getMockRuntimeMatches(t),
      phase: getActiveStage(t),
      summary: buildDashboardTournament(t, i),
      approval: getPendingMockApproval(t),
    }));
    return {
      items,
      plan: buildEventForecast(event),
      control,
      snapshot: control ? getEventRuntimeSnapshot(control) : null,
    };
  }, [event, rev]);
  const venue = control?.venue ?? event.venue;
  const active = snapshot?.active ?? [];
  const occupied = new Map(active.map((e) => [e.match.physicalTable, e]));
  const waiting = items.reduce(
    (sum, i) => sum + i.matches.filter((m) => m.status === 'WAITING').length,
    0,
  );
  const base = '/events/schedule?event=' + encodeURIComponent(event.id);
  const to = (id: string) => '/tournaments/' + encodeURIComponent(id) + '/control';
  const independent =
    !control &&
    items.some((i) =>
      i.matches.some(
        (m) => ['LIVE', 'READY', 'CONFIRMATION'].includes(m.status) && m.table.startsWith('Tisch '),
      ),
    );
  const unverified =
    independent ||
    items.length !== event.members.length ||
    !!snapshot?.issues.length ||
    (!!control && !eventConfigMatches(event, control));
  const blocked = venue?.tables.filter((t) => t.blocked).length ?? 0;
  const open = plan.rows.filter((r) => r.status !== 'ABORTED');
  const end =
    open.length && open.every((r) => r.forecastEnd !== null) && !unverified
      ? Math.max(...open.map((r) => r.forecastEnd!))
      : null;
  const alerts: { title: string; href: string; level: number }[] = [];
  if (sync?.conflicts.length || sync?.mode === 'disconnected')
    alerts.push({ title: 'Verbindung und Abgleich prüfen', level: 0, href: '/backups' });
  if (unverified)
    alerts.push({
      title: 'Teilnehmer- oder Hallenstand unvollständig. Belegung prüfen.',
      level: 0,
      href: base + '&view=control',
    });
  for (const { t, approval, matches, phase } of items) {
    const row = plan.rows.find((r) => r.id === t.id);
    const issue = approval
      ? 'Freigabe erforderlich'
      : !t.hasStarted &&
          row?.plannedStart &&
          row.plannedStart < plan.updatedAt &&
          !['ABORTED', 'FINISHED'].includes(t.status)
        ? 'Geplanter Start überschritten'
        : t.hasStarted && !phase && t.status === 'RUNNING'
          ? 'Nächsten Schritt prüfen'
          : null;
    if (issue) alerts.push({ title: t.name + ' · ' + issue, level: 1, href: to(t.id) });
    if (!control)
      for (const m of matches.filter(
        (m) => ['LIVE', 'READY', 'CONFIRMATION'].includes(m.status) && m.table.startsWith('Tisch '),
      ))
        alerts.push({
          title:
            t.name +
            ' · ' +
            m.table +
            ' · ' +
            (m.matchNumber ? '#' + m.matchNumber : 'Zuweisung prüfen'),
          href: to(t.id),
          level: 1,
        });
  }
  if (
    control &&
    snapshot &&
    !unverified &&
    snapshot.waiting.some((e) =>
      control.venue.tables.some(
        (rule) => !eventAssignmentReason(control, snapshot, e, rule.number),
      ),
    )
  )
    alerts.push({ title: 'Freier Tisch für wartendes Spiel', level: 1, href: base + '&view=control' });
  for (const title of plan.overlaps)
    alerts.push({ title:'Zeitliche Überschneidung · '+title, level: 2, href: base + '&view=participants' });
  const complete =
    items.length > 0 &&
    items.length === event.members.length &&
    items.every((i) => ['FINISHED', 'ABORTED'].includes(i.t.status)) &&
    !unverified &&
    !active.length;
  if (complete)
    alerts.push({
      title: control
        ? 'Alle Wettbewerbe beendet · Leitung beenden und Sicherung prüfen'
        : 'Alle Wettbewerbe beendet · Abschlusssicherung prüfen',
      level: 3,
      href: control ? base + '&view=control' : '/backups',
    });
  if (!control && items.length && !preparing && !complete)
    alerts.push({ title: 'Zentrale Leitung inaktiv', level: 3, href: base + '&view=control' });
  const color = (id: string) => competitionColor(event.members, id);
  const free = venue && !unverified ? venue.tableCount - blocked - occupied.size : null;
  return (
    <div className="ep-overview">
      <div className="ep-metrics">
        <div>
          <span>Laufende Turniere</span>
          <strong>
            {items.filter((i) => i.t.status === 'RUNNING').length} / {event.members.length}
          </strong>
        </div>
        <div>
          <span>Teilnehmermeldungen</span>
          <strong>{items.reduce((n, i) => n + i.t.participants, 0)}</strong>
        </div>
        <div>
          <span>Belegte Hallentische</span>
          <strong>
            {free === null ? '–' : occupied.size + ' / ' + (venue!.tableCount - blocked)}
          </strong>
          <small>
            {free ?? '–'} frei · {blocked} gesperrt
          </small>
        </div>
        <div>
          <span>{preparing ? 'Wartende Spiele' : 'Voraussichtliches Ende'}</span>
          <strong>{preparing ? waiting : eventTime(end)}</strong>
        </div>
      </div>
      <div className="ep-panels">
        <section className="card">
          <h2>Handlungsbedarf</h2>
          {!!pending&&<button className="ep-alert" data-level="1" onClick={()=>setReview(true)}>{pending} {pending===1?'offener Vergleich':'offene Vergleiche'} · Jetzt prüfen →</button>}
          {review&&<IdentityReview event={event} close={()=>setReview(false)}/>}
          {!pending&&!alerts.length && (
            <p>{items.length ? 'Keine offenen Hinweise.' : 'Noch keine Turniere zugeordnet.'}</p>
          )}
          {alerts
            .sort((a, b) => a.level - b.level)
            .map((a, i) => (
              <Link className="ep-alert" data-level={a.level} to={a.href} key={i}>
                <span>{a.title}</span><b aria-hidden="true">→</b>
              </Link>
            ))}
        </section>
        <section className="card">
          <h2>Hallenauslastung</h2>
          {venue && !unverified ? (
            <>
              <div className="ep-occupancy">
                {items.map(({ t }) => (
                  <span
                    key={t.id}
                    title={t.name}
                    style={{
                      background: color(t.id),
                      flex: active.filter((e) => e.tournament.id === t.id).length,
                    }}
                  />
                ))}
                <span style={{ flex: free ?? 0 }} />
                <span style={{ flex: blocked, background: '#667085' }} />
              </div>
              <div className={'physical-layout dock-'+venue.layout.deskDock}>
              {venue.layout.deskDock!=='none'&&<small className="event-venue-desk">TL</small>}
              <div className="ep-table-preview" style={{display:'grid',gridTemplateColumns:'repeat('+venue.layout.columns+',minmax(58px,1fr))'}}>
                {venue.layout.cells.map((cell,i) => {
                  if(!cell.startsWith('table:'))return <div key={'space'+i}>{cell==='desk'?'TL':''}</div>;
                  const rule=venue.tables[Number(cell.slice(6))-1];
                  const id = occupied.get(rule.number)?.tournament.id;
                  return (
                    <span
                      key={rule.number}
                      style={id ? { background: color(id), color: 'white' } : undefined}
                      title={items.find((i) => i.t.id === id)?.t.name}
                    >
                      {rule.number} ·{' '}
                      {id
                        ? items.find((i) => i.t.id === id)?.t.name
                        : rule.blocked
                          ? 'gesperrt'
                          : control
                            ? 'frei'
                            : 'inaktiv'}
                    </span>
                  );
                })}
              </div></div>
            </>
          ) : (
            <p>Keine verlässliche Belegung verfügbar.</p>
          )}
          <Link to={base + '&view=hall'}>Hallenplan öffnen →</Link>
        </section>
      </div>
      <section className="card">
        <h2>Wettbewerbe</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Turnier / Phase</th>
                <th>Meldungen</th>
                <th>Wartend</th>
                <th>Status</th>
                <th>Tische</th>
                <th>Phasen</th>
              </tr>
            </thead>
            <tbody>
              {items.map(({ t, phase, summary, matches }) => (
                <tr key={t.id} className="competition-row" style={{backgroundColor: color(t.id)+'19'}}>
                  <td style={{ borderLeft: '4px solid ' + color(t.id) }}>
                    <Link to={to(t.id)} state={{ eventReturn: base }}>
                      {t.name} →
                    </Link>
                    <small>{phase?.name}</small>
                  </td>
                  <td>{t.participants}</td>
                  <td>{matches.filter((m) => m.status === 'WAITING').length}</td>
                  <td><span className="badge" data-status={t.status}>{summary.statusLabel}</span></td>
                  <td>
                    {active
                      .filter((e) => e.tournament.id === t.id)
                      .map((e) => e.match.physicalTable)
                      .join(', ') || '–'}
                  </td>
                  <td>
                    {summary.completedStages} / {t.stages.length}
                    <progress value={summary.percent} max="100" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {!preparing && (
        <section className="card">
          <header className="ep62-head"><h2>Zeitplanung</h2><small>Stand {new Date(plan.updatedAt).toLocaleTimeString('de-DE',{hour:'2-digit',minute:'2-digit'})} Uhr</small></header>
          <div className="ep62-time"><b>Wettbewerb</b><b>Gestartet am</b><b>Voraussichtliches Ende</b></div>
          {items.map(({t})=>{
            const r=plan.rows.find(row=>row.id===t.id)
            return <div key={t.id} className="ep62-time" style={{borderLeftColor:color(t.id),backgroundColor:color(t.id)+'19'}}>
             <strong style={{color:color(t.id)}}>{t.name}</strong>
             <span>{r?.actualStart?eventTime(r.actualStart):r?.plannedStart?'Geplant · '+eventTime(r.plannedStart):'–'}</span>
             <span>{!r||r.status==='ABORTED'?'–':r.actualEnd?'Beendet · '+eventTime(r.actualEnd):eventTime(r.forecastEnd)}</span>
            </div>
          })}
          <Link to={base + '&view=schedule'}>Zeitplanung öffnen →</Link>
        </section>
      )}
    </div>
  );
}
