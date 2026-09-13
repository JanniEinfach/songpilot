import 'server-only';

import { db } from '@/lib/supabase';

/**
 * Buchhaltung darueber, was bereits in welcher Playlist liegt.
 *
 * Warum ueberhaupt? Spotify laesst denselben Titel beliebig oft in eine
 * Playlist. Eine Stream-Playlist mit dreimal "Never Gonna Give You Up" hilft
 * niemandem. Die Playlist vor jedem Hinzufuegen abzufragen waere teuer
 * (seitenweise, bis zu 100 Titel pro Seite) - ein Primaerschluessel in der
 * eigenen Datenbank erledigt dasselbe mit einem einzigen INSERT.
 */

/**
 * Reserviert einen Titel fuer eine Playlist.
 * `true` = war noch nicht drin und darf jetzt hinzugefuegt werden.
 */
export async function claimPlaylistTrack(input: {
  channelId: string;
  playlistId: string;
  trackId: string;
  trackName: string | null;
}): Promise<boolean> {
  const result = await db()
    .from('playlist_tracks')
    .upsert(
      {
        playlist_id: input.playlistId,
        track_id: input.trackId,
        channel_id: input.channelId,
        track_name: input.trackName,
      },
      { onConflict: 'playlist_id,track_id', ignoreDuplicates: true },
    )
    .select('track_id');

  if (result.error) throw new Error(`DB-Fehler (claimPlaylistTrack): ${result.error.message}`);
  return (result.data ?? []).length > 0;
}

/** Nimmt eine Reservierung zurueck, wenn Spotify den Titel abgelehnt hat. */
export async function releasePlaylistTrack(playlistId: string, trackId: string): Promise<void> {
  await db()
    .from('playlist_tracks')
    .delete()
    .eq('playlist_id', playlistId)
    .eq('track_id', trackId);
}

/** Wie viele Titel haben wir in diese Playlist eingetragen? */
export async function countPlaylistTracks(playlistId: string): Promise<number> {
  const result = await db()
    .from('playlist_tracks')
    .select('track_id', { count: 'exact', head: true })
    .eq('playlist_id', playlistId);

  if (result.error) throw new Error(`DB-Fehler (countPlaylistTracks): ${result.error.message}`);
  return result.count ?? 0;
}

/**
 * Vergisst eine Playlist.
 *
 * Noetig beim Wechsel auf eine neue Playlist: sonst wuerden Titel, die in der
 * alten lagen, in der neuen nie auftauchen.
 */
export async function forgetPlaylist(playlistId: string): Promise<void> {
  await db().from('playlist_tracks').delete().eq('playlist_id', playlistId);
}
