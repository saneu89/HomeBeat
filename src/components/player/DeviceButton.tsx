import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, Text, View } from 'react-native';

import { Sheet } from '@/components/ui/Sheet';
import { useCast } from '@/services/castStore';
import { toast } from '@/services/toastStore';
import { fonts, radius, spacing } from '@/theme/theme';
import { themedStyles, useTheme } from '@/theme/ThemeContext';

import Devices from '../../../modules/devices/index';

/** Öffnet „Wiedergabe auf“; leuchtet, solange ein Lautsprecher oder Fernseher verbunden ist. Fehlt in APKs vor 0.5.0. */
export function DeviceButton({ size }: { size: number }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const { state, device } = useCast();
  if (!Devices) return null;
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={state === 'connected' ? `Wiedergabe auf ${device}. Gerät wechseln` : 'Wiedergabegerät wählen'}
        hitSlop={8}>
        <Ionicons name="volume-medium-outline" size={size} color={state === 'connected' ? colors.accentText : colors.textMuted} />
      </Pressable>
      <DeviceSheet visible={open} onClose={() => setOpen(false)} />
    </>
  );
}

async function openOutputSwitcher() {
  const shown = await Devices?.showOutputSwitcher().catch(() => false);
  if (shown) return;
  // Vor Android 11 (und auf manchen Handys) gibt es die Auswahl nicht.
  toast.show('Dein Handy hat keine Geräteauswahl. Verbinde das Gerät in den Bluetooth-Einstellungen.', 4000);
  Linking.sendIntent('android.settings.BLUETOOTH_SETTINGS').catch(() => undefined);
}

export function DeviceSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { available, state, device, devices } = useCast();

  useEffect(() => {
    if (!visible) return;
    Devices?.searchCast(true).catch(() => undefined);
    return () => {
      Devices?.searchCast(false).catch(() => undefined);
    };
  }, [visible]);

  const connect = async (id: string, name: string) => {
    const ok = await Devices?.connectCast(id).catch(() => false);
    if (!ok) toast.show(`„${name}“ ist nicht mehr erreichbar.`);
  };
  // Das verbundene Gerät bleibt sichtbar, auch wenn die Suche es gerade nicht meldet.
  const others = devices.filter((d) => d.name !== device);

  return (
    <Sheet visible={visible} title="Wiedergabe auf" onClose={onClose}>
      <View>
        <DeviceRow
          icon="phone-portrait-outline"
          name="Dieses Handy"
          desc={state === 'none' ? 'Samt verbundener Kopfhörer und Bluetooth' : 'Verbindung trennen und hier weiterhören'}
          active={state === 'none'}
          onPress={() => (state === 'none' ? onClose() : void Devices?.disconnectCast().catch(() => undefined))}
        />
        <DeviceRow
          icon="bluetooth-outline"
          name="Kopfhörer und Bluetooth"
          desc="Auswahl von Android öffnen"
          onPress={() => {
            onClose();
            void openOutputSwitcher();
          }}
        />
      </View>

      <View>
        <Text style={styles.label}>Lautsprecher und Fernseher im WLAN</Text>
        {device && state !== 'none' ? (
          <DeviceRow icon="tv-outline" name={device} desc={state === 'connecting' ? 'Wird verbunden …' : 'Verbunden'} active={state === 'connected'} busy={state === 'connecting'} />
        ) : null}
        {others.map((d) => (
          <DeviceRow key={d.id} icon="tv-outline" name={d.name} desc={d.description ?? undefined} onPress={() => void connect(d.id, d.name)} />
        ))}
        {!available ? (
          <Text style={styles.hint}>Auf diesem Handy nicht möglich, dafür sind die Google-Dienste nötig.</Text>
        ) : (
          <>
            {others.length === 0 && state === 'none' ? (
              <View style={styles.searching}>
                <ActivityIndicator color={colors.accentText} />
                <Text style={styles.hint}>Geräte werden gesucht …</Text>
              </View>
            ) : null}
            <Text style={styles.hint}>
              Handy und Gerät müssen im selben WLAN sein. Angezeigt werden nur Geräte mit Google Cast (Chromecast), zum Beispiel keine reinen AirPlay- oder Sonos-Lautsprecher. Songs von
              deinem Handy holt sich das Gerät aus dem Internet.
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
  searching: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md },
  hint: { color: colors.textMuted, fontSize: fonts.size.caption, lineHeight: 17 },
}));
