import { Image } from 'expo-image';
import { Directory, Paths } from 'expo-file-system';
import { useState } from 'react';

import { ActionRow, ChoiceRow, Group, Row, SettingsPage, SwitchRow } from '@/components/settings/SettingsKit';
import { DownloadService, useDownloadSettings, type DownloadSettings } from '@/services/DownloadService';
import { clearContentCache } from '@/database/cacheRepo';
import { playbackSettings, usePlaybackSettings } from '@/services/playbackSettings';
import { toast } from '@/services/toastStore';
import { formatBytes } from '@/utils/format';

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

const cacheBytes = () => new Directory(Paths.cache).size ?? 0;

/** Downloads & Speicher: wirkt sofort auf die Warteschlange. */
export default function DownloadSettingsScreen() {
  const settings = useDownloadSettings();
  const { offlineMode } = usePlaybackSettings();
  const [cache, setCache] = useState(cacheBytes);

  const clearCache = async () => {
    try {
      await Promise.all([Image.clearMemoryCache(), Image.clearDiskCache(), clearContentCache()]);
      toast.show('Cache geleert');
    } catch (e) {
      toast.show(`Cache leeren fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`, 4000);
    }
    setCache(cacheBytes());
  };
  const set = (patch: Partial<DownloadSettings>) =>
    DownloadService.setSettings({ ...settings, ...patch }).catch((e: unknown) =>
      toast.show(`Speichern fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`, 4000),
    );

  return (
    <SettingsPage title="Downloads & Speicher">
      <Group>
        <SwitchRow
          label="Offline-Modus"
          desc="Suche und Wiedergabe ohne Internet: nur deine Downloads und die Musik auf diesem Handy."
          value={offlineMode}
          onChange={(on) =>
            playbackSettings
              .set({ offlineMode: on })
              .catch((e: unknown) => toast.show(`Speichern fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`, 4000))
          }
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
        <ChoiceRow label="Speicher-Obergrenze" options={LIMITS} value={settings.limitGB} onChange={(limitGB) => set({ limitGB })} />
      </Group>
      <Group title="Speicher">
        <Row
          label="Downloads"
          value={formatBytes(DownloadService.usedBytes())}
          desc={`Frei auf dem Handy: ${formatBytes(DownloadService.freeBytes())}. Die tatsächliche Qualität hängt von der Quelle ab.`}
        />
        <ActionRow label="Offline-Downloads verwalten" href="/downloads" />
        <Row label="Cache" value={formatBytes(cache)} desc="Zwischengespeicherte Cover, Entdecken-Kacheln und Senderlisten." />
        <ActionRow label="Cache leeren" desc="Downloads und deine Bibliothek bleiben. Cover werden beim nächsten Mal neu geladen." onPress={clearCache} />
      </Group>
    </SettingsPage>
  );
}
