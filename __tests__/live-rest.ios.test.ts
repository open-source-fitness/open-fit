import { themes } from '../src/theme/palette';
import type { LiveRest } from '../src/services/rest-alerts';

const mockActivity = { getId: () => 'ios-instance', update: jest.fn(), end: jest.fn() };
const mockFactory = { start: jest.fn(() => mockActivity), getInstances: jest.fn(() => [] as typeof mockActivity[]) };
let mockEvent: (event: { source: string; target: string }) => void;

jest.mock('expo-widgets', () => ({
  createLiveActivity: () => mockFactory,
  addUserInteractionListener: (listener: typeof mockEvent) => {
    mockEvent = listener;
    return { remove: jest.fn() };
  },
}));
jest.mock('@expo/ui/swift-ui', () => ({}));
jest.mock('@expo/ui/swift-ui/modifiers', () => ({}));

beforeEach(() => {
  jest.clearAllMocks();
  mockFactory.getInstances.mockReturnValue([]);
});
afterEach(() => jest.restoreAllMocks());

const rest: LiveRest = {
  id: 'save-1', sessionId: 'session', sessionExerciseId: 'bench', setNumber: 1, durationSeconds: 45,
  deadline: Date.now() + 45000, exerciseName: 'Bench press', completedSets: 1, totalSets: 3,
  backgroundColor: themes.light.background, textColor: themes.light.text,
  nextSetNumber: 2, targetWeight: 105,
  targetReps: 6, notificationId: 'rest-save-1',
};

test('iOS sends exercise progress with a stale date, adjusts in place and dismisses on skip', async () => {
  const { liveRestDevice } = jest.requireActual<typeof import('../src/services/ios-live-activity')>('../src/services/ios-live-activity');
  const { Platform } = jest.requireActual<typeof import('react-native')>('react-native');
  jest.spyOn(Platform, 'Version', 'get').mockReturnValue('17.0');
  const action = jest.fn();
  const unsubscribe = liveRestDevice.onAction(action);
  await liveRestDevice.publish(rest);
  expect(mockFactory.start).toHaveBeenCalledWith({ ...rest, interactive: true, stepSeconds: 15 },
    'librelift://templates/active-exercise?sessionId=session&exerciseId=bench', new Date(rest.deadline));
  mockFactory.getInstances.mockReturnValue([mockActivity]);
  mockEvent({ source: 'ios-instance', target: 'extend:save-1' });
  expect(action).toHaveBeenCalledWith(rest.id, 'extend');
  const extended = { ...rest, deadline: rest.deadline + 15000, durationSeconds: 60 };
  await liveRestDevice.publish(extended);
  expect(mockActivity.update).toHaveBeenCalledWith({ ...extended, interactive: true, stepSeconds: 15 }, new Date(extended.deadline));
  mockEvent({ source: 'stale-instance', target: 'skip:save-1' });
  mockEvent({ source: 'ios-instance', target: 'skip:save-0' });
  expect(action).toHaveBeenCalledTimes(1);
  await liveRestDevice.publish(null);
  expect(mockActivity.end).toHaveBeenCalledWith('immediate');
  mockEvent({ source: 'ios-instance', target: 'skip:save-1' });
  expect(action).toHaveBeenCalledTimes(1);
  unsubscribe();
});

test('iOS 16 activities remain read-only and expired controls cannot change rest', async () => {
  const { liveRestDevice } = jest.requireActual<typeof import('../src/services/ios-live-activity')>('../src/services/ios-live-activity');
  const { Platform } = jest.requireActual<typeof import('react-native')>('react-native');
  const version = jest.spyOn(Platform, 'Version', 'get').mockReturnValue('16.4');
  try {
    await liveRestDevice.publish(rest);
    mockFactory.getInstances.mockReturnValue([mockActivity]);
    await liveRestDevice.publish(rest);
    expect(mockActivity.update).toHaveBeenCalledWith({ ...rest, interactive: false, stepSeconds: 15 }, new Date(rest.deadline));
    await liveRestDevice.publish({ ...rest, deadline: Date.now() - 1 });
    expect(mockActivity.end).toHaveBeenCalledWith('immediate');
  } finally {
    version.mockRestore();
  }
});

test('iOS accepts controls during an update and after a rejected update', async () => {
  const { liveRestDevice } = jest.requireActual<typeof import('../src/services/ios-live-activity')>('../src/services/ios-live-activity');
  const { Platform } = jest.requireActual<typeof import('react-native')>('react-native');
  jest.spyOn(Platform, 'Version', 'get').mockReturnValue('17.0');
  const action = jest.fn();
  const unsubscribe = liveRestDevice.onAction(action);
  await liveRestDevice.publish(rest);
  mockFactory.getInstances.mockReturnValue([mockActivity]);
  mockActivity.update.mockImplementationOnce(async () => {
    mockEvent({ source: 'ios-instance', target: 'extend:save-1' });
    throw new Error('update failed');
  });
  await expect(liveRestDevice.publish(rest)).rejects.toThrow('update failed');
  mockEvent({ source: 'ios-instance', target: 'skip:save-1' });
  expect(action.mock.calls).toEqual([[rest.id, 'extend'], [rest.id, 'skip']]);
  unsubscribe();
});

test('iOS accepts taps for the recovered activity before the first refresh', async () => {
  const { liveRestDevice } = jest.requireActual<typeof import('../src/services/ios-live-activity')>('../src/services/ios-live-activity');
  const { Platform } = jest.requireActual<typeof import('react-native')>('react-native');
  jest.spyOn(Platform, 'Version', 'get').mockReturnValue('17.0');
  mockFactory.getInstances.mockReturnValue([mockActivity]);
  const action = jest.fn();
  const unsubscribe = liveRestDevice.onAction(action);
  liveRestDevice.takeActions?.('restored');
  mockEvent({ source: 'ios-instance', target: 'extend:save-1' });
  mockEvent({ source: 'ios-instance', target: 'shorten:restored' });
  expect(action.mock.calls).toEqual([['restored', 'shorten']]);
  unsubscribe();
});

test('replacing rest links the Live Activity to the new exercise with encoded IDs', async () => {
  const { liveRestDevice } = jest.requireActual<typeof import('../src/services/ios-live-activity')>('../src/services/ios-live-activity');
  await liveRestDevice.publish(rest);
  mockFactory.getInstances.mockReturnValue([mockActivity]);
  await liveRestDevice.publish({ ...rest, id: 'next', sessionId: 'session/a', sessionExerciseId: 'row & curl' });
  expect(mockActivity.end).toHaveBeenCalledWith('immediate');
  expect(mockFactory.start).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'next' }),
    'librelift://templates/active-exercise?sessionId=session%2Fa&exerciseId=row%20%26%20curl', new Date(rest.deadline));
});

test('cold recovery replaces a surviving activity for the previous exercise', async () => {
  const { liveRestDevice } = jest.requireActual<typeof import('../src/services/ios-live-activity')>('../src/services/ios-live-activity');
  await liveRestDevice.publish(rest);
  mockFactory.getInstances.mockReturnValue([mockActivity]);
  const next = { ...rest, id: 'new-rest', sessionExerciseId: 'row' };
  liveRestDevice.takeActions?.(next.id);
  await liveRestDevice.publish(next);
  expect(mockActivity.end).toHaveBeenCalledWith('immediate');
  expect(mockActivity.update).not.toHaveBeenCalled();
  expect(mockFactory.start).toHaveBeenLastCalledWith(expect.objectContaining({ id: next.id }),
    'librelift://templates/active-exercise?sessionId=session&exerciseId=row', new Date(next.deadline));
});

test('cold recovery reuses only the matching activity when multiple instances survive', async () => {
  const { liveRestDevice } = jest.requireActual<typeof import('../src/services/ios-live-activity')>('../src/services/ios-live-activity');
  await liveRestDevice.publish(rest);
  const other = { getId: () => 'other', update: jest.fn(), end: jest.fn() };
  mockFactory.getInstances.mockReturnValue([other, mockActivity]);
  liveRestDevice.takeActions?.(rest.id);
  await liveRestDevice.publish(rest);
  expect(other.end).toHaveBeenCalledWith('immediate');
  expect(mockActivity.end).not.toHaveBeenCalled();
  expect(mockActivity.update).toHaveBeenCalledTimes(1);
  expect(mockFactory.start).toHaveBeenCalledTimes(1);
});
