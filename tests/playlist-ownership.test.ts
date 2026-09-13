import { describe, expect, it } from 'vitest';

import { canWriteToPlaylist, shouldRotatePlaylist } from '@/lib/player/playlist-access';

/**
 * Hintergrund: `GET /playlists/{id}` liefert bei Spotify JEDE oeffentliche
 * Playlist zurueck, nicht nur die eigenen. Ohne Besitzpruefung liess sich
 * deshalb z. B. "Today's Top Hits" verknuepfen. Das Verknuepfen meldete
 * Erfolg - und danach scheiterte jeder einzelne Songwunsch still mit 403,
 * weil Spotify das Schreiben verbietet.
 */
describe('canWriteToPlaylist', () => {
  const me = 'streamer123';

  it('erlaubt die eigene Playlist', () => {
    expect(canWriteToPlaylist({ owner: { id: me } }, me)).toBe(true);
  });

  it('verweigert eine fremde Playlist', () => {
    expect(canWriteToPlaylist({ owner: { id: 'spotify' } }, me)).toBe(false);
  });

  it('erlaubt eine fremde, aber kollaborative Playlist', () => {
    // Bei kollaborativen Playlists darf jeder mit Link hinzufuegen.
    expect(canWriteToPlaylist({ owner: { id: 'freundin' }, collaborative: true }, me)).toBe(true);
  });

  it('unterscheidet Gross- und Kleinschreibung nicht', () => {
    expect(canWriteToPlaylist({ owner: { id: 'Streamer123' } }, me)).toBe(true);
  });

  it('ignoriert Leerzeichen an den Raendern', () => {
    expect(canWriteToPlaylist({ owner: { id: ' streamer123 ' } }, me)).toBe(true);
  });

  it('verweigert, wenn der Eigentuemer fehlt', () => {
    // Im Zweifel nein: lieber eine Meldung zu viel als ein Feature, das
    // dauerhaft still ins Leere schreibt.
    expect(canWriteToPlaylist({}, me)).toBe(false);
    expect(canWriteToPlaylist({ owner: {} }, me)).toBe(false);
  });

  it('verweigert, wenn das eigene Spotify-Profil unbekannt ist', () => {
    expect(canWriteToPlaylist({ owner: { id: 'irgendwer' } }, null)).toBe(false);
    expect(canWriteToPlaylist({ owner: { id: 'irgendwer' } }, '')).toBe(false);
  });

  it('laesst die kollaborative Ausnahme auch ohne eigenes Profil gelten', () => {
    expect(canWriteToPlaylist({ owner: { id: 'x' }, collaborative: true }, null)).toBe(true);
  });
});

describe('shouldRotatePlaylist', () => {
  const on = { perStream: true, enabled: true };

  it('dreht beim echten Streamstart', () => {
    expect(shouldRotatePlaylist({ ...on, wasLive: false })).toBe(true);
  });

  it('dreht NICHT, wenn der Kanal schon live war', () => {
    // Genau der Fall nach einem kurzen Verbindungsabriss: Twitch schickt
    // stream.online erneut. Vorher entstand dabei jedes Mal eine neue,
    // fast leere Playlist.
    expect(shouldRotatePlaylist({ ...on, wasLive: true })).toBe(false);
  });

  it('dreht nicht ohne die Einstellung "pro Sendung"', () => {
    expect(shouldRotatePlaylist({ perStream: false, enabled: true, wasLive: false })).toBe(false);
  });

  it('dreht nicht, wenn das Sammeln aus ist', () => {
    expect(shouldRotatePlaylist({ perStream: true, enabled: false, wasLive: false })).toBe(false);
  });
});
