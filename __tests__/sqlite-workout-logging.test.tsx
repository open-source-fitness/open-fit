/// <reference types="node" />

import { randomUUID as mockRandomUUID } from 'node:crypto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AccessibilityInfo, Alert, Animated, AppState, DeviceEventEmitter, Platform } from 'react-native';
import { act, cleanup, fireEvent, renderRouter, screen, testRouter } from 'expo-router/testing-library';
import RootLayout from '../app/_layout';
import { themes } from '../src/theme/palette';
import type { RestAlerts, LiveRest, LiveRestDevice } from '../src/services/rest-alerts';
import type { TemplateExercise } from '../src/models/workout';
import { createLocalDatabase } from '../src/services/local-database';
import { createSqliteWorkoutService } from '../src/services/sqlite-workout-service';
import { namedDisplayStore } from '../test-support/local-router';
import { setupSqliteRouteHarness } from '../test-support/sqlite-route';

jest.mock('expo-crypto', () => ({ randomUUID: () => mockRandomUUID() }));

jest.mock('../src/services/live-rest', () => ({ liveRestDevice: undefined }));
jest.mock('expo-audio', () => ({}));
jest.mock('expo-haptics', () => ({}));
jest.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3 },
  SchedulableTriggerInputTypes: { DATE: 'date' },
  scheduleNotificationAsync: jest.fn(),
  setNotificationHandler: jest.fn(),
  addNotificationResponseReceivedListener: () => ({ remove: jest.fn() }),
  getLastNotificationResponse: jest.fn(),
  clearLastNotificationResponse: jest.fn(),
  getExactAlarmPermissionsAsync: jest.fn().mockResolvedValue({ granted: true, canAskAgain: true }),
  setNotificationChannelAsync: jest.fn(),
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
}));

const { closeConnections, openDatabase, service, setBeforeWrite } = setupSqliteRouteHarness();

test('starts a SQLite workout from Home and reopens its result from the activity calendar', async () => {
  const storage = service();
  const bench: TemplateExercise = {
    id: 'bench', catalogId: 'repdb:bench', name: 'Bench press', primaryMuscles: [], secondaryMuscles: [],
    equipment: { kind: 'required', name: 'Barbell' }, instructions: ['Lower the bar slowly.'],
    images: { preferred: 'pair', pair: { start: 'https://example.org/start.webp', peak: 'https://example.org/peak.webp' } },
    sets: [{ setNumber: 1, targetWeight: 95, targetReps: 8 }],
  };
  await storage.createTemplate({
    title: 'Home plan', description: '', exercises: [bench, {
      ...bench, id: 'row', catalogId: 'repdb:row', name: 'Barbell row', images: undefined, instructions: undefined,
    }],
  });
  const app = await renderRouter({
    appDir: './app',
    overrides: { _layout: () => <RootLayout displayNameStore={namedDisplayStore} workoutServiceFactory={() => storage} /> },
  });
  await fireEvent.press(await screen.findByRole('button', { name: 'Start workout' }));
  expect(app.getPathname()).toBe('/home/start-workout');
  await fireEvent.press(await screen.findByRole('button', { name: /^Home plan/ }));
  expect(await screen.findByRole('button', { name: /^Bench press.*0 of 1 set recorded/ })).toBeVisible();
  expect(app.getPathname()).toBe('/templates/active-workout');
  expect(screen.queryByRole('checkbox')).toBeNull();
  const thumbnailOptions = { includeHiddenElements: true };
  const startSource = [{ uri: 'https://example.org/start.webp' }];
  expect(screen.getByTestId('exercise-thumbnail', thumbnailOptions)).toHaveProp('source', startSource);
  await fireEvent.press(screen.getByRole('button', { name: /^Bench press\./ }));
  expect(await storage.getActiveSession()).toMatchObject({ ok: true, session: { title: 'Home plan', status: 'active' } });
  expect(screen.getByRole('button', { name: 'Previous set' })).toBeDisabled();
  expect(screen.getByRole('image', { name: 'Bench press — Start image' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Next image' })).toBeNull();
  await fireEvent(screen.getByLabelText('Exercise images'), 'momentumScrollEnd', {
    nativeEvent: { layoutMeasurement: { width: 320 }, contentOffset: { x: 320 } },
  });
  expect(screen.getByRole('image', { name: 'Bench press — Peak image' })).toBeVisible();
  expect(screen.queryByText('1. Lower the bar slowly.')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Instructions', expanded: false }));
  expect(screen.getByText('1. Lower the bar slowly.')).toBeVisible();
  await fireEvent.press(await screen.findByRole('checkbox', { name: 'Record set 1' }));
  expect(await screen.findByRole('button', { name: /^Bench press.*1 of 1 set recorded/ })).toBeVisible();
  expect(app.getPathname()).toBe('/templates/active-workout');
  await fireEvent.press(screen.getByRole('button', { name: /^Bench press\./ }));
  expect(await screen.findByRole('checkbox', { name: 'Record set 1', checked: true })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Next set' })).toBeDisabled();
  const reps = screen.getByLabelText('Set 1 actual reps');
  await fireEvent.changeText(reps, '9');
  await fireEvent(reps, 'blur');
  expect(await storage.getActiveSession()).toMatchObject({ session: { exercises: [
    { sets: [{ actualReps: 9 }] }, expect.anything(),
  ] } });
  expect(app.getPathname()).toBe('/templates/active-exercise');
  await testRouter.back();
  await fireEvent.press(screen.getByRole('button', { name: /^Barbell row\./ }));
  await fireEvent.press(await screen.findByRole('checkbox', { name: 'Record set 1' }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Complete workout' }));
  await screen.findByText(/Completed.*min/);
  const [completed] = await storage.listSessions();
  await fireEvent.press(screen.getByRole('button', { name: /^Home, tab/ }));
  await fireEvent.press(await screen.findByRole('button', { name: /1 completed workout, \d+ minutes?\./ }));
  expect(app.getPathname()).toBe(`/workouts/${completed.id}`);
  const thumbnail = await screen.findByTestId('exercise-thumbnail', thumbnailOptions);
  expect(thumbnail).toHaveProp('source', startSource);
  await fireEvent(thumbnail, 'error', { nativeEvent: { error: 'Image unavailable' } });
  expect(screen.queryByTestId('exercise-thumbnail', thumbnailOptions)).toBeNull();
  expect(screen.getByRole('button', { name: /^Bench press,/ })).toBeVisible();
});

test('history retries failed reads and shows only recorded sets with their original numbering', async () => {
  let now = '2026-11-28T15:00:00.000Z';
  const storage = createSqliteWorkoutService(
    createLocalDatabase(() => openDatabase('training.db')), mockRandomUUID, () => new Date(now),
  );
  const bench: TemplateExercise = {
    id: 'bench', catalogId: 'repdb:bench', name: 'Bench press', primaryMuscles: ['Pectoralis major'], secondaryMuscles: ['Triceps'],
    equipment: { kind: 'required', name: 'Barbell' },
    sets: [{ setNumber: 1, targetWeight: 95, targetReps: 8 }, { setNumber: 2, targetWeight: 105, targetReps: 6 }],
  };
  const template = await storage.createTemplate({
    title: 'Morning training', description: '',
    exercises: [bench, { ...bench, id: 'row', catalogId: 'repdb:row', name: 'Barbell row' }],
  });
  const start = async (operationId: string) => {
    const result = await storage.startSession({ templateId: template.id, operationId });
    if (!result.ok) throw new Error(result.code);
    return result.session;
  };
  const first = await start('first');
  now = '2026-11-28T15:10:00.000Z';
  expect(await storage.finalizeSession({ sessionId: first.id, outcome: 'stopped' })).toMatchObject({ ok: true });
  await storage.updateTemplateDetails(template.id, { title: 'Afternoon training', description: '' });
  const second = await start('second');
  await storage.saveSessionSet({
    sessionId: second.id, sessionExerciseId: second.exercises[0].id, setNumber: 2,
    operationId: 'attempt', expectedVersion: 0, actualReps: 0, actualWeight: 97.5,
  });
  now = '2026-11-28T15:35:00.000Z';
  expect(await storage.finalizeSession({ sessionId: second.id, outcome: 'completed' })).toMatchObject({ ok: true });
  await storage.updateTemplateDetails(template.id, { title: 'Active training', description: '' });
  const active = await start('third');
  closeConnections();

  const failedReads = new Set<string>();
  const reopened = service(undefined, sql => {
    if (!sql.includes("WHERE status IN ('completed', 'stopped')") || failedReads.has(sql)) return;
    failedReads.add(sql);
    throw new Error('Workout history temporarily unavailable');
  });
  const app = await renderRouter({
    appDir: './app',
    overrides: { _layout: () => <RootLayout displayNameStore={namedDisplayStore} workoutServiceFactory={() => reopened} /> },
  }, { initialUrl: '/workouts' });
  expect(await screen.findByText('We couldn’t load this. Please try again.')).toBeVisible();
  expect(screen.queryByText('No workouts yet.')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  const completed = await screen.findByRole('button', { name: /Afternoon training.*Completed.*25 min/ });
  const stopped = screen.getByRole('button', { name: /Morning training.*Stopped.*10 min/ });
  expect(screen.getAllByRole('button', { name: /training\./ })).toEqual([completed, stopped]);
  expect(screen.queryByText('Active training')).toBeNull();
  expect(screen.queryByText('Sample workouts')).toBeNull();

  await fireEvent.press(completed);
  expect(app.getPathname()).toBe(`/workouts/${second.id}`);
  expect(await screen.findByText('We couldn’t load this. Please try again.')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText(/Completed.*25 min/)).toBeVisible();
  expect(screen.queryByText('Barbell row')).toBeNull();
  expect(screen.queryByText(/Primary muscles|Secondary muscles/)).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Bench press, 1 set, Equipment · Barbell', expanded: false }));
  expect(screen.getByText('Attempted')).toBeVisible();
  expect(screen.getByText('0 reps × 97.5 lb')).toBeVisible();
  expect(screen.getByLabelText('Set 2. Target: 6 reps × 105 lb. Recorded: Attempted, 0 reps × 97.5 lb.')).toBeVisible();
  expect(screen.queryByLabelText(/^Set 1\./)).toBeNull();
  expect(screen.queryByText('Unrecorded')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: /^Bench press,/, expanded: true }));
  expect(screen.queryByText('Attempted')).toBeNull();

  await testRouter.back('/workouts');
  await fireEvent.press(screen.getByRole('button', { name: /Morning training.*Stopped/ }));
  expect(await screen.findByText('No sets were recorded.')).toBeVisible();
  expect(screen.queryByText('Bench press')).toBeNull();
  await testRouter.back('/workouts');
  await fireEvent.press(screen.getByRole('button', { name: /^Settings, tab/ }));
  expect(await reopened.finalizeSession({ sessionId: active.id, outcome: 'stopped' })).toMatchObject({ ok: true });
  await fireEvent.press(screen.getByRole('button', { name: /^History, tab/ }));
  expect(await screen.findByRole('button', { name: /Active training.*Stopped/ })).toBeVisible();
});

test('starts, browses, resumes, and discards an empty workout, retrying lost responses', async () => {
  let loseResponse = false;
  const storage = service(() => {
    if (!loseResponse) return false;
    loseResponse = false;
    return true;
  });
  const bench: TemplateExercise = {
    id: 'bench', catalogId: 'repdb:bench', name: 'Bench press', primaryMuscles: [], secondaryMuscles: [],
    equipment: { kind: 'required', name: 'Barbell' },
    sets: [{ setNumber: 1, targetWeight: 95, targetReps: 8 }],
  };
  const plan = { title: 'Training plan', description: '', exercises: [
    bench, { ...bench, id: 'row', name: 'Barbell row', sets: [
      ...bench.sets, { setNumber: 2, targetWeight: 105, targetReps: 6 },
    ] },
  ] };
  await storage.createTemplate(plan);
  await storage.createTemplate({ ...plan, title: 'Another plan' });
  await renderRouter({
    appDir: './app',
    overrides: { _layout: () => <RootLayout displayNameStore={namedDisplayStore} workoutServiceFactory={() => storage} /> },
  });
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});

  await fireEvent.press(await screen.findByRole('button', { name: 'Start workout' }));
  loseResponse = true;
  await fireEvent.press(await screen.findByRole('button', { name: /^Training plan/ }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Retry start' }));
  await fireEvent.press(await screen.findByRole('button', { name: /^Barbell row\./ }));
  expect(await screen.findByText('Barbell row')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Previous set' })).toBeDisabled();
  expect(screen.getByLabelText(/^Elapsed time/)).toBeVisible();
  await nextSet();
  expect(await screen.findByText('6 reps × 105 lb')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Next set' })).toBeDisabled();
  await testRouter.back();
  await fireEvent.press(await screen.findByRole('button', { name: 'Templates' }));

  const resume = await screen.findByRole('button', { name: 'Resume workout' });
  expect(resume).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: /^Home, tab/ }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Resume workout' }));

  const complete = () => fireEvent.press(screen.getByRole('button', { name: 'Complete workout' }));
  await screen.findByRole('button', { name: 'Complete workout' });
  await complete();
  expect(alert.mock.lastCall?.[2]?.map(button => button.text)).toEqual(['Keep logging', 'Discard workout']);
  await act(() => alert.mock.lastCall?.[2]?.find(button => button.text === 'Keep logging')?.onPress?.());
  expect(screen.getByRole('button', { name: 'Complete workout' })).toBeVisible();

  await complete();
  loseResponse = true;
  await act(async () => alert.mock.lastCall?.[2]?.find(button => button.text === 'Discard workout')?.onPress?.());
  const retry = await screen.findByRole('button', { name: 'Retry discard' });
  expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t discard the workout.');
  await fireEvent.press(retry);
  await screen.findByRole('button', { name: /^Training plan/ });
  expect(screen.queryByRole('button', { name: 'Resume workout' })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: /^History, tab/ }));
  expect(await screen.findByText('No workouts yet.')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: /^Home, tab/ }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Start workout' }));
  await fireEvent.press(await screen.findByRole('button', { name: /^Another plan/ }));
  expect(await screen.findByRole('button', { name: 'Complete workout' })).toBeVisible();
});

async function loggingRoute(storage = service(), timing = false, restAlerts?: RestAlerts) {
  await AsyncStorage.clear();
  const bench: TemplateExercise = {
    id: 'bench', catalogId: 'repdb:bench', name: 'Bench press', primaryMuscles: [], secondaryMuscles: [],
    equipment: { kind: 'required', name: 'Barbell' },
    sets: [
      { setNumber: 1, targetWeight: 95, targetReps: 8 },
      { setNumber: 2, targetWeight: 105, targetReps: 6 },
      { setNumber: 3, targetWeight: 115, targetReps: 4 },
    ],
  };
  const template = await storage.createTemplate({
    title: 'Logging plan', description: '', exercises: [bench, { ...bench, id: 'repeated-bench' }],
  });
  const app = await renderRouter({
    appDir: './app',
    overrides: { _layout: () => <RootLayout restAlerts={restAlerts} displayNameStore={namedDisplayStore} workoutServiceFactory={() => storage} /> },
  });
  // The continuous logging scenarios exercise the timer-off workflow.
  if (!timing) {
    await fireEvent.press(await screen.findByRole('button', { name: /^Settings, tab/ }));
    await fireEvent(await screen.findByRole('switch', { name: 'Rest timer' }), 'valueChange', false);
    await fireEvent.press(screen.getByRole('button', { name: /^Home, tab/ }));
  }
  await fireEvent.press(await screen.findByRole('button', { name: 'Start workout' }));
  await fireEvent.press(await screen.findByRole('button', { name: /^Logging plan/ }));
  await screen.findByRole('button', { name: 'Complete workout' });
  await openBenchExercise();
  return { app, template };
}

async function openBenchExercise(index = 0) {
  await fireEvent.press((await screen.findAllByRole('button', { name: /^Bench press\./ }))[index]);
  await screen.findByText(/^Exercise set /);
}

async function goToBenchExercise(index: number) {
  await testRouter.back();
  await openBenchExercise(index);
}

const nextSet = () => fireEvent.press(screen.getByRole('button', { name: 'Next set' }));
const previousSet = () => fireEvent.press(screen.getByRole('button', { name: 'Previous set' }));

async function goToExerciseSet(target: number) {
  const text = screen.getByText(/^Exercise set /).props.children;
  const current = Number(text[1]);
  for (let position = current; position < target; position++) await nextSet();
  for (let position = current; position > target; position--) await previousSet();
}

test('keeps the outgoing set visible but inactive until the slide finishes', async () => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  const start = jest.fn();
  jest.spyOn(Animated, 'timing').mockReturnValue({ start, stop: jest.fn(), reset: jest.fn() });
  await loggingRoute();
  await fireEvent(screen.getByTestId('workout-set-viewport'), 'layout', {
    nativeEvent: { layout: { width: 320, height: 120, x: 0, y: 0 } },
  });

  await nextSet();
  expect(screen.getByLabelText('Set 2 actual reps')).toBeEnabled();
  expect(screen.queryByLabelText('Set 1 actual reps')).toBeNull();
  expect(screen.getByLabelText('Set 1 actual reps', { includeHiddenElements: true })).toBeDisabled();
  await act(() => start.mock.lastCall?.[0]?.({ finished: true }));
  expect(screen.queryByLabelText('Set 1 actual reps', { includeHiddenElements: true })).toBeNull();

  await previousSet();
  expect(screen.getByLabelText('Set 1 actual reps')).toBeEnabled();
  expect(screen.getByLabelText('Set 2 actual reps', { includeHiddenElements: true })).toBeDisabled();
  await act(() => start.mock.lastCall?.[0]?.({ finished: true }));
  expect(screen.queryByLabelText('Set 2 actual reps', { includeHiddenElements: true })).toBeNull();
});

test('returns to the exercise list only when all sets are recorded, even out of order', async () => {
  const { app } = await loggingRoute();
  await goToExerciseSet(3);
  expect(screen.getByRole('button', { name: 'Next set' })).toBeDisabled();
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Record set 3' }));
  expect(await screen.findByRole('checkbox', { name: 'Record set 3', checked: true })).toBeVisible();
  expect(app.getPathname()).toBe('/templates/active-exercise');
  await previousSet();
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Record set 2' }));
  expect(await screen.findByRole('checkbox', { name: 'Record set 2', checked: true })).toBeVisible();
  await previousSet();
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Record set 1' }));
  expect(await screen.findByRole('button', { name: /^Bench press.*3 of 3 sets recorded/ })).toBeVisible();
  expect(screen.getByRole('button', { name: /^Bench press.*0 of 3 sets recorded/ })).toBeVisible();
  expect(app.getPathname()).toBe('/templates/active-workout');
});

test('logs independent sets while a write is pending, waits to complete, and reopens partial history', async () => {
  let now = '2026-11-28T15:00:00.000Z';
  const storage = createSqliteWorkoutService(
    createLocalDatabase(() => openDatabase('training.db')), mockRandomUUID, () => new Date(now),
  );
  const save = storage.saveSessionSet;
  let releaseWrite!: () => void;
  const pending = new Promise<void>(resolve => { releaseWrite = resolve; });
  const writes = jest.spyOn(storage, 'saveSessionSet').mockImplementation(async input => {
    if (input.setNumber === 1) await pending;
    return save(input);
  });
  await storage.saveExerciseMaximum({ catalogId: 'repdb:bench', pounds: 100, operationId: 'bench-maximum' });
  const { app, template } = await loggingRoute(storage);
  expect(await screen.findByText('8 reps × 95 lb · 95% of max')).toBeVisible();
  expect(screen.getByLabelText('Set 1 actual weight (lb)')).toHaveProp('submitBehavior', 'blurAndSubmit');
  expect(screen.getByLabelText('Set 1 actual reps')).toHaveProp('returnKeyType', 'done');
  await storage.saveExerciseMaximum({ catalogId: 'repdb:bench', pounds: 200, operationId: 'new-bench-maximum' });
  expect(screen.getByLabelText('Set 1 actual weight (lb)')).toHaveDisplayValue('95');
  expect(screen.getByLabelText('Set 1 actual reps')).toHaveDisplayValue('8');
  await fireEvent.changeText(screen.getByLabelText('Set 1 actual weight (lb)'), '97.5');
  await fireEvent.changeText(screen.getByLabelText('Set 1 actual reps'), '0');
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Record set 1', checked: false }));
  expect(screen.getByRole('checkbox', { name: 'Record set 1', checked: false })).toBeDisabled();
  expect(screen.queryByLabelText('Set 2 actual reps')).toBeNull();
  await nextSet();
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Record set 2' }));
  expect(await screen.findByText('Exercise set 3 of 3')).toBeVisible();
  expect(writes).toHaveBeenCalledTimes(2);
  await fireEvent.changeText(screen.getByLabelText('Set 3 actual reps'), '2');
  await goToBenchExercise(1);
  await goToExerciseSet(2);
  expect(await screen.findByRole('checkbox', { name: 'Record set 2', checked: false })).toBeVisible();
  await nextSet();
  expect(screen.getByLabelText('Set 3 actual reps')).toHaveDisplayValue('4');
  await goToBenchExercise(0);
  await goToExerciseSet(2);
  expect(await screen.findByRole('checkbox', { name: 'Record set 2', checked: true })).toBeVisible();
  await nextSet();
  expect(screen.getByLabelText('Set 3 actual reps')).toHaveDisplayValue('2');

  await testRouter.back();
  await fireEvent.press(screen.getByRole('button', { name: 'Complete workout' }));
  expect(screen.getByRole('button', { name: 'Complete workout' })).toBeDisabled();
  await fireEvent.press(screen.getByRole('button', { name: /^Settings, tab/ }));
  expect(app.getPathname()).toBe('/templates/active-workout');
  expect(screen.getAllByRole('button', { name: /^Bench press\./ })[0]).toBeDisabled();
  expect(await storage.listSessions()).toEqual([]);
  now = '2026-11-28T15:27:00.000Z';
  await act(() => releaseWrite());
  expect(await screen.findByText(/Completed.*27 min/)).toBeVisible();
  const [completed] = await storage.listSessions();
  expect(app.getPathname()).toBe(`/workouts/${completed.id}`);
  await fireEvent.press(screen.getAllByRole('button', { name: /^Bench press,/ })[0]);
  expect(screen.getByText('Attempted')).toBeVisible();
  expect(screen.getByText('0 reps × 97.5 lb')).toBeVisible();
  expect(screen.getByText('8 reps × 95 lb · 95% of max')).toBeVisible();
  expect(screen.queryByText('Unrecorded')).toBeNull();
  expect(screen.queryByLabelText(/^Set 3\./)).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: /^Templates, tab/ }));
  expect(await screen.findByRole('button', { name: /^Logging plan/ })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Resume workout' })).toBeNull();

  await storage.deleteTemplate(template.id);
  await cleanup();
  closeConnections();
  expect(await service().getSession(completed.id)).toEqual(completed);
});

test('retains failed input for an identical retry and can complete using the last saved values', async () => {
  const storage = service();
  const save = storage.saveSessionSet;
  const writes = jest.spyOn(storage, 'saveSessionSet').mockImplementation(async input =>
    input.setNumber === 1 ? save(input) : { ok: false, code: 'storage-failure' });
  await loggingRoute(storage);
  const weight = await screen.findByLabelText('Set 1 actual weight (lb)');
  await fireEvent.changeText(weight, '-1');
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Record set 1' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Enter a nonnegative weight and whole reps.');
  expect(writes).not.toHaveBeenCalled();
  await fireEvent.changeText(weight, '0');
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Record set 1' }));
  await screen.findByRole('checkbox', { name: 'Record set 2' });
  await fireEvent.changeText(screen.getByLabelText('Set 2 actual reps'), '5');
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Record set 2' }));
  const retry = await screen.findByRole('button', { name: 'Retry set 2' });
  expect(screen.getByLabelText('Set 2 actual reps')).toHaveDisplayValue('5');
  expect(screen.getByRole('checkbox', { name: 'Record set 2', checked: false })).toBeVisible();
  await fireEvent.press(retry);
  expect(writes.mock.calls[1][0]).toEqual(writes.mock.calls[2][0]);

  await testRouter.back();
  await fireEvent.press(screen.getByRole('button', { name: 'Complete workout' }));
  expect(await screen.findByRole('button', { name: 'Retry failed sets' })).toBeVisible();
  expect(await storage.listSessions()).toEqual([]);
  await fireEvent.press(screen.getByRole('button', { name: 'Retry failed sets' }));
  expect(writes.mock.calls[3][0]).toEqual(writes.mock.calls[1][0]);
  await fireEvent.press(await screen.findByRole('button', { name: 'Use last saved values' }));
  expect(await screen.findByText(/Completed.*min/)).toBeVisible();
  const [completed] = await storage.listSessions();
  expect(completed.exercises[0].sets).toMatchObject([
    { actualWeight: 0, actualReps: 8 }, { actualWeight: null, actualReps: null }, { actualWeight: null, actualReps: null },
  ]);
});

test('retries a stale set against its saved version and recovers a lost completion response', async () => {
  let loseResponse = false;
  const storage = service(() => {
    if (!loseResponse) return false;
    loseResponse = false;
    return true;
  });
  const { app } = await loggingRoute(storage);
  const active = await storage.getActiveSession();
  if (!active.ok || !active.session) throw new Error('Expected an active session');
  const [exercise] = active.session.exercises;
  const writes = jest.spyOn(storage, 'saveSessionSet');
  await storage.saveSessionSet({
    sessionId: active.session.id, sessionExerciseId: exercise.id, setNumber: 1,
    operationId: 'other-write', expectedVersion: 0, actualWeight: 99, actualReps: 1,
  });

  await fireEvent.changeText(await screen.findByLabelText('Set 1 actual reps'), '0');
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Record set 1' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/This set changed/);
  expect(screen.getByRole('checkbox', { name: 'Record set 1', checked: true })).toBeVisible();
  expect(screen.getByLabelText('Set 1 actual reps')).toHaveDisplayValue('0');
  await fireEvent.press(screen.getByRole('button', { name: 'Retry set 1' }));
  await screen.findByText('Exercise set 2 of 3');
  await previousSet();
  expect(await screen.findByText('Attempted')).toBeVisible();
  const [, [stale], [retried]] = writes.mock.calls;
  expect(stale).toMatchObject({ expectedVersion: 0, actualWeight: 95, actualReps: 0 });
  expect(retried).toMatchObject({ expectedVersion: 1, actualWeight: 95, actualReps: 0 });
  expect(retried.operationId).not.toBe(stale.operationId);

  loseResponse = true;
  await testRouter.back();
  await fireEvent.press(screen.getByRole('button', { name: 'Complete workout' }));
  const retry = await screen.findByRole('button', { name: 'Retry completion' });
  const [committed] = await storage.listSessions();
  expect(committed.id).toBe(active.session.id);
  await fireEvent.press(retry);
  expect(await screen.findByText(/Completed.*min/)).toBeVisible();
  expect(app.getPathname()).toBe(`/workouts/${active.session.id}`);
  expect(await storage.listSessions()).toEqual([committed]);
});

test('keeps a newer committed set when retry returns an older receipt', async () => {
  let loseResponse = false;
  const storage = service(() => {
    if (!loseResponse) return false;
    loseResponse = false;
    return true;
  });
  await loggingRoute(storage);
  const active = await storage.getActiveSession();
  if (!active.ok || !active.session) throw new Error('Expected an active session');
  await fireEvent.changeText(await screen.findByLabelText('Set 1 actual reps'), '0');
  loseResponse = true;
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Record set 1' }));
  const retry = await screen.findByRole('button', { name: 'Retry set 1' });
  await storage.saveSessionSet({
    sessionId: active.session.id, sessionExerciseId: active.session.exercises[0].id, setNumber: 1,
    operationId: 'newer-write', expectedVersion: 1, actualWeight: 99.5, actualReps: 3,
  });
  await fireEvent.press(retry);
  await screen.findByText('Exercise set 2 of 3');
  await previousSet();
  expect(await screen.findByRole('checkbox', { name: 'Record set 1', checked: true })).toBeVisible();
  expect(screen.getByLabelText('Set 1 actual weight (lb)')).toHaveDisplayValue('99.5');
  expect(screen.getByLabelText('Set 1 actual reps')).toHaveDisplayValue('3');
  expect(screen.queryByText('Attempted')).toBeNull();
});

test('corrects a recorded pair on blur and keeps invalid input out of reopened history', async () => {
  const storage = service();
  await loggingRoute(storage);
  const weight = () => screen.getByLabelText('Set 1 actual weight (lb)');
  const reps = () => screen.getByLabelText('Set 1 actual reps');
  await fireEvent.press(await screen.findByRole('checkbox', { name: 'Record set 1' }));
  await screen.findByText('Exercise set 2 of 3');
  await previousSet();
  expect(weight()).toBeEnabled();
  expect(reps()).toBeEnabled();
  await fireEvent.changeText(weight(), '97.5');
  await fireEvent(weight(), 'blur');
  const active = await storage.getActiveSession();
  if (!active.ok || !active.session) throw new Error('Expected an active session');
  expect(active.session.exercises[0].sets[0]).toMatchObject({ actualWeight: 97.5, actualReps: 8 });
  await fireEvent.changeText(reps(), '0');
  await fireEvent(reps(), 'blur');
  expect(await screen.findByText('Attempted')).toBeVisible();

  await fireEvent.changeText(reps(), '1.5');
  await fireEvent(reps(), 'blur');
  expect(await screen.findByRole('alert')).toHaveTextContent('Enter a nonnegative weight and whole reps.');
  expect(reps()).toHaveDisplayValue('1.5');
  expect(screen.getByText('Attempted')).toBeVisible();
  await goToBenchExercise(1);
  expect(await screen.findByLabelText('Set 1 actual reps')).toHaveDisplayValue('8');
  await goToBenchExercise(0);
  await goToExerciseSet(1);
  expect(await screen.findByLabelText('Set 1 actual reps')).toHaveDisplayValue('1.5');

  await testRouter.back();
  await fireEvent.press(screen.getByRole('button', { name: 'Complete workout' }));
  await screen.findByText(/Completed.*min/);
  const [completed] = await storage.listSessions();
  await cleanup();
  const reopened = service();
  await renderRouter({
    appDir: './app',
    overrides: { _layout: () => <RootLayout displayNameStore={namedDisplayStore} workoutServiceFactory={() => reopened} /> },
  }, { initialUrl: `/workouts/${completed.id}` });
  await fireEvent.press((await screen.findAllByRole('button', { name: /^Bench press,/ }))[0]);
  expect(screen.getByText('0 reps × 97.5 lb')).toBeVisible();
  expect(screen.queryByText(/1.5 reps/)).toBeNull();
});

test.each(['clear first', 'blur first', 'blur fails first'])('clears a recorded pair when the checkbox and blur overlap (%s)', async order => {
  const storage = service();
  await loggingRoute(storage);
  const checkbox = () => screen.getByRole('checkbox', { name: 'Record set 1' });
  const weight = () => screen.getByLabelText('Set 1 actual weight (lb)');
  const reps = () => screen.getByLabelText('Set 1 actual reps');
  await fireEvent.changeText(await screen.findByLabelText('Set 1 actual reps'), '2');
  await fireEvent.press(checkbox());
  await screen.findByText('Exercise set 2 of 3');
  await previousSet();

  const save = storage.saveSessionSet;
  let releaseCorrection = () => {};
  const correctionResponse = new Promise<void>(resolve => { releaseCorrection = resolve; });
  const writes = jest.spyOn(storage, 'saveSessionSet').mockImplementation(async input => {
    if (input.setNumber === 1 && order === 'blur fails first') return { ok: false, code: 'storage-failure' };
    const result = await save(input);
    if (input.setNumber === 1) await correctionResponse;
    return result;
  });
  const clear = jest.spyOn(storage, 'clearSessionSet');
  await fireEvent.changeText(weight(), '125');
  if (order === 'clear first') {
    await fireEvent.press(checkbox());
    await fireEvent(weight(), 'blur');
    expect(writes).not.toHaveBeenCalled();
  } else if (order === 'blur first') {
    await fireEvent(weight(), 'blur');
    expect(await screen.findByText('Saving set…')).toBeVisible();
    expect(checkbox()).toBeEnabled();
    await fireEvent.press(checkbox());
    expect(clear).not.toHaveBeenCalled();
    await nextSet();
    await previousSet();
    expect(await screen.findByRole('checkbox', { name: 'Record set 1', checked: true })).toBeDisabled();
    expect(await storage.getActiveSession()).toMatchObject({ session: { exercises: [
      { sets: [{ actualWeight: 125 }, expect.anything(), expect.anything()] }, expect.anything(),
    ] } });
  } else {
    await fireEvent(weight(), 'blur');
    await screen.findByRole('button', { name: 'Retry set 1' });
    expect(checkbox()).toBeEnabled();
    await fireEvent.press(checkbox());
  }
  await nextSet();
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Record set 2' }));
  await screen.findByText('Exercise set 3 of 3');
  if (order === 'blur first') {
    await testRouter.back();
    await fireEvent.press(screen.getByRole('button', { name: 'Complete workout' }));
    expect(screen.getByRole('button', { name: 'Complete workout' })).toBeDisabled();
    expect(await storage.listSessions()).toEqual([]);
  } else {
    await goToExerciseSet(1);
    expect(await screen.findByRole('checkbox', { name: 'Record set 1', checked: false })).toBeEnabled();
    expect(weight()).toHaveDisplayValue('95');
    expect(reps()).toHaveDisplayValue('8');
    await testRouter.back();
    await fireEvent.press(screen.getByRole('button', { name: 'Complete workout' }));
  }
  await act(() => releaseCorrection());
  await fireEvent.press((await screen.findAllByRole('button', { name: /^Bench press,/ }))[0]);
  expect(clear).toHaveBeenCalledWith(expect.objectContaining({ expectedVersion: order === 'blur first' ? 2 : 1 }));
  expect(screen.queryByLabelText(/^Set 1\./)).toBeNull();
  expect(screen.getByLabelText(/^Set 2\./)).toBeVisible();
});

test('keeps a failed correction across routes, then reconciles a stale retry while preserving the draft', async () => {
  const storage = service();
  await loggingRoute(storage);
  await fireEvent.press(await screen.findByRole('checkbox', { name: 'Record set 1' }));
  await screen.findByText('Exercise set 2 of 3');
  await previousSet();
  const writes = jest.spyOn(storage, 'saveSessionSet').mockResolvedValueOnce({ ok: false, code: 'storage-failure' });
  const reps = () => screen.getByLabelText('Set 1 actual reps');
  await fireEvent.changeText(reps(), '3');
  await fireEvent(reps(), 'blur');
  const retry = () => screen.findByRole('button', { name: 'Retry set 1' });
  await retry();
  await goToBenchExercise(1);
  expect(await screen.findByLabelText('Set 1 actual reps')).toHaveDisplayValue('8');
  expect(screen.queryByRole('button', { name: 'Retry set 1' })).toBeNull();
  await goToBenchExercise(0);
  await goToExerciseSet(1);
  expect(await retry()).toBeVisible();
  expect(reps()).toHaveDisplayValue('3');

  const original = writes.mock.calls[0][0];
  expect(await storage.clearSessionSet({ ...original, operationId: 'other-clear' })).toMatchObject({ ok: true });
  await fireEvent.press(await retry());
  expect(await screen.findByRole('alert')).toHaveTextContent(/This set changed/);
  expect(screen.getByRole('checkbox', { name: 'Record set 1', checked: false })).toBeVisible();
  expect(reps()).toHaveDisplayValue('3');
  expect(writes.mock.calls[1][0]).toEqual(original);

  await fireEvent.press(await retry());
  expect(await screen.findByRole('checkbox', { name: 'Record set 1', checked: true })).toBeVisible();
  const rebased = writes.mock.calls[2][0];
  expect(rebased).toMatchObject({ expectedVersion: 2, actualWeight: 95, actualReps: 3 });
  expect(rebased.operationId).not.toBe(original.operationId);
  expect(reps()).toHaveDisplayValue('3');
});

test('a delayed clear receipt leaves a newer recording checked with its committed values', async () => {
  let loseResponse = false;
  const storage = service(() => {
    if (!loseResponse) return false;
    loseResponse = false;
    return true;
  });
  await loggingRoute(storage);
  await fireEvent.press(await screen.findByRole('checkbox', { name: 'Record set 1' }));
  await screen.findByText('Exercise set 2 of 3');
  await previousSet();
  const checked = await screen.findByRole('checkbox', { name: 'Record set 1', checked: true });
  const clear = storage.clearSessionSet;
  const clears = jest.spyOn(storage, 'clearSessionSet');
  loseResponse = true;
  await fireEvent.press(checked);
  const retry = await screen.findByRole('button', { name: 'Retry set 1' });
  expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t clear this set.');
  const [original] = clears.mock.calls[0];
  let releaseReceipt = () => {};
  const receipt = new Promise<void>(resolve => { releaseReceipt = resolve; });
  clears.mockImplementationOnce(async input => {
    const result = await clear(input);
    await receipt;
    return result;
  });
  await fireEvent.press(retry);
  expect(await storage.saveSessionSet({
    ...original, operationId: 'newer-recording', expectedVersion: 2, actualWeight: 107.5, actualReps: 0,
  })).toMatchObject({ ok: true });
  await nextSet();
  await previousSet();
  await act(() => releaseReceipt());
  expect(clears.mock.calls[1][0]).toEqual(original);
  expect(await screen.findByRole('checkbox', { name: 'Record set 1', checked: true, busy: false })).toBeEnabled();
  expect(screen.getByLabelText('Set 1 actual weight (lb)')).toHaveDisplayValue('107.5');
  expect(screen.getByLabelText('Set 1 actual reps')).toHaveDisplayValue('0');
  expect(screen.getByText('Attempted')).toBeVisible();
});

test('a zero-rep attempt starts rest and expiry wraps to the earliest unchecked set', async () => {
  await loggingRoute(service(), true);
  await goToExerciseSet(3);
  await fireEvent.changeText(screen.getByLabelText('Set 3 actual reps'), '0');
  jest.useFakeTimers();
  try {
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Record set 3' }));
    expect(screen.getByText('00:45')).toBeVisible();
    expect(screen.queryByText(/Up next/)).toBeNull();
    expect(screen.queryByText('8 reps × 95 lb')).toBeNull();
    expect(screen.queryByText('Collapse rest timer')).toBeNull();
    expect(screen.getByRole('button', { name: 'Collapse rest timer' })).toBeVisible();
    expect(screen.getByLabelText(/^Elapsed time/)).toBeVisible();
    await act(async () => jest.advanceTimersByTime(44000));
    expect(screen.getByText('00:01')).toBeVisible();
    await act(async () => jest.advanceTimersByTime(1000));
    expect(screen.getByRole('checkbox', { name: 'Record set 1', checked: false })).toBeVisible();
  } finally {
    jest.useRealTimers();
  }
});

test('retry after a lost confirmation recovers one rest, correction preserves its deadline and clearing the triggering set cancels it', async () => {
  let loseResponse = false;
  const storage = service(() => {
    const lose = loseResponse;
    loseResponse = false;
    return lose;
  });
  await loggingRoute(storage, true);
  jest.useFakeTimers();
  try {
    loseResponse = true;
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Record set 1' }));
    expect(screen.queryByRole('timer')).toBeNull();
    await act(async () => jest.advanceTimersByTime(10000));
    await fireEvent.press(screen.getByRole('button', { name: 'Retry set 1' }));
    expect(screen.getByText('00:35')).toBeVisible();
    await act(async () => jest.advanceTimersByTime(5000));
    await fireEvent.press(screen.getByRole('button', { name: 'Collapse rest timer' }));
    const reps = screen.getByLabelText('Set 1 actual reps');
    await fireEvent.changeText(reps, '6');
    await fireEvent(reps, 'blur');
    expect(screen.getByText('00:30')).toBeVisible();
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Record set 1' }));
    expect(screen.queryByText('00:30')).toBeNull();
    expect(screen.getByRole('checkbox', { name: 'Record set 1', checked: false })).toBeVisible();
  } finally {
    jest.useRealTimers();
  }
});

test('duration applies to future rests, disabling cancels and the last set returns to the list', async () => {
  await loggingRoute(service(), true);
  const settings = () => fireEvent.press(screen.getByRole('button', { name: /^Settings, tab/ }));
  const resume = () => fireEvent.press(screen.getByRole('button', { name: /^Templates, tab/ }));
  jest.useFakeTimers();
  try {
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Record set 1' }));
    await settings();
    await fireEvent.press(screen.getByRole('button', { name: 'Rest duration: 00:45' }));
    await fireEvent.press(screen.getByRole('radio', { name: '01:30' }));
    await resume();
    expect(screen.getByText('00:45')).toBeVisible();
    await act(async () => jest.advanceTimersByTime(45000));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Record set 2' }));
    expect(screen.getByText('01:30')).toBeVisible();
    await fireEvent.press(screen.getByRole('button', { name: 'Collapse rest timer' }));
    await previousSet();
    await act(async () => jest.advanceTimersByTime(3000));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Record set 1' }));
    expect(screen.getByText('01:27')).toBeVisible();
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Record set 1' }));
    expect(screen.getByText('01:30')).toBeVisible();
    await settings();
    await fireEvent(screen.getByRole('switch', { name: 'Rest timer' }), 'valueChange', false);
    await resume();
    expect(screen.queryByRole('timer')).toBeNull();
    await settings();
    await fireEvent(screen.getByRole('switch', { name: 'Rest timer' }), 'valueChange', true);
    await resume();
    await goToExerciseSet(3);
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Record set 3' }));
    expect(screen.getByRole('button', { name: /^Bench press.*3 of 3 sets recorded/ })).toBeVisible();
    expect(screen.queryByRole('timer')).toBeNull();
  } finally {
    jest.useRealTimers();
  }
});

const pressControl = (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));
const recordSet = (number: number) => fireEvent.press(screen.getByRole('checkbox', { name: `Record set ${number}` }));

test('collapsing and reopening reverse the same transition without stopping the countdown', async () => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  await loggingRoute(service(), true);
  jest.useFakeTimers();
  try {
    await recordSet(1);
    await fireEvent(screen.getByTestId('rest-dial'), 'layout', {
      nativeEvent: { layout: { width: 320, height: 320, x: 0, y: 68 } },
    });
    const start = jest.fn();
    const timing = jest.spyOn(Animated, 'timing').mockReturnValue({ start, stop: jest.fn(), reset: jest.fn() });
    await pressControl('Collapse rest timer');
    expect(screen.queryByRole('button', { name: /^Bench press, rest/ })).toBeNull();
    await act(async () => jest.advanceTimersByTime(1000));
    await act(() => start.mock.calls[0][0]({ finished: true }));
    await pressControl('Bench press, rest 00:44');
    start.mockClear();
    await fireEvent(screen.getByTestId('rest-dial'), 'layout', {
      nativeEvent: { layout: { width: 320, height: 320, x: 0, y: 68 } },
    });
    expect(start).toHaveBeenCalledTimes(1);
    const [progress, options] = timing.mock.calls[timing.mock.calls.length - 1];
    expect(options).toMatchObject({ toValue: 0, duration: 540, useNativeDriver: true });
    await act(async () => jest.advanceTimersByTime(1000));
    await act(() => {
      (progress as Animated.Value).setValue(0);
      start.mock.calls[0][0]({ finished: true });
    });
    expect(screen.getByText('00:43')).toBeVisible();
    start.mockClear();
    await pressControl('Skip rest');
    expect(screen.queryByRole('button', { name: /^Bench press, rest/ })).toBeNull();
    expect(screen.getByTestId('rest-dial', { includeHiddenElements: true })).toBeOnTheScreen();
    await act(() => start.mock.calls[0][0]({ finished: true }));
    expect(screen.getByText('Exercise set 2 of 3')).toBeVisible();
  } finally {
    jest.useRealTimers();
  }
});

test('expiry ends the live rest before the dial disappears and reveals the next set', async () => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  const { device, cues } = recordingAlerts();
  await loggingRoute(service(), true, device);
  jest.useFakeTimers();
  try {
    await recordSet(1);
    await fireEvent(screen.getByTestId('rest-dial'), 'layout', {
      nativeEvent: { layout: { width: 320, height: 320, x: 0, y: 68 } },
    });
    const start = jest.fn();
    jest.spyOn(Animated, 'timing').mockReturnValue({ start, stop: jest.fn(), reset: jest.fn() });
    await act(async () => jest.advanceTimersByTime(45000));
    expect(cues).toEqual(['sound haptics']);
    expect(screen.queryByRole('button', { name: /^Bench press, rest/ })).toBeNull();
    expect(screen.getByTestId('rest-dial', { includeHiddenElements: true })).toBeOnTheScreen();
    await act(() => start.mock.calls[0][0]({ finished: true }));
    expect(screen.getByText('Exercise set 2 of 3')).toBeVisible();
  } finally {
    jest.useRealTimers();
  }
});

test('Reduce Motion collapses and reopens the measured timer immediately', async () => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  await loggingRoute(service(), true);
  await recordSet(1);
  await fireEvent(screen.getByTestId('rest-dial'), 'layout', {
    nativeEvent: { layout: { width: 320, height: 320, x: 0, y: 68 } },
  });
  await pressControl('Collapse rest timer');
  await pressControl(/^Bench press, rest/);
  expect(screen.getByRole('timer')).toBeVisible();
  await pressControl('Skip rest');
  expect(screen.getByText('Exercise set 2 of 3')).toBeVisible();
});

test('one-off adjustments cap remaining time and subtracting to zero advances without changing the preference', async () => {
  await loggingRoute(service(), true);
  await pressControl(/^Settings, tab/);
  await pressControl('Rest duration: 00:45');
  await fireEvent.press(screen.getByRole('radio', { name: '10:00' }));
  await pressControl(/^Templates, tab/);
  jest.useFakeTimers();
  try {
    await recordSet(1);
    expect(screen.getByRole('button', { name: 'Add 15 seconds' })).toBeDisabled();
    await act(async () => jest.advanceTimersByTime(4000));
    await pressControl('Add 15 seconds');
    expect(screen.getByText('10:00')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Add 15 seconds' })).toBeDisabled();
    await pressControl('Subtract 15 seconds');
    expect(screen.getByText('09:45')).toBeVisible();
    await act(async () => { jest.setSystemTime(Date.now() + 575000); });
    await pressControl('Subtract 15 seconds');
    expect(screen.getByText('Exercise set 2 of 3')).toBeVisible();
    await recordSet(2);
    expect(screen.getByText('10:00')).toBeVisible();
    await pressControl('Skip rest');
    expect(screen.getByText('Exercise set 3 of 3')).toBeVisible();
  } finally {
    jest.useRealTimers();
  }
});

test('compact rest reopens the correct placement and replacement leaves one timer across screens', async () => {
  const { app } = await loggingRoute(service(), true);
  const first = app.getSearchParams().exerciseId;
  jest.useFakeTimers();
  try {
    await recordSet(1);
    await pressControl('Add 15 seconds');
    await testRouter.back();
    expect(screen.getByRole('button', { name: 'Bench press, rest 01:00' })).toBeVisible();
    await openBenchExercise(1);
    const second = app.getSearchParams().exerciseId;
    expect(second).not.toBe(first);
    await pressControl('Bench press, rest 01:00');
    expect(app.getSearchParams().exerciseId).toBe(first);
    expect(screen.getByRole('timer')).toBeVisible();
    await goToBenchExercise(1);
    await nextSet();
    await recordSet(2);
    expect(screen.getByText('00:45')).toBeVisible();
    await testRouter.back();
    await pressControl('Bench press, rest 00:45');
    expect(app.getSearchParams().exerciseId).toBe(second);
    expect(screen.getByRole('timer')).toBeVisible();
    await goToBenchExercise(0);
    await pressControl('Skip rest');
    expect(app.getSearchParams().exerciseId).toBe(first);
    expect(screen.getByText('Exercise set 2 of 3')).toBeVisible();
    await testRouter.back();
    expect(screen.queryByRole('button', { name: /rest/i })).toBeNull();
  } finally {
    jest.useRealTimers();
  }
});

test('failed completion retains rest until retry succeeds and a new workout starts without it', async () => {
  const storage = service();
  await loggingRoute(storage, true);
  await recordSet(1);
  await testRouter.back();
  jest.spyOn(storage, 'finalizeSession').mockResolvedValueOnce({ ok: false, code: 'storage-failure' });
  await pressControl('Complete workout');
  expect(screen.getByRole('button', { name: /^Bench press, rest/ })).toBeVisible();
  await pressControl('Retry completion');
  expect(await screen.findByText(/Completed.*min/)).toBeVisible();
  await pressControl(/^Home, tab/);
  await pressControl('Start workout');
  await pressControl(/^Logging plan/);
  expect(await screen.findByRole('button', { name: 'Complete workout' })).toBeVisible();
  expect(screen.queryByRole('button', { name: /rest/i })).toBeNull();
});

test('expiry on the list stays on the list and dismisses compact rest', async () => {
  const { app } = await loggingRoute(service(), true);
  jest.useFakeTimers();
  try {
    await recordSet(1);
    await testRouter.back();
    expect(screen.getByRole('button', { name: /^Bench press, rest/ })).toBeVisible();
    await act(async () => jest.advanceTimersByTime(45000));
    expect(app.getPathname()).toBe('/templates/active-workout');
    expect(screen.queryByRole('button', { name: /rest/i })).toBeNull();
  } finally {
    jest.useRealTimers();
  }
});

async function reopenLogging(secondsAway: number, restAlerts?: RestAlerts, failFirstRead = false) {
  await cleanup();
  closeConnections();
  jest.setSystemTime(Date.now() + secondsAway * 1000);
  const reopened = service();
  if (failFirstRead) jest.spyOn(reopened, 'getRest').mockRejectedValueOnce(new Error('SQLite busy'));
  await renderRouter({
    appDir: './app',
    overrides: { _layout: () => <RootLayout restAlerts={restAlerts} displayNameStore={namedDisplayStore} workoutServiceFactory={() => reopened} /> },
  });
  await fireEvent.press(await screen.findByRole('button', { name: 'Resume workout' }));
  await screen.findByRole('button', { name: 'Complete workout' });
}

test('reopening SQLite restores the adjusted deadline and skip remains final across restarts', async () => {
  await loggingRoute(service(), true);
  jest.useFakeTimers();
  try {
    await recordSet(1);
    await pressControl('Add 15 seconds');
    await act(async () => jest.advanceTimersByTime(25000));
    expect(screen.getByText('00:35')).toBeVisible();
    await reopenLogging(20);
    await pressControl('Bench press, rest 00:15');
    expect(screen.getByRole('timer')).toBeVisible();
    await pressControl('Skip rest');
    await reopenLogging(1);
    expect(screen.queryByRole('button', { name: /rest/i })).toBeNull();
    await openBenchExercise();
    expect(screen.getByText('Exercise set 2 of 3')).toBeVisible();
  } finally {
    jest.useRealTimers();
  }
});

test('an expired rest reopens on the next unchecked set without replaying and wraps after the last set', async () => {
  await loggingRoute(service(), true);
  jest.useFakeTimers();
  try {
    await nextSet();
    await recordSet(2);
    await reopenLogging(60);
    expect(screen.queryByRole('button', { name: /rest/i })).toBeNull();
    await openBenchExercise();
    expect(screen.getByText('Exercise set 3 of 3')).toBeVisible();
    await recordSet(3);
    await reopenLogging(60);
    await openBenchExercise();
    expect(screen.getByText('Exercise set 1 of 3')).toBeVisible();
  } finally {
    jest.useRealTimers();
  }
});

test('an interrupted set write keeps the prior rest and a committed replacement survives reopening', async () => {
  await loggingRoute(service(), true);
  jest.useFakeTimers();
  try {
    await recordSet(1);
    await goToBenchExercise(1);
    await nextSet();
    setBeforeWrite(async sql => {
      if (sql.includes('INSERT INTO session_set_receipts')) throw new Error('Disk full');
    });
    await recordSet(2);
    expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t save this set.');
    setBeforeWrite();
    await reopenLogging(5);
    await pressControl('Bench press, rest 00:40');
    expect(screen.getByRole('timer')).toBeVisible();
    await goToBenchExercise(1);
    await nextSet();
    await recordSet(2);
    await reopenLogging(10);
    await pressControl('Bench press, rest 00:35');
    expect(screen.getByRole('timer')).toBeVisible();
    await pressControl('Collapse rest timer');
    await goToExerciseSet(2);
    await recordSet(2);
    await reopenLogging(1);
    expect(screen.queryByRole('button', { name: /rest/i })).toBeNull();
  } finally {
    jest.useRealTimers();
  }
});

test('a transient interruption saving an adjustment does not lose the new deadline', async () => {
  await loggingRoute(service(), true);
  jest.useFakeTimers();
  try {
    await recordSet(1);
    setBeforeWrite(async sql => {
      if (!sql.startsWith('UPDATE workout_sessions SET active_rest')) return;
      setBeforeWrite();
      throw new Error('Busy');
    });
    await pressControl('Add 15 seconds');
    await reopenLogging(5);
    expect(screen.getByRole('button', { name: 'Bench press, rest 00:55' })).toBeVisible();
  } finally {
    jest.useRealTimers();
  }
});

function recordingAlerts(granted = true) {
  const scheduled = new Map<string, number>();
  const cues: string[] = [];
  let tap = (_id: string) => {};
  const device: RestAlerts = {
    async requestPermission() { return granted; },
    async schedule(rest) { scheduled.set(rest.id, rest.deadline); },
    async cancel(id) { scheduled.delete(id); },
    feedback({ sound, haptics }) { cues.push([sound && 'sound', haptics && 'haptics'].filter(Boolean).join(' ')); },
    onOpen(listener) { tap = listener; return () => {}; },
  };
  return { device, scheduled, cues, open: (id: string) => tap(id) };
}

test('rest alert follows the adjusted deadline and skipping leaves no sound or scheduled alert', async () => {
  const { device, scheduled, cues } = recordingAlerts();
  await loggingRoute(service(), true, device);
  jest.useFakeTimers();
  try {
    await recordSet(1);
    expect([...scheduled.values()]).toEqual([Date.now() + 45000]);
    await pressControl('Add 15 seconds');
    expect([...scheduled.values()]).toEqual([Date.now() + 60000]);
    await pressControl('Skip rest');
    expect(scheduled.size).toBe(0);
    await act(async () => jest.advanceTimersByTime(60000));
    expect(cues).toEqual([]);
  } finally {
    jest.useRealTimers();
  }
});

test('permission denial leaves foreground feedback and a link to system settings', async () => {
  const { device, scheduled, cues } = recordingAlerts(false);
  await loggingRoute(service(), true, device);
  jest.useFakeTimers();
  try {
    await recordSet(1);
    expect(scheduled.size).toBe(0);
    await pressControl(/^Settings, tab/);
    expect(screen.getByRole('button', { name: 'Open notification settings' })).toBeVisible();
    await fireEvent(screen.getByRole('switch', { name: 'Rest haptics' }), 'valueChange', false);
    await act(async () => jest.advanceTimersByTime(45000));
    expect(cues).toEqual(['sound']);
  } finally {
    jest.useRealTimers();
  }
});

test('a delivered rest alert opens the next set after expiry and process death', async () => {
  const notifications = jest.requireMock('expo-notifications');
  const { nativeAlerts } = jest.requireActual<typeof import('../src/services/rest-alerts')>('../src/services/rest-alerts');
  const { device } = recordingAlerts();
  const storage = service();
  const { app } = await loggingRoute(storage, true, { ...device, schedule: nativeAlerts.schedule });
  const exerciseId = app.getSearchParams().exerciseId;
  jest.useFakeTimers();
  try {
    await nextSet();
    await recordSet(2);
    const request = notifications.scheduleNotificationAsync.mock.lastCall[0];
    await act(async () => jest.advanceTimersByTime(45000));
    expect(await storage.getRest()).toBeNull();
    await cleanup();
    closeConnections();
    notifications.getLastNotificationResponse.mockReturnValueOnce({ notification: { request } });
    const reopened = service();
    const alerts = { ...device, onOpen: nativeAlerts.onOpen };
    const cold = await renderRouter({
      appDir: './app',
      overrides: { _layout: () => <RootLayout restAlerts={alerts} displayNameStore={namedDisplayStore} workoutServiceFactory={() => reopened} /> },
    });
    expect(await screen.findByText('Exercise set 3 of 3')).toBeVisible();
    expect(cold.getSearchParams().exerciseId).toBe(exerciseId);
  } finally {
    jest.useRealTimers();
  }
});

test('only the current completion notification opens the resting placement and its next unchecked set', async () => {
  const { device, scheduled, open } = recordingAlerts();
  const { app } = await loggingRoute(service(), true, device);
  const exerciseId = app.getSearchParams().exerciseId;
  jest.useFakeTimers();
  try {
    await recordSet(1);
    const [id] = scheduled.keys();
    await testRouter.back();
    await act(async () => jest.advanceTimersByTime(45000));
    await act(async () => open('stale'));
    expect(app.getPathname()).toBe('/templates/active-workout');
    await act(async () => open(id));
    expect(await screen.findByText('Exercise set 2 of 3')).toBeVisible();
    expect(app.getSearchParams().exerciseId).toBe(exerciseId);
  } finally {
    jest.useRealTimers();
  }
});

test('changing appearance updates the active rest banner without moving its deadline', async () => {
  const { device, scheduled } = recordingAlerts();
  let visible: LiveRest | null | undefined;
  await loggingRoute(service(), true, { ...device, live: {
    async publish(rest) { visible = rest; },
    onAction: () => () => {},
  } });
  await recordSet(1);
  const [[id, deadline]] = scheduled;
  await pressControl(/^Settings, tab/);
  for (const [label, colors] of [['Dark', themes.dark], ['Light', themes.light]] as const) {
    await fireEvent.press(screen.getByRole('radio', { name: label }));
    expect(visible).toMatchObject({ id, deadline, backgroundColor: colors.background, textColor: colors.text });
    expect(scheduled.get(id)).toBe(deadline);
  }
});

test('device countdown carries the next target and accepts actions only for the current rest', async () => {
  const { device, scheduled } = recordingAlerts();
  let visible: LiveRest | null | undefined;
  let control: Parameters<LiveRestDevice['onAction']>[0] = () => {};
  await loggingRoute(service(), true, { ...device, live: {
    async publish(rest) { visible = rest; },
    onAction(listener) { control = listener; return () => {}; },
  } });
  expect(visible).toBeNull();
  jest.useFakeTimers();
  try {
    await recordSet(1);
    const [id] = scheduled.keys();
    expect(visible).toMatchObject({ id, exerciseName: 'Bench press', completedSets: 1, totalSets: 3,
      nextSetNumber: 2, targetWeight: 105, targetReps: 6 });
    await act(async () => control('stale', 'skip'));
    expect(screen.getByText('00:45')).toBeVisible();
    await act(async () => control(id, 'extend'));
    expect(screen.getByText('01:00')).toBeVisible();
    expect(visible).toMatchObject({ deadline: Date.now() + 60000 });
    await act(async () => control(id, 'skip'));
    expect(scheduled.size).toBe(0);
    expect(visible).toBeNull();
  } finally {
    jest.useRealTimers();
  }
});

test('resuming after a shortened lock screen rest expires does not replay feedback', async () => {
  const { device, cues } = recordingAlerts();
  let deadline: number | null = null;
  const original = AppState.addEventListener;
  AppState.addEventListener = (type, callback) =>
    DeviceEventEmitter.addListener<string>(`app-state-${type}`, callback);
  try {
    await loggingRoute(service(), true, { ...device, live: {
      async publish() {},
      onAction: () => () => {},
      pendingDeadline: () => deadline,
    } });
    jest.useFakeTimers();
    await recordSet(1);
    await act(async () => DeviceEventEmitter.emit('app-state-change', 'background'));
    deadline = Date.now() + 30000;
    jest.setSystemTime(deadline + 5000);
    await act(async () => DeviceEventEmitter.emit('app-state-change', 'active'));
    expect(screen.queryByRole('button', { name: 'Skip rest' })).toBeNull();
    expect(cues).toEqual([]);
  } finally {
    AppState.addEventListener = original;
    jest.useRealTimers();
  }
});

test('a lock screen extension while closed survives the original deadline and a later skip stays silent', async () => {
  const { device, scheduled, cues } = recordingAlerts();
  await loggingRoute(service(), true, device);
  jest.useFakeTimers();
  try {
    await recordSet(1);
    const [id] = scheduled.keys();
    let deadline = Date.now() + 60000;
    const alerts: RestAlerts = { ...device, live: {
      async publish() {},
      onAction: () => () => {},
      pendingDeadline: restId => restId === id ? deadline : null,
    } };
    await reopenLogging(50, alerts);
    await pressControl('Bench press, rest 00:10');
    deadline = 0;
    await reopenLogging(1, alerts);
    expect(screen.queryByRole('button', { name: /rest/i })).toBeNull();
    expect(cues).toEqual([]);
  } finally {
    jest.useRealTimers();
  }
});

test('Android prompts once on the first rest even when fresh permission status is denied but askable', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  const notifications = jest.requireMock('expo-notifications');
  const { nativeAlerts } = jest.requireActual<typeof import('../src/services/rest-alerts')>('../src/services/rest-alerts');
  const askable = { status: 'denied', granted: false, canAskAgain: true };
  notifications.getPermissionsAsync.mockResolvedValue(askable);
  notifications.requestPermissionsAsync.mockResolvedValue(askable);
  const { device } = recordingAlerts();
  await loggingRoute(service(), true, { ...device, requestPermission: nativeAlerts.requestPermission });
  expect(notifications.requestPermissionsAsync).not.toHaveBeenCalled();
  await recordSet(1);
  expect(notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
  const [, channel] = notifications.setNotificationChannelAsync.mock.calls[0];
  expect(channel).not.toHaveProperty('sound');
  await pressControl('Add 15 seconds');
  await pressControl('Skip rest');
  await recordSet(2);
  expect(notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
  await pressControl(/^Settings, tab/);
  expect(screen.getByRole('button', { name: 'Open notification settings' })).toBeVisible();
});

test('a slow confirmation leaves the SQLite deadline unchanged for the screen and alert', async () => {
  const storage = service();
  const save = storage.saveSessionSet;
  jest.spyOn(storage, 'saveSessionSet').mockImplementation(async (...args) => {
    const result = await save(...args);
    jest.setSystemTime(Date.now() + 9000);
    return result;
  });
  const { device, scheduled } = recordingAlerts();
  await loggingRoute(storage, true, device);
  jest.useFakeTimers();
  try {
    const deadline = Date.now() + 45000;
    await recordSet(1);
    expect([...scheduled.values()]).toEqual([deadline]);
    expect(screen.getByText('00:36')).toBeVisible();
  } finally {
    jest.useRealTimers();
  }
});

test('a failed alert schedule and interrupted cancellation still publish and dismiss the device countdown', async () => {
  const { device, scheduled } = recordingAlerts();
  let visible: LiveRest | null | undefined;
  let failCancel = true;
  await loggingRoute(service(), true, {
    ...device,
    async schedule(rest, preferences) {
      await device.schedule(rest, preferences);
      throw new Error('Schedule response lost');
    },
    async cancel(id) {
      if (failCancel) {
        failCancel = false;
        throw new Error('Device busy');
      }
      await device.cancel(id);
    },
    live: { async publish(rest) { visible = rest; }, onAction: () => () => {} },
  });
  await recordSet(1);
  expect(visible).toMatchObject({ nextSetNumber: 2 });
  await pressControl('Skip rest');
  expect(visible).toBeNull();
  expect(scheduled.size).toBe(0);
});

test('clearing another set refreshes the wrapped live target without changing rest', async () => {
  const { device, scheduled } = recordingAlerts();
  let visible: LiveRest | null | undefined;
  await loggingRoute(service(), true, {
    ...device, live: { async publish(rest) { visible = rest; }, onAction: () => () => {} },
  });
  await recordSet(1);
  await pressControl('Skip rest');
  await nextSet();
  await recordSet(3);
  const [[id, deadline]] = scheduled;
  expect(visible).toMatchObject({ id, deadline, nextSetNumber: 2, completedSets: 2, totalSets: 3 });
  await pressControl('Collapse rest timer');
  await goToExerciseSet(1);
  await recordSet(1);
  expect(visible).toMatchObject({ id, deadline, nextSetNumber: 1, completedSets: 1, totalSets: 3 });
  await pressControl(/^Bench press, rest/);
  expect(screen.getByRole('timer')).toBeVisible();
});

test('a cold lock-screen action is reconciled at tap time before deciding whether rest expired', async () => {
  const { device, scheduled } = recordingAlerts();
  await loggingRoute(service(), true, device);
  jest.useFakeTimers();
  try {
    await recordSet(1);
    const [id] = scheduled.keys();
    let visible: LiveRest | null | undefined;
    const alerts: RestAlerts = { ...device, live: {
      async publish(value) { visible = value; },
      onAction: () => () => {},
      takeActions: () => [
        { id: 'old', action: 'skip', timestamp: Date.now() - 22000 },
        { id, action: 'extend', timestamp: Date.now() - 20000 },
      ],
    } };
    await reopenLogging(50, alerts);
    expect(visible).toMatchObject({ id, deadline: Date.now() + 10000 });
    await pressControl('Bench press, rest 00:10');
    expect(screen.getByRole('timer')).toBeVisible();
  } finally {
    jest.useRealTimers();
  }
});

test('granting Android notification access during rest makes its ongoing countdown visible', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  const { device } = recordingAlerts();
  let granted = false;
  let grant!: () => void;
  let visible: LiveRest | null = null;
  const permission = new Promise<boolean>(resolve => {
    grant = () => { granted = true; resolve(true); };
  });
  await loggingRoute(service(), true, {
    ...device,
    requestPermission: () => permission,
    live: {
      async publish(value) { if (granted) visible = value; },
      onAction: () => () => {},
    },
  });
  await recordSet(1);
  expect(visible).toBeNull();
  await act(async () => grant());
  expect(visible).toMatchObject({ nextSetNumber: 2, exerciseName: 'Bench press' });
});

test('a committed set replaces the prior countdown without a second rest read', async () => {
  const storage = service();
  const { device, scheduled } = recordingAlerts();
  await loggingRoute(storage, true, device);
  await recordSet(1);
  await pressControl('Collapse rest timer');
  await goToExerciseSet(2);
  expect(scheduled.size).toBe(1);
  const [priorId] = scheduled.keys();
  const read = jest.spyOn(storage, 'getRest').mockRejectedValue(new Error('rest unavailable'));
  await recordSet(2);
  expect(screen.queryByText('Couldn’t save this set.')).toBeNull();
  expect(read).not.toHaveBeenCalled();
  expect(scheduled.has(priorId)).toBe(false);
  expect(scheduled.size).toBe(1);
  await pressControl('Collapse rest timer');
  await goToExerciseSet(2);
  expect(screen.getByRole('checkbox', { name: 'Record set 2', checked: true })).toBeVisible();
});

test('cold shortening cancels the old alert even when the new deadline passed during recovery', async () => {
  const { device, scheduled } = recordingAlerts();
  await loggingRoute(service(), true, device);
  jest.useFakeTimers();
  try {
    await recordSet(1);
    const [id] = scheduled.keys();
    await reopenLogging(31, { ...device, live: {
      async publish() {},
      onAction: () => () => {},
      takeActions: () => [{ id, action: 'shorten', timestamp: Date.now() - 3000 }],
    } });
    expect(scheduled.size).toBe(0);
  } finally {
    jest.useRealTimers();
  }
});

test('a late control cannot silence a countdown waiting for its expiry callback', async () => {
  const { device, scheduled, cues } = recordingAlerts();
  let control: Parameters<LiveRestDevice['onAction']>[0] = () => {};
  await loggingRoute(service(), true, { ...device, live: {
    async publish() {},
    onAction(listener) { control = listener; return () => {}; },
  } });
  jest.useFakeTimers();
  try {
    await recordSet(1);
    const [id] = scheduled.keys();
    await act(async () => jest.advanceTimersByTime(44999));
    jest.setSystemTime(Date.now() + 2);
    await act(async () => control(id, 'skip'));
    await act(async () => jest.advanceTimersByTime(1));
    expect(cues).toEqual(['sound haptics']);
  } finally {
    jest.useRealTimers();
  }
});

test('a slow receipt refresh cannot overwrite a newer rest', async () => {
  let loseResponse = false;
  const storage = service(() => {
    const lose = loseResponse;
    loseResponse = false;
    return lose;
  });
  const { device, scheduled } = recordingAlerts();
  await loggingRoute(storage, true, device);
  loseResponse = true;
  await recordSet(1);
  const getSession = storage.getActiveSession;
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  jest.spyOn(storage, 'getActiveSession').mockImplementationOnce(async () => {
    const snapshot = await getSession();
    await pending;
    return snapshot;
  });
  await pressControl('Retry set 1');
  await nextSet();
  await recordSet(2);
  const latest = await storage.getRest();
  expect(latest?.setNumber).toBe(2);
  await act(() => release());
  expect([...scheduled.keys()]).toEqual([latest?.id]);
});

test('retries a transient startup rest read without resetting the saved deadline', async () => {
  await loggingRoute(service(), true);
  jest.useFakeTimers();
  try {
    await recordSet(1);
    await reopenLogging(10, undefined, true);
    expect(screen.getByRole('button', { name: 'Bench press, rest 00:35' })).toBeVisible();
    expect(screen.queryByText(/Rest timer changes may not survive/)).toBeNull();
  } finally {
    jest.useRealTimers();
  }
});

test('granting notification access in device settings schedules the running rest on resume', async () => {
  jest.spyOn(AppState, 'addEventListener').mockImplementation((type, listener) =>
    DeviceEventEmitter.addListener(`app-state-${type}`, listener));
  const { device, scheduled } = recordingAlerts(false);
  const storage = service();
  await loggingRoute(storage, true, device);
  await recordSet(1);
  const saved = await storage.getRest();
  expect(scheduled.size).toBe(0);
  await pressControl(/^Settings, tab/);
  expect(screen.getByRole('button', { name: 'Open notification settings' })).toBeVisible();
  await act(async () => DeviceEventEmitter.emit('app-state-change', 'background'));
  device.requestPermission = async () => true;
  await act(async () => DeviceEventEmitter.emit('app-state-change', 'active'));
  expect([...scheduled]).toEqual([[saved?.id, saved?.deadline]]);
  await pressControl(/^Settings, tab/);
  expect(screen.queryByRole('button', { name: 'Open notification settings' })).toBeNull();
});
