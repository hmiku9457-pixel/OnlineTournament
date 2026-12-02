import {describe,it,expect} from 'vitest';
import {simulateEventForecast,type ForecastInput} from '@/domain/eventForecast';
const m=60000;
const job=(id:string,overrides:Partial<ForecastInput>={}):ForecastInput=>({id,name:id,readyAt:0,limit:2,reserved:0,priority:0,steps:[{kind:'play',minutesByTables:[0,20,10]}],...overrides});
describe('event live workload projection',()=>{
 it('shares the pool, releases capacity, and delays a later start when necessary',()=>{
  const result=simulateEventForecast([job('a'),job('b',{limit:1}),job('c',{readyAt:5*m,limit:1})],2,0);
  expect(result[0].start).toBe(0);
  expect(result[1].start).toBe(0);
  expect(result[2].start).toBe(20*m);
  expect(result[0].end).toBeCloseTo(20*m);
  expect(result[1].end).toBeCloseTo(20*m);
  expect(result[2].end).toBeCloseTo(40*m);
 });
 it('respects dedicated seats and never lends a reserved table',()=>{
  const result=simulateEventForecast([job('a',{reserved:1}),job('b',{limit:2})],0,0);
  expect(result[0].end).toBe(20*m);
  expect(result[1].end).toBeNull();
 });
 it('reallocates when a competition finishes and handles fixed-end pauses',()=>{
  const result=simulateEventForecast([job('a',{steps:[{kind:'play',minutesByTables:[0,10,5]},{kind:'pause',minutes:100,until:20*m},{kind:'play',minutesByTables:[0,10,5]}]}),job('b')],2,0);
  expect(result[0].end).toBeCloseTo(25*m);
  expect(result[1].end).toBeCloseTo(15*m);
 });
 it('does not invent a finish for unscheduled holds or zero capacity',()=>{
  const result=simulateEventForecast([job('held',{held:true}),job('none',{limit:0})],4,0);
  expect(result.map(r=>r.end)).toEqual([null,null]);
 });
});
