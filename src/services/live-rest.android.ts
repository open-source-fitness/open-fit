import { requireOptionalNativeModule, NativeModule } from 'expo';
import type { RestAction } from '../viewmodels/rest-timer';
import type { LiveRestDevice } from './rest-alerts';
import { maxRestSeconds, restStepSeconds } from './rest-preference-store';

declare class RestModule extends NativeModule<{
  adjusted(event: { id: string; action: RestAction }): void;
}> {
  publish(data: string | null): Promise<void>;
  pendingDeadline(id: string): number | null;
}

const android = requireOptionalNativeModule<RestModule>('OpenFitRest');

export const liveRestDevice: LiveRestDevice | undefined = android ? {
  publish(rest) {
    return android.publish(rest && JSON.stringify({
      ...rest,
      target: `Set ${rest.nextSetNumber} · ${rest.targetReps} reps × ${rest.targetWeight} lb`,
      maxMs: maxRestSeconds * 1000, stepMs: restStepSeconds * 1000,
    }));
  },
  onAction(listener) {
    const subscription = android.addListener('adjusted', ({ id, action }) => listener(id, action));
    return () => subscription.remove();
  },
  pendingDeadline: id => android.pendingDeadline(id),
} : undefined;
