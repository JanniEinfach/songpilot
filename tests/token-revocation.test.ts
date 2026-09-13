import { describe, expect, it } from 'vitest';

import { isInvalidGrant } from '@/lib/spotify/oauth';
import { isTwitchAuthGone } from '@/lib/twitch/oauth';

/**
 * Hintergrund: Wenn ein Streamer den Zugriff in seinem Spotify-Konto
 * widerruft (oder seine eigene App loescht), antwortet Spotify beim Refresh
 * dauerhaft mit `invalid_grant`. Vorher blieb das Refresh-Token trotzdem in
 * der Datenbank stehen - das Dashboard meldete weiter "verbunden", und jeder
 * Wunsch scheiterte mit einer nichtssagenden Meldung.
 *
 * Diese Erkennung ist die Grundlage dafuer, die tote Verbindung zu loesen.
 */
describe('isInvalidGrant', () => {
  it('erkennt den Code aus dem Fehlerobjekt', () => {
    expect(isInvalidGrant({ status: 400, code: 'invalid_grant', message: 'egal' })).toBe(true);
  });

  it('erkennt ihn auch nur im Text', () => {
    // Der Token-Endpunkt liefert { error, error_description } - je nach
    // Antwort landet der Code nur im Rohtext der Meldung.
    expect(
      isInvalidGrant({
        status: 400,
        message: '{"error":"invalid_grant","error_description":"Refresh token revoked"}',
      }),
    ).toBe(true);
  });

  it('erkennt die englische Klartextmeldung', () => {
    expect(isInvalidGrant({ status: 400, message: 'Refresh token revoked' })).toBe(true);
  });

  it('ignoriert Grossschreibung', () => {
    expect(isInvalidGrant({ status: 400, code: 'INVALID_GRANT', message: '' })).toBe(true);
  });

  it('haelt voruebergehende Stoerungen NICHT fuer widerrufen', () => {
    // Entscheidend: bei 500 oder 429 darf die Verbindung keinesfalls
    // geloescht werden - sonst verliert ein Spotify-Ausfall alle Kanaele.
    expect(isInvalidGrant({ status: 500, message: 'Internal Server Error' })).toBe(false);
    expect(isInvalidGrant({ status: 429, message: 'Too Many Requests' })).toBe(false);
    expect(isInvalidGrant({ status: 502, message: 'Bad Gateway' })).toBe(false);
  });

  it('haelt einen Netzwerkfehler NICHT fuer widerrufen', () => {
    expect(isInvalidGrant({ status: 0, message: 'Netzwerkfehler' })).toBe(false);
    expect(isInvalidGrant({ status: 0, message: 'Zeitueberschreitung' })).toBe(false);
  });

  it('haelt falsche Client-Zugangsdaten NICHT fuer widerrufen', () => {
    // invalid_client heisst: die BYO-Zugangsdaten stimmen nicht. Das Token
    // des Nutzers ist dann voellig in Ordnung und darf bleiben.
    expect(isInvalidGrant({ status: 400, code: 'invalid_client', message: 'Invalid client' })).toBe(
      false,
    );
  });

  it('kommt mit fehlenden Feldern klar', () => {
    expect(isInvalidGrant({ status: 400, message: '' })).toBe(false);
  });
});

/**
 * Dasselbe Problem auf der Twitch-Seite - mit einer zusaetzlichen Falle:
 * Vorher wurde bei JEDEM fehlgeschlagenen Refresh "Anmeldung abgelaufen" ins
 * Dashboard geschrieben. Ein einzelner 500er von Twitch schickte damit alle
 * Streamer durch eine unnoetige Neuanmeldung und ueberschrieb dabei die
 * echte EventSub-Fehlermeldung.
 */
describe('isTwitchAuthGone', () => {
  it('erkennt das ungueltige Refresh-Token', () => {
    expect(isTwitchAuthGone({ status: 400, message: 'Invalid refresh token' })).toBe(true);
  });

  it('erkennt invalid_grant', () => {
    expect(isTwitchAuthGone({ status: 400, message: '{"error":"invalid_grant"}' })).toBe(true);
  });

  it('erkennt 401 Unauthorized', () => {
    expect(isTwitchAuthGone({ status: 401, message: 'Unauthorized' })).toBe(true);
  });

  it('laesst eine Twitch-Stoerung in Ruhe', () => {
    expect(isTwitchAuthGone({ status: 500, message: 'Internal Server Error' })).toBe(false);
    expect(isTwitchAuthGone({ status: 503, message: 'Service Unavailable' })).toBe(false);
  });

  it('laesst einen Netzwerkfehler in Ruhe', () => {
    expect(isTwitchAuthGone({ status: 0, message: 'Netzwerkfehler' })).toBe(false);
    expect(isTwitchAuthGone({ status: 0, message: 'Zeitueberschreitung' })).toBe(false);
  });

  it('laesst ein Rate-Limit in Ruhe', () => {
    expect(isTwitchAuthGone({ status: 429, message: 'Too Many Requests' })).toBe(false);
  });

  it('wertet einen 400er ohne passende Meldung nicht als Abmeldung', () => {
    // Ein 400 kann auch an einem Tippfehler im Client-Secret liegen. Dann ist
    // die Anmeldung des Streamers voellig in Ordnung.
    expect(isTwitchAuthGone({ status: 400, message: 'missing client_secret' })).toBe(false);
  });
});
