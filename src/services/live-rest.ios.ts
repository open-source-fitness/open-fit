import { Platform } from 'react-native';
import { addUserInteractionListener } from 'expo-widgets';
import { restActivity } from '../views/rest-activity.ios';
import type { LiveRestDevice } from './rest-alerts';

let current: { activityId: string; restId: string; deadline: number } | null = null;

export const liveRestDevice: LiveRestDevice = {
  async publish(rest) {
    current = null;
    // ActivityKit can keep an activity alive across app launches.
    const [activity, ...duplicates] = restActivity.getInstances();
    await Promise.all(duplicates.map(other => other.end('immediate')));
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
    const subscription = addUserInteractionListener(({ source, target }) => {
      if (!current || current.activityId !== source || Date.now() >= current.deadline) return;
      for (const action of ['shorten', 'extend', 'skip'] as const) {
        if (target === `${action}:${current.restId}`) listener(current.restId, action);
      }
    });
    return () => subscription.remove();
  },
};
