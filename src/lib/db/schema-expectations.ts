/**
 * Was die Migrationen anlegen muessen.
 *
 * Bewusst ohne `server-only`, damit tests/db-inventory.test.ts die Listen
 * gegen die tatsaechlichen SQL-Dateien pruefen kann. Faellt eine Migration
 * dazu oder weg, schlaegt der Test fehl statt dass die Diagnose still
 * veraltet.
 */

export const EXPECTED_TABLES = [
  'blocklist',
  'bot_account',
  'channel_settings',
  'channels',
  'coop_sessions',
  'eventsub_subscriptions',
  'now_playing',
  'oauth_states',
  'playlist_tracks',
  'processed_events',
  'queue_items',
  'request_rejections',
  'skip_votes',
  'trusted_users',
] as const;

export const EXPECTED_FUNCTIONS = [
  'sp_advance',
  'sp_claim_next',
  'sp_cleanup',
  'sp_clear_queue',
  'sp_coop_end',
  'sp_coop_invite',
  'sp_coop_partner',
  'sp_coop_respond',
  'sp_due_for_sync',
  'sp_enqueue',
  'sp_promote',
  'sp_remove_last',
  'sp_reorder',
  'sp_set_status',
  'sp_stats',
  'sp_vote_skip',
] as const;

/** Nur intern verwendete Hilfsfunktionen, die PostgREST nicht ausliefert. */
export const INTERNAL_FUNCTIONS = ['sp_touch_updated_at'] as const;
