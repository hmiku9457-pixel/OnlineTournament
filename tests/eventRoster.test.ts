import {describe,it,expect} from 'vitest';
import {reconcileEventRoster,rosterLinks,validEventRoster,randomRosterPairs} from '@/domain/eventRoster';
import type {DemoTournament} from '@/data/demoTournaments';
const t=(id:string,names:string[])=>({id,name:id,discipline:'SINGLES',participantNames:names,participantIds:Object.fromEntries(names.map((n,i)=>[n,'p'+i]))}) as DemoTournament;
describe('central event roster',()=>{
 it('does not silently merge equal names',()=>{const rows=reconcileEventRoster([],[t('a',['Max Muster']),t('b',['Max Muster'])]);expect(rows).toHaveLength(2);expect(rows[0].id).not.toBe(rows[1].id);});
 it('preserves explicit identity across competitions',()=>{const tournaments=[t('a',['Max Muster']),t('b',['Max Muster'])],rows=reconcileEventRoster([],tournaments);const saved=[{...rows[0],keys:rows.flatMap(p=>p.keys)}];expect(reconcileEventRoster(saved,tournaments)).toHaveLength(1);expect(new Set(Object.values(rosterLinks(saved,tournaments)).map(p=>p.identity)).size).toBe(1);});
 it('rejects duplicate keys and leaves an odd player unmatched',()=>{expect(validEventRoster([{id:'a',name:'Max Muster',keys:['x']},{id:'b',name:'Max Muster',keys:['x']}])).toBe(false);const result=randomRosterPairs(['a','b','c'],()=>0);expect(result.pairs).toHaveLength(1);expect(result.remaining).toHaveLength(1);expect(new Set([...result.pairs.flat(),...result.remaining]).size).toBe(3);});
});
