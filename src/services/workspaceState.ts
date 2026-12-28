import {type EventPersonLinks} from '@/domain/eventPeople'
import {resolvedLinks} from '@/domain/eventRoster'
import type {EventControlState} from './eventControlState'
import {arrangeBooks,reconcilePairs,displayNumber,type NumberBook} from '@/domain/matchNumbering'
import {localTournamentStorage as store} from './localTournamentStorage'
import {getAllMockTournaments} from './mockTournamentStore'
import {getTieMatches,getMockStageMatches,getSwissRoundRobinMatches,getSwissCutoffSetMatches} from './mockRuntime'
import {isStageStarted} from './mockPhaseLifecycle'
import type {TournamentEvent} from '@/domain/eventStore'
export const EVENTS='online-tournament:events:v2', BOOKS='online-tournament:books:v2', CONTROL='online-tournament:event-control:v1'
export const INDEX='online-tournament:local-prototype-tournaments:v1:index:v3'
export function events():TournamentEvent[]{return JSON.parse(store.getItem(EVENTS)??'[]')}
export function books():NumberBook[]{return JSON.parse(store.getItem(BOOKS)??'[]')}
let lastRaw:string|null=null
const numbers=new Map<string,string>()
export function numberOf(fixture:string){
  if(typeof window==='undefined')return
  const raw=store.getItem(BOOKS)
  if(raw!==lastRaw){
    numbers.clear();lastRaw=raw
    for(const b of books())for(const a of b.assignments)if(!a.cancelled)numbers.set(a.fixture,displayNumber(a.number))
  }
  return numbers.get(fixture)
}
export function prepareNumbers(){
  const all=getAllMockTournaments()
  const byId=new Map(all.map(t=>[t.id,t]))
  const catalog=events()
  const controls:EventControlState[]=JSON.parse(store.getItem(CONTROL)??'[]')
  // An unstarted competition can be edited between sessions. Retain all
  // unchanged identities, but never export orphan links or reuse a renamed slot.
  function prune(rows:{members:string[],links?:EventPersonLinks}[],key:string){
    let changed=false
    for(const row of rows){
      const links=row.links
      if(!links||!Object.keys(links).length)continue
      const records=row.members.flatMap(id=>byId.get(id)??[])
      const roster=catalog.find(e=>e.id===('eventId' in row?row.eventId:('id' in row?row.id:null)))?.roster??[]
      const updated=resolvedLinks(roster,records,links)
      if(JSON.stringify(updated)!==JSON.stringify(links)){row.links=updated;changed=true}
    }
    if(changed)store.setItem(key,JSON.stringify(rows))
  }
  prune(catalog,EVENTS)
  prune(controls,CONTROL)
  const next=arrangeBooks(books(),catalog.filter(e=>e.source==='local'),[...byId.keys()])
  const result=next.map(b=>reconcilePairs(b,b.members.flatMap(id=>{
    const t=byId.get(id)!
    return t.stages.filter(s=>s.type!=='BREAK'&&isStageStarted(t,s)).flatMap(s=>[
      ...getMockStageMatches(t,s), ...getTieMatches(t,s),
      ...(s.type==='SWISS'?[...getSwissRoundRobinMatches(t,s),...getSwissCutoffSetMatches(t,s)]:[])
    ]).flatMap(m=>{
      const a=t.participantIds?.[m.sideA],c=t.participantIds?.[m.sideB]
      return a&&c&&a!==c?[{fixture:m.id,tournamentId:id,a,b:c}]:[]
    })
  })))
  const raw=JSON.stringify(result)
  if(raw!==store.getItem(BOOKS))store.setItem(BOOKS,raw)
}
