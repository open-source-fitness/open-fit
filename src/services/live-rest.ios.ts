import { requireOptionalNativeModule } from 'expo';
import type { LiveRestDevice } from './rest-alerts';

// Expo Go lacks ExpoWidgets. Both the adapter and its layout import native
// widget code at module scope, so load them only in a compatible build.
export const liveRestDevice: LiveRestDevice | undefined = requireOptionalNativeModule('ExpoWidgets')
  ? (require('./ios-live-activity') as typeof import('./ios-live-activity')).liveRestDevice
  : undefined;
