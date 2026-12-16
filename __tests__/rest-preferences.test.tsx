import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, screen } from 'expo-router/testing-library';
import { renderLocalRouter } from '../test-support/local-router';

beforeEach(async () => { await AsyncStorage.clear(); });

const openSettings = () => renderLocalRouter({ initialUrl: '/settings' });
const timer = () => screen.getByRole('switch', { name: 'Rest timer' });
const duration = (time: string) => screen.getByRole('button', { name: `Rest duration: ${time}` });

test('rest timing starts enabled at 45 seconds and remembers duration and toggle after relaunch', async () => {
  const app = await openSettings();
  expect(await screen.findByRole('switch', { name: 'Rest timer' })).toBeChecked();
  await fireEvent.press(duration('00:45'));
  const choices = screen.getAllByRole('radio', { name: /^\d\d:\d\d$/ });
  expect(choices).toHaveLength(40);
  expect(screen.getByRole('radio', { name: '00:15' })).toBeEnabled();
  expect(choices[2]).toBeChecked();
  await fireEvent.press(screen.getByRole('radio', { name: '10:00' }));
  await fireEvent(timer(), 'valueChange', false);
  expect(timer()).not.toBeChecked();
  await app.unmount();

  await openSettings();
  expect(await screen.findByRole('switch', { name: 'Rest timer' })).not.toBeChecked();
  await fireEvent(timer(), 'valueChange', true);
  expect(duration('10:00')).toBeEnabled();
});

test('a failed save retains the previous rest duration until retry succeeds', async () => {
  await openSettings();
  await fireEvent.press(await screen.findByRole('button', { name: 'Rest duration: 00:45' }));
  jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error('Full'));
  await fireEvent.press(screen.getByRole('radio', { name: '00:15' }));
  expect(duration('00:45')).toBeEnabled();
  await fireEvent.press(screen.getByRole('button', { name: 'Retry saving rest settings' }));
  expect(duration('00:15')).toBeEnabled();
});

test('a failed read lets the user retry before overwriting saved settings', async () => {
  const app = await openSettings();
  await fireEvent(await screen.findByRole('switch', { name: 'Rest timer' }), 'valueChange', false);
  await app.unmount();

  const read = jest.mocked(AsyncStorage.getItem);
  const original = read.getMockImplementation()!;
  read.mockRejectedValue(new Error('Unavailable'));
  try {
    await openSettings();
    expect(await screen.findByRole('button', { name: 'Retry loading rest settings' })).toBeEnabled();
    expect(timer()).toBeDisabled();
  } finally {
    read.mockImplementation(original);
  }
  await fireEvent.press(screen.getByRole('button', { name: 'Retry loading rest settings' }));
  expect(timer()).not.toBeChecked();
});

test('existing timer settings allow independent feedback choices across relaunch', async () => {
  await AsyncStorage.setItem('librelift.rest.v1', JSON.stringify({ enabled: true, durationSeconds: 90 }));
  const app = await openSettings();
  expect(await screen.findByRole('switch', { name: 'Rest sound' })).toBeChecked();
  await fireEvent(screen.getByRole('switch', { name: 'Rest sound' }), 'valueChange', false);
  await app.unmount();
  await openSettings();
  expect(await screen.findByRole('switch', { name: 'Rest sound' })).not.toBeChecked();
  expect(screen.getByRole('switch', { name: 'Rest haptics' })).toBeChecked();
  expect(screen.getByRole('switch', { name: 'Background notifications' })).toBeChecked();
  expect(duration('01:30')).toBeEnabled();
});
