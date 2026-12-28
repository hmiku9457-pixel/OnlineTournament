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

export interface ForecastGame {
  minutes:number
  people:string[]
  occupied?:'shared'|'reserved'
}
export type FixtureStep={games:ForecastGame[]}|{minutes:number;until?:number}
export type FixtureInput=Omit<ForecastInput,'steps'> & {steps:FixtureStep[]}

// Project discrete releases. Future Swiss/KO pairings have an empty or partial
// identity list, but still have a round barrier. Never persist simulated slots.
export function forecastFixtures(inputs:FixtureInput[],shared:number,now:number,unavailable:string[]=[]):ForecastOutput[]{
 const jobs=inputs.map(input=>({
   ...input,steps:input.steps.map(s=>'games' in s?{games:s.games.slice()}:s),
   start:null as number|null,end:null as number|null,peakTables:0,running:0,dedicated:0,
   wake:input.readyAt
 })).sort((a,b)=>b.priority-a.priority||a.readyAt-b.readyAt||a.id.localeCompare(b.id))
 const busy=new Set(unavailable)
 let running:{job:typeof jobs[number];game:ForecastGame;end:number;dedicated:boolean}[]=[]
 let at=now,free=shared
 const begin=(job:typeof jobs[number],game:ForecastGame,dedicated:boolean)=>{
   if(job.start===null)job.start=at
   if(dedicated)job.dedicated++
   else free--
   job.peakTables=Math.max(job.peakTables,++job.running)
   game.people.forEach(id=>busy.add(id))
   running.push({game,job,dedicated,end:at+Math.max(1,game.minutes)*MINUTE})
 }
 // Take physical allocations before granting even a high-priority new request.
 for(const job of jobs){
   if(job.held)continue
   for(const step of job.steps)if('games' in step){
     step.games=step.games.filter(g=>{
       if(!g.occupied)return true
       begin(job,g,g.occupied==='reserved')
       return false
     })
   }
 }
 while(true){
  running=running.filter(r=>{
    if(r.end>at)return true
    if(r.dedicated)r.job.dedicated--
    else free++
    r.job.running--
    r.game.people.forEach(id=>busy.delete(id))
    return false
  })
  let changed=true
  while(changed){
   changed=false
   for(const job of jobs){
    if(job.held||job.end!==null||job.wake>at)continue
    while(job.steps.length){
      const step=job.steps[0]
      if('games' in step){
        if(!step.games.length&&!job.running){job.steps.shift();continue}
        const dedicated=job.dedicated<job.reserved
        if(job.running>=job.limit||(!dedicated&&free<=0))break
        const index=step.games.findIndex(g=>!g.people.some(id=>busy.has(id)))
        if(index<0)break
        begin(job,step.games.splice(index,1)[0],dedicated)
        changed=true
        break
      }
      if(job.running)break
      job.start??=at
      job.wake=step.until??at+step.minutes*MINUTE
      job.steps.shift()
      if(job.wake>at)break
    }
    if(!job.steps.length&&!job.running&&job.wake<=at){job.start??=at;job.end=at}
   }
  }
  const next=Math.min(...running.map(r=>r.end),...jobs.filter(j=>!j.held&&j.wake>at).map(j=>j.wake))
  if(!Number.isFinite(next)||next<=at)break
  at=next
 }
 return jobs.map(({id,start,end,peakTables,held})=>({id,start,end,peakTables,
   reason:end!==null?undefined:held?'Fortsetzung nicht terminiert':'Tisch oder Teilnehmer nicht verfügbar'}))
}
