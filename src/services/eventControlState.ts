import type { TournamentEvent } from '@/domain/eventStore';
import {validateEventVenue,type EventVenue } from '@/domain/eventVenue';
import type { EventPersonLinks } from '@/domain/eventPeople';
import { localTournamentStorage, isRemoteTournamentStorage } from '@/services/localTournamentStorage';
const KEY='online-tournament:event-control:v1';
export interface EventControlState {eventId:string;eventRevision:number;members:string[];venue:EventVenue;links:EventPersonLinks;priorities:Record<string,number>}
export function eventControlStates():EventControlState[]{
 if(typeof window==='undefined'||isRemoteTournamentStorage())return [];
 const data:unknown=JSON.parse(localTournamentStorage.getItem(KEY)??'[]');
 if(!Array.isArray(data)||data.some(s=>!s||typeof s.eventId!=='string'||!Number.isInteger(s.eventRevision)||!Array.isArray(s.members)||!s.members.every((id:unknown)=>typeof id==='string')||new Set(s.members).size!==s.members.length||!s.venue||validateEventVenue(s.venue,s.members).length>0||!s.links||typeof s.links!=='object'||Array.isArray(s.links)||!s.priorities||typeof s.priorities!=='object'||Array.isArray(s.priorities)))throw new Error('Veranstaltungsleitungsdaten beschädigt. Keine Tischzuweisung möglich.');
 return data as EventControlState[];
}
export function eventControlState(id:string){return eventControlStates().find(s=>s.eventId===id);}
export function eventControlForTournament(id:string){return eventControlStates().find(s=>s.members.includes(id));}
export function saveEventControlState(state:EventControlState){
 if(isRemoteTournamentStorage())throw new Error('Zentrale Leitung ist nur lokal verfügbar.');
 localTournamentStorage.setItem(KEY,JSON.stringify([...eventControlStates().filter(s=>s.eventId!==state.eventId),state]));
 window.dispatchEvent(new Event('mock-runtime-change'));
}
export function removeEventControlState(id:string){
 localTournamentStorage.setItem(KEY,JSON.stringify(eventControlStates().filter(s=>s.eventId!==id)));
 window.dispatchEvent(new Event('mock-runtime-change'));
}
export function eventConfigMatches(event:TournamentEvent,state:EventControlState){
 return event.source==='local'&&event.id===state.eventId&&event.revision===state.eventRevision;
}
