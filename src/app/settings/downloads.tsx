import { Image } from 'expo-image';
import { Directory, Paths } from 'expo-file-system';
import { useState } from 'react';

import { ActionRow, ChoiceRow, Group, Row, SettingsPage, SwitchRow } from '@/components/settings/SettingsKit';
import { DownloadService, useDownloadInfos, useDownloadSettings, type DownloadSettings } from '@/services/DownloadService';
import { clearContentCache } from '@/database/cacheRepo';
import { clearLyrics } from '@/database/lyricsRepo';
import { PlayCache } from '@/services/PlayCache';
import { playbackSettings, usePlaybackSettings, type PlaybackSettings } from '@/services/playbackSettings';
import { toast } from '@/services/toastStore';
import { errorText } from '@/utils/errorText';
import { formatBytes, pluralize } from '@/utils/format';

const SPEEDS: { label: string; value: DownloadSettings['speedMBs'] }[] = [
  { label: 'Unbegrenzt', value: 0 },
  { label: '5 MB/s', value: 5 },
  { label: '2 MB/s', value: 2 },
  { label: '1 MB/s', value: 1 },
];
const LIMITS: { label: string; value: DownloadSettings['limitGB'] }[] = [
  { label: '2 GB', value: 2 },
  { label: '5 GB', value: 5 },
  { label: '10 GB', value: 10 },
  { label: '20 GB', value: 20 },
  { label: 'Unbegrenzt', value: 0 },
];
const QUALITIES: { label: string; value: DownloadSettings['quality'] }[] = [
  { label: 'Normal', value: 'normal' },
  { label: 'Hoch', value: 'high' },
  { label: 'Beste', value: 'best' },
];

const STORAGES: { label: string; value: DownloadSettings['storage'] }[] = [
  { label: 'Handy', value: 'phone' },
  { label: 'SD-Karte', value: 'sd' },
];

const CACHE_SIZES: { label: string; value: PlaybackSettings['cacheMB'] }[] = [
  { label: '256 MB', value: 256 },
  { label: '512 MB', value: 512 },
  { label: '1 GB', value: 1024 },
  { label: '2 GB', value: 2048 },
];

const cacheBytes = () => new Directory(Paths.cache).size ?? 0;

/** Downloads & Speicher: wirkt sofort auf die Warteschlange. */
export default function DownloadSettingsScreen() {
  const settings = useDownloadSettings();
  const { offlineMode, cacheMB } = usePlaybackSettings();
  const [cache, setCache] = useState(cacheBytes);
  let done = 0;
  for (const info of useDownloadInfos().values()) if (info.status === 'done') done++;

  const clearCache = async () => {
    try {
      await Promise.all([Image.clearMemoryCache(), Image.clearDiskCache(), clearContentCache(), PlayCache.clear(), clearLyrics()]);
      toast.show('Cache geleert');
    } catch (e) {
      toast.show(`Cache leeren fehlgeschlagen: ${errorText(e)}`, 4000);
    }
    setCache(cacheBytes());
  };
  const setPlayback = async (patch: Partial<PlaybackSettings>) => {
    try {
      await playbackSettings.set(patch);
      await PlayCache.trim();
    } catch (e) {
      toast.show(`Speichern fehlgeschlagen: ${errorText(e)}`, 4000);
    }
    setCache(cacheBytes());
  };
  const set = (patch: Partial<DownloadSettings>) =>
    DownloadService.setSettings({ ...settings, ...patch }).catch((e: unknown) =>
      toast.show(`Speichern fehlgeschlagen: ${errorText(e)}`, 4000),
    );

  return (
    <SettingsPage title="Downloads & Speicher">
      <Group>
        <ActionRow
          label="Offline-Downloads verwalten"
          desc={done > 0 ? `${pluralize(done, 'Song', 'Songs')} • ${formatBytes(DownloadService.usedBytes())} belegt • einzeln löschen` : 'Noch nichts heruntergeladen'}
          href="/downloads"
        />
      </Group>
      <Group>
        <SwitchRow
          label="Offline-Modus"
          desc="Suche und Wiedergabe ohne Internet: nur Downloads, zwischengespeicherte Songs und die Musik auf diesem Handy."
          value={offlineMode}
          onChange={(on) => setPlayback({ offlineMode: on })}
        />
      </Group>
      <Group title="Downloads">
        <SwitchRow
          label="Nur über WLAN herunterladen"
          desc="Bei Mobilfunk pausieren, im WLAN automatisch weiter."
          value={settings.wifiOnly}
          onChange={(wifiOnly) => set({ wifiOnly })}
        />
        <SwitchRow
          label="Favoriten automatisch offline speichern"
          desc="Jeder Song, den du mit ♡ merkst, wird heruntergeladen. Nimmst du das Herz weg, bleibt der Download."
          value={settings.favorites}
          onChange={(favorites) => set({ favorites })}
        />
        <ChoiceRow label="Download-Qualität" options={QUALITIES} value={settings.quality} onChange={(quality) => set({ quality })} />
        <ChoiceRow label="Download-Geschwindigkeit" options={SPEEDS} value={settings.speedMBs} onChange={(speedMBs) => set({ speedMBs })} />
        <ChoiceRow
          label="Gleichzeitige Downloads"
          options={[1, 2, 3, 4, 5].map((n) => ({ label: String(n), value: n }))}
          value={settings.parallel}
          onChange={(parallel) => set({ parallel })}
        />
        <Row desc="Während Musik läuft, lädt HomeBeat von YouTube immer nur einen Song auf einmal." />
        <ChoiceRow label="Speicher-Obergrenze" options={LIMITS} value={settings.limitGB} onChange={(limitGB) => set({ limitGB })} />
      </Group>
      <Group title="Speicher">
        <Row
          label="Downloads"
          value={formatBytes(DownloadService.usedBytes())}
          desc={`Frei ${settings.storage === 'sd' ? 'auf der SD-Karte' : 'auf dem Handy'}: ${formatBytes(DownloadService.freeBytes())}. Die tatsächliche Qualität hängt von der Quelle ab.`}
        />
        {settings.storage === 'sd' || DownloadService.sdCard() ? (
          <>
            <ChoiceRow label="Speicherort" options={STORAGES} value={settings.storage} onChange={(storage) => set({ storage })} />
            <Row desc="Gilt für neue Downloads, vorhandene bleiben, wo sie sind. Ohne die SD-Karte spielen die Songs darauf nur mit Internet. Löschst du HomeBeat, sind sie auch auf der Karte weg." />
          </>
        ) : null}
      </Group>
      <Group title="Cache">
        <Row label="Belegt" value={formatBytes(cache)} desc="Gehörte Songs, Cover, Liedtexte, Entdecken-Kacheln und Senderlisten." />
        <ChoiceRow label="Cache-Größe für gehörte Songs" options={CACHE_SIZES} value={cacheMB} onChange={(v) => setPlayback({ cacheMB: v })} />
        <Row desc="Songs, die du zu Ende hörst, speichert HomeBeat im WLAN automatisch und spielt sie beim nächsten Mal ohne Internet. Jeder Song wird dafür einmal zusätzlich geladen. Songs von YouTube gehören nicht dazu, weil YouTube bei doppeltem Laden eher sperrt. Lade sie herunter, wenn du sie ohne Internet hören willst. Ist der Platz voll, fallen die am längsten nicht gehörten weg." />
        <ActionRow label="Cache leeren" desc="Downloads und deine Bibliothek bleiben. Cover werden beim nächsten Mal neu geladen." onPress={clearCache} />
      </Group>
    </SettingsPage>
  );
}
