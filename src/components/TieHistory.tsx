import type { DemoTournament } from '@/data/demoTournaments';
import { decisionTable, roundOutcome, tieRecords } from '@/services/mockGroupCutoffStore';
import { tieLabel } from '@/services/mockRuntime';
import { sportScoring } from '@/domain/sportScoring';

export function TieHistory({tournament, stageId, includeArchived=false}: {
  tournament: DemoTournament;
  stageId?: string;
  includeArchived?: boolean;
}) {
  const sets = sportScoring(tournament.sport).mode === 'sets';
  return <>{tournament.stages.filter(s=>!stageId || stageId===s.id).flatMap(stage=>
    tieRecords(tournament,stage.id).flatMap(record=>record.rounds?.map(round=>{
      if (round.retired && !includeArchived) return null;
      const table = decisionTable(tournament,round);
      const {games,rows} = table;
      const outcome = roundOutcome(tournament,round,table);
      return <section className="card spectator-standing-card" key={round.id}>
        <h3>{tieLabel(round)}{sets && ' · BO'+round.bestOf}</h3>
        <p>{stage.name} · {round.retired ? 'Archiviert · ohne Wertung' :
          !outcome ? games.filter(g=>g.status==='FINISHED').length+' von '+games.length+' Spielen abgeschlossen' :
            outcome.slots ? 'Erneuter Gleichstand · '+outcome.players.join(', ') : 'Entschieden für '+outcome.secured.join(', ')}</p>
        {round.kind==='LEAGUE' && <table>
          <thead><tr><th>Teilnehmer</th><th>Spiele</th><th>Siege</th>{sets && <th>Sätze</th>}<th>Punkte</th></tr></thead>
          <tbody>{rows.map(row=><tr key={row.name}><td>{row.name}</td><td>{row.played}</td><td>{row.wins}</td>
            {sets && <td>{row.setsWon}:{row.setsLost}</td>}<td>{row.ballsWon}:{row.ballsLost}</td></tr>)}</tbody>
        </table>}
        {includeArchived && round.retired && games.filter(g=>g.status==='FINISHED').map(g=>
          <p key={g.id}>{g.sideA} – {g.sideB} · {g.sets?.map(s=>s.sideAScore+':'+s.sideBScore).join(' · ')}</p>)}
      </section>;
    }) ?? [])
  )}</>;
}
