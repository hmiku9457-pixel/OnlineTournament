import type { DemoTournament } from '@/data/demoTournaments';
import { participantId } from '@/domain/participantIdentity';
import { participantNameKey } from '@/domain/participantNames';

export interface EventPerson {key:string;tournamentId:string;tournamentName:string;name:string}
export interface EventPersonLink {identity:string;nameKey:string}
export type EventPersonLinks=Record<string,EventPersonLink>;
/** A doubles entry is one sporting participant but two physical people.
 * Stable roster IDs, not name strings, identify each position. */
export function eventSidePeople(t:DemoTournament,side:string):EventPerson[]{
 const names=t.discipline==='DOUBLES'?side.split(/\s+\/\s+/):[side];
 return names.map((name,index)=>({key:JSON.stringify([t.id,participantId(t,side),index]),tournamentId:t.id,tournamentName:t.name,name}));
}
export function eventPeople(tournaments:DemoTournament[]):EventPerson[]{
 return tournaments.flatMap(t=>(t.participantNames??[]).flatMap(name=>eventSidePeople(t,name)));
}
export function confirmedEventIdentity(person:EventPerson,links:EventPersonLinks):string|null{
 const link=links[person.key];
 return link?.nameKey===participantNameKey(person.name)?link.identity:null;
}
/** Unresolved equal names are a warning AND a conservative assignment block,
 * never an automatic identity merge. Explicitly distinct people may play. */
export function eventPersonConflict(a:EventPerson,b:EventPerson,links:EventPersonLinks):string|null{
 if(a.key===b.key)return a.name+' spielt bereits.';
 const x=confirmedEventIdentity(a,links),y=confirmedEventIdentity(b,links);
 if(x&&y)return x===y?a.name+' ist bereits in einem anderen Spiel.':null;
 return participantNameKey(a.name)===participantNameKey(b.name)
  ?'Namensgleichheit bei '+a.name+' – Personen zuerst eindeutig zuordnen.':null;
}
export function linkEventPeople(people:EventPerson[],links:EventPersonLinks,leftKey:string,rightKey:string,distinct=false):EventPersonLinks{
 const a=people.find(p=>p.key===leftKey),b=people.find(p=>p.key===rightKey);
 if(!a||!b||a.key===b.key||a.tournamentId===b.tournamentId)throw new Error('Zwei Einträge aus unterschiedlichen Wettbewerben wählen.');
 const x=confirmedEventIdentity(a,links),y=confirmedEventIdentity(b,links);
 if(distinct&&x&&x===y)throw new Error('Bereits verbundene Personen zuerst zurücksetzen.');
 const identity=x??y??crypto.randomUUID();
 const result={...links};
 if(distinct){
  result[a.key]={identity:x??crypto.randomUUID(),nameKey:participantNameKey(a.name)};
  result[b.key]={identity:y??crypto.randomUUID(),nameKey:participantNameKey(b.name)};
 }else{
  const identities=new Set([x,y].filter((value):value is string=>value!==null));
  const group=people.filter(p=>p.key===a.key||p.key===b.key||identities.has(confirmedEventIdentity(p,links)??''));
  if(new Set(group.map(p=>p.tournamentId)).size!==group.length)throw new Error('Eine Person darf nicht zweimal im selben Wettbewerb verknüpft sein.');
  for(const p of group)result[p.key]={identity,nameKey:participantNameKey(p.name)};
 }
 return result;
}
