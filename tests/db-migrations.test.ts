/**
 * Integrationstest gegen echtes Postgres.
 *
 * PGlite ist ein WASM-Build von Postgres 17 - damit laufen die Migrationen und
 * alle plpgsql-Funktionen ohne Docker und ohne Supabase-Projekt. Genau dieser
 * Test hat z. B. aufgedeckt, dass `position` in Postgres ein reserviertes Wort
 * ist und als Spaltenname in RETURNS TABLE nicht erlaubt ist.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const MIGRATION_DIR = fileURLToPath(new URL('../supabase/migrations', import.meta.url));

let db: PGlite;
let channelId: string;

type EnqueueOverrides = {
  track?: string;
  name?: string;
  user?: string;
  priority?: number;
  maxPerUser?: number;
  maxQueue?: number;
  cooldown?: number;
  dupWindow?: number;
  bypass?: boolean;
  duration?: number;
};

type EnqueueRow = {
  result: string;
  detail: string | null;
  item_id: string | null;
  queue_position: number | null;
};

async function enqueue(overrides: EnqueueOverrides = {}): Promise<EnqueueRow> {
  const p = {
    track: 'trackA',
    name: 'Song A',
    user: 'u1',
    priority: 0,
    maxPerUser: 2,
    maxQueue: 5,
    cooldown: 0,
    dupWindow: 60,
    bypass: false,
    duration: 200_000,
    ...overrides,
  };

  const result = await db.query<EnqueueRow>(
    'select * from sp_enqueue($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)',
    [
      channelId,
      p.track,
      `spotify:track:${p.track}`,
      p.name,
      'Artist A',
      'Album',
      'https://i.scdn.co/image/x.jpg',
      p.duration,
      false,
      p.user,
      p.user.toUpperCase(),
      'chat',
      p.priority,
      p.maxPerUser,
      p.maxQueue,
      p.cooldown,
      p.dupWindow,
      p.bypass,
    ],
  );

  const row = result.rows[0];
  if (!row) throw new Error('sp_enqueue lieferte keine Zeile');
  return row;
}

beforeAll(async () => {
  db = await PGlite.create({ extensions: { pgcrypto } });

  // Supabase-Rollen nachbilden, damit die RLS-Migration durchlaeuft.
  await db.exec(`
    do $$ begin
      if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
      if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
      if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
    end $$;
  `);

  for (const file of readdirSync(MIGRATION_DIR).sort()) {
    await db.exec(readFileSync(join(MIGRATION_DIR, file), 'utf8'));
  }

  const channel = await db.query<{ id: string }>(
    `insert into channels (twitch_user_id, twitch_login, twitch_display_name, overlay_token)
     values ('42', 'teststreamer', 'TestStreamer', 'tok_abc') returning id`,
  );
  channelId = channel.rows[0]!.id;
  await db.query('insert into channel_settings (channel_id) values ($1)', [channelId]);
}, 60_000);

afterAll(async () => {
  await db?.close();
});

describe('Migrationen', () => {
  it('sind idempotent (zweiter Lauf ohne Fehler)', async () => {
    for (const file of readdirSync(MIGRATION_DIR).sort()) {
      await expect(db.exec(readFileSync(join(MIGRATION_DIR, file), 'utf8'))).resolves.toBeDefined();
    }
  });

  it('legt sinnvolle Standardeinstellungen an', async () => {
    const result = await db.query<{
      enabled: boolean;
      command_prefix: string;
      queue_mode: string;
      max_requests_per_user: number;
      language: string;
    }>('select * from channel_settings where channel_id = $1', [channelId]);

    expect(result.rows[0]).toMatchObject({
      enabled: true,
      command_prefix: '!',
      queue_mode: 'managed',
      max_requests_per_user: 2,
      language: 'de',
    });
  });

  it('hat die Spalte fuer den aktiven Live-Abgleich', async () => {
    // EventSub liefert nur Aenderungen; der Ist-Zustand muss aktiv geholt
    // werden. Dieser Zeitstempel begrenzt, wie oft das passiert.
    const result = await db.query<{ column_name: string; data_type: string }>(`
      select column_name, data_type from information_schema.columns
      where table_schema = 'public' and table_name = 'channels'
        and column_name = 'live_checked_at'
    `);

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]!.data_type).toContain('timestamp');
  });

  it('schluesselt Vertraute ueber die stabile Twitch-ID', async () => {
    // Logins lassen sich aendern - eine Berechtigung darf dadurch weder
    // verschwinden noch versehentlich auf jemand anderen uebergehen.
    const key = await db.query<{ column_name: string }>(`
      select a.attname as column_name
      from pg_index i
      join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
      where i.indrelid = 'public.trusted_users'::regclass and i.indisprimary
      order by a.attname
    `);

    expect(key.rows.map((r) => r.column_name)).toEqual(['channel_id', 'twitch_user_id']);
  });

  it('aktiviert RLS auf allen Tabellen und legt keine Policies an', async () => {
    const tables = await db.query<{ relname: string; relrowsecurity: boolean }>(`
      select relname, relrowsecurity from pg_class
      where relnamespace = 'public'::regnamespace and relkind = 'r'
    `);

    expect(tables.rows.length).toBeGreaterThan(5);
    expect(tables.rows.filter((row) => !row.relrowsecurity)).toEqual([]);

    const policies = await db.query<{ n: number }>(
      `select count(*)::int as n from pg_policies where schemaname = 'public'`,
    );
    expect(policies.rows[0]!.n).toBe(0);
  });

  it('entzieht anon und authenticated alle Tabellenrechte', async () => {
    const grants = await db.query<{ n: number }>(`
      select count(*)::int as n from information_schema.role_table_grants
      where grantee in ('anon','authenticated') and table_schema = 'public'
    `);
    expect(grants.rows[0]!.n).toBe(0);
  });
});

describe('sp_enqueue', () => {
  it('nimmt den ersten Request auf Position 1', async () => {
    const row = await enqueue();
    expect(row.result).toBe('ok');
    expect(row.queue_position).toBe(1);
    expect(row.item_id).toBeTruthy();
  });

  it('erkennt Duplikate innerhalb des Zeitfensters', async () => {
    expect((await enqueue()).result).toBe('duplicate');
  });

  it('erlaubt Duplikate, wenn das Fenster 0 ist', async () => {
    const row = await enqueue({ user: 'uDup', dupWindow: 0, maxQueue: 0, maxPerUser: 0 });
    expect(row.result).toBe('ok');
  });

  it('zaehlt Positionen hoch', async () => {
    const row = await enqueue({ track: 'trackB', name: 'Song B' });
    expect(row.result).toBe('ok');
    expect(row.queue_position).toBeGreaterThan(1);
  });

  it('setzt das Limit pro Zuschauer durch', async () => {
    const row = await enqueue({ track: 'trackC', maxQueue: 0 });
    expect(row.result).toBe('user_limit');
    expect(row.detail).toBe('2');
  });

  it('laesst andere Zuschauer weiter wuenschen', async () => {
    const row = await enqueue({ track: 'trackC', user: 'u2', maxQueue: 0 });
    expect(row.result).toBe('ok');
  });

  it('setzt den Cooldown durch und nennt die Restzeit', async () => {
    const row = await enqueue({ track: 'trackD', user: 'u2', cooldown: 300, maxPerUser: 9, maxQueue: 0 });
    expect(row.result).toBe('cooldown');
    expect(Number(row.detail)).toBeGreaterThan(290);
  });

  it('laesst Mods alle Limits umgehen', async () => {
    const row = await enqueue({
      track: 'trackD',
      user: 'u2',
      cooldown: 300,
      maxPerUser: 1,
      maxQueue: 1,
      bypass: true,
    });
    expect(row.result).toBe('ok');
  });

  it('setzt die maximale Queue-Laenge durch', async () => {
    const row = await enqueue({ track: 'trackE', user: 'u3', maxQueue: 1, maxPerUser: 9 });
    expect(row.result).toBe('queue_full');
    expect(row.detail).toBe('1');
  });

  it('stellt Prioritaetswuensche nach vorne', async () => {
    const row = await enqueue({
      track: 'trackZ',
      user: 'u9',
      priority: 10,
      maxQueue: 0,
      maxPerUser: 0,
    });
    expect(row.result).toBe('ok');
    expect(row.queue_position).toBe(1);
  });
});

describe('sp_claim_next und sp_advance', () => {
  it('reserviert den Prioritaetswunsch zuerst', async () => {
    const claimed = await db.query<{ track_id: string; status: string }>(
      'select * from sp_claim_next($1)',
      [channelId],
    );
    expect(claimed.rows).toHaveLength(1);
    expect(claimed.rows[0]).toMatchObject({ track_id: 'trackZ', status: 'pushed' });
  });

  it('reserviert nichts Zweites, solange etwas uebergeben ist', async () => {
    const again = await db.query('select * from sp_claim_next($1)', [channelId]);
    expect(again.rows).toHaveLength(0);
  });

  it('hebt den uebergebenen Song bei Trackwechsel auf playing', async () => {
    const advanced = await db.query<{ status: string; track_id: string; played_at: string }>(
      'select * from sp_advance($1, $2)',
      [channelId, 'trackZ'],
    );
    expect(advanced.rows[0]).toMatchObject({ status: 'playing', track_id: 'trackZ' });
    expect(advanced.rows[0]!.played_at).toBeTruthy();
  });

  it('bucht den vorherigen Song als played', async () => {
    await db.query('select * from sp_claim_next($1)', [channelId]);
    await db.query('select * from sp_advance($1, $2)', [channelId, 'trackA']);

    const previous = await db.query<{ status: string; finished_at: string | null }>(
      `select status, finished_at from queue_items
       where channel_id = $1 and track_id = 'trackZ' order by created_at limit 1`,
      [channelId],
    );
    expect(previous.rows[0]!.status).toBe('played');
    expect(previous.rows[0]!.finished_at).toBeTruthy();
  });

  it('beendet den laufenden Song, wenn Spotify nichts spielt', async () => {
    const result = await db.query('select * from sp_advance($1, $2)', [channelId, null]);
    expect(result.rows).toHaveLength(0);

    const playing = await db.query<{ n: number }>(
      `select count(*)::int as n from queue_items where channel_id = $1 and status = 'playing'`,
      [channelId],
    );
    expect(playing.rows[0]!.n).toBe(0);
  });
});

describe('Queue-Verwaltung', () => {
  it('dreht die Reihenfolge mit sp_reorder', async () => {
    const pending = await db.query<{ id: string }>(
      `select id from queue_items where channel_id = $1 and status = 'queued'
       order by priority desc, sort_order asc`,
      [channelId],
    );
    const ids = pending.rows.map((row) => row.id);
    expect(ids.length).toBeGreaterThan(1);

    const reversed = [...ids].reverse();
    const moved = await db.query<{ n: number }>('select sp_reorder($1, $2) as n', [
      channelId,
      reversed,
    ]);
    expect(moved.rows[0]!.n).toBe(reversed.length);

    const after = await db.query<{ id: string }>(
      `select id from queue_items where channel_id = $1 and status = 'queued'
       order by priority desc, sort_order asc`,
      [channelId],
    );
    expect(after.rows[0]!.id).toBe(reversed[0]);
  });

  it('entfernt mit sp_remove_last den eigenen letzten Wunsch', async () => {
    const removed = await db.query<{ status: string; removed_reason: string }>(
      'select * from sp_remove_last($1, $2)',
      [channelId, 'u1'],
    );
    expect(removed.rows[0]).toMatchObject({ status: 'removed', removed_reason: 'self' });
  });

  it('liefert nichts, wenn der Zuschauer keinen Wunsch hat', async () => {
    const result = await db.query('select * from sp_remove_last($1, $2)', [channelId, 'niemand']);
    expect(result.rows).toHaveLength(0);
  });

  it('zaehlt jede Skip-Stimme nur einmal', async () => {
    await db.query(
      `insert into queue_items (channel_id, status, sort_order, track_id, track_uri, track_name, artist_names, duration_ms)
       values ($1, 'playing', 999, 'voteme', 'spotify:track:voteme', 'Vote Me', 'X', 100000)`,
      [channelId],
    );
    const item = await db.query<{ id: string }>(
      `select id from queue_items where channel_id = $1 and track_id = 'voteme'`,
      [channelId],
    );
    const itemId = item.rows[0]!.id;

    const first = await db.query<{ n: number }>('select sp_vote_skip($1,$2,$3) as n', [
      channelId,
      itemId,
      'voter1',
    ]);
    const repeat = await db.query<{ n: number }>('select sp_vote_skip($1,$2,$3) as n', [
      channelId,
      itemId,
      'voter1',
    ]);
    const second = await db.query<{ n: number }>('select sp_vote_skip($1,$2,$3) as n', [
      channelId,
      itemId,
      'voter2',
    ]);

    expect(first.rows[0]!.n).toBe(1);
    expect(repeat.rows[0]!.n).toBe(1);
    expect(second.rows[0]!.n).toBe(2);
  });

  it('setzt mit sp_set_status Status und Zeitstempel', async () => {
    const item = await db.query<{ id: string }>(
      `select id from queue_items where channel_id = $1 and track_id = 'voteme'`,
      [channelId],
    );

    const updated = await db.query<{ status: string; removed_at: string | null }>(
      `select * from sp_set_status($1, 'skipped', 'test')`,
      [item.rows[0]!.id],
    );
    expect(updated.rows[0]!.status).toBe('skipped');
    expect(updated.rows[0]!.removed_at).toBeTruthy();
  });

  it('leert die Queue mit sp_clear_queue', async () => {
    await db.query('select sp_clear_queue($1, $2) as n', [channelId, 'test']);

    const remaining = await db.query<{ n: number }>(
      `select count(*)::int as n from queue_items where channel_id = $1 and status = 'queued'`,
      [channelId],
    );
    expect(remaining.rows[0]!.n).toBe(0);
  });
});

describe('Auswertung und Wartung', () => {
  it('liefert mit sp_stats ein vollstaendiges Payload', async () => {
    const result = await db.query<{ s: Record<string, unknown> }>('select sp_stats($1, 30) as s', [
      channelId,
    ]);
    const payload = result.rows[0]!.s as {
      top_requesters: unknown[];
      top_tracks: unknown[];
      totals: Record<string, number>;
    };

    expect(Array.isArray(payload.top_requesters)).toBe(true);
    expect(Array.isArray(payload.top_tracks)).toBe(true);
    expect(payload.totals.requests).toBeGreaterThan(0);
    expect(payload.totals).toHaveProperty('minutes');
    expect(payload.totals).toHaveProperty('unique_requesters');
  });

  it('raeumt mit sp_cleanup alte Hilfszeilen ab', async () => {
    await db.query(
      `insert into processed_events (id, created_at) values ('alt', now() - interval '1 day')`,
    );
    await db.query(`insert into processed_events (id) values ('neu')`);
    await db.query(
      `insert into oauth_states (state, provider, created_at) values ('alt','twitch', now() - interval '1 hour')`,
    );

    await db.query('select sp_cleanup()');

    const events = await db.query<{ id: string }>('select id from processed_events');
    expect(events.rows.map((row) => row.id)).toEqual(['neu']);

    const states = await db.query<{ n: number }>('select count(*)::int as n from oauth_states');
    expect(states.rows[0]!.n).toBe(0);
  });

  it('findet mit sp_due_for_sync nur Kanaele mit Arbeit', async () => {
    await db.query(
      `insert into queue_items (channel_id, status, sort_order, track_id, track_uri, track_name, artist_names, duration_ms)
       values ($1, 'queued', 1, 'sync', 'spotify:track:sync', 'Sync', 'X', 1000)`,
      [channelId],
    );
    await db.query(`update channels set spotify_refresh_token_enc = 'v1.a.b.c' where id = $1`, [
      channelId,
    ]);

    const due = await db.query('select * from sp_due_for_sync(10)');
    expect(due.rows).toHaveLength(1);

    // Frueher stand hier das Gegenteil: ein Kanal mit abgeschalteten Requests
    // wurde uebersprungen. Das hat im Betrieb dazu gefuehrt, dass mit den
    // Wuenschen auch die Musik stehenblieb - bereits eingereihte Songs wurden
    // nie mehr uebergeben. Der Schalter bedeutet "keine NEUEN Wuensche", nicht
    // "Wiedergabe anhalten".
    await db.query('update channel_settings set enabled = false where channel_id = $1', [channelId]);
    const disabled = await db.query('select * from sp_due_for_sync(10)');
    expect(disabled.rows).toHaveLength(1);

    await db.query('update channel_settings set enabled = true where channel_id = $1', [channelId]);
  });
});

describe('Constraints', () => {
  const rejects = (sql: string, params: unknown[] = []) =>
    expect(db.query(sql, params)).rejects.toThrow();

  it('lehnt einen ungueltigen Command-Prefix ab', async () => {
    await rejects(`update channel_settings set command_prefix = 'xx' where channel_id = $1`, [
      channelId,
    ]);
  });

  it('lehnt eine unbekannte Sprache ab', async () => {
    await rejects(`update channel_settings set language = 'fr' where channel_id = $1`, [channelId]);
  });

  it('lehnt unsinnige Limits ab', async () => {
    await rejects(
      `update channel_settings set max_requests_per_user = 999 where channel_id = $1`,
      [channelId],
    );
  });

  it('lehnt einen unbekannten Queue-Status ab', async () => {
    await rejects(`update queue_items set status = 'kaputt' where channel_id = $1`, [channelId]);
  });

  it('haelt twitch_user_id und overlay_token eindeutig', async () => {
    await rejects(
      `insert into channels (twitch_user_id, twitch_login, twitch_display_name, overlay_token)
       values ('42','x','X','tok_neu')`,
    );
    await rejects(
      `insert into channels (twitch_user_id, twitch_login, twitch_display_name, overlay_token)
       values ('43','x','X','tok_abc')`,
    );
  });

  it('lehnt eine unbekannte Sperr-Art ab', async () => {
    await rejects(`insert into blocklist (channel_id, kind, value) values ($1, 'quatsch', 'x')`, [
      channelId,
    ]);
  });
});

describe('Kaskadierendes Loeschen', () => {
  it('raeumt beim Loeschen eines Kanals alles Abhaengige ab', async () => {
    await db.query(`insert into blocklist (channel_id, kind, value) values ($1, 'word', 'test')`, [
      channelId,
    ]);
    await db.query('delete from channels where id = $1', [channelId]);

    const leftovers = await db.query<{
      queue: number;
      settings: number;
      votes: number;
      blocks: number;
    }>(`
      select
        (select count(*)::int from queue_items) as queue,
        (select count(*)::int from channel_settings) as settings,
        (select count(*)::int from skip_votes) as votes,
        (select count(*)::int from blocklist) as blocks
    `);

    expect(leftovers.rows[0]).toEqual({ queue: 0, settings: 0, votes: 0, blocks: 0 });
  });
});

/**
 * Die drei Haertungen aus 20260913030000_queue_hardening.sql.
 *
 * Alle drei sind Nebenlaeufigkeits- bzw. Dauerbetriebsfehler, die man im
 * Alltag nicht sieht - deshalb hier gegen echtes Postgres geprueft und nicht
 * gegen eine Nachbildung.
 */
describe('Queue-Haertung', () => {
  // Eigener Kanal: der Kaskaden-Test weiter oben loescht den gemeinsamen.
  beforeAll(async () => {
    const created = await db.query<{ id: string }>(
      `insert into channels (twitch_user_id, twitch_login, twitch_display_name, overlay_token)
       values ('4242', 'haertung', 'Haertung', 'tok_haertung') returning id`,
    );
    channelId = created.rows[0]!.id;
    await db.query('insert into channel_settings (channel_id) values ($1)', [channelId]);
  });

  async function reset(): Promise<void> {
    await db.query('delete from queue_items where channel_id = $1', [channelId]);
  }

  it('holt einen entfernten Eintrag nicht zurueck', async () => {
    // Ehrlich gesagt: dieser Test kann die eigentliche Race Condition nicht
    // nachstellen - dafuer braeuchte es zwei gleichzeitige Transaktionen, und
    // PGlite hat nur eine Verbindung. Er sichert das beobachtbare Verhalten
    // ab (geleert bleibt geleert). Das Wettrennen selbst verhindert die
    // gemeinsame Kanalsperre, die zusaetzliche Statusbedingung im UPDATE ist
    // der zweite Riegel.
    await reset();
    const added = await enqueue({ track: 'gone', name: 'Geloescht' });
    expect(added.result).toBe('ok');

    await db.query('select sp_clear_queue($1, $2)', [channelId, 'mod']);

    const claimed = await db.query('select * from sp_claim_next($1)', [channelId]);
    expect(claimed.rows).toHaveLength(0);

    const after = await db.query<{ status: string }>(
      'select status from queue_items where id = $1',
      [added.item_id],
    );
    expect(after.rows[0]?.status).toBe('removed');
  });

  it('gibt eine verlorene Uebergabe nach einer Stunde frei', async () => {
    // Ohne diesen Notausstieg blockiert ein einziger haengengebliebener
    // 'pushed'-Eintrag den Kanal dauerhaft: sp_claim_next bricht ab, solange
    // irgendetwas 'pushed' ist, und liefert nie wieder einen Song.
    await reset();
    const stuck = await enqueue({ track: 'stuck', name: 'Haengt' });
    const next = await enqueue({ track: 'next', name: 'Danach', user: 'u2' });

    await db.query('select * from sp_claim_next($1)', [channelId]);
    await db.query(
      `update queue_items set pushed_at = now() - interval '2 hours'
       where id = $1 and status = 'pushed'`,
      [stuck.item_id],
    );

    const claimed = await db.query<{ id: string; track_id: string }>(
      'select * from sp_claim_next($1)',
      [channelId],
    );

    expect(claimed.rows[0]?.track_id).toBe('next');
    expect(claimed.rows[0]?.id).toBe(next.item_id);

    const old = await db.query<{ status: string; removed_reason: string | null }>(
      'select status, removed_reason from queue_items where id = $1',
      [stuck.item_id],
    );
    expect(old.rows[0]?.status).toBe('skipped');
    expect(old.rows[0]?.removed_reason).toBe('push_timeout');
  });

  it('laesst eine frische Uebergabe in Ruhe', async () => {
    // Gegenprobe: der Notausstieg darf nicht bei jedem normalen Song greifen.
    await reset();
    await enqueue({ track: 'fresh', name: 'Frisch' });
    await enqueue({ track: 'zweiter', name: 'Zweiter', user: 'u2' });

    const first = await db.query('select * from sp_claim_next($1)', [channelId]);
    expect(first.rows).toHaveLength(1);

    const second = await db.query('select * from sp_claim_next($1)', [channelId]);
    expect(second.rows).toHaveLength(0);
  });

  it('vergibt beim Vorziehen echte Einzelprioritaeten', async () => {
    // Zwei Moderatoren, die gleichzeitig vorziehen, bekamen frueher dieselbe
    // Prioritaet - dann entschied die alte Reihenfolge, und einer der beiden
    // Songs lief nicht als naechster.
    await reset();
    const a = await enqueue({ track: 'a', name: 'A', user: 'u1' });
    const b = await enqueue({ track: 'b', name: 'B', user: 'u2' });

    const first = await db.query<{ priority: number }>('select * from sp_promote($1,$2)', [
      channelId,
      a.item_id,
    ]);
    const second = await db.query<{ priority: number }>('select * from sp_promote($1,$2)', [
      channelId,
      b.item_id,
    ]);

    expect(first.rows[0]!.priority).toBe(1);
    expect(second.rows[0]!.priority).toBe(2);

    const order = await db.query<{ track_id: string }>(
      `select track_id from queue_items
       where channel_id = $1 and status = 'queued'
       order by priority desc, sort_order asc`,
      [channelId],
    );
    expect(order.rows.map((row) => row.track_id)).toEqual(['b', 'a']);
  });

  it('zieht nichts vor, was einem anderen Kanal gehoert', async () => {
    await reset();
    const mine = await enqueue({ track: 'meins', name: 'Meins' });

    const other = await db.query<{ id: string }>(
      `insert into channels (twitch_user_id, twitch_login, twitch_display_name, overlay_token)
       values ('99', 'fremd', 'Fremd', 'tok_fremd') returning id`,
    );

    const result = await db.query('select * from sp_promote($1,$2)', [
      other.rows[0]!.id,
      mine.item_id,
    ]);
    expect(result.rows).toHaveLength(0);

    await db.query('delete from channels where id = $1', [other.rows[0]!.id]);
  });

  it('zieht keinen bereits uebergebenen Eintrag vor', async () => {
    await reset();
    const item = await enqueue({ track: 'schon', name: 'Schon unterwegs' });
    await db.query('select * from sp_claim_next($1)', [channelId]);

    const result = await db.query('select * from sp_promote($1,$2)', [channelId, item.item_id]);
    expect(result.rows).toHaveLength(0);
  });
});

/**
 * Gemeinsame Song-Requests (Koop).
 *
 * Die drei Zusagen an den Nutzer sind hier Eigenschaften der Datenbank und
 * nicht der Oberflaeche: standardmaessig aus, nur mit beidseitiger Zustimmung,
 * und Abschalten wirkt sofort fuer beide.
 */
describe('Koop-Sitzungen', () => {
  let a: string;
  let b: string;
  let c: string;

  async function channel(login: string): Promise<string> {
    const row = await db.query<{ id: string }>(
      `insert into channels (twitch_user_id, twitch_login, twitch_display_name, overlay_token)
       values ($1, $2, $2, $3) returning id`,
      [`id_${login}`, login, `tok_${login}`],
    );
    const id = row.rows[0]!.id;
    await db.query('insert into channel_settings (channel_id) values ($1)', [id]);
    return id;
  }

  beforeAll(async () => {
    a = await channel('koop_a');
    b = await channel('koop_b');
    c = await channel('koop_c');
  });

  async function reset(): Promise<void> {
    await db.query('delete from coop_sessions');
  }

  const partnerOf = async (channelId: string) =>
    (await db.query<{ sp_coop_partner: string | null }>('select sp_coop_partner($1)', [channelId]))
      .rows[0]!.sp_coop_partner;

  it('ist ohne Einladung aus', async () => {
    await reset();
    expect(await partnerOf(a)).toBeNull();
    expect(await partnerOf(b)).toBeNull();
  });

  it('spiegelt noch nicht, solange nur einer zugestimmt hat', async () => {
    // Der Kern der Zusage "beide muessen zustimmen": eine Einladung allein
    // darf noch nichts bewirken.
    await reset();
    await db.query('select * from sp_coop_invite($1,$2)', [a, b]);

    expect(await partnerOf(a)).toBeNull();
    expect(await partnerOf(b)).toBeNull();
  });

  it('laeuft, sobald die Gegenseite zustimmt', async () => {
    await reset();
    await db.query('select * from sp_coop_invite($1,$2)', [a, b]);
    await db.query('select * from sp_coop_respond($1,$2)', [b, true]);

    expect(await partnerOf(a)).toBe(b);
    expect(await partnerOf(b)).toBe(a);
  });

  it('legt das Paar unabhaengig von der Richtung gleich ab', async () => {
    // Ohne sortierte Ablage waeren A-B und B-A zwei verschiedene Paare und
    // die Eindeutigkeit waere nicht erzwingbar.
    await reset();
    await db.query('select * from sp_coop_invite($1,$2)', [b, a]);

    const rows = await db.query<{ channel_low: string; channel_high: string }>(
      'select channel_low, channel_high from coop_sessions',
    );
    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0]!.channel_low < rows.rows[0]!.channel_high).toBe(true);
  });

  it('beendet fuer BEIDE, wenn einer abschaltet', async () => {
    await reset();
    await db.query('select * from sp_coop_invite($1,$2)', [a, b]);
    await db.query('select * from sp_coop_respond($1,$2)', [b, true]);

    await db.query('select sp_coop_end($1)', [b]);

    expect(await partnerOf(a)).toBeNull();
    expect(await partnerOf(b)).toBeNull();
  });

  it('behandelt Ablehnen wie Beenden', async () => {
    await reset();
    await db.query('select * from sp_coop_invite($1,$2)', [a, b]);
    await db.query('select * from sp_coop_respond($1,$2)', [b, false]);

    const row = await db.query<{ status: string }>('select status from coop_sessions');
    expect(row.rows[0]!.status).toBe('ended');
    expect(await partnerOf(a)).toBeNull();
  });

  it('laesst keine zweite Kopplung zu, solange eine laeuft', async () => {
    await reset();
    await db.query('select * from sp_coop_invite($1,$2)', [a, b]);
    await db.query('select * from sp_coop_respond($1,$2)', [b, true]);

    const second = await db.query('select * from sp_coop_invite($1,$2)', [a, c]);
    expect(second.rows).toHaveLength(0);
    expect(await partnerOf(a)).toBe(b);
  });

  it('erlaubt eine neue Kopplung nach dem Beenden', async () => {
    await reset();
    await db.query('select * from sp_coop_invite($1,$2)', [a, b]);
    await db.query('select * from sp_coop_respond($1,$2)', [b, true]);
    await db.query('select sp_coop_end($1)', [a]);

    await db.query('select * from sp_coop_invite($1,$2)', [a, c]);
    await db.query('select * from sp_coop_respond($1,$2)', [c, true]);

    expect(await partnerOf(a)).toBe(c);
  });

  it('haelt pro Paar genau eine Zeile, auch nach mehreren Runden', async () => {
    await reset();
    for (let round = 0; round < 3; round += 1) {
      await db.query('select * from sp_coop_invite($1,$2)', [a, b]);
      await db.query('select * from sp_coop_respond($1,$2)', [b, true]);
      await db.query('select sp_coop_end($1)', [a]);
    }

    const rows = await db.query('select id from coop_sessions');
    expect(rows.rows).toHaveLength(1);
  });

  it('koppelt keinen Kanal mit sich selbst', async () => {
    await reset();
    const result = await db.query('select * from sp_coop_invite($1,$1)', [a]);
    expect(result.rows).toHaveLength(0);
    expect(await partnerOf(a)).toBeNull();
  });

  it('hoert nach zwoelf Stunden von selbst auf zu spiegeln', async () => {
    // Notbremse gegen eine Kopplung, die unbemerkt weiterlaeuft, weil das
    // Streamende verlorenging.
    await reset();
    await db.query('select * from sp_coop_invite($1,$2)', [a, b]);
    await db.query('select * from sp_coop_respond($1,$2)', [b, true]);
    expect(await partnerOf(a)).toBe(b);

    await db.query("update coop_sessions set activated_at = now() - interval '13 hours'");
    expect(await partnerOf(a)).toBeNull();

    await db.query('select sp_cleanup()');
    const row = await db.query<{ status: string }>('select status from coop_sessions');
    expect(row.rows[0]!.status).toBe('ended');
  });

  it('verschwindet mit dem Kanal', async () => {
    await reset();
    const temp = await channel('koop_temp');
    await db.query('select * from sp_coop_invite($1,$2)', [a, temp]);

    await db.query('delete from channels where id = $1', [temp]);

    const rows = await db.query('select id from coop_sessions');
    expect(rows.rows).toHaveLength(0);
  });
});

/**
 * "Song-Requests aus" darf die Wiedergabe nicht anhalten.
 *
 * Realer Vorfall: Mitten im Stream wurden die Requests abgeschaltet. Damit
 * hoerte auch die Musik auf - die bereits eingereihten Songs wurden nie mehr
 * an Spotify uebergeben, und der Cron liess den Kanal ganz aus. Fuer den
 * Streamer sah das so aus, als waere der Bot ausgefallen.
 *
 * Der Schalter heisst "Song-Requests aktiv" und soll genau das bedeuten:
 * keine NEUEN Wuensche. Was schon in der Warteschlange steht, gehoert
 * abgespielt.
 */
describe('Abgeschaltete Requests halten die Queue nicht an', () => {
  let channelId2: string;

  beforeAll(async () => {
    const created = await db.query<{ id: string }>(
      `insert into channels (twitch_user_id, twitch_login, twitch_display_name, overlay_token,
                             spotify_refresh_token_enc)
       values ('7001', 'pauseprobe', 'Pauseprobe', 'tok_pauseprobe', 'x') returning id`,
    );
    channelId2 = created.rows[0]!.id;
    await db.query('insert into channel_settings (channel_id) values ($1)', [channelId2]);
  });

  const dueIds = async (): Promise<string[]> => {
    const result = await db.query<{ sp_due_for_sync: string }>('select * from sp_due_for_sync(50)');
    return result.rows.map((row) => row.sp_due_for_sync);
  };

  it('nimmt einen Kanal mit wartenden Songs auch dann mit, wenn Requests aus sind', async () => {
    await db.query('delete from queue_items where channel_id = $1', [channelId2]);
    await db.query('update channel_settings set enabled = false where channel_id = $1', [channelId2]);
    await db.query(
      `insert into queue_items (channel_id, track_id, track_uri, track_name, artist_names,
                                duration_ms, source, status, sort_order)
       values ($1, 't1', 'spotify:track:t1', 'Wartet', 'Interpret', 200000, 'chat', 'queued', 1)`,
      [channelId2],
    );

    expect(await dueIds()).toContain(channelId2);
  });

  it('gibt den wartenden Song auch bei abgeschalteten Requests frei', async () => {
    const claimed = await db.query<{ track_id: string }>('select * from sp_claim_next($1)', [
      channelId2,
    ]);
    expect(claimed.rows[0]?.track_id).toBe('t1');
  });

  it('laesst einen Kanal ohne Arbeit weiterhin aus', async () => {
    // Die Sparsamkeit bleibt: nur Kanaele, bei denen es etwas zu tun gibt.
    await db.query('delete from queue_items where channel_id = $1', [channelId2]);
    await db.query('delete from now_playing where channel_id = $1', [channelId2]);

    expect(await dueIds()).not.toContain(channelId2);
  });

  it('laesst einen Kanal ohne Spotify weiterhin aus', async () => {
    await db.query('update channels set spotify_refresh_token_enc = null where id = $1', [
      channelId2,
    ]);
    await db.query(
      `insert into queue_items (channel_id, track_id, track_uri, track_name, artist_names,
                                duration_ms, source, status, sort_order)
       values ($1, 't2', 'spotify:track:t2', 'Ohne Spotify', 'Interpret', 200000, 'chat', 'queued', 2)`,
      [channelId2],
    );

    expect(await dueIds()).not.toContain(channelId2);
  });
});

/**
 * Annahmen, auf die sich zwei Abfragen im Anwendungscode verlassen.
 *
 * Beide laufen dort ueber supabase-js und lassen sich hier nicht woertlich
 * ausfuehren. Geprueft wird deshalb das SQL, das dahintersteht - gegen echtes
 * Postgres, weil es um dessen Sortierung und dessen Bedingungen geht.
 */
describe('Abfragen des Player-Abgleichs und der Sperrliste', () => {
  let channelId3: string;

  beforeAll(async () => {
    const created = await db.query<{ id: string }>(
      `insert into channels (twitch_user_id, twitch_login, twitch_display_name, overlay_token)
       values ('7002', 'abgleich', 'Abgleich', 'tok_abgleich') returning id`,
    );
    channelId3 = created.rows[0]!.id;
    await db.query('insert into channel_settings (channel_id) values ($1)', [channelId3]);
  });

  async function insertItem(track: string, status: string, priority: number, sort: number) {
    const result = await db.query<{ id: string }>(
      `insert into queue_items (channel_id, track_id, track_uri, track_name, artist_names,
                                duration_ms, source, status, sort_order, priority, pushed_at)
       values ($1, $2, $3, $4, 'Interpret', 200000, 'chat', $5, $6, $7,
               case when $5 = 'pushed' then now() else null end)
       returning id`,
      [channelId3, track, `spotify:track:${track}`, track, status, sort, priority],
    );
    return result.rows[0]!.id;
  }

  /** Dasselbe wie readHandoverState in src/lib/db/queue.ts. */
  async function handover() {
    const result = await db.query<{ track_id: string; status: string }>(
      `select track_id, status from queue_items
       where channel_id = $1 and status in ('queued', 'pushed')
       order by status asc, priority desc, sort_order asc
       limit 2`,
      [channelId3],
    );
    return result.rows;
  }

  it('liefert den uebergebenen Song zuerst - auch hinter vorgezogenen Wuenschen', async () => {
    // Der uebergebene Song hat die niedrigste Prioritaet und die hoechste
    // Sortierzahl. Nach Prioritaet sortiert staende er ganz hinten und fiele
    // aus dem Limit - dann saehe der Abgleich "nichts uebergeben" und schoebe
    // einen zweiten Song zu Spotify.
    await db.query('delete from queue_items where channel_id = $1', [channelId3]);
    await insertItem('vorgezogen-1', 'queued', 10, 1);
    await insertItem('vorgezogen-2', 'queued', 10, 2);
    await insertItem('vorgezogen-3', 'queued', 5, 3);
    await insertItem('bei-spotify', 'pushed', 0, 99);

    const rows = await handover();

    expect(rows[0]).toEqual({ track_id: 'bei-spotify', status: 'pushed' });
    expect(rows[1]).toEqual({ track_id: 'vorgezogen-1', status: 'queued' });
  });

  it('zeigt ohne uebergebenen Song, ob etwas wartet', async () => {
    await db.query('delete from queue_items where channel_id = $1', [channelId3]);
    expect(await handover()).toEqual([]);

    await insertItem('wartet', 'queued', 0, 1);
    expect(await handover()).toEqual([{ track_id: 'wartet', status: 'queued' }]);
  });

  it('beachtet abgeschlossene Eintraege nicht', async () => {
    await db.query('delete from queue_items where channel_id = $1', [channelId3]);
    await insertItem('lief', 'played', 0, 1);
    await insertItem('laeuft', 'playing', 0, 2);
    await insertItem('entfernt', 'removed', 0, 3);

    expect(await handover()).toEqual([]);
  });

  it('nimmt beim Aufraeumen nach einer Sperre nur wartende Wuensche heraus', async () => {
    // Dasselbe wie removeQueuedItems: die Bedingung auf 'queued' steht im
    // UPDATE. Ein bereits uebergebener Song darf nicht als entfernt gelten -
    // er spielt trotzdem, und die Buchhaltung wuerde luegen.
    await db.query('delete from queue_items where channel_id = $1', [channelId3]);
    const queued = await insertItem('gesperrt', 'queued', 0, 1);
    const pushed = await insertItem('gesperrt', 'pushed', 0, 2);
    const other = await insertItem('anderer', 'queued', 0, 3);

    const removed = await db.query<{ id: string }>(
      `update queue_items
       set status = 'removed', removed_at = now(), finished_at = now(), removed_reason = 'blocked'
       where channel_id = $1 and status = 'queued' and id = any($2::uuid[])
       returning id`,
      [channelId3, [queued, pushed]],
    );

    expect(removed.rows.map((row) => row.id)).toEqual([queued]);

    const after = await db.query<{ id: string; status: string; removed_reason: string | null }>(
      'select id, status, removed_reason from queue_items where channel_id = $1 order by sort_order',
      [channelId3],
    );
    expect(after.rows).toEqual([
      { id: queued, status: 'removed', removed_reason: 'blocked' },
      { id: pushed, status: 'pushed', removed_reason: null },
      { id: other, status: 'queued', removed_reason: null },
    ]);
  });

  it('nimmt Song- und Interpreten-Schluessel in die Sperrliste auf, ohne sie zu doppeln', async () => {
    // Neue Sperren speichern Titel und Interpret statt einer Spotify-ID
    // ("song:titel|interpret"). Dieselbe Sperre ein zweites Mal anzulegen darf
    // weder scheitern noch eine zweite Zeile erzeugen.
    const insert = `insert into blocklist (channel_id, kind, value, label)
                    values ($1, $2, $3, $4)
                    on conflict (channel_id, kind, value) do update set label = excluded.label`;

    await db.query(insert, [channelId3, 'track', 'song:deepthroat|cupcakke', 'Deepthroat – CupcakKe']);
    await db.query(insert, [channelId3, 'track', 'song:deepthroat|cupcakke', 'Deepthroat – CupcakKe']);
    await db.query(insert, [channelId3, 'artist', 'artist:tyler the creator', 'Tyler, The Creator']);

    const rows = await db.query<{ kind: string; value: string }>(
      'select kind, value from blocklist where channel_id = $1 order by kind, value',
      [channelId3],
    );

    expect(rows.rows).toEqual([
      { kind: 'artist', value: 'artist:tyler the creator' },
      { kind: 'track', value: 'song:deepthroat|cupcakke' },
    ]);
  });
});
