import { useRef, useState } from 'react';
import { formatShortSet } from '@/domain/shortSetNotation';
import { parseScoreLine } from '@/domain/scoreLine';
import { resultScore } from '@/domain/sportScoring';
import type { MatchSet } from '@/domain/types';
import { completeMockMatch, findMockRuntimeMatch, getMockStoredResult, type MockRuntimeMatch } from '@/services/mockRuntime';
import type { SportResultEntryProps } from './SportResultEntry';

/** Only fields that describe the actual fixture/result, not clock/pause counters. */
function fixtureSnapshot(match: MockRuntimeMatch) {
  return JSON.stringify([match.id, match.sideA, match.sideB, match.status, match.bestOf, match.sport, match.score, match.sets ?? [], match.table, match.startedAt, match.eventId, match.physicalTable]);
}

export function QuickScore({ match, onSaved, onCompleted, onPreviewChange }: SportResultEntryProps & { onPreviewChange: (open: boolean) => void }) {
  const [value, setValue] = useState(() => (match.sets ?? []).map(formatShortSet).join(' '));
  const [preview, setPreview] = useState<{ sets: MatchSet[]; fixture: string; stored: string } | null>(null);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const committing = useRef(false);

  function prepare() {
    try {
      const sets = parseScoreLine(match.sport, match.bestOf, value);
      setPreview({ sets, fixture: fixtureSnapshot(match), stored: JSON.stringify(getMockStoredResult(match.id) ?? null) });
      onPreviewChange(true);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ergebnis konnte nicht geprüft werden.');
    }
  }

  function edit() {
    setPreview(null);
    onPreviewChange(false);
    setError('');
    requestAnimationFrame(() => { input.current?.focus(); input.current?.select(); });
  }

  function confirm() {
    if (!preview || committing.current) return;
    committing.current = true;
    try {
      const current = findMockRuntimeMatch(match.id);
      if (!current || fixtureSnapshot(current.match) !== preview.fixture ||
        JSON.stringify(getMockStoredResult(match.id) ?? null) !== preview.stored) {
        edit();
        throw new Error('Begegnung wurde inzwischen geändert. Bitte Ergebnis erneut prüfen.');
      }
      completeMockMatch(match.id, preview.sets, 'FINISHED', true);
      setPreview(null);
      onPreviewChange(false);
      setError('');
      onSaved?.();
      onCompleted?.(preview.sets);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ergebnis konnte nicht gespeichert werden.');
    } finally {
      committing.current = false;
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
          readOnly={!!preview}
          autoComplete="off"
          onChange={(e) => {
            setValue(e.target.value);
            setError('');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              e.stopPropagation();
              if (!e.repeat) (preview ? confirm : prepare)();
            }
          }}
        />
      </label>
      {!preview && <button type="button" className="btn primary" disabled={!value.trim()} onClick={prepare}>
        Ergebnis prüfen
      </button>}
      {preview && <div className="result-approval-panel quick-score-preview">
        <strong role="status">Vorläufiges Ergebnis</strong>
        <div className="set-entry-scoreline">
          <span>{match.sideA}</span>
          <strong>{resultScore(match.sport, preview.sets)}</strong>
          <span>{match.sideB}</span>
        </div>
        <ul className="quick-score-sets" aria-label="Zu bestätigende Sätze">
          {preview.sets.map(set => <li key={set.number}>{set.sideAScore}:{set.sideBScore}</li>)}
        </ul>
        <div className="result-approval-actions">
          <button type="button" className="btn primary" onClick={confirm} onKeyDown={e => { if (e.key === 'Enter' && e.repeat) e.preventDefault(); }}>Endergebnis bestätigen</button>
          <button type="button" className="btn" onClick={edit}>Ergebnis korrigieren</button>
        </div>
      </div>}
      {error && <span role="alert" className="field-error">{error}</span>}
    </div>
  );
}
