import {describe,it,expect} from 'vitest';
import {groupSidebarTournaments} from '@/domain/sidebarEventFolders';
import type {SidebarTournament} from '@/domain/sidebarTournaments';
import type {TournamentEvent} from '@/domain/eventStore';
const tournament=(id:string):SidebarTournament=>({id,name:id,status:'READY',statusLabel:'Bereit',phaseLabel:'Startphase',completedPhases:0,totalPhases:1,progressPercent:0,needsApproval:false});
const event=(id:string,members:string[],source:'local'|'online'='local'):TournamentEvent=>({id,name:id,members,source,ownerId:source==='online'?'account':null,capacity:null,revision:1});
describe('sidebar event folders',()=>{
 it('groups only open local catalog entries and leaves unassigned entries visible',()=>{
  const rows=[tournament('a'),tournament('b'),tournament('c')];
  const result=groupSidebarTournaments(rows,[event('original',['a','missing']),event('copy',['b']),event('remote',['c'],'online'),event('empty',['missing'])]);
  expect(result.folders.map(f=>[f.event.id,f.tournaments.map(t=>t.id)])).toEqual([['original',['a']],['copy',['b']]]);
  expect(result.standalone.map(t=>t.id)).toEqual(['c']);
 });
 it('shows shared memberships in both folders without a standalone duplicate',()=>{
  const result=groupSidebarTournaments([tournament('a')],[event('first',['a']),event('second',['a'])]);
  expect(result.folders).toHaveLength(2);expect(result.standalone).toEqual([]);
 });
});
