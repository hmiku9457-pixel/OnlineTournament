import {describe,it,expect} from 'vitest';
import {buildNewTournament} from '@/services/mockTournamentStore';
import {buildTestTournament,testEventDraft} from '@/domain/eventTestCopy';
import {createEventVenue,validateEventVenue} from '@/domain/eventVenue';
describe('independent event test copy',()=>{
 const original=buildNewTournament({name:'Original',sport:'table_tennis',discipline:'SINGLES',tables:2,minimumMatches:1,estimatedDurationMinutes:30,scheduledStart:'2027-01-16T09:00',participantNames:['A','B'],phases:[{type:'ROUND_ROBIN',label:'Liga',entrantCount:2,groupCount:1,swissRounds:1,bestOf:3,knockoutBestOf:[]}]});
 it('preserves planning but uses new identities and access codes',()=>{
  const before=JSON.stringify(original),used=new Set(Object.values(original.participantCodes??{}));
  const copy=buildTestTournament(original,'local-copy','Original (Testkopie)',used);
  expect(copy.id).not.toBe(original.id);expect(copy.stages[0].id).not.toBe(original.stages[0].id);
  expect(copy.stages[0].tournamentId).toBe(copy.id);expect(copy.stages[0].settings).toEqual(original.stages[0].settings);
  expect(copy.participantNames).toEqual(['Test Spieler 001','Test Spieler 002']);expect(copy.participantNames).toHaveLength(original.participants);expect(copy.participantIds).not.toEqual(original.participantIds);
  expect(Object.values(copy.participantCodes??{}).some(c=>Object.values(original.participantCodes??{}).includes(c))).toBe(false);
  expect(copy.scheduledStart).toBe(original.scheduledStart);expect(copy.status).toBe('READY');
  expect(JSON.stringify(original)).toBe(before);
  expect(()=>buildTestTournament({...original,hasStarted:true},'local-x','X',used)).toThrow();
 });
 it('assigns independent names to every singles player and doubles partner across copies',()=>{
  const usedNames=new Set(['test spieler 001']),codes=new Set<string>();
  const a=buildTestTournament(original,'a','A',codes,usedNames);
  const doubles={...original,discipline:'DOUBLES' as const,participantNames:['A / B','C / D']};
  const b=buildTestTournament(doubles,'b','B',codes,usedNames);
  const c=buildTestTournament(original,'c','C',codes,usedNames);
  const people=[...a.participantNames!,...b.participantNames!.flatMap(name=>name.split(' / ')),...c.participantNames!];
  expect(people).toHaveLength(8);expect(new Set(people).size).toBe(8);
  expect(people).not.toContain('Test Spieler 001');expect(b.participants).toBe(2);
  expect(b.participantNames!.every(n=>n.split(' / ').length===2)).toBe(true);
  expect(b.stages[0].settings).toEqual(original.stages[0].settings);
  expect(doubles.participantNames).toEqual(['A / B','C / D']);
  expect(Object.keys(b.participantIds!)).toEqual(b.participantNames);
  expect(Object.keys(b.participantCodes!)).toEqual(b.participantNames);
 });
 it('remaps reserved tables and limits without editing the original event',()=>{
  const venue=createEventVenue(2);venue.tables[0].reservedFor=original.id;venue.limits[original.id]=1;
  const event={id:'event',revision:3,name:'Original',source:'local' as const,ownerId:null,members:[original.id],capacity:2,venue};
  const before=JSON.stringify(event);const copy=testEventDraft(event,'Test',new Map([[original.id,'local-copy']]));
  expect(copy.id).toBeUndefined();expect(copy.members).toEqual(['local-copy']);expect(copy.venue?.tables[0].reservedFor).toBe('local-copy');
  expect(copy.venue?.limits).toEqual({'local-copy':1});expect(validateEventVenue(copy.venue,copy.members)).toEqual([]);
  expect(JSON.stringify(event)).toBe(before);
  expect(()=>testEventDraft(event,'Test',new Map())).toThrow();
 });
});
