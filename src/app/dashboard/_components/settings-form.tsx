import { saveSettingsAction } from '@/app/dashboard/actions';
import { SubmitButton } from '@/app/dashboard/_components/client-bits';
import type { CustomReward } from '@/lib/twitch/helix';
import type { SettingsRow } from '@/lib/db/types';
import { ALLOWED_PREFIXES } from '@/lib/twitch/config';

type NumberFieldProps = {
  name: keyof SettingsRow;
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  suffix?: string;
};

function NumberField({ name, label, hint, value, min, max, suffix }: NumberFieldProps) {
  return (
    <div className="field">
      <label htmlFor={String(name)}>
        {label}
        {suffix ? <span style={{ color: 'var(--color-ink-4)' }}> ({suffix})</span> : null}
      </label>
      <input
        id={String(name)}
        name={String(name)}
        type="number"
        defaultValue={value}
        min={min}
        max={max}
        step={1}
      />
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}

function Toggle({
  name,
  label,
  checked,
  hint,
}: {
  name: keyof SettingsRow;
  label: string;
  checked: boolean;
  hint?: string;
}) {
  return (
    <div className="field">
      <label className="switch-row" htmlFor={String(name)}>
        <input id={String(name)} name={String(name)} type="checkbox" defaultChecked={checked} />
        {label}
      </label>
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset style={{ border: 0, margin: 0, padding: 0 }}>
      <legend className="eyebrow" style={{ marginBottom: '0.7rem' }}>
        {title}
      </legend>
      <div className="form-grid">{children}</div>
    </fieldset>
  );
}

export function SettingsForm({
  settings,
  rewards,
  hasBotAccount,
  botName,
}: {
  settings: SettingsRow;
  rewards: CustomReward[];
  hasBotAccount: boolean;
  /** Anzeigename des Bot-Accounts, falls verbunden. */
  botName?: string | null;
}) {
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <p className="eyebrow">Regeln</p>
          <h2>Einstellungen</h2>
        </div>
      </div>

      <form action={saveSettingsAction} className="panel-body" style={{ display: 'grid', gap: '1.6rem' }}>
        <Section title="Grundlagen">
          <Toggle name="enabled" label="Song-Requests aktiv" checked={settings.enabled} />

          <div className="field">
            <label htmlFor="language">Sprache der Chat-Antworten</label>
            <select id="language" name="language" defaultValue={settings.language}>
              <option value="de">Deutsch</option>
              <option value="en">English</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="command_prefix">Command-Prefix</label>
            <select id="command_prefix" name="command_prefix" defaultValue={settings.command_prefix}>
              {ALLOWED_PREFIXES.map((prefix) => (
                <option key={prefix} value={prefix}>
                  {prefix}sr
                </option>
              ))}
            </select>
            <span className="hint">Nur diese Zeichen sind erlaubt – der Webhook filtert danach.</span>
          </div>

          <div className="field">
            <label htmlFor="reply_mode">Chat-Antworten</label>
            <select id="reply_mode" name="reply_mode" defaultValue={settings.reply_mode}>
              <option value="chat">im Chat antworten</option>
              <option value="silent">still (nur Overlay)</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="sender_identity">Absender</label>
            <select id="sender_identity" name="sender_identity" defaultValue={settings.sender_identity}>
              <option value="bot" disabled={!hasBotAccount}>
                {hasBotAccount
                  ? `${botName ?? 'Bot-Account'} (Standard)`
                  : 'Bot-Account (noch keiner verbunden)'}
              </option>
              <option value="broadcaster">mein eigener Account</option>
            </select>
            <span className="hint">
              {hasBotAccount
                ? 'Antworten kommen vom Bot. Auf „mein eigener Account“ umgestellt, sieht es im Chat so aus, als würdest du selbst die Songtitel posten.'
                : 'Solange kein Bot verbunden ist, antwortet SongPilot unter deinem eigenen Namen.'}
            </span>
          </div>
        </Section>

        <Section title="Limits">
          <NumberField
            name="max_requests_per_user"
            label="Requests pro Zuschauer"
            value={settings.max_requests_per_user}
            min={0}
            max={50}
            hint="0 = unbegrenzt"
          />
          <NumberField
            name="sub_bonus_requests"
            label="Bonus für Subs/VIPs"
            value={settings.sub_bonus_requests}
            min={0}
            max={50}
            hint="wird auf das Limit addiert"
          />
          <NumberField
            name="max_queue_length"
            label="Maximale Queue-Länge"
            value={settings.max_queue_length}
            min={0}
            max={500}
            hint="0 = unbegrenzt"
          />
          <NumberField
            name="cooldown_seconds"
            label="Cooldown"
            suffix="Sekunden"
            value={settings.cooldown_seconds}
            min={0}
            max={3600}
          />
          <NumberField
            name="max_song_seconds"
            label="Maximale Songlänge"
            suffix="Sekunden"
            value={settings.max_song_seconds}
            min={30}
            max={3600}
          />
          <NumberField
            name="min_song_seconds"
            label="Minimale Songlänge"
            suffix="Sekunden"
            value={settings.min_song_seconds}
            min={0}
            max={3600}
            hint="filtert Meme-Schnipsel"
          />
          <NumberField
            name="duplicate_window_minutes"
            label="Duplikat-Sperre"
            suffix="Minuten"
            value={settings.duplicate_window_minutes}
            min={0}
            max={10080}
            hint="0 = Duplikate erlaubt"
          />
          <Toggle
            name="allow_explicit"
            label="Explicit-Songs erlauben"
            checked={settings.allow_explicit}
          />
        </Section>

        <Section title="Zugang">
          <div className="field">
            <label htmlFor="min_role">Wer darf wünschen?</label>
            <select id="min_role" name="min_role" defaultValue={settings.min_role}>
              <option value="viewer">alle</option>
              <option value="subscriber">nur Subs</option>
              <option value="vip">nur VIPs und Mods</option>
              <option value="moderator">nur Mods</option>
            </select>
          </div>

          <Toggle
            name="offline_requests"
            label="Requests auch offline erlauben"
            checked={settings.offline_requests}
            hint="aus = nur während des Streams"
          />

          <Toggle
            name="vote_skip_enabled"
            label="Vote-Skip erlauben"
            checked={settings.vote_skip_enabled}
          />

          <NumberField
            name="vote_skip_votes"
            label="Stimmen für Skip"
            value={settings.vote_skip_votes}
            min={1}
            max={1000}
          />

          <Toggle
            name="allow_volume_command"
            label="!volume für Mods erlauben"
            checked={settings.allow_volume_command}
          />
        </Section>

        <Section title="Wiedergabe">
          <div className="field">
            <label htmlFor="queue_mode">Queue-Modus</label>
            <select id="queue_mode" name="queue_mode" defaultValue={settings.queue_mode}>
              <option value="managed">verwaltet (empfohlen)</option>
              <option value="direct">direkt an Spotify</option>
            </select>
            <span className="hint">
              Verwaltet: Reihenfolge liegt bei uns, Entfernen und Vorziehen funktionieren.
              Direkt: jeder Wunsch geht sofort in die Spotify-Queue – dort aber nicht mehr änderbar.
            </span>
          </div>

          <NumberField
            name="push_lead_seconds"
            label="Vorlauf vor Songende"
            suffix="Sekunden"
            value={settings.push_lead_seconds}
            min={5}
            max={120}
            hint="wann der nächste Song an Spotify übergeben wird"
          />

        </Section>

        <Section title="Channel Points">
          <Toggle
            name="channel_points_enabled"
            label="Einlösungen als Song-Request"
            checked={settings.channel_points_enabled}
            hint="Punkte werden zurückgegeben, wenn der Wunsch abgelehnt wird."
          />

          <div className="field">
            <label htmlFor="channel_points_reward_id">Belohnung</label>
            <select
              id="channel_points_reward_id"
              name="channel_points_reward_id"
              defaultValue={settings.channel_points_reward_id ?? ''}
            >
              <option value="">alle Belohnungen mit Text-Eingabe</option>
              {rewards.map((reward) => (
                <option key={reward.id} value={reward.id}>
                  {reward.title} ({reward.cost})
                </option>
              ))}
            </select>
            <span className="hint">
              Die Belohnung muss „Zuschauer muss Text eingeben“ aktiviert haben.
            </span>
          </div>
        </Section>

        <div>
          <SubmitButton className="btn btn--primary">Einstellungen speichern</SubmitButton>
        </div>
      </form>
    </section>
  );
}
