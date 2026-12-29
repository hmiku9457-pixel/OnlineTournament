import { useEffect, useRef, useState } from 'react';
import './VenueLayout.css';
import { getVenueTerminology } from '@/domain/venueTerminology';
import {
  dockVenueDesk,
  placeVenueCell,
  resizeVenueLayout,
  venueGridDimensions,
  MAX_VENUE_GRID_CELLS,
  MAX_VENUE_GRID_DIMENSION,
  type VenueCell,
  type VenueLayout,
  type DeskDock,
} from '@/domain/venueLayout';

const dockPositions: { value: DeskDock; label: string; description: string }[] = [
  { value: 'top', label: 'TL oben', description: 'Turnierleitung oberhalb des Spielplans' },
  { value: 'right', label: 'TL rechts', description: 'Turnierleitung rechts neben dem Spielplan' },
  { value: 'bottom', label: 'TL unten', description: 'Turnierleitung unterhalb des Spielplans' },
  { value: 'left', label: 'TL links', description: 'Turnierleitung links neben dem Spielplan' },
  { value: 'none', label: 'Ohne TL-Dock', description: 'Keine Turnierleitung außerhalb des Spielplans' },
];

function tileLabel(token: VenueCell, compact: boolean, sport: string) {
  if (token === 'desk') return compact ? 'TL' : 'Turnierleitung';
  if (token === 'space') return compact ? '·' : 'Freifläche';
  if (token.startsWith('table:')) return compact ? token.slice(6) : `${getVenueTerminology(sport).singular} ${token.slice(6)}`;
  return '';
}

function HallGrid({ layout, compact, selected, onPlace, onSelect, sport }: {
  layout: VenueLayout;
  sport: string;
  compact: boolean;
  selected?: VenueCell | null;
  onPlace?: (index: number, source?: VenueCell) => void;
  onSelect?: (value: VenueCell) => void;
}) {
  // Render at most about 1,200 interactive cells. Large venues are divided
  // into contiguous navigable row windows, preserving all absolute cell IDs.
  const windowed = layout.cells.length > 1200;
  const columnsPerPage = Math.min(1200, layout.columns);
  const rowsPerPage = windowed ? Math.max(1, Math.floor(1200 / columnsPerPage)) : layout.rows;
  const [selectedPage, setSelectedPage] = useState(0);
  const [selectedColumnPage, setSelectedColumnPage] = useState(0);
  const [jumpToTable, setJumpToTable] = useState('');
  const [jumpTarget, setJumpTarget] = useState<number | null>(null);
  const jumpTargetRef = useRef<HTMLButtonElement>(null);
  const totalPages = Math.max(1, Math.ceil(layout.rows / rowsPerPage));
  const totalColumnPages = Math.ceil(layout.columns / columnsPerPage);
  const page = Math.max(0, Math.min(selectedPage, totalPages - 1));
  const columnPage = Math.max(0, Math.min(selectedColumnPage, totalColumnPages - 1));
  const firstRow = page * rowsPerPage;
  const lastRow = Math.min(layout.rows, firstRow + rowsPerPage);
  const firstColumn = columnPage * columnsPerPage;
  const lastColumn = Math.min(layout.columns, firstColumn + columnsPerPage);
  const visibleCells: Array<{ token: VenueCell; index: number }> = [];
  for (let row = firstRow; row < lastRow; row += 1) {
    for (let column = firstColumn; column < lastColumn; column += 1) {
      const index = row * layout.columns + column;
      visibleCells.push({ token: layout.cells[index], index });
    }
  }
  function jumpToSurface() {
    const requested = Number(jumpToTable);
    if (!Number.isInteger(requested) || requested < 1) return;
    const index = layout.cells.indexOf(`table:${requested}`);
    if (index < 0) return;
    setSelectedPage(Math.floor(Math.floor(index / layout.columns) / rowsPerPage));
    setSelectedColumnPage(Math.floor((index % layout.columns) / columnsPerPage));
    setJumpTarget(index);
  }
  useEffect(() => {
    if (jumpTarget === null) return;
    // The target can live on a different page, so wait until React renders it.
    jumpTargetRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
  }, [jumpTarget, page, columnPage]);
  return (
    <div className="hall-grid-paged" data-format={layout.surfaceFormat??"horizontal"}>
      {windowed && <nav className="hall-grid-page-navigation" aria-label="Reihen des Hallenplans">
        <button type="button" className="btn small" disabled={page === 0}
          onClick={() => setSelectedPage(Math.max(0, page - 1))}>Vorherige Reihen</button>
        <span role="status">Reihen {firstRow + 1}–{lastRow} von {layout.rows} · Seite {page + 1}/{totalPages}</span>
        <button type="button" className="btn small" disabled={page >= totalPages - 1}
          onClick={() => setSelectedPage(Math.min(totalPages - 1, page + 1))}>Nächste Reihen</button>
        {totalColumnPages > 1 && <>
          <button type="button" className="btn small" disabled={columnPage === 0}
            onClick={() => setSelectedColumnPage(Math.max(0, columnPage - 1))}>Vorherige Spalten</button>
          <span>Spalten {firstColumn + 1}–{lastColumn} von {layout.columns}</span>
          <button type="button" className="btn small" disabled={columnPage >= totalColumnPages - 1}
            onClick={() => setSelectedColumnPage(Math.min(totalColumnPages - 1, columnPage + 1))}>Nächste Spalten</button>
        </>}
        <form onSubmit={(event) => { event.preventDefault(); jumpToSurface(); }} className="hall-grid-jump-form">
          <label htmlFor={compact ? 'hall-jump-mini' : 'hall-jump-editor'}>Zu Spielfläche</label>
          <input id={compact ? 'hall-jump-mini' : 'hall-jump-editor'} type="number" min="1"
            value={jumpToTable} onChange={(event) => setJumpToTable(event.target.value)}
            placeholder="Nr." aria-label="Nummer der Spielfläche" />
          <button type="submit" className="btn small">Springen</button>
        </form>
      </nav>}
      <div className={compact ? 'hall-plan-scroller compact' : 'hall-plan-scroller'}>
      <div className={`hall-plan-wrap ${compact ? 'compact' : ''}`}>
        {layout.deskDock === 'top' && <div className="hall-desk-outside top">TL</div>}
        <div className="hall-grid-center">
          {layout.deskDock === 'left' && <div className="hall-desk-outside side">TL</div>}
          <div className="hall-grid" style={{ gridTemplateColumns: `repeat(${lastColumn - firstColumn}, minmax(${compact ? 12 : 62}px, 1fr))` }}>
            {visibleCells.map(({ token, index }) => {
              return (
              <button
                key={index}
                type="button"
                ref={index === jumpTarget ? jumpTargetRef : null}
                aria-current={index === jumpTarget ? 'location' : undefined}
                title={tileLabel(token, false, sport) || 'Freier Rasterplatz'}
                className={`hall-cell ${token.startsWith('table:') ? 'table-cell' : token === 'desk' ? 'desk-cell' : token === 'space' ? 'space-cell' : 'blank-cell'} ${selected && token === selected ? 'selected' : ''} ${index === jumpTarget ? 'hall-jump-target' : ''}`}
                disabled={!onPlace}
                draggable={Boolean(onPlace && token && token !== 'space')}
                onDragStart={(event) => { event.dataTransfer.setData('text/venue-token', token); event.dataTransfer.effectAllowed = 'move'; }}
                onDragOver={(event) => { if (onPlace) event.preventDefault(); }}
                onDrop={(event) => { event.preventDefault(); const raw = event.dataTransfer.getData('text/venue-token') as VenueCell; if (raw && onPlace) onPlace(index, raw); }}
                onClick={() => {
                  if (!onPlace) return;
                  if (selected !== null) onPlace(index);
                  else if (token && onSelect) onSelect(token);
                }}
              >{tileLabel(token, compact, sport)}</button>
            ); })}
          </div>
          {layout.deskDock === 'right' && <div className="hall-desk-outside side">TL</div>}
        </div>
        {layout.deskDock === 'bottom' && <div className="hall-desk-outside bottom">TL</div>}
      </div>
      </div>
    </div>
  );
}

type VenuePreset = 'columns'|'column'|'rows' | 'line' | 'aisle' | 'square';

/** Simple layouts are easier to start with than an oversized empty raster. */
export function makeVenuePreset(tableCount: number, deskDock: DeskDock, preset: VenuePreset): VenueLayout {
  const count = Math.max(1, Math.trunc(tableCount));
  if(preset==='columns'||preset==='column'){
    const base=makeVenuePreset(count,deskDock,preset==='columns'?'rows':'line')
    return {columns:base.rows,rows:base.columns,deskDock,cells:base.cells.map((_,i)=>base.cells[(i%base.rows)*base.columns+Math.floor(i/base.rows)])}
  }
  const squareSide = Math.ceil(Math.sqrt(count));
  // Larger halls retain the central aisle, but use compact banks of rows
  // instead of two extremely wide rows separated by empty space.
  const compactAisle = preset === 'aisle' && count > 80;
  const wingColumns = Math.ceil(Math.sqrt(count / 2));
  const columns = compactAisle ? wingColumns * 2 + 1
    : preset === 'square' ? squareSide : preset === 'line' ? count : Math.max(2, Math.ceil(count / 2));
  const rows = compactAisle ? Math.ceil(count / (wingColumns * 2))
    : preset === 'square' ? squareSide : preset === 'line' ? 1 : preset === 'aisle' ? 3 : 2;
  const cells: VenueCell[] = Array.from({ length: columns * rows }, () => '');
  for (let index = 0; index < count; index += 1) {
    const row = compactAisle ? Math.floor(index / (wingColumns * 2))
      : preset === 'square' ? Math.floor(index / columns)
        : preset === 'line' || index < columns ? 0 : (preset === 'aisle' ? 2 : 1);
    const withinBank = index % (wingColumns * 2);
    const column = compactAisle ? withinBank + (withinBank >= wingColumns ? 1 : 0) : index % columns;
    cells[row * columns + column] = `table:${index + 1}`;
  }
  return { columns, rows, cells, deskDock };
}

export function VenueLayoutEditor({ layout, tableCount, sport, onChange }: {
  layout: VenueLayout;
  tableCount: number;
  sport: string;
  onChange: (layout: VenueLayout) => void;
}) {
  const [selected, setSelected] = useState<VenueCell | null>(null);
  const venue = getVenueTerminology(sport);
  const canAddColumn = !!venueGridDimensions(layout,tableCount,'columns',1);
  const canAddRow = !!venueGridDimensions(layout,tableCount,'rows',1);
  const canRemoveColumn = !!venueGridDimensions(layout,tableCount,'columns',-1);
  const canRemoveRow = !!venueGridDimensions(layout,tableCount,'rows',-1);
  function adjustGrid(axis:'columns'|'rows',delta:number) {
    const next=venueGridDimensions(layout,tableCount,axis,delta);
    if(next){onChange(resizeVenueLayout(layout,next.columns,next.rows,tableCount));setSelected(null);}
  }

  function place(target: number, source?: VenueCell) {
    const token = source ?? selected;
    if (!token) return;
    onChange(placeVenueCell(layout, token, target));
    setSelected(null);
  }
  return (
    <div className="hall-editor">
      <aside className="ep62-tools">
        <h4>Layoutvorlagen</h4>
        <div className="ep62-presets" role="group" aria-label="Vorlage für die Spielflächenanordnung">
        {([['square','Quadrat'],['rows','Zwei Reihen'],['columns','Zwei Spalten'],['aisle','Mit Mittelgang'],['line','Eine Reihe'],['column','Eine Spalte']] as const).map(([id,label])=>{
         if((id==='line'||id==='column')&&tableCount>40||(id==='rows'||id==='columns')&&tableCount>80)return null
         const preset=makeVenuePreset(tableCount,layout.deskDock,id)
         const active=layout.columns===preset.columns&&layout.rows===preset.rows&&layout.cells.every((v,i)=>preset.cells[i]===v)
         const sample=tableCount>100?makeVenuePreset(Math.min(100,tableCount),layout.deskDock,id):preset
         return <button type="button" key={id} aria-pressed={active} onClick={()=>{onChange({...preset,surfaceFormat:layout.surfaceFormat});setSelected(null)}}>
          <span aria-hidden="true" style={{gridTemplateColumns:'repeat('+sample.columns+',1fr)',gridTemplateRows:'repeat('+sample.rows+',1fr)',aspectRatio:sample.columns+'/'+sample.rows}}>
          {sample.cells.map((c,i)=><i key={i} style={{opacity:c?1:0}}/>)}</span>{label}</button>
        })}
        </div>
        <h4>Spielflächenformat</h4>
        <div className="ep62-presets formats">{([['horizontal','Horizontal'],['square','Quadratisch'],['vertical','Vertikal']] as const).map(([id,label])=>
        <button type="button" key={id} aria-pressed={(layout.surfaceFormat??'horizontal')===id} onClick={()=>onChange({...layout,surfaceFormat:id})}><span aria-hidden="true" style={{aspectRatio:id==='square'?'1':id==='vertical'?'2/3':'3/2'}}><i/></span>{label}</button>)}</div>
        <h4>Turnierleitung</h4>
          <div className="hall-editor-dock-actions" role="group" aria-label="TL-Docking außerhalb des Spielplans">
            {dockPositions.map(({ value, label, description }) => (
              <button key={value} type="button"
                className={`btn small hall-editor-dock-button ${layout.deskDock === value ? 'is-active' : ''}`}
                aria-label={description} title={description} aria-pressed={layout.deskDock === value}
                onClick={() => { onChange(dockVenueDesk(layout, value)); setSelected(null); }}>
                {label}
              </button>
            ))}
          </div>
      </aside>
      <div className="ep62-canvas">
      <div className="hall-editor-toolrow">
        <div className="hall-editor-tools">
          <button type="button" className={'btn small '+(!selected||selected.startsWith('table:')?'primary':'')} onClick={()=>setSelected(null)}>Verschieben</button>
          <button type="button" className={`btn small ${selected === 'space' ? 'primary' : ''}`} aria-pressed={selected === 'space'} onClick={() => setSelected((old) => old === 'space' ? null : 'space')}>Freifläche</button>
          <button type="button" className={`btn small ${selected === 'desk' ? 'primary' : ''}`} aria-pressed={selected === 'desk'} onClick={() => setSelected((old) => old === 'desk' ? null : 'desk')}>TL platzieren</button>
          {selected !== null && <button type="button" className="btn small" onClick={() => setSelected(null)}>Auswahl aufheben</button>}
        </div>
        <span className="hall-editor-tl-hint">TL = Turnierleitung</span>
      </div>
      <div className="hall-editor-grid-controls" role="group" aria-label="Rastergröße ändern">
        <div className="hall-editor-stepper">
          <span className="hall-editor-stepper-label">Spalten</span>
          <div className="hall-editor-stepper-actions">
            <button type="button" aria-label="Spalte entfernen" title="Spalte entfernen"
              disabled={!canRemoveColumn} onClick={() => adjustGrid('columns',-1)}>−</button>
            <output aria-label="Anzahl Spalten">{layout.columns}</output>
            <button type="button" aria-label="Spalte hinzufügen" title="Spalte hinzufügen"
              disabled={!canAddColumn} onClick={() => adjustGrid('columns',1)}>+</button>
          </div>
        </div>
        <div className="hall-editor-stepper">
          <span className="hall-editor-stepper-label">Reihen</span>
          <div className="hall-editor-stepper-actions">
            <button type="button" aria-label="Reihe entfernen" title="Reihe entfernen"
              disabled={!canRemoveRow} onClick={() => adjustGrid('rows',-1)}>−</button>
            <output aria-label="Anzahl Reihen">{layout.rows}</output>
            <button type="button" aria-label="Reihe hinzufügen" title="Reihe hinzufügen"
              disabled={!canAddRow} onClick={() => adjustGrid('rows',1)}>+</button>
          </div>
        </div>
        <span className="hall-editor-grid-size" aria-live="polite">Raster: {layout.columns} × {layout.rows} (max. {MAX_VENUE_GRID_CELLS.toLocaleString('de-DE')} Felder, {MAX_VENUE_GRID_DIMENSION} je Seite)</span>
      </div>
      <p className="hall-editor-hint">Beim Verkleinern einer Reihe oder Spalte wächst die andere bei Bedarf automatisch. Alle Spielflächen bleiben erhalten.</p>
      <div className="hall-editor-canvas">
        <HallGrid layout={layout} sport={sport} compact={false} selected={selected} onPlace={place} onSelect={setSelected} />
      </div>
      <p className="hall-editor-hint">
        {selected === 'space' ? 'Klicke auf ein freies Feld, um eine Freifläche zu markieren oder zu entfernen.' :
          selected === 'desk' ? 'Klicke auf ein leeres Feld, um die Turnierleitung zu platzieren.' :
          `Klicke zuerst auf ${venue.singular === 'Spielfeld' ? 'ein Spielfeld' : `einen ${venue.singular}`} und dann auf das Zielfeld – oder ziehe es mit der Maus.`}
        {' '}Belegte Felder werden getauscht.
      </p></div>
    </div>
  );
}

export function VenueLayoutMini({ layout, sport }: { layout: VenueLayout; sport: string }) {
  return (
    <div className="hall-mini">
      <div className="hall-mini-legend"><span>■ {getVenueTerminology(sport).singular}</span><span>▤ Turnierleitung</span><span>· Freifläche</span></div>
      <HallGrid layout={layout} sport={sport} compact />
    </div>
  );
}
