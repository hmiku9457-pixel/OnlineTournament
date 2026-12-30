import {describe,it,expect} from 'vitest';
import {resolvedLinks,doublePool,changePending,reconcileEventRoster,rosterLinks,validEventRoster,randomRosterPairs} from '@/domain/eventRoster';
import type {DemoTournament} from '@/data/demoTournaments';
const t=(id:string,names:string[])=>({id,name:id,discipline:'SINGLES',participantNames:names,participantIds:Object.fromEntries(names.map((n,i)=>[n,'p'+i]))}) as DemoTournament;
describe('central event roster',()=>{
 it('does not silently merge equal names',()=>{const rows=reconcileEventRoster([],[t('a',['Max Muster']),t('b',['Max Muster'])]);expect(rows).toHaveLength(2);expect(rows[0].id).not.toBe(rows[1].id);});
 it('preserves explicit identity across competitions',()=>{const tournaments=[t('a',['Max Muster']),t('b',['Max Muster'])],rows=reconcileEventRoster([],tournaments);const saved=[{...rows[0],keys:rows.flatMap(p=>p.keys)}];expect(reconcileEventRoster(saved,tournaments)).toHaveLength(1);expect(new Set(Object.values(rosterLinks(saved,tournaments)).map(p=>p.identity)).size).toBe(1);});
 it('rejects duplicate keys and leaves an odd player unmatched',()=>{expect(validEventRoster([{id:'a',name:'Max Muster',keys:['x']},{id:'b',name:'Max Muster',keys:['x']}])).toBe(false);const result=randomRosterPairs(['a','b','c'],()=>0);expect(result.pairs).toHaveLength(1);expect(result.remaining).toHaveLength(1);expect(new Set([...result.pairs.flat(),...result.remaining]).size).toBe(3);});
});

describe('EP6.2 · Abgrenzung der Doppelmeldungen',()=>{
 const doubles=(id:string,names:string[]=[])=>({...t(id,names),discipline:'DOUBLES' as const})
 it('preserves independent explicit pools including the odd one on reload',()=>{
  const a=doubles('a'),b=doubles('b')
  const rows=reconcileEventRoster([],[t('s',Array.from({length:13},(_,i)=>'Test Spieler '+i))])
  for(const p of rows.slice(0,9))changePending(p,'a',true)
  changePending(rows[1],'b',true)
  const saved=JSON.parse(JSON.stringify(rows))
  expect(validEventRoster(saved)).toBe(true)
  const loaded=reconcileEventRoster(saved,[a,b])
  const pool=doublePool(loaded,a)
  expect(pool.available).toHaveLength(9)
  const {pairs,remaining}=randomRosterPairs(pool.available.map(p=>p.id))
  expect(pairs).toHaveLength(4)
  expect(remaining).toHaveLength(1)
  expect(doublePool(loaded,b).available.map(p=>p.id)).toEqual([rows[1].id])
  changePending(loaded[1],'a',false)
  expect(doublePool(loaded,a).count).toBe(8)
  expect(doublePool(loaded,b).count).toBe(1)
 })
 it('EP7-F002: isolates exactly two different namesakes for manual confirmation only',()=>{
  const a=doubles('a')
  const rows=['one','two','three'].map(id=>({id,name:'Robin Winter',keys:[],pendingDoubles:['a']}))
  const pool=doublePool(rows.slice(0,2),a)
  expect(pool.available).toEqual([])
  expect(pool.namesakes).toEqual([rows.slice(0,2)])
  expect(doublePool([rows[0],rows[0]],a).namesakes).toEqual([])
  expect(doublePool(rows,a).namesakes).toEqual([])
  expect(doublePool(rows.slice(0,2),doubles('a',['Robin Winter / Ada Nord'])).namesakes).toEqual([])
 })
 it('EP7-F002: carries an explicit distinction to a later registration without guessing by ID',()=>{
  const a=doubles('a',['Robin Winter / Robin Winter'])
  const b=doubles('b',['Ada Nord / Robin Winter'])
  const rows=reconcileEventRoster([],[a,b])
  const [left,right]=rows.filter(r=>r.name==='Robin Winter'&&r.keys[0].startsWith('["a"'))
  const extra=rows.find(r=>r.name==='Robin Winter'&&r.keys[0].startsWith('["b"'))!
  const old=rosterLinks([left,right],[a])
  const linked=[left,{...right,keys:[...right.keys,...extra.keys]}]
  expect(resolvedLinks(linked,[a,b],old)[extra.keys[0]].distinctIdentities).toBeUndefined()
  old[right.keys[0]].distinctIdentities=[left.id]
  expect(resolvedLinks(linked,[a,b],old)[extra.keys[0]].distinctIdentities).toEqual([left.id])
 })
 it('keeps existing pairs and excludes ambiguous or already paired names',()=>{
  const a=doubles('a',['Max Muster / Anna Beispiel'])
  const rows=reconcileEventRoster([],[a,t('s',['Max Muster','Berta Test']),t('s2',['Berta Test'])])
  expect(doublePool(rows,a).count).toBe(2)
  for(const p of rows)changePending(p,'a',true)
  expect(doublePool(rows,a).available).toHaveLength(0)
  expect(validEventRoster([{...rows[0],pendingDoubles:['a','a']}])).toBe(false)
 })
})
