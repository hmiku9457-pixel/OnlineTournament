import { useEffect, useRef, useState, type ReactNode } from 'react';
import { elapsedLabel } from '@/domain/operationalTime';

export function AssignmentClock({ since }: { since?: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!since) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [since]);
  return <small className="ep-clock">Zugewiesen seit {elapsedLabel(since, now)}</small>;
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

export function QueuePair({
  a,
  b,
  pauseA,
  pauseB,
  available,
  threshold,
}: {
  a: ReactNode;
  b: ReactNode;
  pauseA: number | null;
  pauseB: number | null;
  available: boolean;
  threshold: number;
}) {
  return (
    <div className="ep-pair">
      <div className={(pauseA ?? -1) >= threshold ? 'long-rest' : ''}>{a}</div>
      <div className={(pauseB ?? -1) >= threshold ? 'long-rest' : ''}>{b}</div>
      <span className={Math.min(pauseA ?? -1, pauseB ?? -1) >= threshold ? 'ep-wait' : ''}>
        <small>Gemeinsame Pause</small>
        {pauseA === null || pauseB === null ? '–' : Math.min(pauseA, pauseB) + ' min'}
      </span>
      <span className={available ? 'ep-ready' : 'ep-wait'}>
        <small>Status</small>
        {available ? 'Zuweisbar' : 'Blockiert'}
      </span>
    </div>
  );
}
