import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './SlipPrint.css';

function Sheet({ count, sets, cuts }: { count: number; sets: number; cuts: boolean }) {
  return (
    <div className={'slip-sheet slips-' + count + (cuts ? ' with-cuts' : '')}>
      {Array.from({ length: count }, (_, i) => (
        <div className="slip-cell" key={i}>
          <div className="slip-form">
            <strong>Spielzettel</strong>
            <div className="slip-fields">
              Spielnummer <i /> Tisch <i />
            </div>
            <div className="slip-names">
              <div>
                Spieler / Team A<i />
              </div>
              <div>
                Spieler / Team B<i />
              </div>
            </div>
            <table>
              <thead>
                <tr>
                  <th />
                  {Array.from({ length: sets }, (_, j) => (
                    <th key={j}>{j + 1}. Satz</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {['A', 'B'].map((side) => (
                  <tr key={side}>
                    <th>Spieler {side}</th>
                    {Array.from({ length: sets }, (_, j) => (
                      <td key={j} />
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="slip-fields slip-bottom">
              Endergebnis <i /> : <i /> <span>Sieger</span>
              <i />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function Settings({ close }: { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [count, changeCount] = useState(4);
  const [sets, changeSets] = useState(5);
  const [cuts, toggle] = useState(true);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    const page = document.createElement('style');
    page.textContent = '@page { size: A4 portrait; margin: 0; }';
    document.head.append(page);
    return () => {
      page.remove();
      dialog.close();
    };
  }, []);
  const sheet = <Sheet count={count} sets={sets} cuts={cuts} />;
  return createPortal(
    <>
      <dialog ref={ref} className="slip-settings" aria-label="Spielzettel drucken" onCancel={close}>
        <header>
          <h2>Spielzettel drucken</h2>
          <button className="btn small" type="button" onClick={close}>
            Schließen
          </button>
        </header>
        <div className="slip-options">
          <div>
            <fieldset>
              <legend>Spielzettel pro Blatt</legend>
              {[4, 8].map((n) => (
                <button
                  type="button"
                  key={n}
                  className={'btn ' + (count === n ? 'primary' : '')}
                  aria-pressed={count === n}
                  onClick={() => changeCount(n)}
                >
                  {n} Zettel
                </button>
              ))}
            </fieldset>
            <fieldset>
              <legend>Maximale Satzanzahl</legend>
              {[3, 5, 7].map((n) => (
                <button
                  type="button"
                  key={n}
                  className={'btn ' + (sets === n ? 'primary' : '')}
                  aria-pressed={sets === n}
                  onClick={() => changeSets(n)}
                >
                  BO{n}
                </button>
              ))}
            </fieldset>
            <label>
              <input type="checkbox" checked={cuts} onChange={(e) => toggle(e.target.checked)} />{' '}
              Schnittlinien anzeigen
            </label>
            <p className="muted">
              DIN A4 im Hochformat mit 100 % Skalierung drucken. Kopf- und Fußzeilen ausschalten und
              Exemplare im Druckdialog wählen.
            </p>
            <button className="btn primary" type="button" onClick={() => window.print()}>
              Drucken / als PDF speichern
            </button>
          </div>
          <div aria-label="Druckvorschau" className="slip-preview">
            {sheet}
          </div>
        </div>
      </dialog>
      <div className="slip-output" aria-hidden="true">
        {sheet}
      </div>
    </>,
    document.body,
  );
}

export function SlipPrint() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn small no-print" onClick={() => setOpen(true)}>
        Spielzettel drucken
      </button>
      {open && <Settings close={() => setOpen(false)} />}
    </>
  );
}
