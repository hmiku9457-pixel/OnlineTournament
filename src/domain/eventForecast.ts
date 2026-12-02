/** Informational workload simulation. Does not reserve tables, generate
 * fixtures, change a scheduled start, or authorize a sporting phase. */
export type ForecastStep={kind:'play';minutesByTables:number[]}|{kind:'pause';minutes:number;until?:number};
export interface ForecastInput {id:string;name:string;readyAt:number;limit:number;reserved:number;priority:number;steps:ForecastStep[];held?:boolean}
export interface ForecastOutput {id:string;start:number|null;end:number|null;peakTables:number;reason?:string}
interface Job {input:ForecastInput;index:number;remaining:number;pauseEnd:number|null;start:number|null;end:number|null;peak:number}
const MINUTE=60000;
export function simulateEventForecast(inputs:ForecastInput[],sharedTables:number,now:number):ForecastOutput[]{
 const jobs:Job[]=inputs.map(input=>({input,index:0,remaining:1,pauseEnd:null,start:null,end:null,peak:0}));
 const available=Math.max(0,Math.floor(sharedTables));
 const step=(j:Job)=>j.input.steps[j.index];
 const ready=(j:Job,t:number)=>!j.input.held&&j.end===null&&j.input.readyAt<=t;
 let at=now;
 // Each iteration reaches a start, pause boundary or workload completion.
 // Bound the loop in case of malformed input rather than inventing times.
 const maxIterations=Math.max(100,inputs.reduce((n,x)=>n+x.steps.length*5+5,0));
 for(let iter=0;iter<maxIterations;iter++){
  for(const j of jobs){
   if(!ready(j,at))continue;
   while(j.index<j.input.steps.length){
    const s=step(j);
    if(s.kind==='play'){
     if(s.minutesByTables.slice(1).every(n=>n===0)||j.remaining<=1e-8){j.index++;j.remaining=1;continue;}
     break;
    }
    if(j.start===null)j.start=at;
    if(j.pauseEnd===null)j.pauseEnd=s.until===undefined?at+Math.max(0,s.minutes)*MINUTE:Math.max(at,s.until);
    if(j.pauseEnd<=at){j.index++;j.pauseEnd=null;continue;}break;
   }
   if(j.index>=j.input.steps.length){j.end=at;if(j.start===null)j.start=at;}
  }
  const active=jobs.filter(j=>ready(j,at)&&step(j)?.kind==='play').sort((a,b)=>b.input.priority-a.input.priority||a.input.readyAt-b.input.readyAt||a.input.id.localeCompare(b.input.id));
  const caps=new Map(active.map(j=>[j,Math.min(j.input.limit,j.input.reserved)]));
  let free=available;
  // Round-robin shared seats, higher-priority competitions get first choice.
  while(free>0){
   let changed=false;
   for(const j of active){const n=caps.get(j)!;if(n>=j.input.limit||free<=0)continue;caps.set(j,n+1);free--;changed=true;}
   if(!changed)break;
  }
  let next=Infinity;
  for(const j of jobs){
   if(j.input.held||j.end!==null)continue;
   if(j.input.readyAt>at)next=Math.min(next,j.input.readyAt);
   else if(j.pauseEnd!==null)next=Math.min(next,j.pauseEnd);
   else{
    const s=step(j),cap=caps.get(j)??0;
    if(s?.kind==='play'&&cap>0){const mins=s.minutesByTables[cap];if(Number.isFinite(mins)&&mins>0){if(j.start===null)j.start=at;j.peak=Math.max(j.peak,cap);next=Math.min(next,at+Math.max(1,j.remaining*mins*MINUTE));}}
   }
  }
  if(!Number.isFinite(next)||next<=at)break;
  for(const j of active){const s=step(j),cap=caps.get(j)??0;if(s.kind==='play'&&cap>0&&s.minutesByTables[cap]>0)j.remaining=Math.max(0,j.remaining-(next-at)/(s.minutesByTables[cap]*MINUTE));}
  at=next;
 }
 return jobs.map(j=>({id:j.input.id,start:j.start,end:j.end,peakTables:j.peak,reason:j.end!==null?undefined:j.input.held?'Fortsetzung nicht terminiert':'Keine ausreichende Tischkapazität oder unvollständige Prognose'}));
}
