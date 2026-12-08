#!/usr/bin/env node
/**
 * SongPilot IRC-Worker (optional)
 * =============================================================================
 * Warum es das gibt:
 * Der Standardweg ist Twitch EventSub per Webhook - das laeuft komplett
 * serverless auf Vercel. Bei sehr grossen Kanaelen erzeugt aber JEDE
 * Chat-Nachricht einen Function-Aufruf. Dieser Worker liest den Chat
 * stattdessen ANONYM per IRC mit (dafuer braucht man kein Token) und schickt
 * nur echte Commands an die API.
 *
 * Sicherheitsdesign: der Worker sieht niemals ein OAuth-Token. Er kennt nur
 * das interne Shared Secret und die oeffentlichen Kanal-Logins. Antworten in
 * den Chat schickt weiterhin die API mit den dort verschluesselt liegenden
 * Tokens.
 *
 * Start:
 *   APP_URL=https://deine-app.vercel.app \
 *   INTERNAL_API_SECRET=... \
 *   node worker/index.mjs
 *
 * Laeuft auf jedem Always-on-Host (Fly.io, Railway, Raspberry Pi, eigener PC).
 * Keine npm-Abhaengigkeiten - nur Node >= 22 (eingebautes WebSocket).
 * =============================================================================
 */

const APP_URL = (process.env.APP_URL ?? '').replace(/\/+$/, '');
const SECRET = process.env.INTERNAL_API_SECRET ?? '';
const IRC_URL = 'wss://irc-ws.chat.twitch.tv:443';
const CHANNEL_REFRESH_MS = 5 * 60 * 1000;
const MAX_BACKOFF_MS = 60_000;

if (!APP_URL || !SECRET) {
  console.error('[worker] APP_URL und INTERNAL_API_SECRET müssen gesetzt sein.');
  process.exit(1);
}

/** login -> prefix */
let channels = new Map();
let socket = null;
let backoff = 1000;
let refreshTimer = null;
let shuttingDown = false;

const log = (level, message, extra = {}) => {
  console.log(JSON.stringify({ level, message, at: new Date().toISOString(), ...extra }));
};

// ---------------------------------------------------------------------------
// IRCv3-Tags parsen
// ---------------------------------------------------------------------------

function unescapeTagValue(value) {
  return value
    .replace(/\\s/g, ' ')
    .replace(/\\:/g, ';')
    .replace(/\\r/g, '\r')
    .replace(/\\n/g, '\n')
    .replace(/\\\\/g, '\\');
}

function parseTags(raw) {
  const tags = {};
  for (const part of raw.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) {
      tags[part] = '';
      continue;
    }
    tags[part.slice(0, index)] = unescapeTagValue(part.slice(index + 1));
  }
  return tags;
}

/** Zerlegt eine IRC-Zeile in { tags, command, params, trailing, nick }. */
function parseLine(line) {
  let rest = line;
  let tags = {};

  if (rest.startsWith('@')) {
    const end = rest.indexOf(' ');
    tags = parseTags(rest.slice(1, end));
    rest = rest.slice(end + 1);
  }

  let nick = null;
  if (rest.startsWith(':')) {
    const end = rest.indexOf(' ');
    const prefix = rest.slice(1, end);
    nick = prefix.split('!')[0] ?? null;
    rest = rest.slice(end + 1);
  }

  const trailingIndex = rest.indexOf(' :');
  let trailing = null;
  let head = rest;

  if (trailingIndex !== -1) {
    trailing = rest.slice(trailingIndex + 2);
    head = rest.slice(0, trailingIndex);
  }

  const [command, ...params] = head.split(' ');
  return { tags, command: command ?? '', params, trailing, nick };
}

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

async function fetchChannels() {
  const response = await fetch(`${APP_URL}/api/bot/channels`, {
    headers: { 'x-songpilot-secret': SECRET },
  });

  if (!response.ok) {
    throw new Error(`channels: HTTP ${response.status}`);
  }

  const body = await response.json();
  const next = new Map();
  for (const entry of body.channels ?? []) {
    if (typeof entry.login === 'string') {
      next.set(entry.login.toLowerCase(), entry.prefix || '!');
    }
  }
  return next;
}

/**
 * @param nick Login des Absenders aus dem IRC-Prefix (`:nick!nick@...`).
 *   Twitch schickt KEIN `login`-Tag mit; frueher wurde stattdessen der
 *   Anzeigename kleingeschrieben. Der weicht bei vielen Accounts vom Login ab
 *   (Sonderzeichen, asiatische Namen) - eine Zuschauer-Sperre ueber den Login
 *   griff dann nicht.
 */
async function forwardCommand(login, tags, message, nick) {
  try {
    const response = await fetch(`${APP_URL}/api/bot/command`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-songpilot-secret': SECRET,
      },
      body: JSON.stringify({
        channelLogin: login,
        broadcasterId: tags['room-id'] || undefined,
        message,
        messageId: tags.id || null,
        tags: {
          'user-id': tags['user-id'] ?? '',
          'room-id': tags['room-id'] ?? '',
          'display-name': tags['display-name'] ?? '',
          login: nick || tags['login'] || (tags['display-name'] ?? '').toLowerCase(),
          badges: tags.badges ?? '',
          mod: tags.mod ?? '0',
          vip: tags.vip ?? '0',
          subscriber: tags.subscriber ?? '0',
        },
      }),
    });

    if (!response.ok) {
      log('warn', 'forward.failed', { login, status: response.status });
    }
  } catch (error) {
    log('warn', 'forward.error', { login, error: String(error) });
  }
}

// ---------------------------------------------------------------------------
// Verbindung
// ---------------------------------------------------------------------------

function send(line) {
  if (socket && socket.readyState === 1) socket.send(line);
}

function joinAll() {
  for (const login of channels.keys()) send(`JOIN #${login}`);
}

async function syncChannels() {
  try {
    const next = await fetchChannels();

    for (const login of next.keys()) {
      if (!channels.has(login)) send(`JOIN #${login}`);
    }
    for (const login of channels.keys()) {
      if (!next.has(login)) send(`PART #${login}`);
    }

    channels = next;
    log('info', 'channels.synced', { count: channels.size });
  } catch (error) {
    log('warn', 'channels.sync.failed', { error: String(error) });
  }
}

function handleLine(line) {
  const { tags, command, params, trailing, nick } = parseLine(line);

  if (command === 'PING') {
    send(`PONG :${trailing ?? 'tmi.twitch.tv'}`);
    return;
  }

  if (command === 'RECONNECT') {
    log('info', 'irc.reconnect_requested');
    socket?.close();
    return;
  }

  if (command !== 'PRIVMSG') return;

  const channelParam = params[0] ?? '';
  const login = channelParam.replace(/^#/, '').toLowerCase();
  const prefix = channels.get(login);
  const message = trailing ?? '';

  if (!prefix || !message.startsWith(prefix)) return;

  void forwardCommand(login, tags, message, nick);
}

function connect() {
  if (shuttingDown) return;

  log('info', 'irc.connecting');
  socket = new WebSocket(IRC_URL);

  socket.addEventListener('open', () => {
    backoff = 1000;
    // Anonyme Verbindung: kein Token, nur Lesezugriff.
    send('CAP REQ :twitch.tv/tags twitch.tv/commands');
    send(`NICK justinfan${Math.floor(Math.random() * 80000) + 10000}`);
    joinAll();
    log('info', 'irc.connected', { channels: channels.size });
  });

  socket.addEventListener('message', (event) => {
    const data = typeof event.data === 'string' ? event.data : String(event.data);
    for (const line of data.split('\r\n')) {
      if (line.length > 0) handleLine(line);
    }
  });

  socket.addEventListener('close', () => {
    if (shuttingDown) return;
    log('warn', 'irc.closed', { retryInMs: backoff });
    setTimeout(connect, backoff);
    backoff = Math.min(MAX_BACKOFF_MS, backoff * 2);
  });

  socket.addEventListener('error', () => {
    // `close` folgt immer - dort wird der Retry geplant.
  });
}

async function main() {
  channels = await fetchChannels().catch((error) => {
    log('error', 'channels.initial.failed', { error: String(error) });
    return new Map();
  });

  connect();
  refreshTimer = setInterval(syncChannels, CHANNEL_REFRESH_MS);
}

const shutdown = () => {
  shuttingDown = true;
  if (refreshTimer) clearInterval(refreshTimer);
  socket?.close();
  log('info', 'worker.shutdown');
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

void main();
