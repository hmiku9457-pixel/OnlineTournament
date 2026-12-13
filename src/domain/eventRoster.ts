import type {DemoTournament} from '@/data/demoTournaments';
import {eventPeople,type EventPersonLinks} from '@/domain/eventPeople';
import {isAllowedParticipantName,participantNameKey} from '@/domain/participantNames';
export interface EventRosterPerson {id:string;name:string;keys:string[]}
export function validEventRoster(value:unknown):value is EventRosterPerson[]{
 if(!Array.isArray(value)||value.length>10000)return false;
 const ids=new Set<string>(),keys=new Set<string>();
 for(const p of value){
  if(!p||typeof p.id!=='string'||!p.id||p.id.length>1200||ids.has(p.id)||typeof p.name!=='string'||!isAllowedParticipantName(p.name)||!Array.isArray(p.keys)||p.keys.length>500)return false;
  ids.add(p.id);
  for(const key of p.keys){
   if(typeof key!=='string'||key.length>1200||keys.has(key))return false;
   keys.add(key);
  }
 }
 return true;
}
/** Import unlinked identities separately, even with equal names. */
export function reconcileEventRoster(saved:EventRosterPerson[],tournaments:DemoTournament[]):EventRosterPerson[]{
 const entries=eventPeople(tournaments.filter(t=>t.discipline!=='TEAMS'));
 const byKey=new Map(entries.map(p=>[p.key,p])),used=new Set<string>();
 const roster=saved.map(p=>({...p,keys:p.keys.filter(key=>{
  const e=byKey.get(key);
  if(!e||participantNameKey(e.name)!==participantNameKey(p.name)||used.has(key))return false;
  used.add(key);return true;
 })}));
 for(const e of entries)if(!used.has(e.key)){
  const id='import:'+e.key;
  const previous=roster.find(p=>p.id===id);
  if(previous&&previous.keys.length===0){previous.name=e.name;previous.keys=[e.key];}
  else roster.push({id,name:e.name,keys:[e.key]});
 }
 return roster.sort((a,b)=>a.name.localeCompare(b.name,'de-DE')||a.id.localeCompare(b.id));
}
export function rosterLinks(saved:EventRosterPerson[],tournaments:DemoTournament[]):EventPersonLinks{
 const entries=eventPeople(tournaments.filter(t=>t.discipline!=='TEAMS')),byKey=new Map(entries.map(p=>[p.key,p]));
 const links:EventPersonLinks={};
 for(const p of saved){
  const valid=p.keys.filter(key=>{const e=byKey.get(key);return !!e&&participantNameKey(e.name)===participantNameKey(p.name);});
  const unique=new Set(valid.map(k=>byKey.get(k)!.tournamentId));
  if(unique.size!==valid.length)continue;
  for(const key of valid)links[key]={identity:p.id,nameKey:participantNameKey(p.name)};
 }
 return links;
}
export function splitRosterName(name:string):[string,string]{
 const [first,...rest]=name.trim().split(/\s+/);
 if(!first||!rest.length)throw new Error('Vor- und Nachname sind erforderlich.');
 return [first,rest.join(' ')];
}
export function randomRosterPairs(ids:readonly string[],random:()=>number=Math.random):{pairs:[string,string][];remaining:string[]}{
 const rest=[...new Set(ids)];
 for(let i=rest.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[rest[i],rest[j]]=[rest[j],rest[i]];}
 const pairs:[string,string][]=[];
 while(rest.length>=2)pairs.push([rest.shift()!,rest.shift()!]);
 return {pairs,remaining:rest};
}
