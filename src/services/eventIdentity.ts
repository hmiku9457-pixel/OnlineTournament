import type { TournamentEvent } from '@/domain/eventStore';
import { saveEventInTransaction, notifyEvents } from '@/domain/eventStore';
import { eventIdentityQuestions,eventPeople, eventPersonRelation, eventSidePeople, linkEventPeople } from '@/domain/eventPeople';
import { reconcileEventRoster, resolvedLinks, type EventRosterPerson } from '@/domain/eventRoster';
import { events } from './workspaceState';
import { addConfirmedNamesakes, getAllMockTournaments } from './mockTournamentStore';
import { getEventRuntimeSnapshot } from './mockRuntime';
import { eventControlState } from './eventControlState';
import { flushPendingLocalTournamentWrites as flush, runLocalEventBatch } from './localTournamentStorage';
import { recordMockAudit } from './mockAudit';

function members(e: TournamentEvent) {
  return getAllMockTournaments().filter(t=>e.members.includes(t.id));
}

export type RosterChange = () => EventRosterPerson[] | { tournamentId: string; confirmedNamesakes: [string, string] };

export async function saveRoster(event: TournamentEvent, change: RosterChange) {
  await flush();
  const saved = runLocalEventBatch(() => {
    const current=events().find(e=>e.id===event.id);
    if(!current||current.source!=='local'||current.revision!==event.revision)throw Error('Stand geändert. Bitte Teilnehmer erneut öffnen.');
    const update = change();
    if (Array.isArray(update)) return saveEventInTransaction({...current,roster:update},null);

    const records = members(current);
    const tournament = records.find(t => t.id === update.tournamentId);
    if (!tournament) throw Error('Doppelwettbewerb fehlt.');
    const roster = reconcileEventRoster(current.roster ?? [], records);
    const [a, b] = update.confirmedNamesakes;
    addConfirmedNamesakes(tournament, roster, update.confirmedNamesakes);
    // Mark all registrations of both people, including the two new slots.
    // Save with the pair in one transaction so the hall sees both or neither.
    const old = eventControlState(current.id)?.links ?? current.links ?? {};
    const links = resolvedLinks(roster, members(current), old);
    for (const link of Object.values(links)) {
      if (link.identity !== a && link.identity !== b) continue;
      const other = link.identity === a ? b : a;
      link.distinctIdentities = [...new Set([...(link.distinctIdentities ?? []), other])];
    }
    return saveEventInTransaction({...current,roster},null,links);
  });
  await notifyEvents();
  return saved;
}

export type Decision = 'same' | 'different' | 'detach';
export function identityVersion(e: TournamentEvent) {
  const state=eventControlState(e.id);
  return JSON.stringify([e.revision, state?.links, e.links, members(e).map(t=>[t.id,t.status,t.participantNames,t.participantIds]),
    state && getEventRuntimeSnapshot(state).active.map(x=>[x.match.id,x.match.physicalTable])]);
}

export function identityPreview(e:TournamentEvent,left:string,right:string) {
  const state=eventControlState(e.id);
  const links=state?.links??e.links??{};
  const ids=new Set([links[left]?.identity,links[right]?.identity].filter(Boolean));
  const affected=new Set([left,right,...Object.keys(links).filter(k=>ids.has(links[k].identity))]);
  const games=state?getEventRuntimeSnapshot(state).active.filter(({tournament:t,match:m})=>
    [m.sideA,m.sideB].some(n=>eventSidePeople(t,n).some(p=>affected.has(p.key)))):[];
  return games.map(({tournament:t,match:m})=>t.name+' · Spiel '+(m.matchNumber??m.round)+' · Tisch '+m.physicalTable);
}

export async function editIdentity(event:TournamentEvent,version:string,left:string,right:string,kind:Decision) {
  await flush();
  runLocalEventBatch(()=>{
    const e=events().find(x=>x.id===event.id);
    if(!e||version!==identityVersion(e))throw Error('Stand geändert. Bitte Zuordnung erneut prüfen.');
    const tournaments=members(e),people=eventPeople(tournaments);
    const a=people.find(p=>p.key===left),b=people.find(p=>p.key===right);
    if(!a||kind!=='detach'&&(!b||a.tournamentId===b.tournamentId))throw Error('Meldungen aus unterschiedlichen Wettbewerben wählen.');
    const state=eventControlState(e.id);
    const old=resolvedLinks(e.roster??[],tournaments,state?.links??e.links??{});
    const links=structuredClone(old);
    const before=b?eventPersonRelation(a,b,links):'unknown';
    const oldId=links[left]?.identity;
    const impacted=new Set([left,...(kind==='detach'?[]:[right])]);
    for(const [key,link] of Object.entries(links)){
      if(link.identity===oldId||kind!=='detach'&&link.identity===links[right]?.identity)impacted.add(key);
    }
    if(kind==='detach'){
      delete links[left];
      if(oldId&&!Object.values(links).some(l=>l.identity===oldId)){
        for(const link of Object.values(links))if(link.distinctIdentities)
          link.distinctIdentities=link.distinctIdentities.filter(id=>id!==oldId);
      }
    }else if(kind==='same'&&before==='different'){
      const y=links[right].identity;
      for(const link of Object.values(links)){
        const remove=link.identity===oldId?y:link.identity===y?oldId:null;
        if(remove&&link.distinctIdentities)link.distinctIdentities=link.distinctIdentities.filter(id=>id!==remove);
      }
    }
    if(kind==='different'&&before==='same')throw Error('Zuerst die betroffene Meldung einzeln lösen.');
    const next=kind==='detach'?links:linkEventPeople(people,links,left,right,kind==='different');
    const roster=reconcileEventRoster(e.roster??[],tournaments);
    const rows=new Map<string,EventRosterPerson>();
    for(const row of roster){
      if(!row.keys.length){rows.set(row.id,{...row,keys:[]});continue;}
      for(const k of row.keys){
        const id=kind==='detach'&&k===left?crypto.randomUUID():next[k]?.identity??row.id;
        const entry=rows.get(id)??{id,name:kind==='detach'&&k===left?a.name:row.name,keys:[] as string[]};
        entry.keys.push(k);
        rows.set(id,entry);
      }
    }
    for(const row of roster){
      if(!row.keys.length||!row.pendingDoubles?.length)continue
      const owner=row.keys.find(k=>kind!=='detach'||k!==left)??row.keys[0]
      const target=[...rows.values()].find(r=>r.keys.includes(owner))
      if(!target)throw Error('Offene Doppelmeldung konnte nicht zugeordnet werden.')
      const merged=[...target.pendingDoubles??[],...row.pendingDoubles]
      if(new Set(merged).size!==merged.length||people.some(p=>target.keys.includes(p.key)&&merged.includes(p.tournamentId)))throw Error('Doppelte Meldung im selben Doppelwettbewerb. Zuerst die überzählige Meldung entfernen.')
      target.pendingDoubles=merged
    }
    if(state){
      const issues=getEventRuntimeSnapshot({...state,links:next}).issues;
      if(issues.length)throw Error([issues[0],...identityPreview(e,left,right)].join(' · '));
    }
    const label=kind==='same'?'Dieselbe Person':kind==='different'?'Verschiedene Personen':'Meldung gelöst';
    const names=a.name+' ('+a.tournamentName+')'+(b&&kind!=='detach'?' und '+b.name+' ('+b.tournamentName+')':'');
    for(const tournamentId of new Set(people.filter(p=>impacted.has(p.key)).map(p=>p.tournamentId))){
      recordMockAudit({tournamentId,actor:'Turnierleitung',action:'PARTICIPANT_UPDATED',
        description:'Zuordnung · '+names+' · '+label,
        before:kind==='detach'?'Zugeordnet':({same:'Dieselbe Person',different:'Verschiedene Personen',unknown:'Ungeklärt'})[before],after:label});
    }
    saveEventInTransaction({...e,roster:[...rows.values()]},null,next);
  });
  await notifyEvents();
}

export function reviewState(event:TournamentEvent){
 const tournaments=getAllMockTournaments().filter(t=>event.members.includes(t.id))
 const people=eventPeople(tournaments)
 const links=resolvedLinks(event.roster??[],tournaments,eventControlState(event.id)?.links??event.links??{})
 return {people,tournaments,links,questions:eventIdentityQuestions(people,links)}
}
