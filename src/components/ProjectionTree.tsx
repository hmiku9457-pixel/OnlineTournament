import { displayMatchSlot, isPendingSlot } from '@/domain/matchSlots';
import type { MockBracketMatch } from '@/services/mockCompetitionViews';
import type { bracketWindows } from '@/domain/projectionLayout';
import { ParticipantName } from './Operations';

function Game({ match: m, position }: { match: MockBracketMatch; position: number }) {
  if (m.omitted) return <small>Entfällt</small>;
  const done = m.status === 'FINISHED';
  const score = done ? m.score?.match(/^(\d+)\s*:\s*(\d+)$/) : null;
  const status = m.bothWithdrawn
    ? 'Beidseitiger Rückzug · Kein Sieger'
    : done
      ? score
        ? 'Beendet'
        : m.score
      : m.live
        ? (m.court ?? 'Läuft')
        : 'Offen';
  return (
    <div className={'tree-game' + (m.live ? ' playing' : '')}>
      <small>
        {position} · <span>{status}</span>
        {m.decidesTitle && (
          <>
            {' '}
            · <span>Entscheidend für Platz 1 und 2</span>
          </>
        )}
      </small>
      {[m.sideA, m.sideB].map((side, i) => (
        <div key={i} className={done && m.winner === side ? 'won' : ''}>
          <ParticipantName name={isPendingSlot(side) ? 'Noch offen' : displayMatchSlot(side)} />
          <b>{score?.[i + 1] ?? '–'}</b>
        </div>
      ))}
    </div>
  );
}
export function ProjectionTree({
  section,
}: {
  section: ReturnType<typeof bracketWindows>[number];
}) {
  return (
    <div className="tree-view">
      {section.rounds.map((round) => (
        <div className="tree-round" key={round.label}>
          <strong>{round.label}</strong>
          {round.matches.map((m, j) => (
            <div className="tree-node" key={m.id}>
              <Game match={m} position={round.offset + j + 1} />
            </div>
          ))}
        </div>
      ))}
      {section.bronze && (
        <div className="tree-bronze">
          <strong>Spiel um Platz 3</strong>
          <Game match={section.bronze.matches[0]} position={1} />
        </div>
      )}
    </div>
  );
}
