import 'server-only';

import { db } from '@/lib/supabase';

/**
 * Der dedizierte Bot-Account der Instanz.
 *
 * Genau eine Zeile, erzwungen durch die Tabelle selbst. Der Bot gehoert zur
 * Instanz und nicht zu einem Kanal: alle Streamer, die als Absender
 * "Bot-Account" waehlen, schreiben ueber denselben Twitch-Account.
 */

export type BotAccountRow = {
  id: boolean;
  twitch_user_id: string;
  twitch_login: string;
  display_name: string | null;
  access_token_enc: string | null;
  refresh_token_enc: string;
  token_expires_at: string | null;
  scopes: string[];
  connected_by: string | null;
  created_at: string;
  updated_at: string;
};

export async function readBotAccount(): Promise<BotAccountRow | null> {
  const result = await db().from('bot_account').select('*').limit(1);

  if (result.error) throw new Error(`DB-Fehler (readBotAccount): ${result.error.message}`);
  return ((result.data ?? [])[0] as BotAccountRow | undefined) ?? null;
}

/**
 * Dasselbe ohne Geheimnisse.
 *
 * Die Oberflaeche braucht nur Name und Rechte. Tokens gar nicht erst in eine
 * Seite zu laden ist billiger als aufzupassen, dass sie dort nicht landen -
 * und diese Sicht gilt fuer ALLE Streamer, nicht nur den Betreiber.
 */
export type BotAccountSummary = {
  twitch_login: string;
  display_name: string | null;
  scopes: string[];
};

export async function readBotAccountSummary(): Promise<BotAccountSummary | null> {
  const result = await db()
    .from('bot_account')
    .select('twitch_login, display_name, scopes')
    .limit(1);

  if (result.error) throw new Error(`DB-Fehler (readBotAccountSummary): ${result.error.message}`);
  return ((result.data ?? [])[0] as BotAccountSummary | undefined) ?? null;
}

export async function saveBotAccount(input: {
  twitchUserId: string;
  twitchLogin: string;
  displayName: string | null;
  accessTokenEnc: string | null;
  refreshTokenEnc: string;
  tokenExpiresAt: string | null;
  scopes: string[];
  connectedBy: string | null;
}): Promise<void> {
  const result = await db()
    .from('bot_account')
    .upsert(
      {
        id: true,
        twitch_user_id: input.twitchUserId,
        twitch_login: input.twitchLogin,
        display_name: input.displayName,
        access_token_enc: input.accessTokenEnc,
        refresh_token_enc: input.refreshTokenEnc,
        token_expires_at: input.tokenExpiresAt,
        scopes: input.scopes,
        connected_by: input.connectedBy,
      },
      { onConflict: 'id' },
    );

  if (result.error) throw new Error(`DB-Fehler (saveBotAccount): ${result.error.message}`);
}

/**
 * Schreibt ein erneuertes Token zurueck.
 *
 * Twitch gibt beim Refresh ein neues Refresh-Token aus. Solange das nur im
 * Arbeitsspeicher lag, war es nach dem naechsten Kaltstart verloren - deshalb
 * landet es jetzt in der Datenbank.
 */
export async function updateBotTokens(input: {
  accessTokenEnc: string | null;
  refreshTokenEnc: string;
  tokenExpiresAt: string | null;
  scopes: string[];
}): Promise<void> {
  const result = await db()
    .from('bot_account')
    .update({
      access_token_enc: input.accessTokenEnc,
      refresh_token_enc: input.refreshTokenEnc,
      token_expires_at: input.tokenExpiresAt,
      ...(input.scopes.length > 0 ? { scopes: input.scopes } : {}),
    })
    .eq('id', true);

  if (result.error) throw new Error(`DB-Fehler (updateBotTokens): ${result.error.message}`);
}

export async function deleteBotAccount(): Promise<void> {
  const result = await db().from('bot_account').delete().eq('id', true);
  if (result.error) throw new Error(`DB-Fehler (deleteBotAccount): ${result.error.message}`);
}
