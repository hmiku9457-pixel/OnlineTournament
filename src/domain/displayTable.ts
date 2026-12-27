/** The engine's table is a competition-local slot, not a hall address. */
export function displayTable(match: {table:string; physicalTable?:number; eventId?:string}) {
  if (Number.isInteger(match.physicalTable) && (match.physicalTable??0)>0)
    return 'Tisch '+match.physicalTable;
  return match.eventId && match.table.startsWith('Tisch ') ? 'Spielort ungeklärt' : match.table;
}
