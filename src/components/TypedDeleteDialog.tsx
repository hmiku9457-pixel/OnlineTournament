import {useEffect,useRef,useState} from 'react';
export function TypedDeleteDialog({title,name,description,allowCascade=false,onCancel,onDelete}:{title:string;name:string;description:string;allowCascade?:boolean;onCancel:()=>void;onDelete:(cascade:boolean)=>Promise<void>}){
 const ref=useRef<HTMLDialogElement>(null),[value,setValue]=useState(''),[cascade,setCascade]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{const dialog=ref.current;dialog?.showModal();return()=>{if(dialog?.open)dialog.close();};},[]);
 async function submit(){if(value.trim().toLocaleLowerCase('de-DE')!=='löschen'||busy)return;setBusy(true);setError('');try{await onDelete(cascade);}catch(e){setError(e instanceof Error?e.message:'Löschen fehlgeschlagen.');}finally{setBusy(false);}}
 return <dialog ref={ref} className="typed-delete-dialog" aria-label={title} onCancel={e=>{e.preventDefault();if(!busy)onCancel();}}>
  <h2>{title}</h2><strong>{name}</strong><p>{description}</p>
  {allowCascade&&<label className="typed-delete-cascade"><input type="checkbox" checked={cascade} disabled={busy} onChange={e=>setCascade(e.target.checked)}/> Auch alle zugeordneten Turniere und deren Ergebnisse löschen</label>}
  <p className="muted">Diese Aktion kann nicht rückgängig gemacht werden. Gib zur Bestätigung „Löschen“ ein.</p>
  <form onSubmit={e=>{e.preventDefault();void submit();}}><label className="field">Bestätigung<input autoComplete="off" disabled={busy} value={value} onChange={e=>setValue(e.target.value)}/></label>
   {error&&<p role="alert" className="field-error">{error}</p>}
   <div className="actions"><button type="button" className="btn" disabled={busy} onClick={onCancel}>Abbrechen</button><button type="submit" className="btn danger" disabled={busy||value.trim().toLocaleLowerCase('de-DE')!=='löschen'}>{busy?'Lösche …':'Endgültig löschen'}</button></div>
  </form>
 </dialog>;
}
