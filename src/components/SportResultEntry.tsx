import { useEffect, useRef } from 'react';
import { ScoreMatchEntry } from '@/components/ScoreMatchEntry';
import { SetBySetEntry } from '@/components/SetBySetEntry';
import { sportScoring } from '@/domain/sportScoring';
import type { MatchSet } from '@/domain/types';
import type { MockRuntimeMatch } from '@/services/mockRuntime';

export interface SportResultEntryProps {
  match: MockRuntimeMatch;
  onSaved?: () => void;
  onCompleted?: (sets: MatchSet[]) => void;
  compact?: boolean;
  sideARecord?: string;
  sideBRecord?: string;
  allowEditFinished?: boolean;
  swissAdminEntry?: boolean;
  directorEntry?: boolean;
}

export function SportResultEntry(props: SportResultEntryProps) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = host.current;
    if (!props.directorEntry || !node?.closest('dialog,[role=dialog],.prototype-modal')) return;
    const frame = requestAnimationFrame(() => {
      const input = node.querySelector<HTMLInputElement>('input:not([disabled]):not([readonly])');
      input?.focus();
      input?.select();
    });
    return () => cancelAnimationFrame(frame);
  }, [props.match.id, props.directorEntry]);
  return (
    <div ref={host} style={{ display: 'contents' }}>
      {sportScoring(props.match.sport).mode === 'score' ? (
        <ScoreMatchEntry {...props} />
      ) : (
        <SetBySetEntry {...props} />
      )}
    </div>
  );
}
