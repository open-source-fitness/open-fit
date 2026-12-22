import type { LiveRestDevice } from './rest-alerts';

// Metro resolves the platform implementations first. Unsupported platforms
// retain in-app timing and completion alerts without a live system surface.
export const liveRestDevice: LiveRestDevice | undefined = undefined;
