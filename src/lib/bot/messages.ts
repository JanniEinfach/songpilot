/**
 * Chat-Antworten in Deutsch und Englisch.
 * Pro Kanal umschaltbar (channel_settings.language).
 *
 * Platzhalter im Format {name} werden von `t()` ersetzt.
 */
export type Lang = 'de' | 'en';

const de = {
  'sr.usage': 'So gehts: {prefix}sr <Songname oder Link> – Spotify, Apple Music, YouTube, Deezer, SoundCloud und Tidal gehen alle.',
  'sr.disabled': 'Song-Requests sind gerade aus. 🚫',
  'sr.no_spotify': 'Spotify ist noch nicht verbunden – @{broadcaster} muss das im Dashboard erledigen.',
  'sr.not_live': 'Song-Requests gibts nur im Live-Stream. 😴',
  'sr.no_permission': 'Song-Requests sind aktuell nur für {role} freigegeben.',
  'sr.cooldown': '@{user}, noch {seconds}s Cooldown. ⏳',
  'sr.user_limit': '@{user}, du hast schon {limit} Song(s) in der Queue. Warte bis einer läuft. 🙂',
  'sr.queue_full': 'Die Queue ist voll ({limit} Songs). Später nochmal probieren!',
  'sr.duplicate': '"{title}" lief gerade erst oder liegt schon in der Queue. 🔁',
  'sr.too_long': '"{title}" ist {length} lang – erlaubt sind max. {max}. ✂️',
  'sr.too_short': '"{title}" ist zu kurz ({length}), min. {min}. ',
  'sr.explicit_blocked': '"{title}" ist als Explicit markiert und hier nicht erlaubt. 🔞',
  'sr.blocked_track': '"{title}" steht auf der Sperrliste. 🚫',
  'sr.blocked_artist': '{artist} steht auf der Sperrliste. 🚫',
  'sr.blocked_user': '@{user}, du darfst hier keine Songs wünschen.',
  'sr.not_found': 'Nichts gefunden für "{query}". Versuch es mit "Artist - Titel" oder einem Link.',
  'sr.unsupported_link': '{entity}-Links von {service} gehen nicht – ich brauche einen einzelnen Song. 🎵',
  'sr.unknown_service': 'Mit Links von {host} kann ich nichts anfangen. Nimm den Songnamen oder einen Link von Spotify, Apple Music, YouTube, Deezer, SoundCloud oder Tidal. 🎵',
  'sr.link_failed': 'Den {service}-Link konnte ich nicht auflösen. Versuch es mit "Artist - Titel".',
  'sr.link_not_found': '"{title}" (von {service}) habe ich hier nicht gefunden. 🤷',
  'sr.not_playable': '"{title}" ist in dieser Region nicht abspielbar. 🌍',
  'sr.added': '✅ "{title}" – {artist} ist auf Platz {position} (ca. {wait}). [@{user}]',
  'sr.added_next': '✅ "{title}" – {artist} läuft als nächstes! [@{user}]',
  'sr.no_device': 'Auf keinem Gerät läuft Spotify – @{broadcaster}, bitte Spotify starten. 🔌',
  'sr.premium_required': 'Für Song-Requests braucht der Kanal Spotify Premium. 💸',
  'sr.error': 'Da ist etwas schiefgelaufen. Bitte nochmal probieren.',

  'playlist.show': '📀 Stream-Playlist "{name}" ({count} Songs): {url}',
  'playlist.paused': '📀 "{name}" sammelt gerade nicht, bleibt aber hier: {url}',
  'playlist.none': 'Für diesen Kanal gibt es keine Stream-Playlist.',
  'playlist.created': '📀 Neue Stream-Playlist: "{name}" – {url}',
  'playlist.create_failed': 'Die Playlist konnte nicht angelegt werden. 😕',
  'playlist.on': '📀 Songwünsche landen ab jetzt wieder in "{name}".',
  'playlist.off': '📀 Sammeln pausiert. "{name}" bleibt erhalten.',

  'np.playing': '🎧 Läuft: "{title}" – {artist} ({elapsed}/{duration}){requester}',
  'np.requested_by': ' · Wunsch von @{user}',
  'np.nothing': 'Gerade läuft nichts. 🔇',
  'np.last': '⏮ Davor lief: "{title}" – {artist}',

  'queue.empty': 'Die Queue ist leer – her mit euren Wünschen! {prefix}sr <Song>',
  'queue.list': '📋 Als nächstes: {items}',
  'queue.more': ' (+{count} weitere)',

  'mysongs.none': '@{user}, du hast gerade keinen Song in der Queue.',
  'mysongs.list': '@{user}, deine Songs: {items}',

  'remove.done': '🗑 "{title}" wurde aus der Queue geworfen.',
  'remove.none': '@{user}, du hast keinen Song in der Queue, den ich entfernen könnte.',

  'skip.done': '⏭ "{title}" übersprungen.',
  'skip.nothing': 'Es läuft nichts, was ich skippen könnte.',
  'skip.vote': '🗳 Skip-Votes: {votes}/{needed} für "{title}".',
  'skip.vote_done': '⏭ Genug Votes – "{title}" übersprungen!',
  'skip.disabled': 'Vote-Skip ist deaktiviert.',
  'skip.own_only': 'Nur Mods können fremde Songs skippen.',

  // Antwort auf einen erkannten Mod-Befehl ohne die noetigen Rechte.
  // Frueher passierte hier gar nichts - von aussen nicht von einem
  // kaputten Bot zu unterscheiden.
  'perm.mod_only': '@{user}, {prefix}{command} können nur Moderatoren. 🔒',
  'perm.real_mod_only': '@{user}, {prefix}{command} dürfen nur echte Twitch-Moderatoren – Vertraute nicht. 🔒',

  // Koop: gemeinsame Song-Requests zweier Streamer.
  'coop.also_sent': '(auch bei @{partner} 🤝)',
  'coop.status_active': '🤝 Gemeinsame Requests mit @{partner} laufen – Wünsche landen in beiden Streams.',
  'coop.status_off': 'Gemeinsame Requests sind aus.',
  'coop.status_pending': '🤝 Einladung an/von @{partner} steht noch aus – beide müssen im Dashboard zustimmen.',
  'coop.ended': '🤝 Gemeinsame Requests mit @{partner} beendet – für beide.',
  'coop.ended_none': 'Es läuft gerade keine gemeinsame Sitzung.',

  'clear.done': '🧹 {count} Song(s) aus der Queue entfernt.',
  'toggle.on': '✅ Song-Requests sind jetzt AN.',
  'toggle.off': '🚫 Song-Requests sind jetzt AUS.',

  'volume.done': '🔊 Lautstärke auf {percent}%.',
  'volume.disabled': 'Der Lautstärke-Command ist deaktiviert.',
  'volume.usage': 'So gehts: {prefix}volume <0-100>',

  'play.done': '▶ Weiter gehts.',
  'pause.done': '⏸ Pausiert.',

  'block.added': '🚫 "{value}" zur Sperrliste hinzugefügt.',
  'block.added_track': '🚫 "{title}" – {artist} ist gesperrt.{removed}',
  'block.added_artist': '🚫 {artist} ist gesperrt – Songs von {artist} werden abgelehnt.{removed}',
  // Wird an die Bestaetigung gehaengt, wenn wartende Wuensche betroffen waren.
  'block.swept': ' {count}× aus der Queue genommen.',
  'block.not_found': 'Zu "{query}" habe ich keinen Song gefunden – nichts gesperrt. Ein Stichwort sperrst du mit {prefix}srblock word <Wort>.',
  'block.nothing_playing': 'Gerade läuft kein Song, den ich sperren könnte. Mit Namen geht es so: {prefix}srblock <Song>',
  'block.removed': '✅ "{value}" von der Sperrliste entfernt.',
  'block.usage': 'So gehts: {prefix}srblock <Song oder Link> · {prefix}srblock artist <Name> · {prefix}srblock user <Name> · {prefix}srblock word <Wort> · {prefix}srblock song sperrt, was gerade läuft.',
  'block.none': '"{value}" stand nicht auf der Sperrliste.',
  'unblock.usage': 'So gehts: {prefix}srunblock <Song, Interpret, Zuschauer oder Wort> – so, wie es auf der Sperrliste steht.',
  'unblock.ambiguous': 'Da passen mehrere Einträge: {items}. Bitte genauer angeben.',

  'trust.usage': 'So gehts: {prefix}srtrust <name> – der/die darf danach die Mod-Befehle nutzen.',
  'trust.added': '🤝 @{user} darf jetzt die Mod-Befehle von SongPilot nutzen.',
  'trust.already': '@{user} ist bereits freigeschaltet.',
  'trust.removed': '@{user} ist nicht mehr freigeschaltet.',
  'trust.not_listed': '@{user} war gar nicht freigeschaltet.',
  'trust.not_found': 'Den Twitch-Account "{user}" gibt es nicht.',
  'trust.is_mod': '@{user} ist ohnehin Moderator – die Freischaltung ändert daran nichts.',
  'trust.list': '🤝 Freigeschaltet: {names}',
  'trust.list_empty': 'Es ist niemand zusätzlich freigeschaltet.',

  'limit.done': '⚙ Limit gesetzt: {key} = {value}.',
  'limit.usage': 'So gehts: {prefix}srlimit user|queue|cooldown|length|duplicate|votes <Zahl>',

  'help.viewer': '🎵 {prefix}sr <Song> · {prefix}song · {prefix}queue · {prefix}playlist · {prefix}mysongs · {prefix}wrongsong{voteskip}',
  'help.mod': '🛠 Mods: {prefix}skip · {prefix}sron/{prefix}sroff · {prefix}clearqueue · {prefix}srblock · {prefix}srlimit · {prefix}playlistneu',

  'generic.no_permission': 'Dafür fehlen dir die Rechte. 🔒',
  'generic.unknown': 'Unbekannter Befehl. Probier {prefix}srhelp',

  'role.viewer': 'alle',
  'role.follower': 'Follower',
  'role.subscriber': 'Subs',
  'role.vip': 'VIPs',
  'role.moderator': 'Mods',
} as const;

export type MessageKey = keyof typeof de;

const en: Record<MessageKey, string> = {
  'sr.usage': 'Usage: {prefix}sr <song name or link> – Spotify, Apple Music, YouTube, Deezer, SoundCloud and Tidal all work.',
  'sr.disabled': 'Song requests are currently off. 🚫',
  'sr.no_spotify': 'Spotify is not connected yet – @{broadcaster} needs to link it in the dashboard.',
  'sr.not_live': 'Song requests only work while live. 😴',
  'sr.no_permission': 'Song requests are limited to {role} right now.',
  'sr.cooldown': '@{user}, {seconds}s cooldown left. ⏳',
  'sr.user_limit': '@{user}, you already have {limit} song(s) queued. Wait for one to play. 🙂',
  'sr.queue_full': 'The queue is full ({limit} songs). Try again later!',
  'sr.duplicate': '"{title}" just played or is already queued. 🔁',
  'sr.too_long': '"{title}" is {length} long – max allowed is {max}. ✂️',
  'sr.too_short': '"{title}" is too short ({length}), min is {min}.',
  'sr.explicit_blocked': '"{title}" is flagged explicit and not allowed here. 🔞',
  'sr.blocked_track': '"{title}" is on the block list. 🚫',
  'sr.blocked_artist': '{artist} is on the block list. 🚫',
  'sr.blocked_user': '@{user}, you are not allowed to request songs here.',
  'sr.not_found': 'No results for "{query}". Try "Artist - Title" or a link.',
  'sr.unsupported_link': '{entity} links from {service} do not work – I need a single song. 🎵',
  'sr.unknown_service': 'I cannot do anything with links from {host}. Use the song name or a link from Spotify, Apple Music, YouTube, Deezer, SoundCloud or Tidal. 🎵',
  'sr.link_failed': 'Could not resolve that {service} link. Try "Artist - Title" instead.',
  'sr.link_not_found': '"{title}" (from {service}) was not found here. 🤷',
  'sr.not_playable': '"{title}" is not playable in this region. 🌍',
  'sr.added': '✅ "{title}" – {artist} is #{position} in the queue (~{wait}). [@{user}]',
  'sr.added_next': '✅ "{title}" – {artist} is up next! [@{user}]',
  'sr.no_device': 'No active Spotify device – @{broadcaster}, please start Spotify. 🔌',
  'sr.premium_required': 'Song requests need Spotify Premium on the channel. 💸',
  'sr.error': 'Something went wrong. Please try again.',

  'playlist.show': '📀 Stream playlist "{name}" ({count} songs): {url}',
  'playlist.paused': '📀 "{name}" is not collecting right now, but here it is: {url}',
  'playlist.none': 'This channel has no stream playlist.',
  'playlist.created': '📀 New stream playlist: "{name}" – {url}',
  'playlist.create_failed': 'Could not create the playlist. 😕',
  'playlist.on': '📀 Song requests go into "{name}" again.',
  'playlist.off': '📀 Collecting paused. "{name}" stays as it is.',

  'np.playing': '🎧 Now playing: "{title}" – {artist} ({elapsed}/{duration}){requester}',
  'np.requested_by': ' · requested by @{user}',
  'np.nothing': 'Nothing is playing right now. 🔇',
  'np.last': '⏮ Previously: "{title}" – {artist}',

  'queue.empty': 'The queue is empty – hit me with {prefix}sr <song>',
  'queue.list': '📋 Up next: {items}',
  'queue.more': ' (+{count} more)',

  'mysongs.none': '@{user}, you have no songs in the queue.',
  'mysongs.list': '@{user}, your songs: {items}',

  'remove.done': '🗑 Removed "{title}" from the queue.',
  'remove.none': '@{user}, nothing of yours in the queue to remove.',

  'skip.done': '⏭ Skipped "{title}".',
  'skip.nothing': 'Nothing playing that I could skip.',
  'skip.vote': '🗳 Skip votes: {votes}/{needed} for "{title}".',
  'skip.vote_done': '⏭ Enough votes – skipped "{title}"!',
  'skip.disabled': 'Vote skip is disabled.',
  'skip.own_only': 'Only mods can skip other peoples songs.',

  'perm.mod_only': '@{user}, {prefix}{command} is moderators only. 🔒',
  'perm.real_mod_only': '@{user}, {prefix}{command} is limited to real Twitch moderators – trusted users excluded. 🔒',

  'coop.also_sent': '(also sent to @{partner} 🤝)',
  'coop.status_active': '🤝 Shared requests with @{partner} are live – songs land in both streams.',
  'coop.status_off': 'Shared requests are off.',
  'coop.status_pending': '🤝 Invitation with @{partner} is still pending – both have to agree in the dashboard.',
  'coop.ended': '🤝 Shared requests with @{partner} ended – for both.',
  'coop.ended_none': 'No shared session is running.',

  'clear.done': '🧹 Removed {count} song(s) from the queue.',
  'toggle.on': '✅ Song requests are now ON.',
  'toggle.off': '🚫 Song requests are now OFF.',

  'volume.done': '🔊 Volume set to {percent}%.',
  'volume.disabled': 'The volume command is disabled.',
  'volume.usage': 'Usage: {prefix}volume <0-100>',

  'play.done': '▶ Resumed.',
  'pause.done': '⏸ Paused.',

  'block.added': '🚫 Added "{value}" to the block list.',
  'block.added_track': '🚫 "{title}" – {artist} is blocked.{removed}',
  'block.added_artist': '🚫 {artist} is blocked – songs by {artist} will be rejected.{removed}',
  'block.swept': ' Removed {count}× from the queue.',
  'block.not_found': 'Found no song for "{query}" – nothing blocked. Block a keyword with {prefix}srblock word <word>.',
  'block.nothing_playing': 'No song is playing that I could block. By name it works like this: {prefix}srblock <song>',
  'block.removed': '✅ Removed "{value}" from the block list.',
  'block.usage': 'Usage: {prefix}srblock <song or link> · {prefix}srblock artist <name> · {prefix}srblock user <name> · {prefix}srblock word <word> · {prefix}srblock song blocks what is playing.',
  'block.none': '"{value}" was not on the block list.',
  'unblock.usage': 'Usage: {prefix}srunblock <song, artist, viewer or word> – as it appears on the block list.',
  'unblock.ambiguous': 'Several entries match: {items}. Please be more specific.',

  'trust.usage': 'Usage: {prefix}srtrust <name> – they can then use the mod commands.',
  'trust.added': '🤝 @{user} can now use the SongPilot mod commands.',
  'trust.already': '@{user} is already trusted.',
  'trust.removed': '@{user} is no longer trusted.',
  'trust.not_listed': '@{user} was not trusted anyway.',
  'trust.not_found': 'There is no Twitch account called "{user}".',
  'trust.is_mod': '@{user} is a moderator anyway – trusting changes nothing.',
  'trust.list': '🤝 Trusted: {names}',
  'trust.list_empty': 'Nobody is additionally trusted.',

  'limit.done': '⚙ Limit updated: {key} = {value}.',
  'limit.usage': 'Usage: {prefix}srlimit user|queue|cooldown|length|duplicate|votes <number>',

  'help.viewer': '🎵 {prefix}sr <song> · {prefix}song · {prefix}queue · {prefix}playlist · {prefix}mysongs · {prefix}wrongsong{voteskip}',
  'help.mod': '🛠 Mods: {prefix}skip · {prefix}sron/{prefix}sroff · {prefix}clearqueue · {prefix}srblock · {prefix}srlimit · {prefix}playlistneu',

  'generic.no_permission': 'You do not have permission for that. 🔒',
  'generic.unknown': 'Unknown command. Try {prefix}srhelp',

  'role.viewer': 'everyone',
  'role.follower': 'followers',
  'role.subscriber': 'subs',
  'role.vip': 'VIPs',
  'role.moderator': 'mods',
};

const dictionaries: Record<Lang, Record<MessageKey, string>> = { de, en };

export type Vars = Record<string, string | number | undefined>;

/** Uebersetzt und ersetzt Platzhalter. Fehlende Variablen werden geleert. */
export function t(lang: Lang, key: MessageKey, vars: Vars = {}): string {
  const template = dictionaries[lang]?.[key] ?? dictionaries.de[key] ?? key;

  return template.replace(/\{(\w+)\}/g, (_match, name: string) => {
    const value = vars[name];
    return value === undefined || value === null ? '' : String(value);
  });
}

/** Bindet die Sprache einmal, damit Commands nur noch `tr(key, vars)` rufen. */
export function translator(lang: Lang) {
  return (key: MessageKey, vars: Vars = {}) => t(lang, key, vars);
}

export type Translator = ReturnType<typeof translator>;

export function normalizeLang(value: string | null | undefined): Lang {
  return value === 'en' ? 'en' : 'de';
}
