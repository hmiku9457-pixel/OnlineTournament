import { useState, useEffect } from 'react';
import type { HallShape } from '@/domain/projectionLayout';

function read(key: string): HallShape {
  try {
    const value = localStorage.getItem(key);
    if (value === 'horizontal' || value === 'vertical') return value;
  } catch {
    /* Storage can be disabled for the projector. */
  }
  return 'square';
}

export function ProjectionPreference({
  scope,
  onUpdate,
}: {
  scope: string;
  onUpdate?: (shape: HallShape) => void;
}) {
  const key = 'ot-display-layout:' + scope;
  const [shape, setShape] = useState(() => read(key));
  const [error, setError] = useState(false);
  useEffect(() => {
    const refresh = () => {
      const value = read(key);
      setShape(value);
      onUpdate?.(value);
    };
    refresh();
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, [key, onUpdate]);
  return (
    <label className="projection-choice no-print">
      Hallenlayout
      <select
        aria-label="Hallenlayout der Zuschaueransicht"
        value={shape}
        onChange={(e) => {
          const value = e.target.value as HallShape;
          setShape(value);
          onUpdate?.(value);
          try {
            localStorage.setItem(key, value);
            setError(false);
          } catch {
            setError(true);
          }
        }}
      >
        <option value="square">Quadratisch</option>
        <option value="horizontal">Horizontal</option>
        <option value="vertical">Vertikal</option>
      </select>
      {error && <small role="alert">Layout nicht gespeichert</small>}
    </label>
  );
}
