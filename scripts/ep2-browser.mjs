import assert from 'node:assert/strict';
import {createServer} from 'vite';

// Use a fourth, isolated Vite cache. The caller intercepts every non-local
// request and routes only event_workspace_v2 to the disposable CI database.
export async function rehearsal({browser,connect,sql}) {
  const base='http://127.0.0.1:4176/';
  process.env.VITE_SUPABASE_URL='https://ep2-test.supabase.co';
  process.env.VITE_SUPABASE_ANON_KEY='synthetic';
  const dev=await createServer({cacheDir:'node_modules/.vite-ep2',server:{host:'127.0.0.1',port:4176,strictPort:true}});
  const clients=[],errors=[],faults={};
  async function open(path){
    const c=await browser.newContext({viewport:{width:1440,height:1080}});
    clients.push(c);
    await connect(c,base,process.env.VITE_SUPABASE_URL,faults);
    const p=await c.newPage();
    p.on('pageerror',e=>errors.push(e.message));
    p.setDefaultTimeout(20000);
    await p.goto(base+path);
    return p;
  }
  const waitSync=p=>p.locator('.workspace-bar').getByText('Synchronisiert',{exact:true}).waitFor();
  const status=(p,mode)=>p.locator('.workspace-bar').getByText(mode,{exact:true}).waitFor();
  try{
    console.log('[scenario] EP2 / six competition setup');
    await dev.listen();
    const a=await open('#/events');
    await waitSync(a);
    console.log('EP2 connected');
    const id=await a.evaluate(async()=>{
      const T=await import('/src/services/mockTournamentStore.ts');
      const {saveEventInTransaction}=await import('/src/domain/eventStore.ts');
      const {createEventVenue}=await import('/src/domain/eventVenue.ts');
      const {runLocalEventBatch,flushPendingLocalTournamentWrites:flush}=await import('/src/services/localTournamentStorage.ts');
      const {synchronize}=await import('/src/services/syncEngine.ts');
      const names=['Anna Paul','Berta Peter','Cora Klaus','Dora Hahn'];
      const e=runLocalEventBatch(()=>{
        const all=Array.from({length:6},(_,i)=>T.createMockTournament({
          name:'EP2 '+(i+1),sport:'table_tennis',discipline:i?'SINGLES':'DOUBLES',tables:2,
          minimumMatches:1,estimatedDurationMinutes:45,
          participantNames:i===0?['Anna Paul / Berta Peter','Cora Klaus / Dora Hahn','Max Mayer / Andreas Karl','Ulla Hahn / Karl Kurz']:i===1?names:names.map(n=>n+String.fromCharCode(i+65)),
          phases:[{type:i===5?'KNOCKOUT':i===4?'GROUPS':i>1?'SWISS':'ROUND_ROBIN',label:'Spielphase',
            bestOf:3,entrantCount:4,groupCount:1,swissRounds:3,knockoutBestOf:i===5?[3,3]:[]}]
        }));
        const venue=createEventVenue(6);
        for(const t of all)venue.limits[t.id]=1;
        const e=saveEventInTransaction({name:'Sechserprobe',members:all.map(t=>t.id),source:'local',capacity:6,venue},null);
        return e;
      });
      await flush();
      location.hash='#/events/schedule?event='+e.id+'&view=control';
      await synchronize();
      return e.id;
    });
    assert.match(id,/^[a-f0-9-]{36}$/);
    await waitSync(a);
    await a.evaluate(async id=>{
      const T=await import('/src/services/mockTournamentStore.ts');
      const {events}=await import('/src/services/workspaceState.ts');
      const {activateEventControl,autoAssignEvent}=await import('/src/services/eventControl.ts');
      const {startFirstStage}=await import('/src/services/mockPhaseLifecycle.ts');
      const {flushPendingLocalTournamentWrites:flush}=await import('/src/services/localTournamentStorage.ts');
      const R=await import('/src/services/mockRuntime.ts');
      const {eventControlState}=await import('/src/services/eventControlState.ts');
      const e=events().find(x=>x.id===id);
      await activateEventControl(e);
      const live=()=>R.getEventRuntimeSnapshot(eventControlState(id));
      for(const [i,tId] of e.members.entries()){
        const t=T.getMockTournament(tId);
        if(!startFirstStage(t))throw Error('Start '+i);
        T.updateMockTournamentStatus(tId,'RUNNING');
        await flush();
        if(!i){
          const first=live().waiting.find(x=>x.match.sideA.includes('Anna')||x.match.sideB.includes('Anna'));
          const issue=R.assignMockEventMatch(id,first.match.id,4);
          if(issue)throw Error(issue);
          await flush();
          if(!R.moveMockMatchToTable(t,first.match.id,'Tisch 5'))throw Error('Verlegen');
          await flush();
        }
      }
      await autoAssignEvent(id);
      if(live().active.length!==6)throw Error('Sechs belegte Tische erwartet');
      for(const {match:m} of live().active)R.saveMockMatchSets(m.id,[{number:1,sideAScore:11,sideBScore:5}]);
      await flush();
    },id);
    await waitSync(a);
    console.log('EP2 six active tables saved');
    console.log('[scenario] EP4 / unavailable result commit with working network');
    // The test prepared the event directly in the engine, outside the UI.
    await a.goto(base+'#/events/schedule?event='+id+'&view=control');
    await a.reload();
    await waitSync(a);
    faults.rejectCommit=true;
    await a.locator('.event-live-table.occupied').first().click();
    await a.locator('.event-live-dialog .played-set-result').first().click();
    await a.getByLabel('Neues Ergebnis für Satz 1').fill('6');
    await a.getByRole('button',{name:'Ergebnisse korrigieren',exact:true}).click();
    await status(a,'Verbindung verloren');
    assert.equal(await a.evaluate(()=>navigator.onLine),true);
    await a.getByText('Lokal gespeichert · Synchronisierung ausstehend',{exact:true}).waitFor();
    await a.getByRole('button',{name:'Speicherung erneut versuchen'}).waitFor();
    await a.getByRole('button',{name:'Offline weiterarbeiten',exact:true}).click();
    await a.getByRole('button',{name:'Lokal fortfahren',exact:true}).click();
    await status(a,'Offlinebetrieb');
    await a.locator('.event-live-dialog .played-set-result').filter({hasText:'11:6'}).first().waitFor();
    await a.locator('.event-live-dialog header button').click();
    faults.rejectCommit=false;
    await a.getByRole('button',{name:'Abgleichen',exact:true}).click();
    await waitSync(a);
    console.log('[scenario] EP2 / device handover');
    const b=await open('#/events/schedule?event='+id+'&view=control');
    await status(b,'Bearbeitung gesperrt');
    await b.getByText(/Voraussichtlicher Ablauf/).waitFor();
    await a.evaluate(async id=>{
      const {eventControlState}=await import('/src/services/eventControlState.ts');
      const R=await import('/src/services/mockRuntime.ts');
      const {leaveWorkspace}=await import('/src/services/syncEngine.ts');
      const match=R.getEventRuntimeSnapshot(eventControlState(id)).active[0].match;
      R.completeMockMatch(match.id,[...match.sets,{number:2,sideAScore:11,sideBScore:7}],'FINISHED',true);
      await Promise.all([leaveWorkspace(),leaveWorkspace()]);
    },id);
    await a.waitForURL('**/#/');
    await b.getByRole('button',{name:'Bearbeitung übernehmen',exact:true}).click();
    await waitSync(b);
    console.log('EP2 handover confirmed');
    const runOffline=async p=>{
      await p.evaluate(()=>import('/src/services/eventBackup.ts').then(()=>true));
      await p.context().setOffline(true);
      await p.getByRole('button',{name:'Offline weiterarbeiten',exact:true}).click();
      await p.getByRole('button',{name:'Lokal fortfahren',exact:true}).click();
      await status(p,'Offlinebetrieb');
    };
    await waitSync(a);
    await runOffline(b);
    console.log('[scenario] EP2 / offline backup');
    const backup=await b.evaluate(async id=>{
      const {eventControlState}=await import('/src/services/eventControlState.ts');
      const {captureEventBackup}=await import('/src/services/eventBackup.ts');
      const R=await import('/src/services/mockRuntime.ts');
      const active=R.getEventRuntimeSnapshot(eventControlState(id)).active;
      if(active.length!==5||active.some(x=>x.match.sets?.[0]?.sideAScore!==11))throw Error('Übergabe unvollständig');
      const m=active[0].match;
      R.completeMockMatch(m.id,[...m.sets,{number:2,sideAScore:11,sideBScore:8}],'FINISHED',true);
      return captureEventBackup(id);
    },id);
    assert.equal(backup.payload.sync.pending.length,1);
    await b.context().close();
    await runOffline(a);
    await a.evaluate(async file=>{
      const {restoreEventBackup}=await import('/src/services/eventBackup.ts');
      location.hash='#'+await restoreEventBackup(file,'emergency');
    },backup);
    sql("update tournament_private.online_event_leases set expires_at=clock_timestamp()-interval '1 second' where event_id='"+id+"'");
    await a.waitForURL(/events\/schedule/);
    await status(a,'Offlinebetrieb');
    await a.context().setOffline(false);
    await waitSync(a);
    console.log('EP2 offline restore synchronized');
    console.log('[scenario] EP2 / recovery and completion');
    const completed=await a.evaluate(async id=>{
      const R=await import('/src/services/mockRuntime.ts');
      const {eventControlState}=await import('/src/services/eventControlState.ts');
      const {autoAssignEvent}=await import('/src/services/eventControl.ts');
      const {flushPendingLocalTournamentWrites:flush}=await import('/src/services/localTournamentStorage.ts');
      const {captureEventBackup,validatePortable}=await import('/src/services/eventBackup.ts');
      const live=()=>R.getEventRuntimeSnapshot(eventControlState(id));
      if(live().active.length!==4)throw Error('Notfallwechsel unvollständig');
      for(let i=0;i<32;i++){
        await autoAssignEvent(id);
        const s=live();
        if(s.issues.length)throw Error(s.issues.join(' '));
        if(!s.active.length)break;
        for(const {match:m} of s.active)R.completeMockMatch(m.id,[{number:1,sideAScore:11,sideBScore:5},{number:2,sideAScore:11,sideBScore:7}],'FINISHED',true);
        await flush();
        for(const t of live().tournaments){
          const review=R.getMockApprovalReviewSnapshot(t);
          if(review?.remaining){R.confirmAllMockApprovalReviewMatches(t.id,review.token);await flush();}
        }
      }
      const file=await validatePortable(await captureEventBackup(id));
      const finished=file.payload.documents[0];
      const numbers=finished.book.assignments.map(x=>x.number);
      if(live().active.length||!numbers.length)throw Error('Abschluss unvollständig');
      const results=finished.tournaments.flatMap(t=>JSON.parse(t.entries['online-tournament:mock-match-results:v2']));
      if(results.length!==numbers.length||new Set(results.map(r=>r.matchId)).size!==numbers.length||
         results.some(r=>!r.reviewConfirmed))throw Error('Ergebnisse und Abschlusskontrolle stimmen nicht überein');
      if(new Set(numbers).size!==numbers.length)throw Error('Spielnummern');
      return live().tournaments.filter(t=>t.status==='FINISHED').length;
    },id);
    assert.equal(completed,6);
    await waitSync(a);
    await a.reload();
    await waitSync(a);
    assert.equal(await a.evaluate(async id=>{
      const {eventControlState}=await import('/src/services/eventControlState.ts');
      const {getEventRuntimeSnapshot}=await import('/src/services/mockRuntime.ts');
      return getEventRuntimeSnapshot(eventControlState(id)).tournaments.filter(t=>t.status==='FINISHED').length;
    },id),6);
    console.log('[scenario] EP2 / lost release response');
    // C03. A lost release response must leave A on the event, read-only.
    faults.dropHandover=true;
    const message=await a.evaluate(async()=>{
      const {leaveWorkspace}=await import('/src/services/syncEngine.ts');
      try { await leaveWorkspace(); return ''; } catch(error) { return error.message; }
    });
    assert.ok(message);
    assert.equal(faults.dropHandover,false);
    await status(a,'Bearbeitung gesperrt');
    assert.match(a.url(),/events\/schedule/);
    await a.evaluate(async()=>{ await (await import('/src/services/syncEngine.ts')).synchronize(); });
    await status(a,'Bearbeitung gesperrt');
    assert.equal(sql("select count(*) from tournament_private.online_event_leases where event_id='"+id+"' and token is not null"),'0');
    console.log('EP2 lost handover response handled without automatic reacquisition');
    assert.deepEqual(errors,[]);
    console.log('EP2 passed: six live competitions, two profiles, pending score handover, offline file recovery, PostgreSQL, final reload');
  }catch(e){
    for(const c of clients)for(const p of c.pages())console.log(p.url(),(await p.locator('body').innerText()).slice(0,600),errors);
    throw e;
  }finally{
    await Promise.all(clients.map(c=>c.close()));
    await dev.close();
  }
}
