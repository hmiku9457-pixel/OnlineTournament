import { useEffect, useRef, useState, type ReactNode } from 'react';
import { elapsedLabel } from '@/domain/operationalTime';

export function AssignmentClock({ since }: { since?: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!since) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [since]);
  return (
    <small
      className="ep-clock"
      title="Zugewiesen seit"
      aria-label={'Zugewiesen seit ' + elapsedLabel(since, now)}
    >
      <svg
        aria-hidden="true"
        width="15"
        height="15"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      >
        <circle cx="12" cy="12" r="9" />
        <path d="M12 6v6l4 2" />
      </svg>
      {elapsedLabel(since, now)}
    </small>
  );
}

export function ParticipantName({ name }: { name: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current!;
    const resize = new ResizeObserver(() => {
      const overflow = el.scrollWidth - el.clientWidth;
      el.style.setProperty('--shift', -overflow + 'px');
      el.classList.toggle('overflows', overflow > 2);
    });
    resize.observe(el);
    return () => resize.disconnect();
  }, [name]);
  return (
    <span ref={ref} title={name} className="ep-name" tabIndex={0}>
      <strong>{name}</strong>
    </span>
  );
}

export function QueueHeading() {
  return (
    <div className="queue-heading" aria-hidden="true">
      <span>Spiel / Phase</span>
      <span>Teilnehmer A</span>
      <span>Teilnehmer B</span>
      <span>Gem. Pause</span>
      <span>Status</span>
      <span>Zuweisung</span>
    </div>
  );
}

export function QueuePair({
  a,
  b,
  pauseA,
  pauseB,
  available,
  threshold,
  tableA,
  tableB,
  recordA,
  recordB,
  reason,
  preview,
}: {
  a: string;
  b: string;
  pauseA: number | null;
  pauseB: number | null;
  available: boolean;
  threshold: number;
  tableA?: string;
  tableB?: string;
  recordA?: ReactNode;
  recordB?: ReactNode;
  reason?: string | null;
  preview?: boolean;
}) {
  const rest =
    pauseA === null || pauseB === null || tableA || tableB ? null : Math.min(pauseA, pauseB);
  const player = (name: string, minutes: number | null, table?: string, record?: ReactNode) => (
    <div>
      <ParticipantName name={name} />
      <div className="queue-tags">
        {record && <span className="swiss-record">{record}</span>}
        <span
          className={
            'rest-tag ' +
            (table ? 'busy' : minutes === null ? 'new' : minutes >= threshold ? 'long' : '')
          }
        >
          {table ?? (minutes === null ? 'Kein Spiel' : minutes + ' min')}
        </span>
      </div>
    </div>
  );
  return (
    <div className="ep-pair">
      {player(a, pauseA, tableA, recordA)}
      {player(b, pauseB, tableB, recordB)}
      <span
        className={rest !== null && rest >= threshold ? 'rest-tag long' : ''}
        aria-label="Gemeinsame Pause"
      >
        {rest === null ? '–' : rest + ' min'}
      </span>
      {reason && !available && !preview ? (
        <details className="queue-reason">
          <summary className="ep-wait" title={reason}>
            Blockiert
          </summary>
          <span>{reason}</span>
        </details>
      ) : (
        <span className={preview ? 'rest-tag new' : available ? 'ep-ready' : 'ep-wait'}>
          {preview ? 'Vorschau' : available ? 'Zuweisbar' : 'Blockiert'}
        </span>
      )}
    </div>
  );
}

export function CompactGame({match,open,sets,disabled}:{match:{phase:string;round:string;matchNumber?:string;sideA:string;sideB:string;score:string;bestOf:number};open:()=>void;sets:boolean;disabled?:boolean}){
 return <button type="button" className="ep62-game" onClick={open} disabled={disabled}>
  <small>{match.matchNumber&&'#'+match.matchNumber+' · '}{match.phase} · {match.round}{sets&&' · BO'+match.bestOf}</small>
  <span><b>{match.sideA}</b><strong>{match.score||'–'}</strong><b>{match.sideB}</b></span>
  <small>Ergebnis erfassen →</small>
 </button>
}
