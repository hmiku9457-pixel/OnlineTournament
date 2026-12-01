import type { TournamentEvent } from '@/domain/eventStore';
import type { SidebarTournament } from '@/domain/sidebarTournaments';

/** Only local events can group the local sidebar catalog. A competition may
 * belong to several events, so each actual membership is represented; the
 * standalone list contains only competitions with no visible membership. */
export function groupSidebarTournaments(tournaments:SidebarTournament[],events:TournamentEvent[]){
 const groupedIds=new Set<string>();
 const folders=events.filter(event=>event.source==='local').flatMap(event=>{
  const ids=new Set(event.members);
  const members=tournaments.filter(tournament=>ids.has(tournament.id));
  if(!members.length)return [];
  members.forEach(t=>groupedIds.add(t.id));
  return [{event,tournaments:members}];
 });
 return {folders,standalone:tournaments.filter(tournament=>!groupedIds.has(tournament.id))};
}
