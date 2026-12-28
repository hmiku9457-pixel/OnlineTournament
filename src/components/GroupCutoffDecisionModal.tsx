import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { DemoTournament } from '@/data/demoTournaments';
import type { TieRound } from '@/services/mockGroupCutoffStore';
import { sportScoring } from '@/domain/sportScoring';
import { canExtendSwiss, tieOptions, type GroupCutoffStatus } from '@/services/mockRuntime';

/** A sporting tie at the qualification boundary must be explicitly resolved
 * by the director. No alphabetical tiebreak is applied. */
export function GroupCutoffDecisionModal({ tournament, status, onSchedule, onResolve, onClose }: {
  tournament: DemoTournament;
  onSchedule: (kind: TieRound['kind'] | 'ROUND', bestOf: number) => string | null;
  status: GroupCutoffStatus;
  onResolve: (winners: string[], method: 'PLAYOFF' | 'LOT', explanation: string) => string | null;
  onClose: () => void;
}) {
  const title = useId();
  const championship = status.scope === 'title';
  const {players, slots, secured, last} = tieOptions(tournament,status);
  const score = sportScoring(tournament.sport).mode === 'score';
  const [bo,setBo] = useState<number>(last?.bestOf ?? tournament.stages.find(s=>s.id===status.stageId)?.bestOf ?? 3);
  const first = useRef<HTMLSelectElement>(null);
  const [chosen, setChosen] = useState<string[]>(status.decision?.winners.filter(p=>players.includes(p)) ?? []);
  const [method, setMethod] = useState<TieRound['kind'] | 'ROUND' | 'PLAYOFF' | 'LOT'>(status.decision?.method ?? 'LOT');
  const [explanation, setExplanation] = useState(status.decision?.explanation ?? '');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    first.current?.focus();
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); onClose(); }
    };
    document.addEventListener('keydown', escape);
    return () => {
      document.body.style.overflow = oldOverflow;
      document.removeEventListener('keydown', escape);
    };
  }, [onClose]);
  function trapFocus(event: ReactKeyboardEvent<HTMLElement>) {
    if (event.key !== 'Tab') return;
    const focusable = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled),select:not(:disabled),input:not(:disabled),textarea:not(:disabled)')];
    if (event.shiftKey && document.activeElement === focusable[0]) {
      event.preventDefault(); focusable[focusable.length - 1]?.focus();
    } else if (!event.shiftKey && document.activeElement === focusable[focusable.length - 1]) {
      event.preventDefault(); focusable[0]?.focus();
    }
  }
  function toggle(name: string) {
    setError(null);
    setChosen((old) => old.includes(name) ? old.filter((entry) => entry !== name)
      : old.length < slots ? [...old, name] : old);
  }
  return (
    <div className="prototype-modal-backdrop group-cutoff-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="prototype-modal group-cutoff-dialog" role="dialog" aria-modal="true" aria-labelledby={title} onKeyDown={trapFocus}>
        <span className="badge">{status.stageName} {status.groupLabel}</span>
        <h2 id={title}>{championship ? 'Turniersieg entscheiden' : 'Qualifikation entscheiden'}</h2>
        <p>{players.join(' · ')} · {slots} {slots === 1 ? 'offener Platz' : 'offene Plätze'}</p>
        {!!secured.length && <p>Bereits qualifiziert: {secured.join(', ')}</p>}
        <div className="field">
          <label htmlFor="group-cutoff-method">Entscheidungsverfahren</label>
          <select ref={first} id="group-cutoff-method" value={method} onChange={event => {
            setMethod(event.target.value as typeof method); setError(null);
          }}>
            <option value="LOT">Losentscheid</option>
            {status.decision?.method === 'PLAYOFF' && <option value="PLAYOFF">Dokumentierten Stichentscheid korrigieren</option>}
            {!status.decision && players.length === 2 && !score && <option value="SET">Entscheidungssatz (BO1)</option>}
            {!status.decision && players.length === 2 && <option value="MATCH">Entscheidungsspiel</option>}
            {!status.decision && players.length > 2 && <option value="LEAGUE">Entscheidungsrunde · Jeder gegen jeden</option>}
            {status.scope === 'swiss' && !last && players.length >= 3 && canExtendSwiss(tournament,status.stageId)
              && <option value="ROUND">Zusätzliche Schweizer Runde für alle</option>}
          </select>
        </div>
        {method === 'LOT' || method === 'PLAYOFF' ? <>
        <fieldset className="group-cutoff-choice">
          <legend>{championship ? 'Turniersieger auswählen' : 'Qualifizierte auswählen'} ({chosen.length}/{slots})</legend>
          {players.map((player) => (
            <label key={player}>
              <input type="checkbox" checked={chosen.includes(player)} disabled={!chosen.includes(player) && chosen.length >= slots}
                onChange={() => toggle(player)}/>
              <span>{player}</span>
            </label>
          ))}
        </fieldset>
        <div className="field">
          <label htmlFor="group-cutoff-explanation">{method === 'PLAYOFF' ? 'Ergebnisse der Entscheidungsspiele dokumentieren' : 'Losverfahren und Ergebnis dokumentieren'}</label>
          <textarea id="group-cutoff-explanation" rows={3} maxLength={600} value={explanation}
            placeholder={method === 'PLAYOFF' ? 'Beispiel: Entscheidungsspiel ...; Ergebnis ...' : 'Beispiel: Losziehung durch ...; Ergebnis ...'}
            onChange={(event) => { setExplanation(event.target.value); setError(null); }} />
        </div>
        <p className="muted">Der Stichentscheid wird als Entscheidung der Turnierleitung im Protokoll festgehalten und ist bei späteren Ergebniskorrekturen erneut zu prüfen.</p>
        </> : <>
          {method === 'ROUND' ? <p>Alle aktiven Teilnehmer spielen eine weitere reguläre Runde. Sie zählt für die Schweizer Tabelle.</p>
            : <p>{players.length * (players.length - 1) / 2} {players.length === 2 ? 'Spiel' : 'Spiele'} mit Tischzuweisung und Ergebniskontrolle. Die ursprüngliche Tabelle bleibt unverändert.</p>}
          {!score && (method === 'MATCH' || method === 'LEAGUE') && <div className="field">
            <label htmlFor="tie-format">Spielformat</label>
            <select id="tie-format" value={bo} onChange={event=>setBo(Number(event.target.value))}>
              {[1,3,5,7].map(n=><option key={n} value={n}>Best of {n}</option>)}
            </select>
          </div>}
        </>}
        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="actions">
          {method !== 'PLAYOFF' && method !== 'LOT'
            ? <button className="btn primary" type="button" onClick={()=>setError(onSchedule(method, score || method==='SET' ? 1 : bo))}>Entscheidung ansetzen</button>
            : <button className="btn primary"  type="button"
            disabled={chosen.length !== slots || explanation.trim().length < 3}
            onClick={() => setError(onResolve(chosen, method, explanation))}>
            {championship ? 'Losentscheid bestätigen' : status.decision ? 'Korrektur speichern und Qualifikation aktualisieren' : 'Entscheidung dokumentieren und Qualifikation freigeben'}
          </button>}
          <button className="btn" type="button" onClick={onClose}>Später entscheiden</button>
        </div>
      </section>
    </div>
  );
}
