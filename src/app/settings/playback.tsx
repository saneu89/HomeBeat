import { useState } from 'react';
import { Linking, Platform } from 'react-native';

import { ActionRow, ChoiceRow, Group, Row, SettingsPage, SwitchRow } from '@/components/settings/SettingsKit';
import { AudioPlayerService } from '@/services/AudioPlayerService';
import { EQ_PRESETS } from '@/services/equalizer';
import { playbackSettings, usePlaybackSettings, type LoudnessLevel, type PlaybackSettings } from '@/services/playbackSettings';
import { SLEEP_OPTIONS, usePlayerState } from '@/services/playerStore';
import type { StreamQuality } from '@/services/streams/types';
import { toast } from '@/services/toastStore';
import { errorText } from '@/utils/errorText';

import LocalMusic from '../../../modules/local-music/index';
import SystemModule from '../../../modules/system/index';

const QUALITIES: { label: string; value: StreamQuality }[] = [
  { label: 'Auto', value: 'auto' },
  { label: 'Niedrig', value: 'low' },
  { label: 'Normal', value: 'normal' },
  { label: 'Hoch', value: 'high' },
  { label: 'Beste', value: 'best' },
];
const LOUDNESS: { label: string; value: LoudnessLevel }[] = [
  { label: 'Aus', value: 'off' },
  { label: 'Leise', value: 'quiet' },
  { label: 'Normal', value: 'normal' },
  { label: 'Laut', value: 'loud' },
];

/** Wiedergabe & Sound. Überblenden fehlt, und Mono gibt es nur in Android selbst: Der Player kann beides nicht (CLAUDE.md, „Offene Punkte“). */
export default function PlaybackSettingsScreen() {
  const settings = usePlaybackSettings();
  const sleepTimer = usePlayerState((s) => s.sleepTimer);
  const [mixChanged, setMixChanged] = useState(false);

  const set = (patch: Partial<PlaybackSettings>) => {
    playbackSettings.set(patch).catch((e: unknown) => toast.show(`Speichern fehlgeschlagen: ${errorText(e)}`, 4000));
  };

  return (
    <SettingsPage title="Wiedergabe & Sound">
      <Group title="Qualität beim Hören">
        <ChoiceRow label="Im WLAN" options={QUALITIES} value={settings.wifiQuality} onChange={(wifiQuality) => set({ wifiQuality })} />
        {settings.dataSaver ? (
          <Row label="Mobilfunk" value="Niedrig" desc="Der Datensparmodus legt die Qualität fest." />
        ) : (
          <ChoiceRow label="Mobilfunk" options={QUALITIES} value={settings.mobileQuality} onChange={(mobileQuality) => set({ mobileQuality })} />
        )}
        <SwitchRow
          label="Datensparmodus"
          desc="Über Mobilfunk immer niedrige Qualität, dazu überall kleinere Cover."
          value={settings.dataSaver}
          onChange={(dataSaver) => set({ dataSaver })}
        />
        <Row desc="„Auto“ nimmt im WLAN die beste und über Mobilfunk normale Qualität. Gilt ab dem nächsten Song. „Beste“ nimmt auch verlustfreie Aufnahmen (FLAC), wenn es den Song so gibt – die sind rund zehnmal so groß." />
      </Group>
      <Group title="Klang">
        <ChoiceRow label="Lautstärke angleichen" options={LOUDNESS} value={settings.loudness} onChange={(loudness) => set({ loudness })} />
        <Row desc="Laute Songs werden leiser gespielt, damit du nicht ständig nachregeln musst. Klappt bei Songs von YouTube Music, andere Quellen nennen ihre Lautstärke nicht." />
        {SystemModule ? <ActionRow label="Equalizer" desc={(EQ_PRESETS[settings.eqPreset] ?? EQ_PRESETS.aus).label} href="/settings/equalizer" /> : null}
        {Platform.OS === 'android' ? (
          <ActionRow
            label="Mono-Ton"
            desc="Beide Seiten gleich, zum Beispiel für einen einzelnen Ohrhörer. Das stellt Android für alle Apps ein: Bedienungshilfen öffnen und nach „Mono“ suchen."
            onPress={() => Linking.sendIntent('android.settings.ACCESSIBILITY_SETTINGS').catch(() => toast.show('Die Bedienungshilfen lassen sich auf diesem Handy nicht direkt öffnen.'))}
          />
        ) : null}
      </Group>
      <Group title="Wiedergabe">
        <SwitchRow
          label="Autoplay"
          desc="Ist die Warteschlange zu Ende, geht es mit ähnlichen Songs weiter."
          value={settings.autoplay}
          onChange={(autoplay) => set({ autoplay })}
        />
        <ChoiceRow label="Sleep-Timer" options={SLEEP_OPTIONS} value={sleepTimer} onChange={AudioPlayerService.setSleepTimer} />
        <SwitchRow
          label="Anstößige Inhalte ausblenden"
          desc="Songs mit der Kennzeichnung „E“ fehlen in Suche, Alben und Entdecken. Deine Playlists und Favoriten bleiben vollständig. Nicht jede Quelle kennzeichnet solche Songs."
          value={settings.hideExplicit}
          onChange={(hideExplicit) => set({ hideExplicit })}
        />
        {/* Ohne das Modul (ältere APK) gäbe es keine Anruf-Erkennung – dann lieber gar nicht anbieten. */}
        {LocalMusic ? (
          <SwitchRow
            label="Weiterspielen, wenn andere Apps Ton abspielen"
            desc="Zum Beispiel beim Schauen von TikTok oder Instagram. Stell dort den Ton aus, sonst laufen beide gleichzeitig. Bei Anrufen pausiert die Musik trotzdem."
            value={settings.mixWithOthers}
            onChange={(mixWithOthers) => {
              setMixChanged(true);
              set({ mixWithOthers });
            }}
          />
        ) : Platform.OS === 'ios' ? null : (
          <Row desc="Diese App-Version kann noch nicht neben anderen Apps weiterspielen." />
        )}
        {mixChanged ? <Row desc="Wirkt ab dem nächsten Start der App." /> : null}
      </Group>
    </SettingsPage>
  );
}
