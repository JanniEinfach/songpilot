/**
 * Darf in diese Playlist geschrieben werden?
 *
 * Bewusst als eigene, reine Funktion ohne Server-Importe: die Regel ist der
 * einzige Schutz davor, eine fremde Playlist zu verknuepfen. Spotifys
 * `GET /playlists/{id}` gibt naemlich jede oeffentliche Playlist heraus - das
 * erfolgreiche Laden sagt ueberhaupt nichts darueber aus, ob man sie auch
 * befuellen darf.
 *
 * Ohne diese Pruefung meldete das Verknuepfen Erfolg, und danach scheiterte
 * jeder Songwunsch still mit 403.
 */
export function canWriteToPlaylist(
  playlist: { owner?: { id?: string } | undefined; collaborative?: boolean | undefined },
  spotifyUserId: string | null | undefined,
): boolean {
  // Kollaborative Playlists darf jeder befuellen, der den Link hat.
  if (playlist.collaborative === true) return true;

  const owner = playlist.owner?.id?.trim().toLowerCase();
  const me = spotifyUserId?.trim().toLowerCase();

  // Im Zweifel nein - lieber eine Meldung zu viel als ein Feature, das
  // dauerhaft so tut, als wuerde es etwas tun.
  if (!owner || !me) return false;

  return owner === me;
}

/**
 * Soll beim Streamstart eine frische Playlist angelegt werden?
 *
 * Der entscheidende Punkt ist `wasLive`. Twitch schickt `stream.online` nicht
 * nur einmal pro Abend: nach einem kurzen Verbindungsabriss kommt es erneut.
 * Ohne diese Pruefung entstand bei jedem Aussetzer eine weitere leere Playlist
 * im Spotify-Konto des Streamers - und die Wuensche verteilten sich auf mehrere.
 *
 * Gedreht wird deshalb nur beim echten Uebergang offline -> live.
 */
export function shouldRotatePlaylist(input: {
  wasLive: boolean;
  perStream: boolean;
  enabled: boolean;
}): boolean {
  if (!input.enabled || !input.perStream) return false;
  return !input.wasLive;
}
