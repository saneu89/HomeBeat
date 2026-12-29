import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, Text, View } from 'react-native';

import { PillButton } from '@/components/ui/PillButton';
import { Slider } from '@/components/ui/Slider';
import { outputLabel, setVolume, useSound } from '@/services/sound';
import { Sheet } from '@/components/ui/Sheet';
import { useCast } from '@/services/castStore';
import { DlnaService } from '@/services/dlna/DlnaService';
import type { DlnaDevice } from '@/services/dlna/protocol';
import { useDlna } from '@/services/dlna/store';
import { toast } from '@/services/toastStore';
import { fonts, radius, spacing } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';
import { errorText } from '@/utils/errorText';

import Devices from '../../../modules/devices/index';

/** Öffnet „Wiedergabe auf“; leuchtet, solange ein Lautsprecher oder Fernseher verbunden ist. Fehlt in APKs vor 0.5.0. */
export function DeviceButton({ size }: { size: number }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const device = useConnectedDevice();
  if (!Devices) return null;
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={device ? `Wiedergabe auf ${device}. Gerät wechseln` : 'Wiedergabegerät wählen'}
        hitSlop={8}>
        <Ionicons name="volume-medium-outline" size={size} color={device ? colors.accentText : colors.textMuted} />
      </Pressable>
      <DeviceSheet visible={open} onClose={() => setOpen(false)} />
    </>
  );
}

/** Name des verbundenen Geräts (Google Cast oder DLNA). */
export function useConnectedDevice(): string | null {
  const cast = useCast();
  const dlna = useDlna();
  return cast.state === 'connected' ? cast.device : dlna.state === 'connected' ? (dlna.device?.name ?? null) : null;
}

const openBluetoothSettings = () =>
  Linking.sendIntent('android.settings.BLUETOOTH_SETTINGS').catch(() => toast.show('Die Bluetooth-Einstellungen ließen sich nicht öffnen.'));

export function DeviceSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { available, state, device, devices } = useCast();
  const dlna = useDlna();

  useEffect(() => {
    if (!visible) return;
    Devices?.searchCast(true).catch(() => undefined);
    DlnaService.search(true).catch(() => undefined);
    return () => {
      Devices?.searchCast(false).catch(() => undefined);
      DlnaService.search(false).catch(() => undefined);
    };
  }, [visible]);

  const here = state === 'none' && dlna.state === 'none';
  const sound = useSound(visible && here);
  const output = sound ? outputLabel(sound.output) : null;
  // DLNA: Wert vom Gerät; 'fixed' = es lässt sich von hier nicht einstellen.
  const [dlnaVolume, setDlnaVolume] = useState<number | 'fixed' | null>(null);
  const dlnaReady = visible && dlna.state === 'connected';
  useEffect(() => {
    setDlnaVolume(null);
    if (!dlnaReady) return;
    let live = true;
    DlnaService.getVolume().then((v) => live && setDlnaVolume(v ?? 'fixed'));
    return () => {
      live = false;
    };
  }, [dlnaReady]);
  const disconnect = () => {
    if (state !== 'none') Devices?.disconnectCast().catch(() => undefined);
    void DlnaService.disconnect();
  };
  const connectDlna = (d: DlnaDevice) =>
    DlnaService.connect(d).catch((e: unknown) => toast.show(`„${d.name}“ antwortet nicht: ${errorText(e)}`, 4000));
  const changeVolume = (step: number) => DlnaService.changeVolume(step).then((v) => setDlnaVolume(v ?? 'fixed'));
  const connect = async (id: string, name: string) => {
    await DlnaService.disconnect();
    const ok = await Devices?.connectCast(id).catch(() => false);
    if (!ok) toast.show(`„${name}“ ist nicht mehr erreichbar.`);
  };
  // Das verbundene Gerät bleibt sichtbar, auch wenn die Suche es gerade nicht meldet.
  const others = devices.filter((d) => d.name !== device);
  const otherDlna = dlna.devices.filter((d) => d.id !== dlna.device?.id);

  return (
    <Sheet visible={visible} title="Wiedergabe auf" onClose={onClose}>
      <View>
        <DeviceRow
          icon={output && sound?.output.kind === 'bluetooth' ? 'bluetooth' : output ? 'headset-outline' : 'phone-portrait-outline'}
          name={output ?? 'Dieses Handy'}
          desc={!here ? 'Verbindung trennen und hier weiterhören' : output ? 'Am Handy verbunden' : sound ? 'Lautsprecher des Handys' : undefined}
          active={here}
          onPress={() => (here ? onClose() : disconnect())}
        />
        {sound ? (
          <View style={styles.slider}>
            <Ionicons name="volume-low-outline" size={18} color={colors.textMuted} />
            <View style={styles.texts}>
              <Slider label="Lautstärke" value={sound.volume} max={sound.max} onChange={(v) => void setVolume(v)} />
            </View>
            <Ionicons name="volume-high-outline" size={18} color={colors.textMuted} />
          </View>
        ) : null}
        <DeviceRow
          icon="bluetooth-outline"
          name="Bluetooth-Gerät verbinden"
          desc="Öffnet die Bluetooth-Einstellungen"
          onPress={() => {
            onClose();
            void openBluetoothSettings();
          }}
        />
      </View>

      <View>
        <Text style={styles.label}>Lautsprecher und Fernseher im WLAN</Text>
        {device && state !== 'none' ? (
          <>
            <DeviceRow icon="tv-outline" name={device} desc={state === 'connecting' ? 'Wird verbunden …' : 'Verbunden'} active={state === 'connected'} busy={state === 'connecting'} />
            {state === 'connected' ? <Text style={[styles.hint, styles.volume]}>Lautstärke bitte am Gerät einstellen.</Text> : null}
          </>
        ) : null}
        {dlna.device ? (
          <DeviceRow
            icon="radio-outline"
            name={dlna.device.name}
            desc={dlna.state === 'connecting' ? 'Wird verbunden …' : 'Verbunden'}
            active={dlna.state === 'connected'}
            busy={dlna.state === 'connecting'}
          />
        ) : null}
        {dlna.state === 'connected' && typeof dlnaVolume === 'number' ? (
          <View style={styles.volume}>
            <Text style={[styles.hint, styles.texts]}>Lautstärke am Gerät: {dlnaVolume} %</Text>
            <PillButton label="Leiser" onPress={() => void changeVolume(-4)} />
            <PillButton label="Lauter" onPress={() => void changeVolume(4)} />
          </View>
        ) : dlna.state === 'connected' && dlnaVolume === 'fixed' ? (
          <Text style={[styles.hint, styles.volume]}>Lautstärke bitte am Gerät einstellen.</Text>
        ) : null}
        {others.map((d) => (
          <DeviceRow key={d.id} icon="tv-outline" name={d.name} desc={d.description ?? undefined} onPress={() => void connect(d.id, d.name)} />
        ))}
        {otherDlna.map((d) => (
          <DeviceRow key={d.id} icon="radio-outline" name={d.name} desc={[d.description, 'DLNA'].filter(Boolean).join(' · ')} onPress={() => void connectDlna(d)} />
        ))}
        {!available && !DlnaService.supported ? (
          <Text style={styles.hint}>Auf diesem Handy nicht möglich, dafür sind die Google-Dienste nötig.</Text>
        ) : (
          <>
            {others.length === 0 && otherDlna.length === 0 && here ? (
              <View style={styles.searching}>
                <ActivityIndicator color={colors.accentText} />
                <Text style={styles.hint}>Geräte werden gesucht …</Text>
              </View>
            ) : null}
            <Text style={styles.hint}>
              {DlnaService.supported
                ? 'Handy und Gerät müssen im selben WLAN sein. Es erscheinen Geräte mit Google Cast (Chromecast) und DLNA, zum Beispiel Fernseher, Receiver und Sonos, aber keine reinen AirPlay-Lautsprecher. Bei DLNA muss HomeBeat geöffnet bleiben.'
                : 'Handy und Gerät müssen im selben WLAN sein. Angezeigt werden nur Geräte mit Google Cast (Chromecast), zum Beispiel keine reinen AirPlay- oder Sonos-Lautsprecher. Songs von deinem Handy holt sich das Gerät aus dem Internet.'}
            </Text>
          </>
        )}
      </View>
    </Sheet>
  );
}

function DeviceRow({
  icon,
  name,
  desc,
  active,
  busy,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  name: string;
  desc?: string;
  active?: boolean;
  busy?: boolean;
  onPress?: () => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!active, busy: !!busy }}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}>
      <Ionicons name={icon} size={22} color={active ? colors.accentText : colors.textMuted} />
      <View style={styles.texts}>
        <Text style={[styles.name, active && styles.nameActive]} numberOfLines={1}>
          {name}
        </Text>
        {desc ? <Text style={styles.desc}>{desc}</Text> : null}
      </View>
      {busy ? <ActivityIndicator color={colors.accentText} /> : active ? <Ionicons name="checkmark" size={20} color={colors.accentText} /> : null}
    </Pressable>
  );
}

const useStyles = themedStyles(({ colors }) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg, paddingVertical: spacing.lg, paddingHorizontal: spacing.sm, borderRadius: radius.lg },
  rowPressed: { backgroundColor: colors.cardPressed },
  texts: { flex: 1, minWidth: 0, gap: 2 },
  name: { color: colors.text, fontSize: fonts.size.md, fontWeight: fonts.weight.semibold },
  nameActive: { color: colors.accentText },
  desc: { color: colors.textMuted, fontSize: fonts.size.caption },
  label: {
    fontSize: fonts.size.sm,
    fontWeight: fonts.weight.bold,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: colors.accentTextSoft,
    marginBottom: spacing.sm,
  },
  slider: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.sm },
  volume: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.sm, paddingBottom: spacing.md },
  searching: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md },
  hint: { color: colors.textMuted, fontSize: fonts.size.caption, lineHeight: 17 },
}));
