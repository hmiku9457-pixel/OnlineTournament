import { useState } from 'react';
import type { MockAuditEntry } from '@/services/mockAudit';
import type { MockRuntimeMatch } from '@/services/mockRuntime';

function category(action: string) {
  if (/CORRECTED|RESTORED|REVOKED/.test(action) && !action.startsWith('PARTICIPANT'))
    return 'Korrekturen';
  if (/APPROVED|CONFIRMED/.test(action)) return 'Bestätigungen';
  if (/RESULT|SET_SAVED/.test(action)) return 'Ergebnisse';
  if (action.startsWith('PARTICIPANT')) return 'Teilnehmer';
  if (/MATCH_|TABLE_/.test(action)) return 'Spielbetrieb';
  return 'Turniersteuerung';
}
const day = (at: number) => new Date(at).toLocaleDateString('sv-SE');
export function ActivityList({
  entries,
  matches,
  format,
  undo,
}: {
  entries: MockAuditEntry[];
  matches: MockRuntimeMatch[];
  format: (s: string) => string;
  undo: (id: string) => void;
}) {
  const [query, search] = useState(''),
    [kind, filter] = useState('Alle'),
    [date, setDate] = useState('');
  const index = new Map(matches.map((m) => [m.id, m]));
  const groups = new Map<string, MockAuditEntry[][]>();
  const latest = new Map<string, string>();
  let count = 0;
  for (const e of entries) {
    if (
      e.matchId &&
      !latest.has(e.matchId) &&
      ['RESULT_CORRECTED', 'RESULT_RECORDED', 'RESULT_RESTORED'].includes(e.action)
    )
      latest.set(e.matchId, e.id);
    const m = index.get(e.matchId ?? '');
    if ((date && date !== day(e.at)) || (kind !== 'Alle' && category(e.action) !== kind)) continue;
    if (
      ![e.description, e.before, e.after, e.actor, m?.sideA, m?.sideB, m?.matchNumber, m?.phase]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().replace(/^#/, '').toLowerCase())
    )
      continue;
    const rows = groups.get(day(e.at)) ?? [],
      last = rows.at(-1);
    if (
      e.matchId &&
      last?.[0].matchId === e.matchId &&
      last[0].at - e.at < 60000 &&
      last[0].at >= e.at &&
      last.every((x) => ['SET_SAVED', 'RESULT_RECORDED', 'RESULT_CONFIRMED'].includes(x.action)) &&
      e.action === 'SET_SAVED'
    )
      last.push(e);
    else rows.push([e]);
    groups.set(day(e.at), rows);
    count++;
  }
  function row(e: MockAuditEntry) {
    const match = index.get(e.matchId ?? '');
    return (
      <div className="ep-log-entry" key={e.id} data-kind={category(e.action)}>
        <time>{new Date(e.at).toLocaleTimeString('de-DE')}</time>
        <div>
          <small>{category(e.action)}</small>
          <strong>{format(e.description)}</strong>
        </div>
        <div>
          {match && (
            <>
              <strong>
                {match.matchNumber && '#' + match.matchNumber + ' · '}
                {match.sideA} – {match.sideB}
              </strong>
              <small>
                {match.phase} · {match.round}
              </small>
            </>
          )}
        </div>
        <div>
          {(e.before || e.after) && (
            <div className="ep-diff">
              {e.before === e.after ? (
                format(e.before ?? '')
              ) : (
                <>
                  <del>Vorher {format(e.before ?? '–')}</del>
                  <ins>Nachher {format(e.after ?? '–')}</ins>
                </>
              )}
            </div>
          )}
          {e.action === 'RESULT_CORRECTED' && e.matchId && latest.get(e.matchId) === e.id && (
            <button className="btn small" onClick={() => undo(e.id)}>
              Korrektur rückgängig machen
            </button>
          )}
          <details>
            <summary>Details</summary>
            {e.actor} · {e.matchId ?? e.id}
          </details>
        </div>
      </div>
    );
  }
  return (
    <div className="audit-list">
      <div className="actions ep-filters">
        <input
          type="search"
          aria-label="Protokoll durchsuchen"
          placeholder="Spielnummer, Person, Aktivität"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <select aria-label="Ereignisart" value={kind} onChange={(e) => filter(e.target.value)}>
          {['Alle', ...new Set(entries.map((e) => category(e.action)))].map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <input
          type="date"
          aria-label="Protokolldatum"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
        <span>
          {count} von {entries.length} Ereignissen
        </span>
      </div>
      {!count && <p>Keine passenden Aktivitäten.</p>}
      {[...groups].map(([key, rows]) => (
        <section key={key}>
          <h3>
            {key.split('-').reverse().join('.')} · {rows.flat().length} Ereignisse
          </h3>
          {rows.map(([head, ...rest]) => (
            <div key={head.id}>
              {row(head)}
              {rest.length > 0 && (
                <details>
                  <summary>{rest.length} weitere Satzeingaben</summary>
                  {rest.map(row)}
                </details>
              )}
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
