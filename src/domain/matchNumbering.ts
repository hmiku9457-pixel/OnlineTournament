export interface Assignment {
  fixture: string
  matchId: string
  tournamentId: string
  a: string
  b: string
  number: number
  cancelled: boolean
}
export interface NumberBook {
  id: string
  kind: 'IMPLICIT' | 'EXPLICIT'
  members: string[]
  active: string[]
  numberingActive: boolean
  nextMatchNumber: number
  assignments: Assignment[]
}
export type Pairing = Pick<Assignment,'fixture'|'a'|'b'|'tournamentId'>
export function emptyBook(id:string,members:string[]=[],kind:NumberBook['kind']='IMPLICIT'):NumberBook {
  return {id,kind,members,active:[],numberingActive:false,nextMatchNumber:1,assignments:[]}
}
export function displayNumber(n:number) {
  if(!Number.isInteger(n)||n<1||n>100000)throw Error('Ungültige Spielnummer.')
  return String(n%100000).padStart(5,'0')
}
export function validateBook(b:NumberBook){
  if(!['IMPLICIT','EXPLICIT'].includes(b.kind)||!b.id||!Array.isArray(b.members)||b.members.length>500||
    b.kind==='IMPLICIT'&&b.members.length!==1||new Set(b.members).size!==b.members.length||
    !Array.isArray(b.active)||!Array.isArray(b.assignments)||b.nextMatchNumber!==b.assignments.length+1||
    b.numberingActive!==(b.nextMatchNumber>1))throw Error('Ungültiger Nummernkreis.')
  const issued=new Set<string>(),live=new Set<string>(),active=new Set<string>()
  b.assignments.forEach((a,i)=>{
    if(a.number!==i+1||a.number>100000||!b.members.includes(a.tournamentId)||!a.fixture.startsWith(a.tournamentId+'-phase-')||
      !a.a||!a.b||a.a===a.b||a.matchId!==a.fixture+'@'+a.number||issued.has(a.matchId)||typeof a.cancelled!=='boolean'||(!a.cancelled&&live.has(a.fixture)))
      throw Error('Ungültige oder doppelte Spielnummer.')
    issued.add(a.matchId);active.add(a.tournamentId);if(!a.cancelled)live.add(a.fixture)
  })
  if(active.size!==b.active.length||[...active].some(t=>!b.active.includes(t)))throw Error('Aktivierungsstatus stimmt nicht mit den Spielen überein.')
}
// A fixture is a slot in the engine. A replacement pairing in the same slot gets a new identity.
export function reconcilePairs(book:NumberBook, pairs:Pairing[]):NumberBook {
  validateBook(book)
  const remaining=new Map(pairs.map(p=>[p.fixture,p]))
  if(remaining.size!==pairs.length)throw Error('Doppelte Paarung.')
  const assignments=book.assignments.map(a=>{
    if(a.cancelled)return a
    const p=remaining.get(a.fixture)
    if(!p||a.a!==p.a||a.b!==p.b)return {...a,cancelled:true}
    remaining.delete(a.fixture);return a
  })
  if(book.nextMatchNumber+remaining.size>100001)throw Error('Alle 100.000 Spielnummern sind vergeben.')
  const active=new Set(book.active)
  for(const p of remaining.values()){
    const number=assignments.length+1
    assignments.push({...p,number,matchId:p.fixture+'@'+number,cancelled:false})
    active.add(p.tournamentId)
  }
  const next={...book,active:[...active],assignments,numberingActive:!!assignments.length,nextMatchNumber:assignments.length+1}
  validateBook(next);return next
}
export function arrangeBooks(previous:NumberBook[],events:{id:string;members:string[]}[],ids:string[],newId=()=>String(crypto.randomUUID())) {
  const claimed=new Set<string>(),prior=new Map<string,NumberBook>()
  for(const b of previous){validateBook(b);for(const t of b.members)prior.set(t,b)}
  const next=events.map(e=>{
    const existing=previous.find(b=>b.id===e.id)
    if(existing?.kind==='IMPLICIT')throw Error('Veranstaltungs-ID ist bereits belegt.')
    let book=existing??emptyBook(e.id,[],'EXPLICIT')
    for(const t of e.members){
      if(!ids.includes(t)||claimed.has(t))throw Error('Turnier fehlt oder gehört bereits zu einer Veranstaltung.')
      claimed.add(t)
      const source=prior.get(t)
      if(!source||source.id===e.id||!source.active.includes(t))continue
      if(source.kind==='EXPLICIT')throw Error('Ein Turnier mit aktiven Spielnummern darf seine Veranstaltung nicht verlassen.')
      if(book.numberingActive)throw Error('Zwei aktive Nummernkreise können nicht zusammengeführt werden.')
      book={...source,id:e.id,kind:'EXPLICIT'}
    }
    return {...book,members:e.members}
  })
  for(const old of previous)if(old.kind==='EXPLICIT'&&old.active.some(t=>!events.find(e=>e.id===old.id)?.members.includes(t)) &&
    (events.some(e=>e.id===old.id)||old.members.some(t=>ids.includes(t))))
    throw Error('Ein Turnier mit vergebenen Spielnummern kann nicht entfernt werden.')
  for(const id of ids)if(!claimed.has(id)){
    const old=prior.get(id)
    next.push(old?.kind==='IMPLICIT'?old:emptyBook(newId(),[id]))
  }
  if(new Set(next.map(b=>b.id)).size!==next.length)throw Error('Doppelte Veranstaltung.')
  next.forEach(validateBook);return next
}
