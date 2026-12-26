import { useEffect, useRef, useState } from 'react';
import { formatShortSet } from '@/domain/shortSetNotation';
import { parseScoreLine } from '@/domain/scoreLine';
import { completeMockMatch } from '@/services/mockRuntime';
import type { SportResultEntryProps } from './SportResultEntry';

export function QuickScore({ match, onSaved, onCompleted }: SportResultEntryProps) {
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(() => (match.sets ?? []).map(formatShortSet).join(' '));
  const [error, setError] = useState('');
  useEffect(() => {
    const el = input.current;
    if (!el?.closest('dialog,[role=dialog],.prototype-modal')) return;
    // The host dialog acquires focus when it opens, after child effects.
    const frame = requestAnimationFrame(() => {
      el.focus();
      el.select();
    });
    return () => cancelAnimationFrame(frame);
  }, [match.id]);
  function save() {
    try {
      const sets = parseScoreLine(match.sport, match.bestOf, value);
      completeMockMatch(match.id, sets, 'FINISHED', true);
      setError('');
      onSaved?.();
      onCompleted?.(sets);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ergebnis konnte nicht gespeichert werden.');
    }
  }
  return (
    <div className="quick-score">
      <label className="field">
        Gesamtergebnis · aus Sicht von {match.sideA}
        <input
          ref={input}
          placeholder="z. B. 7 -8 10"
          value={value}
          autoComplete="off"
          onChange={(e) => {
            setValue(e.target.value);
            setError('');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.repeat) {
              e.preventDefault();
              e.stopPropagation();
              save();
            }
          }}
        />
      </label>
      <button type="button" className="btn primary" disabled={!value.trim()} onClick={save}>
        Ergebnis speichern
      </button>
      {error && (
        <span role="alert" className="field-error">
          {error}
        </span>
      )}
    </div>
  );
}
