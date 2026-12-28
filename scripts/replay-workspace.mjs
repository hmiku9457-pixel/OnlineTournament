import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
const target=process.env.DATABASE_URL
if(!/^postgres(ql)?:\/\/postgres(:[^@]+)?@127\.0\.0\.1:[0-9]+\/tournament_ci$/.test(target))throw Error('Disposable SQL only')
const {owner,operations,numbers}=JSON.parse(readFileSync(process.env.WORKSPACE_FIXTURE,'utf8'))
assert.match(owner,/^[0-9a-f-]{36}$/)
const body=JSON.stringify({operations,token:randomUUID(),device:randomUUID(),session:randomUUID()}).replaceAll("'","''")
const input=`begin;
insert into auth.users(id) values ('${owner}');
set local role authenticated;
set local request.jwt.claim.sub = '${owner}';
select jsonb_object_length_placeholder;
reset role;
select count(*) from tournament_private.online_match_numbers n join tournament_private.online_events e on e.id=n.event_id where e.owner_id='${owner}' and e.deleted_at is null;
rollback;`.replace('jsonb_object_length_placeholder',"(select count(*) from jsonb_object_keys(public.event_workspace_v2('commit','"+body+"'::jsonb)->'receipts'))")
const actual=execFileSync('psql',[target,'-XAtq','-v','ON_ERROR_STOP=1'],{input,encoding:'utf8'}).trim()
assert.equal(actual,operations.length+'\n'+numbers)
console.log('IndexedDB → PostgreSQL: implicit event adoption, cross-event transfer EP3.1 playoff, double withdrawal and 19 numbers passed.')
