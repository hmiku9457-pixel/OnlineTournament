import type { DemoTournament } from '@/data/demoTournaments';
import type { EventDraft, TournamentEvent } from '@/domain/eventStore';
import { newParticipantIds } from '@/domain/participantIdentity';
import { generateUniquePlayerCode } from '@/services/mockPlayerCodes';

export function buildTestTournament(original:DemoTournament,id:string,name:string,usedCodes:Set<string>):DemoTournament {
 const copy=structuredClone(original);
 const names=copy.participantNames??[];
 if(!['DRAFT','REGISTRATION','READY'].includes(original.status)||original.hasStarted||names.length!==original.participants||new Set(names).size!==names.length)
  throw new Error('Nur vollständige, noch nicht gestartete Wettbewerbe können kopiert werden: '+original.name);
 const stageIds=new Map(copy.stages.map((s,i)=>[s.id,id+'-phase-'+(i+1)]));
 return {...copy,id,name,status:'READY',visibility:'PRIVATE',hasStarted:false,isLocalPrototype:true,
  activeTables:0,runningMatches:0,openConfirmations:0,lastUpdate:'gerade erstellt',
  participantIds:newParticipantIds(names),participantCodes:Object.fromEntries(names.map(n=>{
   const code=generateUniquePlayerCode(usedCodes);usedCodes.add(code);return [n,code];
  })),
  stages:copy.stages.map(s=>({...s,id:stageIds.get(s.id)!,tournamentId:id})),
  plannedSchedule:copy.plannedSchedule?.map(item=>({...item,id:stageIds.get(item.id)??item.id}))};
}

export function testEventDraft(original:TournamentEvent,name:string,idMap:ReadonlyMap<string,string>):EventDraft {
 if(original.source!=='local'||original.members.some(id=>!idMap.has(id))||new Set(idMap.values()).size!==idMap.size)
  throw new Error('Die Testkopie benötigt alle lokalen Wettbewerbe mit eigenen Kennungen.');
 const venue=original.venue?structuredClone(original.venue):undefined;
 if(venue){
  venue.tables=venue.tables.map(t=>({...t,reservedFor:t.reservedFor?idMap.get(t.reservedFor)??null:null}));
  venue.limits=Object.fromEntries(Object.entries(venue.limits).map(([id,n])=>[idMap.get(id)!,n]));
 }
 return {name,source:'local',members:original.members.map(id=>idMap.get(id)!),capacity:original.capacity,venue};
}
