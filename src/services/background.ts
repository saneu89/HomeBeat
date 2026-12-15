import { AppRegistry } from 'react-native';

import Devices from '../../modules/devices/index';

/**
 * Ist die App nicht sichtbar, hält React Native alle Timer an – auch die Zeitlimits beim Laden des nächsten Songs.
 * Ausnahme: Es läuft ein Headless-Task. `keepAwake` startet einen, bis die Arbeit fertig ist (höchstens 2 Minuten).
 */
const running = new Map<number, Promise<void>>();
let lastId = 0;

if (Devices) AppRegistry.registerHeadlessTask('HomeBeatWork', () => async ({ id }: { id: number }) => running.get(id));

export function keepAwake<T>(work: Promise<T>): Promise<T> {
  if (!Devices) return work;
  const id = ++lastId;
  const finished = () => {
    running.delete(id);
    if (running.size === 0) Devices?.endAllWork().catch(() => undefined);
  };
  running.set(id, work.then(finished, finished));
  Devices.beginWork(id).catch(() => undefined);
  return work;
}
