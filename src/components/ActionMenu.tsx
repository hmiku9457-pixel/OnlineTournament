import { useId, useRef, type ReactNode } from 'react';

// Native popovers dismiss on Escape / outside click and escape clipping cards.
export function ActionMenu({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  return (
    <>
      <button
        className="btn small action-toggle"
        type="button"
        aria-label={label}
        title={label}
        popoverTarget={id}
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          const popup = ref.current!;
          popup.style.left =
            Math.max(8, Math.min(window.innerWidth - 256, rect.right - 248)) + 'px';
          popup.style.top = rect.bottom + 5 + 'px';
          if (rect.bottom + 260 > window.innerHeight && rect.top > 260) {
            popup.style.top = 'auto';
            popup.style.bottom = window.innerHeight - rect.top + 5 + 'px';
          } else popup.style.bottom = 'auto';
        }}
      >
        •••
      </button>
      <div
        popover="auto"
        id={id}
        ref={ref}
        className="action-popover"
        onClick={(e) => {
          if ((e.target as Element).closest('a,button:not(:disabled)')) ref.current?.hidePopover();
        }}
      >
        {children}
      </div>
    </>
  );
}
