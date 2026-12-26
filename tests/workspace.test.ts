import {describe,it,expect,vi} from 'vitest'
import {IDBFactory} from 'fake-indexeddb'
import {writeFileSync} from 'node:fs'
import {displayNumber,emptyBook,reconcilePairs,arrangeBooks,validateBook} from '@/domain/matchNumbering'
import {fresh,closure,plan,documents,journal,prepareJournal,canonical} from '@/services/workspaceJournal'
import {confirmed} from '@/services/syncEngine'
import {pack,validatePortable,independentCopy} from '@/services/eventBackup'
import {configureWorkspace,initializeLocalTournamentStorage,workspaceSnapshot,flushPendingLocalTournamentWrites as flush} from '@/services/localTournamentStorage'
import {createMockTournamentAtomic,updateMockTournamentStatus} from '@/services/mockTournamentStore'
import {startFirstStage} from '@/services/mockPhaseLifecycle'
import {saveEvent,moveMember} from '@/domain/eventStore'
import {books} from '@/services/workspaceState'
const owner=crypto.randomUUID()
const pair={tournamentId:'T',fixture:'T-phase-1-g1',a:'a',b:'b'}
const active=reconcilePairs(emptyBook('I',['T']),[pair])
describe('Nummernkreise',()=>{
 it.each([[1,'00001'],[99999,'99999'],[100000,'00000']])('Anzeige %i',(v,label)=>expect(displayNumber(Number(v))).toBe(label))
 it.each([0,1.1,100001,-1])('Grenze %i',n=>expect(()=>displayNumber(n)).toThrow())
 it('behält eine identische Paarung',()=>expect(reconcilePairs(active,[pair])).toEqual(active))
 it('verbraucht die alte Nummer auch bei Rückkehr',()=>{
  const changed=reconcilePairs(active,[{...pair,b:'c'}])
  expect(reconcilePairs(changed,[pair]).assignments.map(a=>[a.number,a.cancelled])).toEqual([[1,true],[2,true],[3,false]])
 })
 it('erlaubt kein Zurücksetzen des Zählers',()=>expect(()=>validateBook({...active,nextMatchNumber:1})).toThrow())
 it('verhindert doppelte Paarungen',()=>expect(()=>reconcilePairs(active,[pair,pair])).toThrow())
 it('übernimmt laufendes Einzelturnier unverändert',()=>expect(arrangeBooks([active],[{id:'E',members:['T']}],['T'])[0].assignments).toEqual(active.assignments))
 it('verbietet active + active',()=>{
  const second=reconcilePairs(emptyBook('J',['B']),[{...pair,tournamentId:'B',fixture:'B-phase-1-m1'}])
  expect(()=>arrangeBooks([active,second],[{id:'E',members:['T','B']}],['T','B'])).toThrow(/aktive/)
 })
 it('unterscheidet aktives und inaktives Mitglied',()=>{
  const prior=arrangeBooks([active],[{id:'E',members:['T','B']}],['T','B'])
  expect(()=>arrangeBooks(prior,[{id:'E',members:['B']}],['T','B'])).toThrow()
  expect(arrangeBooks(prior,[{id:'E',members:['T']}],['T','B'])).toHaveLength(2)
 })
})
const id=crypto.randomUUID()
const doc={book:emptyBook(id,[],'EXPLICIT'),event:{name:'Leer',source:'local' as const,id,revision:1,ownerId:null,members:[],capacity:null},control:null,tournaments:[]}
const server={schema:2 as const,owner,versions:{},heads:{[id]:{revision:1,hash:'abc',document:doc,updated:new Date().toISOString()}},receipts:{}}
describe('Abgleich und Sicherungen',()=>{
 it('berechnet transitive Abhängigkeiten',()=>expect(closure(['A'],[['B','C'],['A','B'],['X']].map(ids=>({operationId:'x',createdAt:'',changes:ids.map(id=>({id,expected:1,document:null}))})))).toEqual(['A','B','C']))
 it('bestätigt verlorene Antwort genau einmal',()=>{
  const log=fresh(owner),op=plan([],[doc],log)!
  expect(confirmed({...server,receipts:{[op.operationId]:{[id]:1}}},log)).toEqual([])
  expect(confirmed({...server,heads:{}},log)).toEqual([op])
  expect(()=>confirmed(server,log)).toThrow()
 })
 it('weist fremdes Konto und geänderten Hash zurück',()=>{
  expect(()=>confirmed(server,fresh(crypto.randomUUID()))).toThrow()
  const log=fresh(owner);log.base[id]={...server.heads[id],hash:'different'}
  expect(()=>confirmed(server,log)).toThrow()
 })
 it('vergleicht JSON unabhängig von der Objekt-Reihenfolge',()=>expect(canonical({z:2,a:1})).toEqual(canonical({a:1,z:2})))
 it('prüft Format, Prüfsumme und Kette',async()=>{
  const log=fresh(owner);plan([],[doc],log)
  const backup=await pack([doc],log,[id])
  expect(await validatePortable(JSON.parse(JSON.stringify(backup)))).toEqual(backup)
  await expect(validatePortable({...backup,formatVersion:1})).rejects.toThrow()
  await expect(validatePortable({...backup,applicationVersion:'changed'})).rejects.toThrow()
  log.pending[0].changes[0].expected=5
  await expect(validatePortable(await pack([doc],log,[id]))).rejects.toThrow()
 })
})
it('persistiert echte Gruppenspiele und veranstaltungsübergreifende Offline-Änderungen atomar in IndexedDB',async()=>{
 vi.stubGlobal('indexedDB',new IDBFactory())
 vi.stubGlobal('window',Object.assign(new EventTarget(),{localStorage:{getItem:()=>null}}))
 vi.stubGlobal('BroadcastChannel',undefined)
 try{
 configureWorkspace(':'+owner,{assertWrite(){},prepare:(before,after)=>prepareJournal(owner,before,after),after(){}})
 await initializeLocalTournamentStorage()
 const create=(name:string)=>createMockTournamentAtomic({
  name,sport:'table_tennis',discipline:'SINGLES',tables:3,minimumMatches:2,estimatedDurationMinutes:60,
  participantNames:Array.from({length:8},(_,i)=>'Spieler '+(i+1)),
  phases:[{type:'GROUPS',label:'Gruppen',bestOf:3,entrantCount:8,groupCount:2,swissRounds:1,knockoutBestOf:[]}]
 })
 const t=await create('Jugend')
 expect(books()[0].assignments).toEqual([])
 expect(startFirstStage(t)).toBe(true)
 updateMockTournamentStatus(t.id,'RUNNING')
 await flush()
 const issued=books()[0].assignments
 expect(issued).toHaveLength(12)
 const second=await create('Aktive')
 const a=await saveEvent({name:'Samstag',source:'local',members:[t.id,second.id],capacity:null},null)
 const b=await saveEvent({name:'Sonntag',source:'local',members:[],capacity:null},null)
 await expect(moveMember(t.id,a,b)).rejects.toThrow()
 await moveMember(second.id,a,b)
 const log=journal(owner)
 expect(log.pending.at(-1)?.changes).toHaveLength(2)
 const docs=documents(workspaceSnapshot())
 expect(docs.find(d=>d.book.id===a.id)?.book.assignments).toEqual(issued)
 const backup=await validatePortable(await pack(docs,log,[b.id]))
 expect(backup.payload.documents).toHaveLength(2)
 expect(independentCopy(docs)[0].book.id).not.toEqual(docs[0].book.id)
 if(process.env.WORKSPACE_FIXTURE)writeFileSync(process.env.WORKSPACE_FIXTURE,JSON.stringify({owner,operations:log.pending}))
 }finally{vi.unstubAllGlobals()}
})

describe('EP 1.7 · Abgleich pro Veranstaltung',()=>{
 it('verweigert fehlende Wurzeln selbst bei korrekter Prüfsumme',async()=>{
  const incomplete=await pack([doc],fresh(null),[id,crypto.randomUUID()])
  await expect(validatePortable(incomplete)).rejects.toThrow(/Unvollständig/)
 })
 it('erlaubt dokumentierte Löschungen ohne lebenden Datensatz',async()=>{
  const j=fresh(owner)
  j.base=server.heads;j.revision[id]=1
  plan([doc],[],j)
  const file=await pack([],j,[id])
  await expect(validatePortable(file)).resolves.toEqual(file)
 })
 it('übernimmt beim Wiederholen den ursprünglichen Ausgangsstand ohne veraltete Basis',async()=>{
  const {replaceScope}=await import('@/services/workspaceJournal')
  const j=fresh(owner),op=plan([],[doc],j)!
  const local=fresh(owner);local.base=server.heads;local.revision[id]=1
  const replay=replaceScope(local,[id],j)
  expect(confirmed({...server,receipts:{[op.operationId]:{[id]:1}}},replay)).toEqual([])
 })
 it('trennt eine unabhängige Änderung von einer verschobenen und später bearbeiteten Gruppe',async()=>{
  const {components,scoped}=await import('@/services/workspaceJournal')
  const j=fresh(owner)
  j.pending=[['a','b'],['x'],['b','c'],['a']].map(ids=>({operationId:crypto.randomUUID(),createdAt:'',changes:ids.map(id=>({id,expected:0,document:null}))}))
  expect(components(j)).toEqual([['a','b','c'],['x']])
  expect(scoped(j,['a','b','c']).pending).toEqual([j.pending[0],j.pending[2],j.pending[3]])
 })
})
it('verknüpft bei konkurrierendem Verschieben auch das abweichende Serverziel',async()=>{
 const {components}=await import('@/services/workspaceJournal')
 const j=fresh(owner)
 const transfer=(id:string)=>({...doc,book:emptyBook(id,['local-one'])})
 j.base.A={...server.heads[id],document:transfer('A')}
 j.pending=[{operationId:crypto.randomUUID(),createdAt:'',changes:[{id:'A',expected:1,document:null},{id:'B',expected:0,document:transfer('B')}]}]
 expect(components(j,{C:{...server.heads[id],document:transfer('C')}})).toEqual([['A','B','C']])
})
