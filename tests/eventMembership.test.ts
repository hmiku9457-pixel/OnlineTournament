import {describe,it,expect} from 'vitest';
import {occupiedEventMembers,isValidTournamentEvent,type TournamentEvent} from '@/domain/eventStore';
const event=(id:string,members:string[],source:'local'|'online'='local',ownerId:string|null=null):TournamentEvent=>({id,name:id,source,ownerId,members,capacity:null,revision:1});
describe('exclusive new event memberships',()=>{
 const rows=[event('first',['a','shared']),event('second',['b','shared']),event('online',['a','c'],'online','user'),event('other',['d'],'online','other')];
 it('hides all assigned tournaments when creating an event',()=>expect([...occupiedEventMembers(rows,{source:'local',ownerId:null})].sort()).toEqual(['a','b','shared']));
 it('allows existing memberships but hides the other event members when editing',()=>expect([...occupiedEventMembers(rows,{id:'first',source:'local',ownerId:null})]).toEqual(['b']));
 it('isolates local and owner-specific online catalogs',()=>expect([...occupiedEventMembers(rows,{source:'online',ownerId:'user'})].sort()).toEqual(['a','c']));
 it('makes a removed membership available again',()=>expect(occupiedEventMembers([event('first',['shared'])],{source:'local',ownerId:null}).has('a')).toBe(false));
});

it('accepts empty event definitions',()=>{expect(isValidTournamentEvent(event('empty',[]))).toBe(true);expect(isValidTournamentEvent({...event('online',[],'online','owner'),cloud:true})).toBe(true);});
