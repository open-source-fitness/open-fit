jest.mock('expo', () => ({ requireOptionalNativeModule: () => null }));
jest.mock('expo-widgets', () => { throw new Error('ExpoWidgets is unavailable'); });
jest.mock('../src/views/rest-activity.ios', () => { throw new Error('Widget layout loaded'); });

test('iOS can load the rest adapter without native widgets in Expo Go', () => {
  const { liveRestDevice } = jest.requireActual<typeof import('../src/services/live-rest.ios')>('../src/services/live-rest.ios');
  expect(liveRestDevice).toBeUndefined();
});
