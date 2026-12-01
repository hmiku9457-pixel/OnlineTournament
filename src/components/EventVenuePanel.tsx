import {useEffect,useState} from 'react';
import {VenueLayoutEditor} from '@/components/VenueLayout';
import {getVenueTerminology} from '@/domain/venueTerminology';
import type {TournamentEvent} from '@/domain/eventStore';
import type {DemoTournament} from '@/data/demoTournaments';
import {createEventVenue,resizeEventVenue,validateEventVenue,eligibleEventTables,eventTableLimit,MAX_EVENT_TABLES,type EventVenue} from '@/domain/eventVenue';

type Competition={id:string;tournament?:DemoTournament};
interface Props{event:TournamentEvent;competitions:Competition[];busy:boolean;onEditingChange:(v:boolean)=>void;onSave:(v:EventVenue)=>Promise<void>}
export function EventVenuePanel({event,competitions,busy,onEditingChange,onSave}:Props){
 const [draft,setDraft]=useState<EventVenue|null>(null);
 const [count,setCount]=useState('');
 const [selected,setSelected]=useState<number|null>(null);
 const [layoutOpen,setLayoutOpen]=useState(false);
 const [quotasOpen,setQuotasOpen]=useState(false);
 const [error,setError]=useState('');
 const [saving,setSaving]=useState(false);
 const editing=draft!==null;
 const locked=busy||saving;
 const venue=draft??event.venue;
 const loaded=competitions.flatMap(c=>c.tournament?[c.tournament]:[]);
 const name=(id:string)=>competitions.find(c=>c.id===id)?.tournament?.name??'Nicht verfügbarer Wettbewerb';
 const types=new Set(loaded.map(t=>getVenueTerminology(t.sport).singular));
 const sport=types.size===1?loaded[0]?.sport??'table_tennis':'table_tennis';
 const selectedRule=venue?.tables.find(t=>t.number===selected);
 useEffect(()=>{onEditingChange(editing);return()=>onEditingChange(false);},[editing,onEditingChange]);
 function begin(){
  try{
   const proposed=event.venue?.tableCount??event.capacity??Math.max(1,...loaded.map(t=>t.tables));
   const n=Math.max(1,Math.min(MAX_EVENT_TABLES,proposed));
   setDraft(event.venue?structuredClone(event.venue):createEventVenue(n));setCount(String(n));setSelected(null);setError('');setLayoutOpen(false);
  }catch(e){setError(e instanceof Error?e.message:'Hallenplan konnte nicht geöffnet werden.');}
 }
 function resize(){
  if(!draft)return;
  try{
   const n=Number(count);
   if(n<draft.tableCount&&draft.tables.some(t=>t.number>n&&(t.blocked||t.reservedFor)))throw new Error('Bitte zunächst Reservierungen und Sperren der zu entfernenden Tische aufheben.');
   setDraft(resizeEventVenue(draft,n));setSelected(old=>old!==null&&old>n?null:old);setError('');
  }catch(e){setError(e instanceof Error?e.message:'Ungültige Tischanzahl.');}
 }
 async function save(){
  if(!draft||locked)return;
  const errors=validateEventVenue(draft,event.members);
  if(errors.length){setError(errors[0]);return;}
  if(Number(count)!==draft.tableCount){setError('Bitte zuerst die geänderte Tischanzahl übernehmen.');return;}
  for(const c of loaded)if(draft.limits[c.id]!==undefined&&draft.limits[c.id]>c.tables){setError('Tischobergrenze für '+c.name+' überschreitet die Turnierkonfiguration.');return;}
  setSaving(true);setError('');
  try{await onSave(draft);setDraft(null);setSelected(null);setLayoutOpen(false);}
  catch(e){setError(e instanceof Error?e.message:'Hallenplan konnte nicht gespeichert werden.');}
  finally{setSaving(false);}
 }
 function changeRule(patch:Partial<Pick<NonNullable<typeof selectedRule>,'reservedFor'|'blocked'>>){
  if(!draft||!selectedRule||locked)return;
  setDraft({...draft,tables:draft.tables.map(t=>t.number===selectedRule.number?{...t,...patch}:t)});
 }
 const eligible=venue?venue.tables.filter(t=>!t.blocked&&t.reservedFor===null).length:0;
 const physical=venue?.layout;
 const dock=physical?.deskDock;
 const previewColumns=physical?physical.columns:1;
 return <section className="card event-venue-panel" aria-label="Gemeinsamer Hallenplan">
  <div className="event-venue-head"><div><h2>Gemeinsamer Hallenplan</h2><p className="muted">Ein physischer Tischpool für alle zugeordneten Wettbewerbe.</p></div>
  {!editing&&<button className="btn primary" disabled={locked} onClick={begin}>{venue?'Hallenplan bearbeiten':'Hallenplan einrichten'}</button>}</div>
  <p className="muted">Planung der Tischverteilung – noch keine Live-Belegungsanzeige oder zentrale Spielzuweisung. Einzelturniere werden nicht verändert.</p>
  {types.size>1&&<p role="status" className="field-error">Unterschiedliche Spielflächenarten: gemeinsame Nutzung vor der Live-Steuerung prüfen.</p>}
  {error&&<p role="alert" className="field-error">{error}</p>}
  {!venue?<p className="muted">Lege die tatsächlich vorhandenen Tische einmalig fest und übernimm bei Bedarf einen bestehenden Hallenplan.</p>:<>
   {editing&&draft&&<div className="event-venue-setup">
    <div className="event-toolbar"><label className="field">Anzahl physischer Tische<input type="number" min="1" max={MAX_EVENT_TABLES} disabled={locked} value={count} onChange={e=>setCount(e.target.value)}/></label>
    <button className="btn small" disabled={locked} onClick={resize}>Tischanzahl übernehmen</button>
    {loaded.some(t=>t.venueLayout&&t.tables===draft.tableCount)&&<label className="field">Vorhandenen Hallenplan übernehmen<select value="" disabled={locked} onChange={e=>{const t=loaded.find(t=>t.id===e.target.value);if(t?.venueLayout){setDraft({...draft,layout:structuredClone(t.venueLayout)});setError('');}}}><option value="">Vorlage auswählen</option>{loaded.filter(t=>t.venueLayout&&t.tables===draft.tableCount).map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}
    <button className="btn small" disabled={locked} onClick={()=>setLayoutOpen(v=>!v)}>{layoutOpen?'Rastereditor schließen':'Raster bearbeiten'}</button></div>
    {layoutOpen&&<fieldset disabled={locked} style={{border:0,padding:0,margin:0,minWidth:0}}><VenueLayoutEditor layout={draft.layout} tableCount={draft.tableCount} sport={sport} onChange={layout=>setDraft(old=>old?{...old,layout}:old)}/></fieldset>}
   </div>}
   <div className="event-schedule-kpis" aria-label="Tischpool">
    <div><span>Physische Tische</span><strong>{venue.tableCount}</strong></div>
    <div><span>Flexibler Pool (nicht reserviert)</span><strong>{eligible}</strong></div>
    <div><span>Gesperrt</span><strong>{venue.tables.filter(t=>t.blocked).length}</strong></div>
   </div>
   <div className="event-venue-preview-head">
    <h3>Floorplan</h3>
    <button type="button" className="btn small event-venue-quota-toggle" aria-expanded={quotasOpen} aria-controls="event-venue-quotas" onClick={()=>setQuotasOpen(v=>!v)}>{quotasOpen?'Tischkontingente ausblenden':'Tischkontingente anzeigen'} <span aria-hidden="true">{quotasOpen?'▴':'▾'}</span></button>
   </div>
   <div className={'event-venue-workspace'+(quotasOpen?' has-quotas':'')}>
    <div className="event-venue-preview">
     <div className="event-venue-scroll" role="region" aria-label="Physischer Tischplan" tabIndex={0}>
     {dock==='top'&&<div className="event-venue-desk">Turnierleitung</div>}
     <div className="event-venue-grid-row">
     {dock==='left'&&<div className="event-venue-desk event-venue-desk-side">TL</div>}
     <div className="event-venue-grid" style={{gridTemplateColumns:'repeat('+previewColumns+', minmax(105px, 1fr))',gridTemplateRows:'repeat('+physical!.rows+', minmax(76px, auto))'}}>
      {physical!.cells.map((cell,i)=>{
       const pos={gridColumn:i%previewColumns+1,gridRow:Math.floor(i/previewColumns)+1};
       if(cell==='desk')return <div key={i} style={pos} className="event-venue-desk">TL</div>;
       if(!cell.startsWith('table:'))return null;
       const t=venue.tables[Number(cell.slice(6))-1];if(!t)return null;
       const label=t.blocked?'Gesperrt':t.reservedFor?name(t.reservedFor):'Flexibler Pool';
       return <button key={i} type="button" className={'event-physical-table '+(t.blocked?'blocked':t.reservedFor?'reserved':'pool')}
        aria-pressed={selected===t.number} aria-label={'Tisch '+t.number+', '+label} style={pos} onClick={()=>setSelected(t.number)} title={label}>
        <strong>Tisch {t.number}</strong><span>{label}</span>{t.blocked&&t.reservedFor&&<span title={name(t.reservedFor)}>Reservierung: {name(t.reservedFor)}</span>}</button>;
      })}
     </div>
     {dock==='right'&&<div className="event-venue-desk event-venue-desk-side">TL</div>}
     </div>
     {dock==='bottom'&&<div className="event-venue-desk">Turnierleitung</div>}
     </div>
     {selectedRule&&<div className="event-venue-selection"><strong>Tisch {selectedRule.number}</strong>
      {editing?<><label className="field">Reserviert für<select disabled={locked} value={selectedRule.reservedFor??''} onChange={e=>changeRule({reservedFor:e.target.value||null})}><option value="">Flexibler Pool</option>{competitions.map(c=><option key={c.id} value={c.id}>{name(c.id)}</option>)}</select></label>
      <label><input type="checkbox" disabled={locked} checked={selectedRule.blocked} onChange={e=>changeRule({blocked:e.target.checked})}/> Tisch gesperrt</label></>:<p className="muted">{selectedRule.blocked?'Gesperrt':selectedRule.reservedFor?'Reserviert für '+name(selectedRule.reservedFor):'Flexibler Pool'}</p>}
     </div>}
    </div>
    <div id="event-venue-quotas" className="event-venue-rules" hidden={!quotasOpen} aria-label="Tischkontingente je Wettbewerb"><h3>Tischkontingente je Wettbewerb</h3><p className="muted">Maximal gleichzeitig nutzbare Tische je Wettbewerb. Reservierte und flexible Tische zählen gemeinsam.</p>
     {competitions.map(c=>{const n=c.tournament?.tables,limit=n===undefined?venue.limits[c.id]??null:eventTableLimit(venue,c.id,n);const own=venue.tables.filter(t=>!t.blocked&&t.reservedFor===c.id).length;const allowed=eligibleEventTables(venue,c.id).length;
      return <div key={c.id} className="event-venue-rule"><strong>{name(c.id)}</strong>{editing&&n!==undefined?<input type="number" min="1" max={Math.min(n,venue.tableCount)} aria-label={'Tischobergrenze '+name(c.id)} disabled={locked} value={draft!.limits[c.id]??limit??''} onChange={e=>{const n=Number(e.target.value);setDraft(old=>old?{...old,limits:{...old.limits,[c.id]:n}}:old);}}/>:<strong>{limit??'–'}</strong>}
       <small>{own} fest reserviert · {allowed} grundsätzlich nutzbar{limit!==null&&allowed<limit?' · aktuell weniger als Obergrenze verfügbar':''}{n===undefined?' · Turnierdaten fehlen':''}</small></div>;
     })}
    </div>
   </div>
   {editing&&<div className="actions"><button className="btn primary" disabled={locked} onClick={()=>void save()}>{locked?'Speichere …':'Hallenplan speichern'}</button><button className="btn" disabled={locked} onClick={()=>{setDraft(null);setSelected(null);setLayoutOpen(false);setError('');}}>Abbrechen</button></div>}
  </>}
 </section>;
}
