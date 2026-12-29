import { createRoot } from 'react-dom/client';
export function ask(message: string, action = 'Bestätigen', title = 'Bitte bestätigen', destructive=false) {
  return new Promise<boolean>((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.className = 'event-action-dialog workspace-confirm';
    dialog.setAttribute('aria-label', title);
    document.body.appendChild(dialog);
    const root = createRoot(dialog);
    const finish = (answer: boolean) => {
      dialog.close();
      root.unmount();
      dialog.remove();
      resolve(answer);
    };
    dialog.oncancel = (e) => {
      e.preventDefault();
      finish(false);
    };
    root.render(
      <>
        <h2>{title}</h2>
        <p>{message}</p>
        <div className="actions">
          <button className="btn" autoFocus onClick={() => finish(false)}>
            Abbrechen
          </button>
          <button className={destructive?"btn danger":"btn primary"} onClick={() => finish(true)}>
            {action}
          </button>
        </div>
      </>,
    );
    dialog.showModal();
  });
}
