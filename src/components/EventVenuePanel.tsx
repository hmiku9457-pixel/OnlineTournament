import {useEffect,useRef,useState,type ReactNode} from 'react';
import './EventVenuePanel.css';
import {VenueLayoutEditor} from '@/components/VenueLayout';
import {getVenueTerminology} from '@/domain/venueTerminology';
import type {TournamentEvent} from '@/domain/eventStore';
import type {DemoTournament} from '@/data/demoTournaments';
import {createEventVenue,resizeEventVenue,validateEventVenue,eligibleEventTables,eventTableLimit,MAX_EVENT_TABLES,type EventVenue,type EventTableRule} from '@/domain/eventVenue';

function VenueDialog({title,wide=false,onClose,children}:{title:string;wide?:boolean;onClose:()=>void;children:ReactNode}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const dialog=ref.current;if(dialog&&!dialog.open)dialog.showModal();return()=>{if(dialog?.open)dialog.close();};},[]);
 return <dialog ref={ref} className={'event-venue-dialog'+(wide?' wide':'')} aria-labelledby="event-venue-dialog-title" onCancel={e=>{e.preventDefault();onClose();}}>
  <header><h2 id="event-venue-dialog-title">{title}</h2><button type="button" className="btn small event-venue-dialog-close" aria-label="Schließen" onClick={onClose}>×</button></header>
  {children}
 </dialog>;
}

type Competition={id:string;tournament?:DemoTournament};
interface Props{event:TournamentEvent;competitions:Competition[];busy:boolean;onEditingChange:(v:boolean)=>void;onSave:(v:EventVenue)=>Promise<void>}
export function EventVenuePanel({event,competitions,busy,onEditingChange,onSave}:Props){
 const [draft,setDraft]=useState<EventVenue|null>(null);
 const [count,setCount]=useState('');
 const [ruleDraft,setRuleDraft]=useState<EventTableRule|null>(null);
 const [layoutOpen,setLayoutOpen]=useState(false);
 const [quotaDraft,setQuotaDraft]=useState<Record<string,number>|null>(null);
 const [quotaError,setQuotaError]=useState('');
 const [error,setError]=useState('');
 const [saving,setSaving]=useState(false);
 const editing=draft!==null;
 const locked=busy||saving;
 const venue=draft??event.venue;
 const loaded=competitions.flatMap(c=>c.tournament?[c.tournament]:[]);
 const name=(id:string)=>competitions.find(c=>c.id===id)?.tournament?.name??'Nicht verfügbarer Wettbewerb';
 const types=new Set(loaded.map(t=>getVenueTerminology(t.sport).singular));
 const sport=types.size===1?loaded[0]?.sport??'table_tennis':'table_tennis';
 const modalVenue=venue&&quotaDraft!==null?{...venue,limits:quotaDraft}:null;
 const numericCount=Number(count);
 const stepCount=(delta:number)=>setCount(old=>String(Math.max(1,Math.min(MAX_EVENT_TABLES,(old.trim()&&Number.isFinite(Number(old))?Math.trunc(Number(old)):draft?.tableCount??1)+delta))));
 const countValid=Number.isInteger(numericCount)&&numericCount>=1&&numericCount<=MAX_EVENT_TABLES;
 useEffect(()=>{onEditingChange(editing);return()=>onEditingChange(false);},[editing,onEditingChange]);
 function begin(){
  try{
   const proposed=event.venue?.tableCount??event.capacity??Math.max(1,...loaded.map(t=>t.tables));
   const n=Math.max(1,Math.min(MAX_EVENT_TABLES,proposed));
   setDraft(event.venue?structuredClone(event.venue):createEventVenue(n));setCount(String(n));setRuleDraft(null);setQuotaDraft(null);setError('');setLayoutOpen(false);
  }catch(e){setError(e instanceof Error?e.message:'Hallenplan konnte nicht geöffnet werden.');}
 }
 function resize(){
  if(!draft)return;
  try{
   const n=Number(count);
   if(n<draft.tableCount&&draft.tables.some(t=>t.number>n&&(t.blocked||t.reservedFor)))throw new Error('Bitte zunächst Reservierungen und Sperren der zu entfernenden Tische aufheben.');
   setDraft(resizeEventVenue(draft,n));setRuleDraft(null);setError('');
  }catch(e){setError(e instanceof Error?e.message:'Ungültige Tischanzahl.');}
 }
 async function save(){
  if(!draft||locked)return;
  const errors=validateEventVenue(draft,event.members);
  if(errors.length){setError(errors[0]);return;}
  if(Number(count)!==draft.tableCount){setError('Bitte zuerst die geänderte Tischanzahl übernehmen.');return;}
  for(const c of loaded)if(draft.limits[c.id]!==undefined&&draft.limits[c.id]>c.tables){setError('Tischobergrenze für '+c.name+' überschreitet die Turnierkonfiguration.');return;}
  setSaving(true);setError('');
  try{await onSave(draft);setDraft(null);setRuleDraft(null);setQuotaDraft(null);setLayoutOpen(false);}
  catch(e){setError(e instanceof Error?e.message:'Hallenplan konnte nicht gespeichert werden.');}
  finally{setSaving(false);}
 }
 function applyRule(){
  if(!draft||!ruleDraft||locked)return;
  setDraft({...draft,tables:draft.tables.map(t=>t.number===ruleDraft.number?{...ruleDraft}:t)});
  setRuleDraft(null);setError('');
 }
 function applyQuotas(){
  if(!draft||quotaDraft===null||locked)return;
  for(const [id,n] of Object.entries(quotaDraft)){
   const configured=loaded.find(t=>t.id===id)?.tables??draft.tableCount;
   if(!Number.isInteger(n)||n<1||n>Math.min(configured,draft.tableCount)){
    setQuotaError('Bitte eine gültige Tischobergrenze für '+name(id)+' angeben.');return;
   }
  }
  setDraft({...draft,limits:{...quotaDraft}});setQuotaDraft(null);setQuotaError('');setError('');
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
    <div className="event-toolbar event-venue-controls"><div className="field"><label htmlFor="event-table-count">Anzahl physischer Tische</label><div className="event-venue-stepper">
    <button type="button" className="btn" aria-label="Tischanzahl verringern" disabled={locked||(countValid&&numericCount<=1)} onClick={()=>stepCount(-1)}>−</button>
    <input id="event-table-count" type="number" min="1" max={MAX_EVENT_TABLES} step="1" disabled={locked} value={count} onChange={e=>setCount(e.target.value)}/>
    <button type="button" className="btn" aria-label="Tischanzahl erhöhen" disabled={locked||(countValid&&numericCount>=MAX_EVENT_TABLES)} onClick={()=>stepCount(1)}>+</button>
    </div></div>
    <button className="btn small" disabled={locked||!countValid||numericCount===draft.tableCount} onClick={resize}>Tischanzahl übernehmen</button>
    <label className="field">Vorhandenen Hallenplan übernehmen<select value="" disabled={locked||!loaded.some(t=>t.venueLayout&&t.tables===draft.tableCount)} onChange={e=>{const t=loaded.find(t=>t.id===e.target.value);if(t?.venueLayout){setDraft({...draft,layout:structuredClone(t.venueLayout)});setError('');}}}><option value="">Vorlage auswählen</option>{loaded.filter(t=>t.venueLayout&&t.tables===draft.tableCount).map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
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
    <button type="button" className="btn small event-venue-quota-toggle" aria-haspopup="dialog" disabled={locked} onClick={()=>{setQuotaDraft({...venue.limits});setQuotaError('');}}>Tischkontingente</button>
   </div>
   <div className="event-venue-workspace">
    <div className="event-venue-preview">
     <div className="event-venue-scroll" role="region" aria-label="Physischer Tischplan" tabIndex={0}>
     {dock==='top'&&<div className="event-venue-desk">Turnierleitung</div>}
     <div className="event-venue-grid-row">
     {dock==='left'&&<div className="event-venue-desk event-venue-desk-side">TL</div>}
     <div className="event-venue-grid" style={{gridTemplateColumns:'repeat('+previewColumns+', minmax(105px, 1fr))',gridTemplateRows:'repeat('+physical!.rows+', minmax(56px, auto))'}}>
      {physical!.cells.map((cell,i)=>{
       const pos={gridColumn:i%previewColumns+1,gridRow:Math.floor(i/previewColumns)+1};
       if(cell==='desk')return <div key={i} style={pos} className="event-venue-desk">TL</div>;
       if(!cell.startsWith('table:'))return null;
       const t=venue.tables[Number(cell.slice(6))-1];if(!t)return null;
       const label=t.blocked?'Gesperrt':t.reservedFor?name(t.reservedFor):'Flexibler Pool';
       return <button key={i} type="button" className={'event-physical-table '+(t.blocked?'blocked':t.reservedFor?'reserved':'pool')}
        aria-haspopup="dialog" disabled={locked} aria-label={'Tisch '+t.number+', '+label} style={pos} onClick={()=>setRuleDraft({...t})} title={label}>
        <strong>Tisch {t.number} {t.blocked?<span className="event-venue-table-icon" aria-hidden="true">🔒</span>:editing?<span className="event-venue-table-icon" aria-hidden="true">✎</span>:null}</strong><span>{label}</span>{t.blocked&&t.reservedFor&&<span title={name(t.reservedFor)}>Reservierung: {name(t.reservedFor)}</span>}</button>;
      })}
     </div>
     {dock==='right'&&<div className="event-venue-desk event-venue-desk-side">TL</div>}
     </div>
     {dock==='bottom'&&<div className="event-venue-desk">Turnierleitung</div>}
     </div>
    </div>
   </div>
   {ruleDraft&&<VenueDialog title={'Tisch '+ruleDraft.number+(editing?' konfigurieren':' – Details')} onClose={()=>setRuleDraft(null)}>
    {editing?<div className="event-venue-dialog-fields">
     <label className="field">Reserviert für<select disabled={locked} value={ruleDraft.reservedFor??''} onChange={e=>setRuleDraft(old=>old?{...old,reservedFor:e.target.value||null}:old)}><option value="">Flexibler Pool</option>{competitions.map(c=><option key={c.id} value={c.id}>{name(c.id)}</option>)}</select></label>
     <label className="event-venue-check"><input type="checkbox" disabled={locked} checked={ruleDraft.blocked} onChange={e=>setRuleDraft(old=>old?{...old,blocked:e.target.checked}:old)}/> Tisch gesperrt</label>
    </div>:<div className="event-venue-dialog-fields"><p>Reserviert für: <strong>{ruleDraft.reservedFor?name(ruleDraft.reservedFor):'Flexibler Pool'}</strong></p><p>Status: <strong>{ruleDraft.blocked?'Gesperrt':'Verfügbar (Planung)'}</strong></p></div>}
    <div className="actions">{editing?<><button type="button" className="btn primary" disabled={locked} onClick={applyRule}>Übernehmen</button><button type="button" className="btn" onClick={()=>setRuleDraft(null)}>Abbrechen</button></>:<button type="button" className="btn" onClick={()=>setRuleDraft(null)}>Schließen</button>}</div>
   </VenueDialog>}
   {modalVenue&&<VenueDialog title="Tischkontingente je Wettbewerb" wide onClose={()=>setQuotaDraft(null)}>
    <p className="muted">Maximal gleichzeitig nutzbare Tische je Wettbewerb. Reservierte und flexible Tische zählen gemeinsam.</p>
    {quotaError&&<p role="alert" className="field-error">{quotaError}</p>}
    <div className="event-venue-rules" aria-label="Tischkontingente je Wettbewerb">
     {competitions.map(c=>{const n=c.tournament?.tables,limit=n===undefined?modalVenue.limits[c.id]??null:eventTableLimit(modalVenue,c.id,n);const own=modalVenue.tables.filter(t=>!t.blocked&&t.reservedFor===c.id).length;const allowed=eligibleEventTables(modalVenue,c.id).length;
      return <div key={c.id} className="event-venue-rule"><strong>{name(c.id)}</strong>{editing&&n!==undefined?<input type="number" min="1" max={Math.min(n,modalVenue.tableCount)} step="1" aria-label={'Tischobergrenze '+name(c.id)} disabled={locked} value={modalVenue.limits[c.id]??limit??''} onChange={e=>{const value=Number(e.target.value);setQuotaDraft(old=>old?{...old,[c.id]:value}:old);setQuotaError('');}}/>:<strong>{limit??'–'}</strong>}
       <small>{own} fest reserviert · {allowed} grundsätzlich nutzbar{limit!==null&&allowed<limit?' · aktuell weniger als Obergrenze verfügbar':''}{n===undefined?' · Turnierdaten fehlen':''}</small></div>;
     })}
    </div>
    <div className="actions">{editing?<><button type="button" className="btn primary" disabled={locked} onClick={applyQuotas}>Übernehmen</button><button type="button" className="btn" onClick={()=>setQuotaDraft(null)}>Abbrechen</button></>:<button type="button" className="btn" onClick={()=>setQuotaDraft(null)}>Schließen</button>}</div>
   </VenueDialog>}
   {editing&&<div className="actions"><button className="btn primary" disabled={locked} onClick={()=>void save()}>{locked?'Speichere …':'Hallenplan speichern'}</button><button className="btn" disabled={locked} onClick={()=>{setDraft(null);setRuleDraft(null);setQuotaDraft(null);setLayoutOpen(false);setError('');}}>Abbrechen</button></div>}
  </>}
 </section>;
}
