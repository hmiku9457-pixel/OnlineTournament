import { useState } from 'react';
type View = 'cards' | 'compact' | 'hall';
export function useTableView(context: string, fallback: View) {
  const key = 'view:tables:' + context;
  const [choice, select] = useState<{ key: string; view: View }>();
  let view = fallback;
  if (choice?.key === key) view = choice.view;
  else
    try {
      const stored = localStorage.getItem(key);
      if (stored === 'cards' || stored === 'compact' || stored === 'hall') view = stored;
    } catch {
      /* Optional preference. */
    }
  return [
    view,
    (next: View) => {
      select({ key, view: next });
      try {
        localStorage.setItem(key, next);
      } catch {
        /* No persistent storage available. */
      }
    },
  ] as const;
}
