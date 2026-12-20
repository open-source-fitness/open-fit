import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import { addUserInteractionListener } from 'expo-widgets';
import { restActivity } from '../views/rest-activity.ios';
import type { LiveRestDevice } from './rest-alerts';

const launch = requireOptionalNativeModule<Required<Pick<LiveRestDevice, 'takeActions'>>>('OpenFitRestLaunch');
// Expo may also deliver an already buffered tap while its listener starts.
const replayed = new Set<string>();
let current: { activityId: string; restId: string; deadline: number } | null = null;

export const liveRestDevice: LiveRestDevice = {
  takeActions() {
    const actions = launch?.takeActions() ?? [];
    for (const tap of actions) replayed.add(`${tap.action}:${tap.id}:${tap.timestamp}`);
    return actions;
  },
  async publish(rest) {
    current = null;
    // ActivityKit can keep an activity alive across app launches.
    const [activity, ...duplicates] = restActivity.getInstances();
    await Promise.allSettled(duplicates.map(other => other.end('immediate')));
    if (!rest || rest.deadline <= Date.now()) {
      await activity?.end('immediate');
      return;
    }
    const staleDate = new Date(rest.deadline);
    const interactive = Number.parseInt(String(Platform.Version), 10) >= 17;
    const props = { ...rest, interactive };
    const visible = activity ?? restActivity.start(props, undefined, staleDate);
    if (activity) await activity.update(props, staleDate);
    if (interactive) current = { activityId: visible.getId(), restId: rest.id, deadline: rest.deadline };
  },
  onAction(listener) {
    const subscription = addUserInteractionListener(({ source, target, timestamp }) => {
      if (replayed.delete(`${target}:${timestamp}`)) return;
      if (!current || current.activityId !== source || Date.now() >= current.deadline) return;
      for (const action of ['shorten', 'extend', 'skip'] as const) {
        if (target === `${action}:${current.restId}`) listener(current.restId, action);
      }
    });
    return () => subscription.remove();
  },
};
