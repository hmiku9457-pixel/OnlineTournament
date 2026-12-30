import type {DemoTournament} from '@/data/demoTournaments';
import {eventPeople,type EventPersonLinks} from '@/domain/eventPeople';
import {isAllowedParticipantName,participantNameKey} from '@/domain/participantNames';
export interface EventRosterPerson {id:string;name:string;keys:string[];pendingDoubles?:string[]}
export function validEventRoster(value:unknown):value is EventRosterPerson[]{
 if(!Array.isArray(value)||value.length>10000)return false;
 const ids=new Set<string>(),keys=new Set<string>();
 for(const p of value){
  if(!p||typeof p.id!=='string'||!p.id||p.id.length>1200||ids.has(p.id)||typeof p.name!=='string'||!isAllowedParticipantName(p.name)||!Array.isArray(p.keys)||p.keys.length>500)return false;
  if(p.pendingDoubles!==undefined&&(!Array.isArray(p.pendingDoubles)||p.pendingDoubles.length>500||p.pendingDoubles.some((id:unknown)=>typeof id!=='string'||!id||id.length>1200)||new Set(p.pendingDoubles).size!==p.pendingDoubles.length))return false;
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
 const doubles=new Set(tournaments.filter(t=>t.discipline==='DOUBLES').map(t=>t.id))
 const roster=saved.map(p=>({...p,...(p.pendingDoubles?{pendingDoubles:p.pendingDoubles.filter(id=>doubles.has(id))}:{}),keys:p.keys.filter(key=>{
  const e=byKey.get(key);
  if(!e||used.has(key))return false;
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
  const valid=p.keys.filter(key=>{const e=byKey.get(key);return !!e;});
  const unique=new Set(valid.map(k=>byKey.get(k)!.tournamentId));
  if(unique.size!==valid.length)throw Error('Eine Person darf nicht zweimal im selben Wettbewerb gemeldet sein.');
  for(const key of valid)links[key]={identity:p.id,nameKey:participantNameKey(byKey.get(key)!.name)};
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

// Stable registration keys survive spelling changes. Only explicit negative
// answers are carried across a roster merge, never inferred from different IDs.
export function resolvedLinks(roster:EventRosterPerson[],tournaments:DemoTournament[],old:EventPersonLinks):EventPersonLinks{
 const explicit=rosterLinks(roster,tournaments);
 const result:EventPersonLinks={};
 const mapping=new Map<string,string>();
 for(const p of eventPeople(tournaments)){
   const link=old[p.key],target=explicit[p.key]??link;
   if(!target)continue;
   result[p.key]={identity:target.identity,nameKey:participantNameKey(p.name)};
   if(link)mapping.set(link.identity,target.identity);
 }
 // A confirmed distinction belongs to the people. Apply it to later
 // registrations too, even if those slots did not exist at confirmation.
 const exclusions=new Map<string,Set<string>>();
 for(const [key,link] of Object.entries(result)){
   const prior=old[key]?.distinctIdentities;
   if(!prior)continue;
   const ids=exclusions.get(link.identity)??new Set<string>();
   for(const id of prior){
     const mapped=mapping.get(id);
     if(mapped && mapped!==link.identity)ids.add(mapped);
   }
   exclusions.set(link.identity,ids);
 }
 for(const link of Object.values(result)){
   const ids=exclusions.get(link.identity);
   if(ids)link.distinctIdentities=[...ids];
 }
 return result;
}

// A paired entry is represented by its two real competition keys. Keep only
// outstanding individual registrations in the roster, never placeholder players.
export function doublePool(rows:EventRosterPerson[],t:DemoTournament){
 const members=eventPeople([t])
 const paired=new Set(members.map(e=>e.key))
 const names=new Set(members.map(e=>participantNameKey(e.name)))
 const pending=rows.filter(p=>p.pendingDoubles?.includes(t.id)&&!p.keys.some(k=>paired.has(k)))
 const groups=new Map<string,EventRosterPerson[]>()
 for(const p of pending){
   const key=participantNameKey(p.name)
   if(!names.has(key))groups.set(key,[...groups.get(key)??[],p])
 }
 // Ambiguous names never enter the random draw. A pair of namesakes
 // needs an explicit decision by the director for these two roster IDs.
 const available=pending.filter(p=>groups.get(participantNameKey(p.name))?.length===1)
 const namesakes=[...groups.values()].filter((pair):pair is [EventRosterPerson,EventRosterPerson]=>
   pair.length===2 && pair[0].id!==pair[1].id)
 return {pending,available,namesakes,count:members.length+pending.length}
}
export function changePending(p:EventRosterPerson,id:string,add:boolean){
 const ids=new Set(p.pendingDoubles)
 if(add)ids.add(id);else ids.delete(id)
 if(ids.size)p.pendingDoubles=[...ids];else delete p.pendingDoubles
}
