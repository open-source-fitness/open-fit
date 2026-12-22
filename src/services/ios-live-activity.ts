import AsyncStorage from '@react-native-async-storage/async-storage';
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import { addUserInteractionListener } from 'expo-widgets';
import { restStepSeconds } from './rest-preference-store';
import { restActivity } from '../views/rest-activity.ios';
import type { LiveRestDevice } from './rest-alerts';

const launch = requireOptionalNativeModule<Required<Pick<LiveRestDevice, 'takeActions'>>>('OpenFitRestLaunch');
// Expo may also deliver an already buffered tap while its listener starts.
const replayed = new Set<string>();
const bindingKey = 'librelift.rest.liveActivity.v1';
let recoveringId: string | undefined;
let current: { activityId: string; restId: string; interactive: boolean } | null = null;

function supportsControls() {
  return Number.parseInt(String(Platform.Version), 10) >= 17;
}

export const liveRestDevice: LiveRestDevice = {
  takeActions(restId) {
    // The button target carries its own rest ID. Accept those taps while we
    // verify the surviving activity's fixed destination on first publish.
    current = null;
    recoveringId = restId;
    const actions = launch?.takeActions() ?? [];
    for (const tap of actions) replayed.add(`${tap.action}:${tap.id}:${tap.timestamp}`);
    return actions;
  },
  async publish(rest, clock = Date.now) {
    const instances = restActivity.getInstances();
    if (current?.restId !== rest?.id) current = null;
    // The activity URL is immutable. Never attach a new rest to an unknown
    // instance, even if it is the only one still visible after a crash.
    const saved = rest && !current && instances.length
      ? await AsyncStorage.getItem(bindingKey).catch(() => null) : null;
    const activity = rest && instances.find(instance => current
      ? current.activityId === instance.getId()
      : saved === JSON.stringify([rest.id, instance.getId()]));
    await Promise.allSettled(instances.filter(item => item !== activity).map(item => item.end('immediate')));
    recoveringId = undefined;
    if (!rest || rest.deadline <= clock()) {
      current = null;
      await activity?.end('immediate');
      await AsyncStorage.removeItem(bindingKey).catch(() => {});
      return;
    }
    const staleDate = new Date(rest.deadline);
    const interactive = supportsControls();
    const props = { ...rest, interactive, stepSeconds: restStepSeconds };
    const url = 'librelift://templates/active-exercise'
      + `?sessionId=${encodeURIComponent(rest.sessionId)}&exerciseId=${encodeURIComponent(rest.sessionExerciseId)}`;
    const visible = activity ?? restActivity.start(props, url, staleDate);
    current = { activityId: visible.getId(), restId: rest.id, interactive };
    if (activity) await activity.update(props, staleDate);
    else await AsyncStorage.setItem(bindingKey, JSON.stringify([rest.id, current.activityId])).catch(() => {});
  },
  onAction(listener) {
    const subscription = addUserInteractionListener(({ source, target, timestamp }) => {
      if (replayed.delete(`${target}:${timestamp}`)) return;
      const id = current?.interactive && current.activityId === source ? current.restId : recoveringId;
      if (!id || !supportsControls()) return;
      for (const action of ['shorten', 'extend', 'skip'] as const) {
        if (target === `${action}:${id}`) listener(id, action);
      }
    });
    return () => subscription.remove();
  },
};
