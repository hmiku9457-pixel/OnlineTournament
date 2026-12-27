import { scoreDecisionSuffix, sportScoring } from '@/domain/sportScoring';
import { canEditMockMatch, type MockRuntimeMatch } from '@/services/mockRuntime';
/** Vollständige Satzergebnisse aus Sicht der zuerst genannten Seite. */
function approvalSetText(match: MockRuntimeMatch): string {
  if (!match.sets?.length) return match.score === 'W.O.' ? 'Kampflos' : '–';
  if (sportScoring(match.sport).mode === 'score') return scoreDecisionSuffix(match.decision) || '–';
  return match.sets.map((set) => `${set.sideAScore}:${set.sideBScore}`).join(' · ');
}

export function ApprovalRows({
  tournament,
  unreviewedMatches,
  openApprovalMatchCorrection,
  confirmApprovalReviewMatch,
  disabled = false,
}: {
  tournament: Parameters<typeof canEditMockMatch>[0];
  unreviewedMatches: MockRuntimeMatch[];
  openApprovalMatchCorrection: (id: string) => void;
  confirmApprovalReviewMatch: (id: string) => void;
  disabled?: boolean;
}) {
  return (
    <div
      className="control-approval-results"
      role="table"
      aria-label="Noch zu prüfende Begegnungen"
    >
      <div role="rowgroup">
        <div className="control-approval-result control-approval-result-head" role="row">
          <span role="columnheader">Begegnung</span>
          <span role="columnheader" className="control-approval-score-heading">
            Ergebnis
          </span>
          <span role="columnheader">
            {sportScoring(tournament.sport).mode === 'sets' ? 'Sätze' : 'Details'}
          </span>
          <span role="columnheader">Aktionen</span>
        </div>
      </div>
      <div role="rowgroup">
        {unreviewedMatches.map((match) => {
          const scoreParts = match.score.match(/^(\d+):(\d+)$/);
          return (
            <div className="control-approval-result" role="row" key={match.id}>
              <span role="cell" className="control-approval-name">
                {match.matchNumber && <small>#{match.matchNumber} · </small>}
                {match.sideA} – {match.sideB}
              </span>
              <strong role="cell" className="control-approval-score">
                <span className="control-approval-mobile-label">Ergebnis:</span>
                <span className="control-approval-score-digits">
                  {scoreParts ? (
                    <>
                      <span>{scoreParts[1]}</span>
                      <span>:</span>
                      <span>{scoreParts[2]}</span>
                    </>
                  ) : (
                    <span className="control-approval-score-other">{match.score}</span>
                  )}
                </span>
              </strong>
              <span
                role="cell"
                className="control-approval-sets"
                data-label={sportScoring(tournament.sport).mode === 'sets' ? 'Sätze' : 'Details'}
              >
                {approvalSetText(match)}
              </span>
              <span role="cell" className="control-approval-edit">
                <button
                  className="btn small"
                  type="button"
                  disabled={disabled || !canEditMockMatch(tournament, match.id)}
                  title={
                    canEditMockMatch(tournament, match.id)
                      ? 'Ergebnis direkt korrigieren'
                      : 'Dieses Ergebnis ist gesperrt'
                  }
                  aria-label={`Ergebnis von ${match.sideA} gegen ${match.sideB} korrigieren`}
                  onClick={() => openApprovalMatchCorrection(match.id)}
                >
                  Korrigieren
                </button>
                <button
                  className="btn small control-approval-check"
                  type="button"
                  disabled={disabled}
                  title="Ergebnis geprüft und bestätigt"
                  aria-label={`Ergebnis von ${match.sideA} gegen ${match.sideB} bestätigen`}
                  onClick={() => confirmApprovalReviewMatch(match.id)}
                >
                  ✓
                </button>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
