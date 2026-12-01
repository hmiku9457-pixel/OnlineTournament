import type { DemoTournament } from '@/data/demoTournaments';
import { participantId } from '@/domain/participantIdentity';
import { participantNameKey } from '@/domain/participantNames';

export interface EventPerson {key:string;tournamentId:string;tournamentName:string;name:string;entryName?:string}
export interface EventPersonLink {identity:string;nameKey:string;distinctIdentities?:string[]}
export type EventPersonLinks=Record<string,EventPersonLink>;
/** A doubles entry is one sporting participant but two physical people.
 * Stable roster IDs, not name strings, identify each position. */
export function eventSidePeople(t:DemoTournament,side:string):EventPerson[]{
 const names=t.discipline==='DOUBLES'?side.split(/\s+\/\s+/):[side];
 return names.map((name,index)=>({key:JSON.stringify([t.id,participantId(t,side),index]),tournamentId:t.id,tournamentName:t.name,name,entryName:t.discipline==='DOUBLES'?side:undefined}));
}
export function eventPeople(tournaments:DemoTournament[]):EventPerson[]{
 return tournaments.flatMap(t=>(t.participantNames??[]).flatMap(name=>eventSidePeople(t,name)));
}
export function confirmedEventIdentity(person:EventPerson,links:EventPersonLinks):string|null{
 const link=links[person.key];
 return link?.nameKey===participantNameKey(person.name)?link.identity:null;
}
/** Distinct identity IDs alone are not evidence of distinct people:
 * two independently answered pairs may still contain the same person. */
export function eventPersonRelation(a:EventPerson,b:EventPerson,links:EventPersonLinks):'same'|'different'|'unknown'{
 if(a.key===b.key)return 'same';
 const x=confirmedEventIdentity(a,links),y=confirmedEventIdentity(b,links);
 if(!x||!y)return 'unknown';
 if(x===y)return 'same';
 if(links[a.key]?.distinctIdentities?.includes(y)||links[b.key]?.distinctIdentities?.includes(x))return 'different';
 return 'unknown';
}
export interface EventIdentityQuestion {a:EventPerson;b:EventPerson}
/** One comparison per unresolved identity pair, including double partners.
 * After each answer, recompute the remaining comparisons transitively. */
export function eventIdentityQuestions(people:EventPerson[],links:EventPersonLinks):EventIdentityQuestion[]{
 const groups=new Map<string,EventPerson[]>();
 for(const p of people){const key=participantNameKey(p.name);const group=groups.get(key)??[];group.push(p);groups.set(key,group);}
 const questions:EventIdentityQuestion[]=[],seen=new Set<string>();
 for(const [,group] of [...groups].sort(([a],[b])=>a.localeCompare(b,'de-DE'))){
  const ordered=[...group].sort((a,b)=>a.tournamentName.localeCompare(b.tournamentName,'de-DE')||a.key.localeCompare(b.key));
  for(let i=0;i<ordered.length;i++)for(let j=i+1;j<ordered.length;j++){
   const a=ordered[i],b=ordered[j];
   if(a.tournamentId===b.tournamentId||eventPersonRelation(a,b,links)!=='unknown')continue;
   const pair=JSON.stringify([confirmedEventIdentity(a,links)??a.key,confirmedEventIdentity(b,links)??b.key].sort());
   if(!seen.has(pair)){seen.add(pair);questions.push({a,b});}
  }
 }
 return questions;
}
export function eventPersonConflict(a:EventPerson,b:EventPerson,links:EventPersonLinks):string|null{
 if(a.key===b.key)return a.name+' spielt bereits.';
 const relation=eventPersonRelation(a,b,links);
 if(relation==='same')return a.name+' ist bereits in einem anderen Spiel.';
 if(relation==='different')return null;
 return participantNameKey(a.name)===participantNameKey(b.name)
  ?'Namensgleichheit bei '+a.name+' – Personen zuerst eindeutig zuordnen.':null;
}
export function linkEventPeople(people:EventPerson[],links:EventPersonLinks,leftKey:string,rightKey:string,distinct=false):EventPersonLinks{
 const a=people.find(p=>p.key===leftKey),b=people.find(p=>p.key===rightKey);
 if(!a||!b||a.key===b.key||a.tournamentId===b.tournamentId)throw new Error('Zwei Einträge aus unterschiedlichen Wettbewerben wählen.');
 const x=confirmedEventIdentity(a,links),y=confirmedEventIdentity(b,links);
 const relation=eventPersonRelation(a,b,links);
 if(distinct&&relation==='same')throw new Error('Bereits verbundene Personen zuerst zurücksetzen.');
 if(!distinct&&relation==='different')throw new Error('Diese Personen wurden bereits als verschieden bestätigt. Verknüpfungen zuerst zurücksetzen.');
 if(relation===(distinct?'different':'same'))return links;
 const result={...links};
 const groupOf=(p:EventPerson,id:string|null)=>people.filter(other=>other.key===p.key||(id!==null&&confirmedEventIdentity(other,links)===id));
 const left=groupOf(a,x),right=groupOf(b,y);
 const leftId=x??crypto.randomUUID(),rightId=y??crypto.randomUUID();
 const exclusions=(group:EventPerson[])=>group.flatMap(p=>confirmedEventIdentity(p,links)?links[p.key]?.distinctIdentities??[]:[]);
 const write=(p:EventPerson,identity:string,excluded:string[])=>{
  result[p.key]={identity,nameKey:participantNameKey(p.name),distinctIdentities:[...new Set(excluded)].filter(id=>id!==identity)};
 };
 if(distinct){
  for(const p of left)write(p,leftId,[...exclusions(left),rightId]);
  for(const p of right)write(p,rightId,[...exclusions(right),leftId]);
 }else{
  const group=[...left,...right];
  if(new Set(group.map(p=>p.tournamentId)).size!==group.length)throw new Error('Eine Person darf nicht zweimal im selben Wettbewerb verknüpft sein.');
  // Do not lose earlier negative answers when two groups are combined.
  const excluded=[...exclusions(left),...exclusions(right)];
  if(excluded.includes(leftId)||excluded.includes(rightId))throw new Error('Die Zusammenführung widerspricht einer früheren Antwort.');
  for(const p of group)write(p,leftId,excluded);
  for(const [key,link] of Object.entries(result)){
   if(link.distinctIdentities?.includes(rightId))result[key]={...link,distinctIdentities:[...new Set(link.distinctIdentities.map(id=>id===rightId?leftId:id))].filter(id=>id!==link.identity)};
  }
 }
 return result;
}
