import { useState } from 'react';
import { Link } from 'react-router-dom';
import { type TournamentEvent } from '@/domain/eventStore';
import { confirmedEventIdentity, type EventPerson, type EventPersonLinks } from '@/domain/eventPeople';
import { editIdentity, identityPreview, identityVersion, type Decision } from '@/services/eventIdentity';
import { ask } from './ask';

interface Props {
  event: TournamentEvent;
  people: EventPerson[];
  links: EventPersonLinks;
  disabled: boolean;
  onHall?: () => void;
  onBusy: (busy: boolean) => void;
}

export function IdentityCorrection({ event, people, links, disabled, onBusy, onHall }: Props) {
  const [searchA,filterA]=useState(''),[searchB,filterB]=useState('')
  const [left, selectLeft] = useState('');
  const [right, selectRight] = useState('');
  const [error, showError] = useState('');
  const [saved, report] = useState('');
  const first = people.find(p => p.key === left);
  const second = people.find(p => p.key === right);
  const identity = first && confirmedEventIdentity(first, links);
  const related = people.filter(p => p.key !== left && identity && confirmedEventIdentity(p, links) === identity);
  const label = (p: EventPerson) => [p.name, p.tournamentName, p.entryName].filter(Boolean).join(' · ');
  const option = (p: EventPerson) => <option key={p.key} value={p.key}>{label(p)}</option>;

  async function correct(kind: Decision) {
    if (disabled || !first || (kind !== 'detach' && !second)) return;
    const target = kind === 'detach' ? undefined : second;
    showError('');
    report('');
    onBusy(true);
    try {
      const version = identityVersion(event);
      const games = identityPreview(event, left, target?.key ?? '');
      const question = kind === 'detach' ? 'Nur diese Meldung lösen?'
        : kind === 'same' ? 'Als dieselbe Person führen?' : 'Als verschiedene Personen führen?';
      const detail = [label(first), target && label(target), ...games,
        'Paarungen, Ergebnisse und Platzierungen bleiben erhalten.'].filter(Boolean).join(' · ');
      if (!await ask(detail, 'Zuordnung speichern', question)) return;
      await editIdentity(event, version, left, target?.key ?? '', kind);
      selectLeft('');
      selectRight('');
      report('Zuordnung gespeichert.');
    } catch (reason) {
      showError(reason instanceof Error ? reason.message : 'Bitte Zuordnung erneut prüfen.');
    } finally {
      onBusy(false);
    }
  }

  return <>
    <p>Wähle die Meldungen aus zwei Wettbewerben. Um eine Zuordnung zu lösen, wähle nur die betroffene Einzelmeldung oder Doppelposition als Person 1.</p>
    <label className="field">Person 1
      <input type="search" placeholder="Name oder Wettbewerb" aria-label="Person 1 suchen" value={searchA} onChange={e=>{filterA(e.target.value);selectLeft('');selectRight('')}}/>
      <select disabled={disabled} value={left} onChange={e => {
        selectLeft(e.target.value);
        selectRight('');
        showError('');
        report('');
      }}>
        <option value="">Auswählen</option>{people.filter(p=>label(p).toLowerCase().includes(searchA.toLowerCase())).map(option)}
      </select>
    </label>
    {first && <p>Verknüpft mit {related.map(label).join(', ') || 'keiner weiteren Meldung'}</p>}
    <label className="field">Person 2
      <input type="search" placeholder="Name oder Wettbewerb" aria-label="Person 2 suchen" value={searchB} onChange={e=>{filterB(e.target.value);selectRight('')}}/>
      <select disabled={disabled || !first} value={right} onChange={e => selectRight(e.target.value)}>
        <option value="">Auswählen</option>
        {people.filter(p => p.tournamentId !== first?.tournamentId && label(p).toLowerCase().includes(searchB.toLowerCase())).map(option)}
      </select>
    </label>
    {first&&second&&<div className="event-identity-compare"><strong>{label(first)}</strong><strong>{label(second)}</strong></div>}
    <div className="actions">
      <button className="btn primary" disabled={disabled || !first || !second} onClick={() => void correct('same')}>Dieselbe Person</button>
      <button className="btn" disabled={disabled || !first || !second} onClick={() => void correct('different')}>Verschiedene Personen</button>
      <button className="btn danger-outline" disabled={disabled || !identity} onClick={() => void correct('detach')}>Meldung 1 lösen</button>
    </div>
    {saved && <p role="status">{saved}</p>}
    {error && <div role="alert" className="field-error">
      <p>{error}</p>
      {error.includes('Tisch') && <Link className="btn" onClick={onHall} to={'/events/schedule?event='+event.id+'&view=hall'}>Hallenplan öffnen</Link>}
    </div>}
  </>;
}
