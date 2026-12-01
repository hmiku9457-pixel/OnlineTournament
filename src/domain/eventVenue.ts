import {createVenueLayout,resizeVenueLayoutForTableCount,validateVenueLayout,type VenueLayout} from '@/domain/venueLayout';

/** Physical table IDs are independent of tournament-local table numbers.
 * Reservations are exclusive; unreserved tables form the shared pool.
 * These are planning constraints, not evidence of live occupancy. */
export const MAX_EVENT_TABLES=200;
export interface EventTableRule {number:number;reservedFor:string|null;blocked:boolean}
export interface EventVenue {
 tableCount:number;layout:VenueLayout;tables:EventTableRule[];limits:Record<string,number>;
}
export function createEventVenue(count:number,layout?:VenueLayout):EventVenue {
 if(!Number.isInteger(count)||count<1||count>MAX_EVENT_TABLES)throw new Error('Bitte eine gültige Tischanzahl zwischen 1 und '+MAX_EVENT_TABLES+' angeben.');
 return {tableCount:count,layout:layout&&validateVenueLayout(layout,count).length===0?structuredClone(layout):createVenueLayout(count),
 tables:Array.from({length:count},(_,i)=>({number:i+1,reservedFor:null,blocked:false})),limits:{}};
}
export function resizeEventVenue(v:EventVenue,count:number):EventVenue{
 const next=createEventVenue(count);
 return {...next,layout:resizeVenueLayoutForTableCount(v.layout,count),
 tables:next.tables.map(t=>v.tables.find(old=>old.number===t.number)??t),
 limits:Object.fromEntries(Object.entries(v.limits).map(([id,n])=>[id,Math.min(n,count)]))};
}
export function reconcileEventVenue(v:EventVenue,members:string[]):EventVenue{
 const ids=new Set(members);
 return {...v,tables:v.tables.map(t=>t.reservedFor&&!ids.has(t.reservedFor)?{...t,reservedFor:null}:t),
 limits:Object.fromEntries(Object.entries(v.limits).filter(([id])=>ids.has(id)))};
}
export function validateEventVenue(value:unknown,members:string[]):string[]{
 if(!value||typeof value!=='object')return ['Ungültige Hallenkonfiguration.'];
 const v=value as EventVenue,ids=new Set(members);
 if(!Number.isInteger(v.tableCount)||v.tableCount<1||v.tableCount>MAX_EVENT_TABLES||!v.layout||!Array.isArray(v.tables)||v.tables.length!==v.tableCount||!v.limits||typeof v.limits!=='object'||Array.isArray(v.limits))return ['Ungültige Hallenkonfiguration.'];
 const errors=validateVenueLayout(v.layout,v.tableCount);
 if(errors.length)return errors;
 if(v.tables.some((t,i)=>!t||t.number!==i+1||typeof t.blocked!=='boolean'||(t.reservedFor!==null&&!ids.has(t.reservedFor))))return ['Ungültige oder doppelte Tischzuordnung.'];
 if(Object.entries(v.limits).some(([id,n])=>!ids.has(id)||!Number.isInteger(n)||n<1||n>v.tableCount))return ['Ungültige Tischobergrenze.'];
 return [];
}
/** Eligible physical tables, including own reservations and shared pool.
 * A blocked table is never eligible. The actual live allocator must ALSO
 * check competition readiness, active reservations and participant conflicts. */
export function eligibleEventTables(v:EventVenue,competitionId:string):number[]{
 return v.tables.filter(t=>!t.blocked&&(t.reservedFor===null||t.reservedFor===competitionId)).map(t=>t.number);
}
export function eventTableLimit(v:EventVenue,competitionId:string,configured:number):number{
 return Math.min(v.limits[competitionId]??configured,configured,v.tableCount);
}

## Gemeinsamer Hallenplan – Konfiguration
Ein physischer Tischpool je Veranstaltung (1–200 Tische), eigener Rasterplan mit vorhandenen Layout-Werkzeugen, optionaler Import eines bestehenden Wettbewerbsplans, feste exklusive Reservierungen oder frei teilbarer Pool und Sperren. Pro Wettbewerb gilt eine zusätzliche Obergrenze; sie erhöht dessen vorhandene konfigurierte Tischanzahl nicht. Speicherung in derselben revisionsgeprüften browserlokalen Veranstaltungsdatei. Entfernen eines Wettbewerbs gibt dessen Reservierungen frei. Bestehende Turniere und deren lokale Tischnummern werden nicht verändert. Diese Konfiguration ist noch keine Live-Zuweisung und wird von den Einzelturnierleitungen noch nicht erzwungen. Keine gemeldete tatsächliche Belegung; unbekannte Belegung nicht als frei darstellen.
