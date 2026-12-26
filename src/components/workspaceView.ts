import { createContext } from 'react';
import { status, exportLog } from '@/services/syncEngine';
import { books } from '@/services/workspaceState';

// Read the journal once per update, not once per tournament card.
export function workspaceView() {
  const view = status();
  const outstanding = new Set<string>();
  if (view.pending) {
    for (const op of exportLog().pending)
      for (const change of op.changes) outstanding.add(change.id);
    for (const book of books())
      if (outstanding.has(book.id)) for (const id of book.members) outstanding.add(id);
  }
  return { ...view, outstanding };
}
export const WorkspaceView = createContext<ReturnType<typeof workspaceView> | null>(null);
