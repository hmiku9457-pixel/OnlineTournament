import { diagnoseBrowser } from './browser-diagnostics.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
const conditional=(body,bundle)=>{const tag=createHash('md5').update(JSON.stringify(bundle)).digest('hex');return body.p_known_tag===tag&&(bundle.view||bundle.progress)?{unchanged:true,tag}:{...bundle,unchanged:false,tag};};
import { chromium } from 'playwright';

// No hosted credentials or production data: exercise the real client and browser
// against a deliberately controlled HTTP contract. Actual SQL is tested separately.
const base = process.env.E2E_ONLINE_BASE_URL ?? 'http://127.0.0.1:4174';
const api = 'https://online-smoke.supabase.co';
const browser = await chromium.launch({ headless: true, executablePath:process.env.CHROMIUM_PATH, args: ['--no-sandbox','--disable-gpu'] });
const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated',
  role: 'authenticated', email: 'online-smoke@example.invalid', app_metadata: {}, user_metadata: {},
  created_at: '2026-01-01T00:00:00Z', is_anonymous: false };
const exp = Math.floor(Date.now()/1000)+3600;
const segment = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const accessToken = segment({alg:'HS256',typ:'JWT'})+'.'+segment({sub:user.id,role:'authenticated',exp})+'.smoke';
const session = { access_token: accessToken, refresh_token:'smoke-refresh', token_type:'bearer', expires_in:3600, expires_at:exp, user };
const rows = new Map(), operations = new Map(), leases = new Map(), archives = new Map(), spectatorLinks = new Map(), detailSettings = new Set(), detailRows = new Map(), rankingRows = new Map(), bracketRows = new Map(), playerLinks = new Map(), playerRows = new Map(), reportFixtures = new Map(), reports = new Map(), reportGenerations=new Map(), calls = [];
const matchCalls=new Map(),eventDefinitions=new Map();
let loseResponses = 0;
async function install(context) {
  await context.route(api+'/**', async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*',
      'access-control-allow-methods': 'GET,POST,OPTIONS', 'content-type': 'application/json' };
    const send = (body, status = 200) => route.fulfill({ status, headers, body: JSON.stringify(body) });
    if(req.method()==='OPTIONS') return route.fulfill({status:204,headers});
    if(path==='/auth/v1/token') return send(session);
    if(path==='/auth/v1/user') return send(user);
    const body = req.method()==='POST' ? req.postDataJSON() : {};
    const record=id=>JSON.parse(rows.get(id).payload.entries['online-tournament:local-prototype-tournaments:v1:record:'+id]).tournament;
    if(path.endsWith('/list_online_event_definitions')){assert.equal(req.headers()['authorization'],'Bearer '+accessToken);return send([...eventDefinitions.values()]);}
    if(path.endsWith('/save_online_event_definition')){
      assert.equal(req.headers()['authorization'],'Bearer '+accessToken);
      const old=eventDefinitions.get(body.p_id);
      if((old?.revision??0)!==body.p_expected_revision)return send({code:'40001',message:'event revision conflict'},409);
      if(body.p_members.some(id=>!rows.has(id)||archives.has(id)))return send({code:'42501',message:'event member unavailable'},403);
      if([...eventDefinitions.values()].some(e=>e.id!==body.p_id&&e.members.some(id=>body.p_members.includes(id))))return send({code:'23505',message:'event member already assigned'},409);
      const event={id:body.p_id,revision:body.p_expected_revision+1,name:body.p_name,source:'online',ownerId:user.id,cloud:true,members:body.p_members,capacity:body.p_capacity,...(body.p_venue?{venue:body.p_venue}:{})};
      eventDefinitions.set(event.id,event);return send(event);
    }
    if(path.endsWith('/delete_online_event_definition')){
      assert.equal(req.headers()['authorization'],'Bearer '+accessToken);
      if(eventDefinitions.get(body.p_id)?.revision!==body.p_revision)return send({code:'40001',message:'event revision conflict'},409);
      eventDefinitions.delete(body.p_id);return send(true);
    }
    function currentReportRows(id) {
      const published=reportFixtures.get(id);
      if(published?.revision!==rows.get(id)?.revision)return [];
      return published.fixtures.map(f=>({...f,revision:published.revision,generation:reportGenerations.get(id+'|'+f.matchId)??0,aSets:reports.get(id+'|'+f.matchId+'|'+f.aId)??null,bSets:reports.get(id+'|'+f.matchId+'|'+f.bId)??null}));
    }
    function resolvePlayer(token) {
      for(const [id,links] of playerLinks) {
        const pid=[...links].find(([,value])=>value===token)?.[0];
        if(pid&&!archives.has(id))return {id,pid};
      }
      return null;
    }
    function currentMatchCalls(id) {
      const list=currentReportRows(id);
      const runtime=JSON.parse(rows.get(id).payload.entries['online-tournament:mock-match-runtime:v1']);
      const names=Object.fromEntries(Object.entries(record(id).participantIds).map(([name,pid])=>[pid,name]));
      return list.flatMap(f=>{
        const r=runtime.find(r=>r.matchId===f.matchId);
        if(!r)return [];
        const key=id+'|'+f.matchId;
        let c=matchCalls.get(key);
        if(!c||c.table!==r.table||c.startedAt!==f.startedAt){c={callId:crypto.randomUUID(),matchId:f.matchId,table:r.table,startedAt:f.startedAt,calledAt:new Date().toISOString(),aId:f.aId,bId:f.bId,ackA:false,ackB:false};matchCalls.set(key,c);}
        return [{...c,sideA:names[f.aId],sideB:names[f.bId],revision:f.revision}];
      });
    }
    if(path.endsWith('/list_online_match_calls')) {assert.equal(req.headers()['authorization'],'Bearer '+accessToken);return send(currentMatchCalls(body.p_id));}
    if(path.endsWith('/ack_online_match_call')) {
      const access=resolvePlayer(body.p_token);
      if(!access)return send(false,403);
      const c=currentMatchCalls(access.id).find(c=>c.callId===body.p_call_id&&[c.aId,c.bId].includes(access.pid));
      if(!c)return send(false,403);
      matchCalls.get(access.id+'|'+c.matchId)[c.aId===access.pid?'ackA':'ackB']=true;return send(true);
    }
    if(path.endsWith('/recall_online_match_call')) {
      assert.equal(leases.get(body.p_id),body.p_token);
      const c=currentMatchCalls(body.p_id).find(c=>c.callId===body.p_call_id&&c.revision===body.p_revision);
      if(!c)return send(false,409);
      Object.assign(matchCalls.get(body.p_id+'|'+c.matchId),{callId:crypto.randomUUID(),calledAt:new Date().toISOString(),ackA:false,ackB:false});return send(true);
    }
    if(path.endsWith('/publish_online_report_fixtures')) {
      assert.equal(leases.get(body.p_id),body.p_token);
      if(rows.get(body.p_id).revision!==body.p_revision)return send({code:'40001',message:'revision conflict'},409);
      reportFixtures.set(body.p_id,{revision:body.p_revision,fixtures:body.p_fixtures});
      return send(true);
    }
    if(path.endsWith('/list_online_result_reports')) {
      assert.equal(req.headers()['authorization'],'Bearer '+accessToken);
      return send(currentReportRows(body.p_id));
    }
    if(path.endsWith('/read_online_player_reports')) {
      const access=resolvePlayer(body.p_token);
      if(!access)return send(null);
      const names=Object.fromEntries(Object.entries(record(access.id).participantIds).map(([name,id])=>[id,name]));
      return send(currentReportRows(access.id).filter(r=>[r.aId,r.bId].includes(access.pid)).map(r=>({matchId:r.matchId,side:r.aId===access.pid?'A':'B',sideA:names[r.aId],sideB:names[r.bId],startedAt:r.startedAt,generation:r.generation,bestOf:r.bestOf,requiresWinner:r.requiresWinner,revision:r.revision,aSets:r.aSets,bSets:r.bSets})));
    }
    if(path.endsWith('/submit_online_player_report')||path.endsWith('/submit_online_player_report_v2')) {
      const access=resolvePlayer(body.p_token);
      if(!access)return send({code:'42501',message:'player unavailable'},403);
      const f=currentReportRows(access.id).find(r=>r.matchId===body.p_match_id&&[r.aId,r.bId].includes(access.pid)&&r.revision===body.p_revision);
      if(!f||f.generation!==(body.p_generation??0))return send({code:'40001',message:'match state changed'},409);
      const key=access.id+'|'+f.matchId+'|'+access.pid;
      if(reports.has(key))assert.deepEqual(reports.get(key),body.p_sets);
      reports.set(key,body.p_sets);return send(true);
    }
    if(path.endsWith('/reset_online_result_reports')) {
      assert.equal(leases.get(body.p_id),body.p_token);
      const generationKey=body.p_id+'|'+body.p_match_id;
      reportGenerations.set(generationKey,(reportGenerations.get(generationKey)??0)+1);
      for(const key of reports.keys())if(key.startsWith(body.p_id+'|'+body.p_match_id+'|'))reports.delete(key);
      return send(true);
    }
    if(path.endsWith('/batch_online_player_access')) {
      assert.equal(req.headers()['authorization'],'Bearer '+accessToken);
      if(!playerLinks.has(body.p_id))playerLinks.set(body.p_id,new Map());
      const links=playerLinks.get(body.p_id);
      for(const pid of body.p_ids){if(body.p_action==='disable')links.delete(pid);else if(!links.has(pid))links.set(pid,crypto.randomUUID());}
      return send(body.p_ids.length);
    }
    if(path.endsWith('/read_online_player_bundle')||path.endsWith('/read_online_player_bundle_v2')) {
      const access=resolvePlayer(body.p_token);
      if(!access)return send({view:null,reports:[]});
      const {id,pid}=access,row=rows.get(id),t=record(id);
      const names=Object.fromEntries(Object.entries(t.participantIds).map(([name,id])=>[id,name]));
      const participant=names[pid];
      if(!participant)return send({view:null,reports:[]});
      const projection=playerRows.get(id),current=projection?.revision===row.revision;
      return send(conditional(body,{context:current?projection.contexts?.[pid]??null:null,calls:currentMatchCalls(id).filter(c=>[c.aId,c.bId].includes(pid)).map(c=>({callId:c.callId,matchId:c.matchId,table:c.table,calledAt:c.calledAt,sideA:c.sideA,sideB:c.sideB,revision:c.revision,acknowledged:c.aId===pid?c.ackA:c.ackB})),view:{name:row.name,participant,sport:t.sport,status:t.status,revision:row.revision,updatedAt:row.updated_at,complete:current?projection.total===projection.matches.length:null,matches:current?projection.matches.filter(m=>m.sideA===participant||m.sideB===participant):null},reports:currentReportRows(id).filter(r=>[r.aId,r.bId].includes(pid)).map(r=>({matchId:r.matchId,side:r.aId===pid?'A':'B',sideA:names[r.aId],sideB:names[r.bId],startedAt:r.startedAt,generation:r.generation,bestOf:r.bestOf,requiresWinner:r.requiresWinner,revision:r.revision,aSets:r.aSets,bSets:r.bSets}))}));
    }
    if(path.endsWith('/list_online_player_access')) {
      assert.equal(req.headers()['authorization'],'Bearer '+accessToken);
      return send(Object.entries(record(body.p_id).participantIds).map(([name,participant_id])=>({name,participant_id,token:playerLinks.get(body.p_id)?.get(participant_id)??null})));
    }
    if(path.endsWith('/manage_online_player_access')) {
      assert.equal(req.headers()['authorization'],'Bearer '+accessToken);
      if(!playerLinks.has(body.p_id))playerLinks.set(body.p_id,new Map());
      const links=playerLinks.get(body.p_id);
      if(body.p_action==='disable')links.delete(body.p_participant_id);
      else if(body.p_action==='rotate'||!links.has(body.p_participant_id))links.set(body.p_participant_id,crypto.randomUUID());
      return send(links.get(body.p_participant_id)??null);
    }
    if(path.endsWith('/online_player_access_active'))return send((playerLinks.get(body.p_id)?.size??0)>0);
    if(path.endsWith('/publish_online_player_projection')||path.endsWith('/publish_online_player_projection_v2')) {
      if(!playerLinks.get(body.p_id)?.size)return send(false);
      assert.equal(leases.get(body.p_id),body.p_token);
      if(rows.get(body.p_id).revision!==body.p_revision)return send({code:'40001',message:'revision conflict'},409);
      playerRows.set(body.p_id,{revision:body.p_revision,matches:body.p_matches,total:body.p_total,contexts:body.p_contexts??{}});
      return send(true);
    }
    if(path.endsWith('/read_online_player_access')) {
      for(const [id,links] of playerLinks){
        const pid=[...links].find(([,token])=>token===body.p_token)?.[0];
        if(!pid||archives.has(id))continue;
        const row=rows.get(id),t=record(id),participant=Object.entries(t.participantIds).find(([,value])=>value===pid)?.[0];
        if(!participant)continue;
        const projection=playerRows.get(id),current=projection?.revision===row.revision;
        return send({name:row.name,participant,sport:t.sport,status:t.status,revision:row.revision,updatedAt:row.updated_at,complete:current?projection.total===projection.matches.length:null,matches:current?projection.matches.filter(m=>m.sideA===participant||m.sideB===participant):null});
      }
      return send(null);
    }
    if(path.endsWith('/manage_online_spectator')) {
      assert.equal(req.headers()['authorization'],'Bearer '+accessToken,'only authenticated owner manages links');
      if(body.p_action==='disable'||body.p_action==='rotate'){spectatorLinks.delete(body.p_id);detailSettings.delete(body.p_id);detailRows.delete(body.p_id);rankingRows.delete(body.p_id);bracketRows.delete(body.p_id);}
      if(body.p_action==='enable'&&!spectatorLinks.has(body.p_id)||body.p_action==='rotate') spectatorLinks.set(body.p_id,crypto.randomUUID());
      return send(spectatorLinks.get(body.p_id)??null);
    }
    if(path.endsWith('/online_spectator_detail_setting')) {
      assert.equal(req.headers()['authorization'],'Bearer '+accessToken);
      if(body.p_enabled===true)detailSettings.add(body.p_id);
      if(body.p_enabled===false){detailSettings.delete(body.p_id);detailRows.delete(body.p_id);rankingRows.delete(body.p_id);bracketRows.delete(body.p_id);}
      return send(detailSettings.has(body.p_id));
    }
    if(path.endsWith('/publish_online_spectator_matches')||path.endsWith('/publish_online_spectator_matches_v2')) {
      if(!detailSettings.has(body.p_id))return send(false);
      assert.equal(leases.get(body.p_id),body.p_token);
      if(rows.get(body.p_id).revision!==body.p_revision)return send({code:'40001',message:'revision conflict'},409);
      for(const m of body.p_matches)assert.deepEqual(Object.keys(m).sort(),['phase','round','score','sets','sideA','sideB','status','table']);
      detailRows.set(body.p_id,{revision:body.p_revision,matches:body.p_matches,total:body.p_total,overview:body.p_overview??null});
      return send(true);
    }
    if(path.endsWith('/publish_online_spectator_brackets')) {
      if(!detailSettings.has(body.p_id))return send(false);
      assert.equal(leases.get(body.p_id),body.p_token);
      if(rows.get(body.p_id).revision!==body.p_revision)return send({code:'40001',message:'revision conflict'},409);
      bracketRows.set(body.p_id,{revision:body.p_revision,brackets:body.p_brackets});
      return send(true);
    }
    if(path.endsWith('/read_online_spectator_brackets')) {
      const id=[...spectatorLinks].find(([,token])=>token===body.p_token)?.[0];
      if(!id||!detailSettings.has(id)||archives.has(id))return send(null);
      const revision=rows.get(id).revision;
      return send(bracketRows.get(id)?.revision===revision?bracketRows.get(id):{revision,brackets:null});
    }
    if(path.endsWith('/publish_online_spectator_rankings')) {
      if(!detailSettings.has(body.p_id))return send(false);
      assert.equal(leases.get(body.p_id),body.p_token);
      if(rows.get(body.p_id).revision!==body.p_revision)return send({code:'40001',message:'revision conflict'},409);
      rankingRows.set(body.p_id,{revision:body.p_revision,rankings:body.p_rankings});
      return send(true);
    }
    if(path.endsWith('/read_online_spectator_rankings')) {
      const id=[...spectatorLinks].find(([,token])=>token===body.p_token)?.[0];
      if(!id||!detailSettings.has(id)||archives.has(id))return send(null);
      const revision=rows.get(id).revision;
      return send(rankingRows.get(id)?.revision===revision?rankingRows.get(id):{revision,rankings:null});
    }
    if(path.endsWith('/read_online_spectator_details')) {
      const id=[...spectatorLinks].find(([,token])=>token===body.p_token)?.[0];
      if(!id||!detailSettings.has(id)||archives.has(id))return send(null);
      const revision=rows.get(id).revision;
      return send(detailRows.get(id)?.revision===revision?detailRows.get(id):{revision,matches:null,total:null});
    }
    if(path.endsWith('/online_projection_plan')||path.endsWith('/online_projection_plan_v2')) {
      const id=body.p_id,revision=rows.get(id)?.revision;
      if(revision!==body.p_revision)return send({code:'40001',message:'revision conflict'},409);
      const spectator=detailSettings.has(id)&&spectatorLinks.has(id);
      return send({player:!!playerLinks.get(id)?.size&&playerRows.get(id)?.revision!==revision,matches:spectator&&detailRows.get(id)?.revision!==revision,rankings:spectator&&rankingRows.get(id)?.revision!==revision,brackets:spectator&&bracketRows.get(id)?.revision!==revision});
    }
    if(path.endsWith('/read_online_spectator_bundle')||path.endsWith('/read_online_spectator_bundle_v2')) {
      const id=[...spectatorLinks].find(([,token])=>token===body.p_token)?.[0];
      if(!id||archives.has(id))return send({progress:null,details:null,rankings:null,brackets:null});
      const row=rows.get(id),t=record(id),revision=row.revision,enabled=detailSettings.has(id);
      return send(conditional(body,{progress:{name:row.name,sport:t.sport,status:t.status,revision,updatedAt:row.updated_at,participantCount:t.participantNames.length,tables:t.tables,recordedResults:0,occupiedTables:0,phases:t.stages.map(p=>({name:p.name,type:p.type,started:false,completed:false}))},details:enabled?(detailRows.get(id)?.revision===revision?detailRows.get(id):{revision,matches:null,total:null}):null,rankings:enabled?(rankingRows.get(id)?.revision===revision?rankingRows.get(id):{revision,rankings:null}):null,brackets:enabled?(bracketRows.get(id)?.revision===revision?bracketRows.get(id):{revision,brackets:null}):null}));
    }
    if(path.endsWith('/read_online_spectator')) {
      const id=[...spectatorLinks].find(([,token])=>token===body.p_token)?.[0];
      if(!id || archives.has(id))return send(null);
      const row=rows.get(id);
      const t=JSON.parse(row.payload.entries['online-tournament:local-prototype-tournaments:v1:record:'+id]).tournament;
      return send({name:row.name,sport:t.sport,status:t.status,revision:row.revision,updatedAt:row.updated_at,participantCount:t.participantNames.length,tables:t.tables,recordedResults:0,occupiedTables:0,phases:t.stages.map(p=>({name:p.name,type:p.type,started:false,completed:false}))});
    }
    if(path.endsWith('/catalog_online_tournaments')) return send([...rows.values()].map(({payload,...row})=>({...row,status:JSON.parse(payload.entries['online-tournament:local-prototype-tournaments:v1:record:'+row.id]).tournament.status,archived_at:archives.get(row.id)??null,editing:leases.has(row.id)})));
    if(path.endsWith('/set_online_tournament_archive')) {
      if(rows.get(body.p_id)?.revision!==body.p_revision) return send({code:'40001',message:'revision conflict'},409);
      if(leases.has(body.p_id)) return send({code:'55P03',message:'workspace active'},409);
      if(body.p_archived) {archives.set(body.p_id,new Date().toISOString());spectatorLinks.delete(body.p_id);} else archives.delete(body.p_id);
      return send(true);
    }
    if(path.endsWith('/list_online_tournaments')) return send([...rows.values()].map(({payload,...row})=>row));
    if(path.endsWith('/load_online_tournament')) return send(rows.get(body.p_id) ?? {message:'Not found',code:'42501'},rows.has(body.p_id)?200:403);
    if(path.endsWith('/claim_online_workspace')) {
      const token=leases.get(body.p_id);
      if(body.p_renew && token!==body.p_token) return send(false);
      if(token && token!==body.p_token) return send(false);
      leases.set(body.p_id,body.p_token);
      return send(true);
    }
    if(path.endsWith('/release_online_workspace')) {
      if(leases.get(body.p_id)!==body.p_token) return send(false);
      leases.delete(body.p_id);return send(true);
    }
    if(path.endsWith('/list_online_checkpoints')){
      const row=rows.get(body.p_id);
      return send(row?[{revision:row.revision,name:row.name,created_at:row.updated_at}]:[],row?200:403);
    }
    if(path.endsWith('/load_online_checkpoint')){
      const row=rows.get(body.p_id);
      return send(row?.revision===body.p_revision?row.payload:null,row?.revision===body.p_revision?200:403);
    }
    if(path.endsWith('/inspect_online_operation')){
      assert.equal(req.headers()['authorization'],'Bearer '+accessToken);
      const row=rows.get(body.p_id),previous=operations.get(body.p_id+':'+body.p_operation_id);
      if(previous){const {p_token,...original}=previous.body;assert.deepEqual(body,original);return send({state:'confirmed',currentRevision:row.revision,committedRevision:previous.rev});}
      return send({state:!row?'unknown':row.revision===body.p_expected_revision?'unconfirmed':'conflict',currentRevision:row?.revision??null,committedRevision:null});
    }
    if(path.endsWith('/commit_online_tournament') || path.endsWith('/commit_leased_online_tournament')) {
      if(body.p_expected_revision>0 && (!body.p_token || leases.get(body.p_id)!==body.p_token))
        return send({code:'55P03',message:'workspace lease missing or expired'},409);
      calls.push(structuredClone(body));
      const key=body.p_id+':'+body.p_operation_id;
      let rev;
      if(operations.has(key)) {
        const previous=operations.get(key);
        const {p_token: _currentToken,...request}=body;
        const {p_token: _previousToken,...original}=previous.body;
        assert.deepEqual(request,original,'retry must send identical sporting operation');
        rev=previous.rev;
      } else {
        const current=rows.get(body.p_id)?.revision ?? 0;
        if(current!==body.p_expected_revision) return send({code:'40001',message:'revision conflict'},409);
        rev=current+1;
        rows.set(body.p_id,{id:body.p_id,name:body.p_name,revision:rev,payload:body.p_payload,updated_at:new Date().toISOString()});
        operations.set(key,{body:structuredClone(body),rev});
      }
      if(loseResponses>0) { loseResponses--; return send({message:'gateway unavailable',code:''},503); }
      return send(rev);
    }
    if(path.endsWith('/tournament_health_check')) return send(true);
    throw new Error('Unexpected mock API path: '+path);
  });
}
async function login(page) {
  await page.goto(base+'/#/login');
  await page.locator('#email').fill(user.email);
  await page.locator('#password').fill('synthetic-test-password');
  await page.getByRole('button',{name:'Anmelden',exact:true}).click();
  await page.getByRole('heading',{name:'Mein Konto'}).waitFor();
}
const confirmed = page => page.getByText('Datenbankstand bestätigt',{exact:true}).waitFor();
try {
  const first = await browser.newContext(), second = await browser.newContext();
  await install(first); await install(second);
  const a=await first.newPage(), b=await second.newPage();
  await login(a);
  const id = await a.evaluate(async () => {
    const {prepareOnlineCreation,commitOnlineCreation}=await import('/src/services/onlineTournaments.ts');
    const {getAllMockTournaments}=await import('/src/services/mockTournamentStore.ts');
    const prepared=await prepareOnlineCreation({name:'Online Browser Abnahme',sport:'table_tennis',discipline:'SINGLES',
      tables:2,minimumMatches:1,estimatedDurationMinutes:60,participantNames:['Anna','Bernd','Clara','Dieter'],
      phases:[{type:'ROUND_ROBIN',label:'Liga',bestOf:1,entrantCount:4,groupCount:1,swissRounds:1,knockoutBestOf:[]}]});
    await commitOnlineCreation(prepared);
    if(getAllMockTournaments().some(t=>t.id===prepared.tournament.id)) throw new Error('Local record leaked');
    return prepared.tournament.id;
  });
  assert.equal(rows.get(id).revision,1);
  await a.goto(base+'/#/online');
  await a.getByRole('button',{name:'Archivieren',exact:true}).click();
  await a.getByRole('dialog',{name:'Turnier archivieren?'}).getByRole('button',{name:'Archivieren',exact:true}).click();
  await a.getByText('Keine passenden Online-Turniere vorhanden.').waitFor();
  await a.getByLabel('Anzeige',{exact:true}).selectOption('archived');
  await a.getByRole('button',{name:'Archivierung aufheben',exact:true}).click();
  await a.getByRole('dialog',{name:'Archivierung aufheben?'}).getByRole('button',{name:'Wieder anzeigen'}).click();
  await a.getByText('Keine passenden Online-Turniere vorhanden.').waitFor();
  await a.getByLabel('Anzeige',{exact:true}).selectOption('active');
  assert.equal(rows.get(id).revision,1);
  console.log('[scenario] online / player and public views');
  // Player access is independent of the spectator link and contains only own matches.
  const personal=await browser.newContext();
  await install(personal);
  const player=await personal.newPage();
  await a.getByRole('button',{name:'Spielerzugänge',exact:true}).click();
  const playerModal=a.getByRole('dialog',{name:/Spielerzugänge/});
  const anna=playerModal.locator('article').filter({hasText:'Anna'});
  await anna.getByRole('button',{name:'Zugang erstellen'}).click();
  const personalLink=await anna.getByRole('link',{name:'Öffnen'}).getAttribute('href');
  assert.ok(personalLink);
  await player.goto(personalLink);
  await player.getByRole('heading',{name:'Anna',exact:true}).waitFor();
  await player.getByText(/Die Spielübersicht wird für die aktuelle Revision aktualisiert/).waitFor();
  assert.equal(spectatorLinks.has(id),false);
  const bernd=playerModal.locator('article').filter({hasText:'Bernd'});
  await bernd.getByRole('button',{name:'Zugang erstellen'}).click();
  const opponentLink=await bernd.getByRole('link',{name:'Öffnen'}).getAttribute('href');
  assert.ok(opponentLink);
  const opponent=await personal.newPage();
  await opponent.goto(opponentLink);
  await opponent.getByRole('heading',{name:'Bernd',exact:true}).waitFor();
  // Prepare a second pair for the bulk adoption scenario.
  const clara=playerModal.locator('article').filter({hasText:'Clara'});
  const dieter=playerModal.locator('article').filter({hasText:'Dieter'});
  await playerModal.getByRole('button',{name:'Alle fehlenden Zugänge erstellen'}).click();
  await playerModal.getByRole('dialog',{name:'Sammeländerung Spielerzugänge'}).getByRole('button',{name:'Sammeländerung bestätigen'}).click();
  await playerModal.getByRole('dialog',{name:'Sammeländerung Spielerzugänge'}).waitFor({state:'hidden'});
  assert.equal(await anna.getByRole('link',{name:'Öffnen'}).getAttribute('href'),personalLink);
  const claraLink=await clara.getByRole('link',{name:'Öffnen'}).getAttribute('href');
  const dieterLink=await dieter.getByRole('link',{name:'Öffnen'}).getAttribute('href');
  assert.ok(claraLink&&dieterLink);
  const playerC=await personal.newPage(),playerD=await personal.newPage();
  await playerC.goto(claraLink);await playerD.goto(dieterLink);
  await playerC.getByRole('heading',{name:'Clara',exact:true}).waitFor();
  await playerD.getByRole('heading',{name:'Dieter',exact:true}).waitFor();
  // Check the footer remains usable on short laptop/mobile viewports.
  await a.setViewportSize({width: 768,height: 560});
  await playerModal.getByRole('button',{name:'Schließen'}).click();
  await a.setViewportSize({width: 1280,height: 900});
  console.log('[scenario] online / public projection');
  // A fresh anonymous browser sees only the allowlisted progress projection.
  const spectator=await browser.newContext();
  await install(spectator);
  const viewer=await spectator.newPage();
  await a.getByRole('button',{name:'Zuschauerlink',exact:true}).click();
  const share=a.getByRole('dialog',{name:/Zuschauerlink/});
  await share.getByRole('button',{name:'Zuschaueransicht freigeben'}).click();
  await share.getByRole('button',{name:'QR-Code anzeigen',exact:true}).click();
  await share.locator('.online-qr svg').waitFor();
  await share.getByRole('button',{name:'QR-Code ausblenden',exact:true}).click();
  const viewerLink=await share.getByRole('link',{name:'Zuschaueransicht öffnen'}).getAttribute('href');
  assert.ok(viewerLink);
  await viewer.goto(viewerLink);
  await viewer.getByRole('heading',{name:'Online Browser Abnahme'}).waitFor();
  assert.equal(await viewer.getByText('Anna',{exact:true}).count(),0);
  assert.equal(await viewer.getByRole('button',{name:'Turnier starten'}).count(),0);
  await share.getByRole('button',{name:'Neuen Link erzeugen'}).click();
  await a.waitForFunction(old=>document.querySelector('a[href*="/watch/"]')?.getAttribute('href')!==old,viewerLink);
  await viewer.reload();
  await viewer.getByText('Dieser Zuschauerlink ist nicht mehr verfügbar.').waitFor();
  const newLink=await share.getByRole('link',{name:'Zuschaueransicht öffnen'}).getAttribute('href');
  await share.getByRole('checkbox',{name:'Teilnehmernamen und Spielergebnisse freigeben'}).click();
  await share.locator('input[type="checkbox"]:checked').waitFor();
  await viewer.goto(newLink);
  // A hash-only navigation must switch the active capability without stale data.
  await viewer.getByText(/Die Detailansicht wird für die aktuelle Revision aktualisiert/).waitFor();
  await share.getByRole('button',{name:'Schließen'}).click();
  await a.getByRole('link',{name:'Online-Turnierleitung öffnen'}).click();
  await confirmed(a);
  await a.locator('#app-build-version').waitFor({state:'visible'});
  await a.getByRole('button',{name:'Turnier starten',exact:true}).click();
  await a.getByRole('button',{name:'Jetzt starten',exact:true}).click();
  await a.getByRole('button',{name:'Turnier pausieren',exact:true}).waitFor();
  await confirmed(a);
  console.log('[scenario] online / publish and calls');
  // Explicit check publishes the latest confirmed fixture list.
  await a.getByRole('button',{name:'Datenbankstand prüfen',exact:true}).click();
  await a.waitForFunction(()=>!Array.from(document.querySelectorAll('button')).some(b=>b.textContent?.includes('Prüfe …')));
  // The director's heartbeat retries automatically if a publication was busy.
  await viewer.reload();
  await viewer.getByRole('heading',{name:'Spielpaarungen und Ergebnisse'}).waitFor();
  await viewer.getByRole('heading',{name:'Aktuelle Hallenbelegung'}).waitFor();
  await viewer.getByRole('button',{name:'Hallenanzeige',exact:true}).click();
  await viewer.getByRole('heading',{name:'Spielpaarungen und Ergebnisse'}).waitFor({state:'hidden'});
  await viewer.getByLabel('Spielflächen pro Seite').selectOption('4');
  await viewer.getByLabel('Automatischer Seitenwechsel (12 s)').check();
  await viewer.getByLabel('Automatischer Seitenwechsel (12 s)').uncheck();
  await viewer.getByRole('button',{name:'Gesamtübersicht',exact:true}).click();
  await viewer.getByRole('heading',{name:'Spielpaarungen und Ergebnisse'}).waitFor();
  await viewer.getByText(/Anna – | – Anna/).first().waitFor({timeout:45000});
  assert.ok(detailRows.get(id)?.matches.length>0);
  assert.equal(detailRows.get(id).revision,rows.get(id).revision);
  await viewer.getByRole('heading',{name:'Ranglisten und Platzierungen'}).waitFor();
  await viewer.getByRole('cell',{name:'Anna',exact:true}).waitFor({timeout:45000});
  assert.equal(rankingRows.get(id).revision,rows.get(id).revision);
  await player.reload();
  await player.getByRole('heading',{name:'Meine Spiele'}).waitFor();
  await player.getByRole('heading',{name:'Meine Ergebnisübersicht'}).waitFor();
  await player.getByRole('heading',{name:'Mein Turnierstatus'}).waitFor();
  await player.getByRole('heading',{name:'Weitere geplante Begegnungen'}).waitFor();
  const personalGames=player.getByRole('region',{name:'Meine Spiele',exact:true});
  await personalGames.getByText('gegen Bernd',{exact:true}).waitFor({timeout:45000});
  assert.equal(await personalGames.locator('article.online-catalog-row').count(),3);
  await personalGames.getByRole('searchbox').fill('Bernd');
  assert.equal(await personalGames.locator('article.online-catalog-row').count(),1);
  await personalGames.getByRole('searchbox').clear();
  assert.equal(await personalGames.locator('article.online-catalog-row').count(),3);
  assert.ok(playerRows.get(id).matches.length>3);
  await viewer.getByLabel('Teilnehmer auswählen',{exact:true}).selectOption('Anna');
  await viewer.getByText(/Aktuelle und kommende Spiele von/).waitFor();
  assert.equal(await viewer.locator('article.online-catalog-row').filter({hasNotText:'Anna'}).count(),0);
  await spectator.close();
  console.log('[scenario] online / score proposals');
  // Assign one real fixture through the existing guarded domain operation.
  const reportId=await a.evaluate(async()=>{
    const {getAllMockTournaments}=await import('/src/services/mockTournamentStore.ts');
    const {getMockRuntimeMatches,assignMockMatchToTable}=await import('/src/services/mockRuntime.ts');
    const t=getAllMockTournaments()[0];
    const m=getMockRuntimeMatches(t).find(m=>[m.sideA,m.sideB].includes('Anna')&&[m.sideA,m.sideB].includes('Bernd'));
    if(!m||!assignMockMatchToTable(t,m.id,'Tisch 1'))throw new Error('fixture assignment failed');
    const m2=getMockRuntimeMatches(t).find(m=>[m.sideA,m.sideB].includes('Clara')&&[m.sideA,m.sideB].includes('Dieter'));
    if(!m2||!assignMockMatchToTable(t,m2.id,'Tisch 2'))throw new Error('second fixture assignment failed');
    return [m.id,m2.id];
  });
  await confirmed(a);
  const checkButton=a.getByRole('button',{name:'Datenbankstand prüfen',exact:true});
  if(await checkButton.isEnabled())await checkButton.click();
  await player.reload();
  await player.getByRole('heading',{name:'Ergebnis melden',exact:true}).waitFor({timeout:45000});
  await player.locator('.player-call-card').getByText('Tisch 1',{exact:true}).waitFor({timeout:45000});
  await player.getByRole('button',{name:'Aufruf gesehen',exact:true}).click();
  await player.getByRole('button',{name:'Gesehen',exact:true}).waitFor();
  await player.reload();
  await player.getByRole('button',{name:'Gesehen',exact:true}).waitFor({timeout:45000});
  const directorCalls=a.getByRole('region',{name:'Spielaufrufe der Turnierleitung'});
  await directorCalls.getByRole('button',{name:'Aufrufe anzeigen'}).click({timeout:45000});
  await directorCalls.getByText(/Anna: Bestätigt/).waitFor({timeout:45000});
  await directorCalls.locator('article').filter({hasText:'Anna'}).getByRole('button',{name:'Erneut aufrufen'}).click();
  await player.getByRole('button',{name:'Aufruf gesehen',exact:true}).waitFor({timeout:45000});
  await player.getByRole('button',{name:'Aufruf gesehen',exact:true}).click();
  await player.getByRole('button',{name:'Gesehen',exact:true}).waitFor();
  await player.getByLabel('Eigene Punkte 1',{exact:true}).fill('11');
  await player.getByLabel('Gegnerpunkte 1',{exact:true}).fill('8');
  console.log('[scenario] online / partial scores and revisions');
  // A confirmed unrelated revision must not erase a partially entered score.
  const draftRevision=rows.get(id).revision;
  await a.evaluate(async(tournamentId)=>{
    const {localTournamentStorage,flushPendingLocalTournamentWrites}=await import('/src/services/localTournamentStorage.ts');
    const key='online-tournament:local-prototype-tournaments:v1:record:'+tournamentId;
    const current=localTournamentStorage.getItem(key);
    if(!current)throw new Error('missing record');
    localTournamentStorage.setItem(key,current);
    await flushPendingLocalTournamentWrites();
  },id);
  assert.equal(rows.get(id).revision,draftRevision+1);
  await player.getByRole('button',{name:'Jetzt aktualisieren',exact:true}).click({timeout:45000});
  await player.getByText(new RegExp('Revision '+(draftRevision+1)+' ·')).waitFor({timeout:45000});
  await player.getByLabel('Eigene Punkte 1',{exact:true}).waitFor({timeout:45000});
  assert.equal(await player.getByLabel('Eigene Punkte 1',{exact:true}).inputValue(),'11');
  assert.equal(await player.getByLabel('Gegnerpunkte 1',{exact:true}).inputValue(),'8');
  await player.getByRole('button',{name:'Ergebnis prüfen'}).click();
  await player.getByRole('dialog',{name:'Spielermeldung bestätigen'}).getByRole('button',{name:'Ergebnis melden'}).click();
  await player.getByText('Wartet auf Meldung des Gegners.').waitFor();
  // Reset proposals without changing the sporting revision.
  const resetRevision=rows.get(id).revision;
  await a.getByRole('button',{name:'Meldungen zurücksetzen',exact:true}).click({timeout:45000});
  await a.getByRole('dialog',{name:'Spielermeldungen zurücksetzen'}).getByRole('button',{name:'Zurücksetzen bestätigen'}).click();
  await a.getByRole('dialog',{name:'Spielermeldungen zurücksetzen'}).waitFor({state:'hidden',timeout:45000});
  assert.equal(rows.get(id).revision,resetRevision);
  const staleCode=await player.evaluate(async({token,matchId,revision})=>{
    const {supabase}=await import('/src/lib/supabase.ts');
    const result=await supabase.rpc('submit_online_player_report_v2',{p_token:token,p_match_id:matchId,p_revision:revision,p_sets:[{number:1,sideAScore:11,sideBScore:8}],p_generation:0});
    return result.error?.code;
  },{token:new URL(personalLink).hash.split('/').at(-1),matchId:reportId[0],revision:resetRevision});
  assert.equal(staleCode,'40001','reset must invalidate the old generation');
  await player.getByRole('button',{name:'Jetzt aktualisieren',exact:true}).click({timeout:45000});
  await player.getByLabel('Eigene Punkte 1',{exact:true}).waitFor({timeout:45000});
  assert.equal(await player.getByLabel('Eigene Punkte 1',{exact:true}).inputValue(),'');
  await player.getByLabel('Eigene Punkte 1',{exact:true}).fill('11');
  await player.getByLabel('Gegnerpunkte 1',{exact:true}).fill('8');
  await player.getByRole('button',{name:'Ergebnis prüfen'}).click();
  await player.getByRole('dialog',{name:'Spielermeldung bestätigen'}).getByRole('button',{name:'Ergebnis melden'}).click();
  await player.getByText('Wartet auf Meldung des Gegners.').waitFor();
  const beforeReports=rows.get(id).revision;
  await opponent.reload();
  await opponent.getByRole('button',{name:'Diesen Stand bestätigen'}).click();
  await opponent.getByRole('dialog',{name:'Spielermeldung bestätigen'}).getByRole('button',{name:'Ergebnis melden'}).click();
  await opponent.getByText(/Beide Meldungen stimmen überein/).waitFor();
  assert.equal(rows.get(id).revision,beforeReports,'reports cannot mutate canonical revision');
  // A second independent pair reports another result before bulk adoption.
  await playerC.reload();
  await playerC.getByRole('heading',{name:'Ergebnis melden',exact:true}).waitFor({timeout:45000});
  await playerC.getByLabel('Eigene Punkte 1',{exact:true}).fill('11');
  await playerC.getByLabel('Gegnerpunkte 1',{exact:true}).fill('6');
  await playerC.getByRole('button',{name:'Ergebnis prüfen'}).click();
  await playerC.getByRole('dialog',{name:'Spielermeldung bestätigen'}).getByRole('button',{name:'Ergebnis melden'}).click();
  await playerC.getByText('Wartet auf Meldung des Gegners.').waitFor();
  await playerD.reload();
  await playerD.getByRole('button',{name:'Diesen Stand bestätigen'}).click();
  await playerD.getByRole('dialog',{name:'Spielermeldung bestätigen'}).getByRole('button',{name:'Ergebnis melden'}).click();
  await playerD.getByText(/Beide Meldungen stimmen überein/).waitFor();
  assert.equal(rows.get(id).revision,beforeReports);
  await a.getByRole('button',{name:'Alle 2 übereinstimmenden Ergebnisse übernehmen'}).click({timeout:45000});
  await a.getByRole('dialog',{name:'Sammelübernahme bestätigen'}).getByRole('button',{name:'Sammelübernahme bestätigen'}).click();
  await a.getByRole('dialog',{name:'Sammelübernahme bestätigen'}).waitFor({state:'hidden',timeout:45000});
  await confirmed(a);
  const adopted=JSON.parse(rows.get(id).payload.entries['online-tournament:mock-match-results:v2']).filter(r=>reportId.includes(r.matchId));
  assert.equal(adopted.length,2,'both results must be present in the confirmed snapshot');
  assert.ok(adopted.every(r=>r.status==='FINISHED'&&r.adminConfirmed));
  assert.equal(rows.get(id).revision,beforeReports+1,'bulk result adoption must commit exactly one revision');
  // Keep the anonymous contexts until the bulk revocation check.
  console.log('[scenario] online / lost response and bulk adoption');
  // The server commits, but both automatic HTTP responses are lost.
  loseResponses=2;
  const before=rows.get(id).revision;
  await a.getByRole('button',{name:'Turnier pausieren',exact:true}).click();
  await a.getByRole('button',{name:'Speicherung erneut versuchen'}).waitFor({timeout:45000});
  assert.equal(rows.get(id).revision,before+1);
  const pauseCalls=calls.filter(c=>c.p_id===id && c.p_expected_revision===before);
  assert.ok(pauseCalls.length>=2);
  assert.equal(new Set(pauseCalls.map(c=>c.p_operation_id)).size,1);
  await a.getByRole('button',{name:'Speicherung erneut versuchen'}).click();
  await confirmed(a);
  await a.getByRole('button',{name:'Turnier fortsetzen',exact:true}).waitFor();
  assert.equal(rows.get(id).revision,before+1);
  console.log('[scenario] online / second writer exclusion');
  // A second browser cannot edit until the first explicitly releases.
  await login(b);
  await b.goto(base+'/#/online');
  await b.getByRole('link',{name:'Online-Turnierleitung öffnen'}).click();
  await b.getByRole('heading',{name:'Turnier wird bereits bearbeitet'}).waitFor();
  await a.getByRole('button',{name:'Bearbeitung freigeben und zurück'}).click();
  await a.getByRole('heading',{name:'Online-Turniere',exact:true}).waitFor();
  await a.getByRole('button',{name:'Spielerzugänge',exact:true}).click();
  const revokeModal=a.getByRole('dialog',{name:/Spielerzugänge/});
  await revokeModal.getByRole('button',{name:'Alle Zugänge widerrufen'}).click();
  await revokeModal.getByRole('dialog',{name:'Sammeländerung Spielerzugänge'}).getByRole('button',{name:'Sammeländerung bestätigen'}).click();
  await revokeModal.getByRole('dialog',{name:'Sammeländerung Spielerzugänge'}).waitFor({state:'hidden'});
  assert.equal(playerLinks.get(id).size,0);
  await player.reload();
  await player.getByText('Dieser Spielerlink ist nicht mehr verfügbar.',{exact:true}).waitFor();
  await opponent.reload();
  await opponent.getByText('Dieser Spielerlink ist nicht mehr verfügbar.',{exact:true}).waitFor();
  await personal.close();
  await revokeModal.getByRole('button',{name:'Schließen'}).click();
  await b.getByRole('button',{name:'Erneut versuchen'}).click();
  await confirmed(b);
  await b.getByRole('button',{name:'Turnier fortsetzen',exact:true}).click();
  await b.getByRole('button',{name:'Turnier pausieren',exact:true}).waitFor();
  await confirmed(b);
  await b.getByRole('button',{name:'Bearbeitung freigeben und zurück'}).click();
  await b.getByRole('heading',{name:'Online-Turniere',exact:true}).waitFor();
  await a.getByRole('link',{name:'Online-Turnierleitung öffnen'}).click();
  await confirmed(a);
  await a.getByRole('button',{name:'Turnier pausieren',exact:true}).waitFor();
  console.log('[scenario] online / journal recovery');
  // Lost response followed by reload: the original UUID must survive in IndexedDB.
  await a.getByRole('button',{name:'Betriebsdiagnose anzeigen'}).click();
  await a.getByRole('region',{name:'Betriebsdiagnose'}).waitFor();
  const diagnosticDownload=a.waitForEvent('download');
  await a.getByRole('button',{name:'Diagnose herunterladen'}).click();
  assert.equal((await diagnosticDownload).suggestedFilename(),'betriebsdiagnose.json');
  const backupDownload=a.waitForEvent('download');
  await a.getByRole('button',{name:'Bestätigten Stand sichern'}).click();
  assert.ok((await backupDownload).suggestedFilename().includes('-revision-'));
  await a.getByRole('button',{name:'Betriebsdiagnose ausblenden'}).click();
  const crashRevision=rows.get(id).revision;
  loseResponses=2;
  await a.getByRole('button',{name:'Turnier pausieren',exact:true}).click();
  await a.getByRole('button',{name:'Speicherung erneut versuchen'}).waitFor({timeout:45000});
  // A second tab in the same browser must not remove an active journal.
  const recoveryTab=await a.context().newPage();
  await recoveryTab.goto(base+'/?online='+encodeURIComponent(id)+'#/tournaments/'+id+'/control');
  await recoveryTab.getByRole('heading',{name:'Unbestätigte Online-Speicherung'}).waitFor();
  await recoveryTab.getByRole('button',{name:'Verwerfen …'}).click();
  await recoveryTab.getByRole('button',{name:'Unbestätigten Eintrag verwerfen'}).click();
  await recoveryTab.getByRole('alert').filter({hasText:'Bearbeitungssperre'}).waitFor();
  await recoveryTab.reload();
  await recoveryTab.getByRole('heading',{name:'Unbestätigte Online-Speicherung'}).waitFor();
  await recoveryTab.close();
  // Simulate the server lease expiring after a crashed browser.
  leases.delete(id);
  await a.reload();
  await a.getByRole('heading',{name:'Unbestätigte Online-Speicherung'}).waitFor();
  await a.getByRole('button',{name:'Speicherstatus prüfen'}).click();
  await a.getByText(/Bereits gespeichert: Revision/).waitFor();
  const writesBeforeRecovery=calls.length;
  await a.getByRole('button',{name:'Bestätigung übernehmen'}).click();
  await confirmed(a);
  assert.equal(calls.length,writesBeforeRecovery,'confirmed receipt must not resend a write');
  await a.getByRole('button',{name:'Turnier fortsetzen',exact:true}).waitFor();
  assert.equal(rows.get(id).revision,crashRevision+1,'recovery must not commit twice');
  console.log('[scenario] online / interrupted creation');
  // Initial creation can be recovered after a lost response and page reload.
  await a.goto(base+'/#/online');
  loseResponses=2;
  const created=await a.evaluate(async()=>{
    const {prepareOnlineCreation,commitOnlineCreation}=await import('/src/services/onlineTournaments.ts');
    const attempt=await prepareOnlineCreation({name:'Erstellung Wiederaufnahme',sport:'table_tennis',discipline:'SINGLES',
      tables:2,minimumMatches:1,estimatedDurationMinutes:60,participantNames:['A','B','C','D'],
      phases:[{type:'ROUND_ROBIN',label:'Liga',bestOf:1,entrantCount:4,groupCount:1,swissRounds:1,knockoutBestOf:[]}]});
    try {await commitOnlineCreation(attempt);throw new Error('Expected lost response');} catch(e) {
      if(!String(e).includes('Speicherbestätigung')) throw e;
    }
    return attempt.tournament.id;
  });
  await a.reload();
  await a.getByRole('link',{name:'Erstellung wiederherstellen'}).click();
  await a.getByRole('heading',{name:'Unbestätigte Online-Speicherung'}).waitFor();
  await a.getByRole('button',{name:'Ursprüngliche Anfrage erneut senden'}).click();
  await confirmed(a);
  assert.equal(rows.get(created).revision,1);
  console.log('[scenario] online / takeover and fencing');
  // Simulate lease expiry and takeover; the old workspace must freeze.
  leases.delete(created);
  await b.goto(base+'/?online='+encodeURIComponent(created)+'#/tournaments/'+created+'/control');
  await confirmed(b);
  await b.getByRole('button',{name:'Turnier starten',exact:true}).click();
  await b.getByRole('button',{name:'Jetzt starten',exact:true}).click();
  await b.getByRole('button',{name:'Turnier pausieren',exact:true}).waitFor();
  await confirmed(b);
  const writesBeforeCheck=calls.length;
  const staleLabel=a.getByText('Bearbeitungssperre verloren oder neuer Datenbankstand',{exact:true});
  if(!(await staleLabel.isVisible())) await a.getByRole('button',{name:'Datenbankstand prüfen',exact:true}).click();
  await staleLabel.waitFor();
  assert.equal(calls.length,writesBeforeCheck);
  assert.equal(await a.locator('[inert]').count()>0,true);
  await b.getByRole('button',{name:'Bearbeitung freigeben und zurück'}).click();
  await b.getByRole('heading',{name:'Online-Turniere',exact:true}).waitFor();
  await a.getByRole('button',{name:'Datenbankstand neu laden',exact:true}).click();
  await confirmed(a);
  await a.getByRole('button',{name:'Turnier pausieren',exact:true}).waitFor();
  console.log('[scenario] online / emergency copy');
  // Recover the confirmed checkpoint as an independent local emergency stand.
  const original=structuredClone(rows.get(created));
  await a.getByRole('button',{name:'Bearbeitung freigeben und zurück'}).click();
  await a.getByRole('heading',{name:'Online-Turniere',exact:true}).waitFor();
  const entry=a.locator('article.online-catalog-row').filter({hasText:'Erstellung Wiederaufnahme'});
  await entry.getByRole('button',{name:'Wiederherstellungspunkte'}).click();
  await a.getByRole('button',{name:'Lokal wiederherstellen …',exact:true}).click();
  const restore=a.getByRole('dialog',{name:'Lokalen Notfallstand wiederherstellen'});
  await restore.getByRole('button',{name:'Lokal wiederherstellen',exact:true}).click();
  await a.getByText('Lokaler Notfallstand wiederhergestellt. Öffne ihn unter Lokale Turniere.',{exact:true}).waitFor();
  const local=await a.evaluate(async id=>{
    const {captureTournamentBackup}=await import('/src/services/localTournamentStorage.ts');
    return await captureTournamentBackup(id);
  },created);
  assert.deepEqual(local.entries,original.payload.entries,'local recovery must preserve confirmed snapshot entries');
  assert.deepEqual(rows.get(created),original,'local restoration must not alter online revision');
  await a.getByRole('button',{name:'Lokal wiederherstellen …',exact:true}).click();
  await restore.getByRole('button',{name:'Lokal wiederherstellen',exact:true}).click();
  await restore.getByRole('alert').filter({hasText:'existiert bereits lokal'}).waitFor();
  await restore.getByRole('button',{name:'Abbrechen',exact:true}).click();
  assert.deepEqual(rows.get(created),original);
  // A confirmed download and an allowlisted diagnostic must be available
  // even in the director without leaving the active workspace.
  console.log('[scenario] online / event scheduling');
  // Central event scheduling uses the existing owner API without mounting
  // a remote director. A leased or stale competition cannot be overwritten.
  const scheduled=await a.evaluate(async()=>{
    const {prepareOnlineCreation,commitOnlineCreation}=await import('/src/services/onlineTournaments.ts');
    const attempt=await prepareOnlineCreation({name:'Online Veranstaltungsplanung',sport:'table_tennis',discipline:'SINGLES',
      tables:2,minimumMatches:1,estimatedDurationMinutes:60,scheduledStart:'2030-10-24T09:00',participantNames:['A','B','C','D'],
      phases:[{type:'ROUND_ROBIN',label:'Liga',bestOf:1,entrantCount:4,groupCount:1,swissRounds:1,knockoutBestOf:[]}]});
    await commitOnlineCreation(attempt);return attempt.tournament.id;
  });
  const originalSchedule=structuredClone(rows.get(scheduled));
  await a.goto(base+'/#/events/schedule');
  await a.getByRole('button',{name:'Online-Turniere laden',exact:true}).click();
  await a.getByRole('button',{name:'Online-Stand aktualisieren',exact:true}).waitFor();
  await a.getByRole('button',{name:'+ Veranstaltung erstellen',exact:true}).click();
  await a.getByLabel('Veranstaltungsname').fill('Online Veranstaltung');
  await a.getByLabel('Speicherart').selectOption('online');
  await a.locator('.event-member-list label').filter({hasText:'Online Veranstaltungsplanung'}).getByRole('checkbox').check();
  await a.getByRole('button',{name:'Veranstaltung speichern',exact:true}).click();
  await a.getByRole('heading',{name:'Online Veranstaltung',exact:true}).waitFor();
  await a.getByRole('button',{name:'Online Veranstaltungsplanung Startzeit ändern',exact:true}).click();
  await a.getByRole('region',{name:'Startzeit ändern',exact:true}).getByRole('button',{name:/Startzeit einstellen, aktuell/}).click();
  const clock=a.getByRole('dialog',{name:'Startzeit einstellen',exact:true});
  await clock.getByRole('button',{name:'11 Uhr',exact:true}).click();
  await clock.getByRole('button',{name:'0 Minuten',exact:true}).click();
  await clock.getByRole('button',{name:'Übernehmen',exact:true}).click();
  assert.deepEqual(rows.get(scheduled),originalSchedule);
  leases.set(scheduled,crypto.randomUUID());
  await a.getByRole('button',{name:'Startzeit übernehmen',exact:true}).click();
  await a.getByRole('alert').filter({hasText:'Bearbeitung zuerst freigeben'}).waitFor();
  assert.deepEqual(rows.get(scheduled),originalSchedule);
  leases.delete(scheduled);
  await a.getByRole('button',{name:'Startzeit übernehmen',exact:true}).click();
  await a.getByText('Startzeit und Zeitplan gespeichert.',{exact:true}).waitFor();
  const afterSchedule=rows.get(scheduled),recordKey='online-tournament:local-prototype-tournaments:v1:record:'+scheduled;
  const afterRecord=JSON.parse(afterSchedule.payload.entries[recordKey]).tournament;
  assert.equal(afterRecord.scheduledStart,'2030-10-24T11:00');
  assert.equal(afterRecord.plannedSchedule[0].at,'2030-10-24T11:00');
  assert.equal(afterSchedule.revision,originalSchedule.revision+1);
  assert.equal(leases.has(scheduled),false);
  for(const key of Object.keys(afterSchedule.payload.entries).filter(key=>key!==recordKey))assert.equal(afterSchedule.payload.entries[key],originalSchedule.payload.entries[key]);
  const stale=await a.evaluate(async id=>{
    const {rescheduleOnlineTournament}=await import('/src/services/onlineTournaments.ts');
    try{await rescheduleOnlineTournament(id,1,'2030-10-24T12:00');return false;}catch(e){return String(e).includes('Online-Stand geändert');}
  },scheduled);
  assert.equal(stale,true);
  assert.deepEqual(rows.get(scheduled),afterSchedule);
  await a.reload();
  await a.getByRole('heading',{name:'Online Veranstaltung',exact:true}).waitFor();
  await a.getByRole('button',{name:'Online-Turniere laden',exact:true}).click();
  await a.getByRole('button',{name:'Online-Stand aktualisieren',exact:true}).waitFor();
  await a.getByRole('region',{name:'Gemeinsamer Zeitplan'}).getByRole('button',{name:'Online Veranstaltungsplanung Startzeit ändern',exact:true}).waitFor();
  await a.getByRole('link',{name:'Zurück zu Veranstaltungen',exact:true}).click();
  const index=a.getByRole('region',{name:'Gespeicherte Veranstaltungen',exact:true});
  await index.getByRole('link',{name:'Online Veranstaltung öffnen',exact:true}).waitFor();
  await index.getByRole('link',{name:'Online Veranstaltung öffnen',exact:true}).click();
  await a.getByRole('heading',{name:'Online Veranstaltung',exact:true}).waitFor();
  await first.close(); await second.close();
  process.stdout.write('Online browser smoke passed: login, cloud creation, start, lost response, retry, second browser and stale revision.\n');
} catch (error) {
  await diagnoseBrowser(browser);
  throw error;
} finally { await browser.close(); }
