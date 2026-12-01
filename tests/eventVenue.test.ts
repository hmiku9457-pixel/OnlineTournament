import {describe,it,expect} from 'vitest';
import {createEventVenue,resizeEventVenue,validateEventVenue,reconcileEventVenue,eligibleEventTables,eventTableLimit} from '@/domain/eventVenue';
import {placeVenueCell} from '@/domain/venueLayout';
describe('shared physical venue planning',()=>{
 it('one fixed physical pool, exclusive reservations, blocked surfaces and bounded quotas',()=>{
  const v=createEventVenue(6);
  v.tables[0].reservedFor='a';v.tables[1].reservedFor='b';v.tables[2].blocked=true;v.limits.a=2;
  expect(validateEventVenue(v,['a','b'])).toEqual([]);
  expect(eligibleEventTables(v,'a')).toEqual([1,4,5,6]);
  expect(eligibleEventTables(v,'b')).toEqual([2,4,5,6]);
  expect(eventTableLimit(v,'a',6)).toBe(2);expect(eventTableLimit(v,'a',1)).toBe(1);
  expect(eventTableLimit(v,'b',10)).toBe(6);
 });
 it('removes membership reservations without losing physical tables or blocks',()=>{
  const v=createEventVenue(6);v.tables[0].reservedFor='a';v.tables[0].blocked=true;v.limits.a=2;
  const next=reconcileEventVenue(v,['b']);
  expect(next.tables[0]).toEqual({number:1,reservedFor:null,blocked:true});
  expect(next.tables).toHaveLength(6);expect(next.limits).toEqual({});expect(v.tables[0].reservedFor).toBe('a');
  expect(validateEventVenue(next,['b'])).toEqual([]);
 });
 it('keeps table identities and reservations when resizing layout and rejects invalid settings',()=>{
  const v=createEventVenue(6);v.layout=placeVenueCell(v.layout,'table:1',5);v.tables[0].reservedFor='a';
  const next=resizeEventVenue(v,8);
  expect(next.tables[0].reservedFor).toBe('a');expect(next.layout.cells.indexOf('table:1')).toBe(5);
  expect(validateEventVenue(next,['a'])).toEqual([]);
  expect(validateEventVenue({...v,tables:v.tables.map(t=>({...t,number:1}))},['a'])).not.toEqual([]);
  expect(validateEventVenue(v,[])).not.toEqual([]);expect(()=>createEventVenue(201)).toThrow();
 });
});
