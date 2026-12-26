import { supabase } from '@/lib/supabase';
import { backupTournamentName } from '@/services/localTournamentStorage';

import {captureEventBackup,validatePortable,type Portable} from './eventBackup'
export interface CloudBackupSummary {
  id: string;
  tournament_id: string;
  tournament_name: string;
  created_at: string;
}
async function requireAccount() {
  if (!supabase) throw new Error('Supabase ist nicht eingerichtet.');
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user || data.user.is_anonymous) throw new Error('Bitte zuerst anmelden.');
  return {client:supabase,ownerId:data.user.id};
}
async function assertAccount(ownerId:string){if((await requireAccount()).ownerId!==ownerId)throw new Error('Die Anmeldung hat sich geändert.');}
export async function listCloudBackups(): Promise<CloudBackupSummary[]> {
  const {client,ownerId} = await requireAccount();
  const { data, error } = await client.from('tournament_backups').select('id,tournament_id,tournament_name,created_at').order('created_at', { ascending: false }).limit(100);
  await assertAccount(ownerId);
  if (error) throw new Error('Sicherungen konnten nicht geladen werden: ' + error.message);
  return (data ?? []) as CloudBackupSummary[];
}
export async function saveCloudBackup(tournamentId: string): Promise<void> {
  const {client,ownerId} = await requireAccount();
  const backup = await captureEventBackup(tournamentId);
  await assertAccount(ownerId);
  const { error } = await client.from('tournament_backups').insert({ tournament_id: tournamentId, tournament_name: backupTournamentName(backup.payload.documents.flatMap(d=>d.tournaments).find(t=>t.tournamentId===tournamentId)!), payload: backup });
  await assertAccount(ownerId);
  if (error) throw new Error('Sicherung fehlgeschlagen: ' + error.message);
}
export async function loadCloudBackup(id: string): Promise<Portable> {
  const {client,ownerId} = await requireAccount();
  const { data, error } = await client.from('tournament_backups').select('payload,tournament_id').eq('id', id).single();
  await assertAccount(ownerId);
  if (error || !data) throw new Error('Sicherung nicht verfügbar.');
  const backup = await validatePortable(data.payload);
  if (!backup.payload.documents.some(d=>d.book.members.includes(data.tournament_id))) throw new Error('Falsche Turnierkennung.');
  return backup;
}
export async function deleteCloudBackup(id: string): Promise<void> {
  const {client,ownerId} = await requireAccount();
  const { data, error } = await client.from('tournament_backups').delete().eq('id', id).select('id').single();
  await assertAccount(ownerId);
  if (error || !data) throw new Error('Sicherung konnte nicht gelöscht werden.');
}
