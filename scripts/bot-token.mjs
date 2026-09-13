#!/usr/bin/env node
/**
 * Holt das Refresh-Token fuer den dedizierten Bot-Account.
 *
 *   npm run bot:token
 *
 * Danach schreibt SongPilot nicht mehr im Namen des Streamers in den Chat,
 * sondern unter dem eigenen Bot-Namen - vorausgesetzt, der Streamer stellt im
 * Dashboard den Absender auf "Bot-Account".
 *
 * WICHTIG: Beim Twitch-Login muss der BOT-Account angemeldet sein, nicht der
 * eigene. Das Skript kann das nicht pruefen - es zeigt am Ende an, fuer wen
 * das Token ausgestellt wurde. Steht dort der falsche Name: in Twitch
 * abmelden und noch einmal starten.
 *
 * Der Umweg ueber localhost ist noetig, weil Twitch ein Token nur an eine
 * vorher eingetragene Redirect-URL herausgibt. `http://localhost:8910/callback`
 * muss deshalb einmalig in der Twitch-Anwendung hinterlegt werden.
 */

import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';

import { readDeploySecrets, setProductionEnv } from './lib/vercel-env.mjs';

const PORT = 8910;
const REDIRECT = `http://localhost:${PORT}/callback`;
const SCOPES = ['user:read:chat', 'user:write:chat', 'user:bot'];
const ID_BASE = 'https://id.twitch.tv/oauth2';

const secrets = readDeploySecrets();
const clientId = secrets.TWITCH_CLIENT_ID;
const clientSecret = secrets.TWITCH_CLIENT_SECRET;

if (!clientId || !clientSecret) {
  console.error('TWITCH_CLIENT_ID / TWITCH_CLIENT_SECRET fehlen in .deploy-secrets.');
  process.exit(1);
}

const state = randomBytes(16).toString('hex');
const authorizeUrl =
  `${ID_BASE}/authorize?` +
  new URLSearchParams({
    client_id: clientId,
    redirect_uri: REDIRECT,
    response_type: 'code',
    scope: SCOPES.join(' '),
    state,
    // Erzwingt die Kontoauswahl. Ohne das nimmt Twitch stillschweigend den
    // Account, der im Browser gerade angemeldet ist - und das ist erfahrungs-
    // gemaess der eigene, nicht der Bot.
    force_verify: 'true',
  }).toString();

console.log('\n  1. Trage diese Redirect-URL in deiner Twitch-Anwendung ein:');
console.log('     https://dev.twitch.tv/console/apps\n');
console.log(`       ${REDIRECT}\n`);
console.log('  2. Melde dich im Browser bei Twitch mit dem BOT-Account an.');
console.log('  3. Oeffne diesen Link:\n');
console.log(`       ${authorizeUrl}\n`);
console.log('  Warte auf die Rueckmeldung von Twitch ...\n');

function page(title, body) {
  return `<!doctype html><meta charset="utf-8"><title>${title}</title>
<body style="font-family:system-ui;background:#12121a;color:#eee;padding:3rem;line-height:1.6">
<h1 style="font-size:1.4rem">${title}</h1><p>${body}</p></body>`;
}

const code = await new Promise((resolve, reject) => {
  const server = createServer((req, res) => {
    const url = new URL(req.url, `http://localhost:${PORT}`);
    if (url.pathname !== '/callback') {
      res.writeHead(404).end();
      return;
    }

    const error = url.searchParams.get('error_description') ?? url.searchParams.get('error');
    if (error) {
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(page('Abgebrochen', error));
      server.close();
      reject(new Error(error));
      return;
    }

    if (url.searchParams.get('state') !== state) {
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(page('Falscher State', 'Bitte noch einmal starten.'));
      server.close();
      reject(new Error('State stimmt nicht.'));
      return;
    }

    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(page('Geschafft', 'Du kannst dieses Fenster schliessen.'));
    server.close();
    resolve(url.searchParams.get('code'));
  });

  server.listen(PORT);
  setTimeout(() => {
    server.close();
    reject(new Error('Zeitueberschreitung - nichts empfangen.'));
  }, 300_000).unref();
});

const tokenResponse = await fetch(`${ID_BASE}/token`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    code,
    grant_type: 'authorization_code',
    redirect_uri: REDIRECT,
  }),
});

const tokens = await tokenResponse.json();
if (!tokens.refresh_token) {
  console.error(`Twitch gab kein Refresh-Token: ${tokens.message ?? JSON.stringify(tokens)}`);
  process.exit(1);
}

// Fuer wen gilt das Token? Der haeufigste Fehler ist, versehentlich den
// eigenen Account statt des Bots zu autorisieren.
const who = await fetch(`${ID_BASE}/validate`, {
  headers: { Authorization: `OAuth ${tokens.access_token}` },
}).then((r) => r.json());

console.log(`  Ausgestellt fuer:  ${who.login ?? 'unbekannt'}`);
console.log(`  Rechte:            ${(who.scopes ?? []).join(', ')}\n`);

const missing = SCOPES.filter((scope) => !(who.scopes ?? []).includes(scope));
if (missing.length > 0) {
  console.error(`  Es fehlen Rechte: ${missing.join(', ')}`);
  console.error('  Noch einmal starten und alle Haken stehen lassen.');
  process.exit(1);
}

if (process.argv.includes('--print')) {
  console.log('  Refresh-Token (nicht weitergeben):\n');
  console.log(`    ${tokens.refresh_token}\n`);
  process.exit(0);
}

await setProductionEnv({ BOT_TWITCH_REFRESH_TOKEN: tokens.refresh_token });

console.log('\n  Damit es greift, einmal neu deployen:');
console.log('    git commit --allow-empty -m "chore: Bot-Account" && git push');
console.log('\n  Danach im Dashboard unter Einstellungen den Absender auf');
console.log('  "Bot-Account" stellen.\n');
