import { ask } from '@/components/ask';
import type { getMockApprovalReviewSnapshot } from '@/services/mockRuntime';

type ReviewSnapshot = NonNullable<ReturnType<typeof getMockApprovalReviewSnapshot>>;

/** Identical second confirmation in both directors' views. */
export function ConfirmAllReviews({ snapshot, disabled = false, onConfirmed }: {
  snapshot: ReviewSnapshot | null;
  disabled?: boolean;
  onConfirmed: (token: string) => void;
}) {
  if (!snapshot?.remaining) return null;
  const { remaining, pending, token } = snapshot;
  const consequence = pending.awaitingCutoff
    ? 'Anschließend muss der Stichentscheid durchgeführt werden.'
    : pending.kind === 'ROUND'
      ? 'Die nächste Schweizer Runde wird dadurch verbindlich freigegeben.'
      : pending.isLastStage
        ? 'Die Phase und das gesamte Turnier werden dadurch verbindlich abgeschlossen.'
        : 'Die Phase wird dadurch verbindlich abgeschlossen.';
  return (
    <button className="btn primary control-approval-bulk" type="button" disabled={disabled}
      onClick={async () => {
        if (await ask(`Du bestätigst ${remaining} noch offene ${remaining === 1 ? 'Begegnung' : 'Begegnungen'} als geprüft. ${consequence}`,
          'Verbindlich alle bestätigen', 'Alle Ergebnisse bestätigen?')) onConfirmed(token);
      }}>
      Alle Ergebnisse bestätigen
    </button>
  );
}
