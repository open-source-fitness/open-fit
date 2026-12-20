import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import { addUserInteractionListener } from 'expo-widgets';
import { restStepSeconds } from './rest-preference-store';
import { restActivity } from '../views/rest-activity.ios';
import type { LiveRestDevice } from './rest-alerts';

const launch = requireOptionalNativeModule<Required<Pick<LiveRestDevice, 'takeActions'>>>('OpenFitRestLaunch');
// Expo may also deliver an already buffered tap while its listener starts.
const replayed = new Set<string>();
let current: { activityId: string; restId: string; interactive: boolean } | null = null;

function supportsControls() {
  return Number.parseInt(String(Platform.Version), 10) >= 17;
}

export const liveRestDevice: LiveRestDevice = {
  takeActions(restId) {
    // Bind the existing activity before native buffering stops. The timer
    // validates the deadline after applying all buffered adjustments.
    current = null;
    if (restId) {
      try {
        const [activity] = restActivity.getInstances();
        if (activity) current = { activityId: activity.getId(), restId, interactive: supportsControls() };
      } catch {
        // A missing system surface must not prevent in-app recovery.
      }
    }
    const actions = launch?.takeActions() ?? [];
    for (const tap of actions) replayed.add(`${tap.action}:${tap.id}:${tap.timestamp}`);
    return actions;
  },
  async publish(rest, clock = Date.now) {
    // ActivityKit stores the URL at creation. A replacement rest needs a new destination.
    const replacing = current !== null && current.restId !== rest?.id;
    if (replacing) current = null;
    // ActivityKit can keep an activity alive across app launches.
    const [existing, ...duplicates] = restActivity.getInstances();
    const activity = replacing ? undefined : existing;
    if (replacing) await existing?.end('immediate');
    await Promise.allSettled(duplicates.map(other => other.end('immediate')));
    if (!rest || rest.deadline <= clock()) {
      current = null;
      await activity?.end('immediate');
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
  },
  onAction(listener) {
    const subscription = addUserInteractionListener(({ source, target, timestamp }) => {
      if (replayed.delete(`${target}:${timestamp}`)) return;
      if (!current?.interactive || current.activityId !== source) return;
      for (const action of ['shorten', 'extend', 'skip'] as const) {
        if (target === `${action}:${current.restId}`) listener(current.restId, action);
      }
    });
    return () => subscription.remove();
  },
};
