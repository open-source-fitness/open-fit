import { randomUUID as mockRandomUUID } from 'node:crypto';
import { namedDisplayStore } from '../test-support/local-router';
import { cleanup, fireEvent, renderRouter, screen, testRouter } from 'expo-router/testing-library';
import RootLayout from '../app/_layout';
import { createSampleWorkoutService } from '../src/services/sample-workout-service';
import { createExerciseCatalogService } from '../src/services/exercise-catalog-service';
import type { WorkoutService } from '../src/services/workout-service';
import { setupSqliteRouteHarness } from '../test-support/sqlite-route';

jest.mock('expo-crypto', () => ({ randomUUID: () => mockRandomUUID() }));

const sqlite = setupSqliteRouteHarness();

const bench = {
  id: 'bench', name_en: 'Bench press', equipment: 'barbell',
  primary_muscles: ['pectoralis_major'], secondary_muscles: ['triceps_brachii'],
  instructions_en: ['Lie on the bench.', 'Press the bar upward.'],
  images: { flat: { start: 'images/start.webp', peak: 'images/peak.webp' } },
};

const benchPlacement = {
  id: 'bench-placement', catalogId: 'repdb:bench', name: 'Bench press',
  primaryMuscles: [], secondaryMuscles: [], equipment: { kind: 'none' },
  sets: [{ setNumber: 1, targetWeight: 100.5, targetReps: 8 }],
} as const;

async function openCatalog(
  records: readonly unknown[] = [bench], initialUrl = '/templates',
  workoutServiceFactory: () => WorkoutService = createSampleWorkoutService,
) {
  const loadPayload = jest.fn(async () => ({ schema_version: 3, count: records.length, exercises: records }));
  const service = createExerciseCatalogService(loadPayload);
  const app = await renderRouter({
    appDir: './app', overrides: { _layout: () => <RootLayout workoutServiceFactory={workoutServiceFactory} displayNameStore={namedDisplayStore} catalogService={service} /> },
  }, { initialUrl });
  if (initialUrl === '/templates') {
    await fireEvent.press(await screen.findByRole('button', { name: 'Exercise catalog' }));
    await screen.findByText('Bench press');
  }
  return { loadPayload, app };
}

async function openBenchDetail(workoutServiceFactory: () => WorkoutService) {
  await openCatalog([bench], '/templates', workoutServiceFactory);
  await fireEvent.press(screen.getByRole('button', { name: /^View Bench press(?:\.|$)/ }));
}

test('records and updates decimal pounds from the catalog and shows the saved maximum after app relaunch', async () => {
  await openBenchDetail(() => sqlite.service());
  expect(await screen.findByText('No maximum recorded.')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Record maximum' }));
  await fireEvent.changeText(screen.getByLabelText('Maximum weight (lb)'), '125.5');
  await fireEvent.press(screen.getByRole('button', { name: 'Save maximum' }));
  expect(await screen.findByText('125.5 lb')).toBeVisible();

  await fireEvent.press(screen.getByRole('button', { name: 'Edit maximum' }));
  expect(screen.getByLabelText('Maximum weight (lb)')).toHaveDisplayValue('125.5');
  await fireEvent.changeText(screen.getByLabelText('Maximum weight (lb)'), '137.25');
  await fireEvent.press(screen.getByRole('button', { name: 'Save maximum' }));
  expect(await screen.findByText('137.25 lb')).toBeVisible();

  await cleanup();
  sqlite.closeConnections();
  await openBenchDetail(() => sqlite.service());
  expect(await screen.findByText('137.25 lb')).toBeVisible();
});

test('keeps the entered weight after a lost save response and a retry shows the newer committed maximum', async () => {
  let loseResponse = false;
  const service = sqlite.service(() => {
    const lose = loseResponse;
    loseResponse = false;
    return lose;
  });
  await openBenchDetail(() => service);
  await fireEvent.press(await screen.findByRole('button', { name: 'Record maximum' }));
  await fireEvent.changeText(screen.getByLabelText('Maximum weight (lb)'), '125.5');
  loseResponse = true;
  await fireEvent.press(screen.getByRole('button', { name: 'Save maximum' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t save the maximum. Please try again.');
  expect(screen.getByLabelText('Maximum weight (lb)')).toHaveDisplayValue('125.5');

  await service.saveExerciseMaximum({ catalogId: 'repdb:bench', pounds: 140, operationId: 'newer-save' });
  await fireEvent.press(screen.getByRole('button', { name: 'Retry save' }));
  expect(await screen.findByText('140 lb')).toBeVisible();
  expect(screen.queryByLabelText('Maximum weight (lb)')).toBeNull();
});

test('rejects invalid maximum weights and keeps the saved weight visible and intact', async () => {
  const service = sqlite.service();
  await service.saveExerciseMaximum({ catalogId: 'repdb:bench', pounds: 125.5, operationId: 'initial-save' });
  await openBenchDetail(() => service);
  await fireEvent.press(await screen.findByRole('button', { name: 'Edit maximum' }));

  for (const invalid of ['', '0', '-25', 'Infinity', '1e999', '0x10', '25 lb']) {
    await fireEvent.changeText(screen.getByLabelText('Maximum weight (lb)'), invalid);
    await fireEvent.press(screen.getByRole('button', { name: 'Save maximum' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a positive weight in pounds.');
    expect(screen.getByLabelText('Maximum weight (lb)')).toHaveDisplayValue(invalid);
    expect(screen.getByText('125.5 lb')).toBeVisible();
  }

  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  await testRouter.back('/templates/catalog');
  await fireEvent.press(screen.getByRole('button', { name: /^View Bench press(?:\.|$)/ }));
  expect(await screen.findByText('125.5 lb')).toBeVisible();
});

test('removes a maximum immediately when the saved template only has fixed-weight targets', async () => {
  const service = sqlite.service();
  await service.saveExerciseMaximum({ catalogId: benchPlacement.catalogId, pounds: 125.5, operationId: 'initial' });
  const template = await service.createTemplate({ title: 'Press', description: '', exercises: [benchPlacement] });
  expect(template.exercises[0].sets[0].targetPercentage).toBe(80.1);

  await openBenchDetail(() => service);
  await fireEvent.press(await screen.findByRole('button', { name: 'Remove maximum' }));
  expect(await screen.findByText('No maximum recorded.')).toBeVisible();

  sqlite.closeConnections();
  const reopened = sqlite.service();
  expect(await reopened.getExerciseMaximum(benchPlacement.catalogId)).toBeNull();
  expect((await reopened.getTemplate(template.id))?.exercises[0].sets).toEqual(benchPlacement.sets);
});

test('explains conversion, preserves targets on cancel, and retries a confirmed removal after a write fails', async () => {
  const service = sqlite.service();
  const { catalogId } = benchPlacement;
  await service.saveExerciseMaximum({ catalogId, pounds: 120.0625, operationId: 'initial' });
  const saved = await service.saveTemplate({ mode: 'create', content: { title: 'Press', description: '', exercises: [{
    ...benchPlacement,
    sets: [{ setNumber: 1, targetMode: 'percentage', targetPercentage: 80, targetReps: 8 }],
  }] } });
  if (!saved.ok) throw new Error(saved.code);

  await openBenchDetail(() => service);
  await fireEvent.press(await screen.findByRole('button', { name: 'Remove maximum' }));
  expect(await screen.findByText(/will become fixed-weight targets at their last calculated pounds/)).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('button', { name: 'Confirm removal' })).toBeNull();
  expect(screen.getByText('120.0625 lb')).toBeVisible();
  expect(await service.getExerciseMaximum(catalogId)).toBe(120.0625);
  expect(await service.getTemplate(saved.template.id)).toEqual(saved.template);

  await fireEvent.press(screen.getByRole('button', { name: 'Remove maximum' }));
  sqlite.setBeforeWrite(async sql => {
    if (sql.startsWith('UPDATE workout_templates')) throw new Error('Conversion failed');
  });
  await fireEvent.press(await screen.findByRole('button', { name: 'Confirm removal' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t remove the maximum. Please try again.');
  expect(screen.getByText('120.0625 lb')).toBeVisible();
  expect(await service.getTemplate(saved.template.id)).toEqual(saved.template);

  sqlite.setBeforeWrite();
  await fireEvent.press(screen.getByRole('button', { name: 'Retry removal' }));
  expect(await screen.findByText('No maximum recorded.')).toBeVisible();
  expect((await service.getTemplate(saved.template.id))?.exercises[0].sets).toEqual([
    { setNumber: 1, targetWeight: 96.1, targetReps: 8 },
  ]);
});

test('retrying an immediate removal after a lost response shows a newer maximum without removing it', async () => {
  let loseResponse = false;
  const service = sqlite.service(() => {
    const lose = loseResponse;
    loseResponse = false;
    return lose;
  });
  const { catalogId } = benchPlacement;
  await service.saveExerciseMaximum({ catalogId, pounds: 125.5, operationId: 'initial' });
  await openBenchDetail(() => service);
  loseResponse = true;
  await fireEvent.press(await screen.findByRole('button', { name: 'Remove maximum' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t remove the maximum. Please try again.');

  expect(await service.getExerciseMaximum(catalogId)).toBeNull();
  await service.saveExerciseMaximum({ catalogId, pounds: 140, operationId: 'newer' });
  await fireEvent.press(screen.getByRole('button', { name: 'Retry removal' }));
  expect(await screen.findByText('140 lb')).toBeVisible();
  expect(await service.getExerciseMaximum(catalogId)).toBe(140);
});

test('a catalog card opens image-first details and Back preserves the filtered visit without reloading again', async () => {
  const { loadPayload, app } = await openCatalog();
  await fireEvent.changeText(screen.getByRole('search', { name: 'Search exercises' }), 'PRESS');
  await fireEvent.press(screen.getByRole('button', { name: 'Muscle group: All muscles' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Chest' }));
  await fireEvent.press(screen.getByRole('button', { name: 'View Bench press. Primary muscles: Chest. Secondary muscles: Triceps. Equipment: Barbell' }));
  expect(app.getPathname()).toBe('/templates/catalog-exercise');
  expect(screen.getByRole('image', { name: 'Bench press — Start image' })).toHaveProp('source', [{ uri: 'https://exercise-dataset.com/images/start.webp' }]);
  expect(screen.getByText('Start · 1 of 2')).toBeVisible();
  expect(screen.getByText('Primary muscles: Chest')).toBeVisible();
  expect(screen.getByText('Secondary muscles: Triceps')).toBeVisible();
  expect(screen.getByText('Equipment: Barbell')).toBeVisible();
  expect(screen.getByText('1. Lie on the bench.')).toBeVisible();
  expect(screen.getByText('2. Press the bar upward.')).toBeVisible();
  await testRouter.back('/templates/catalog');
  expect(screen.getByRole('search', { name: 'Search exercises' })).toHaveDisplayValue('PRESS');
  expect(screen.getByRole('button', { name: 'Muscle group: Chest' })).toBeVisible();
  expect(loadPayload).toHaveBeenCalledTimes(1);
});

test('paired illustrations support swiping and accessible previous/next controls', async () => {
  await openCatalog();
  await fireEvent.press(screen.getByRole('button', { name: /^View Bench press(?:\.|$)/ }));
  expect(screen.getByRole('button', { name: 'Previous image' })).toBeDisabled();
  await fireEvent.press(screen.getByRole('button', { name: 'Next image' }));
  expect(screen.getByText('Peak · 2 of 2')).toBeVisible();
  expect(screen.getByRole('image', { name: 'Bench press — Peak image' })).toHaveProp('source', [{ uri: 'https://exercise-dataset.com/images/peak.webp' }]);
  expect(screen.getByRole('button', { name: 'Next image' })).toBeDisabled();
  await fireEvent.press(screen.getByRole('button', { name: 'Previous image' }));
  expect(screen.getByText('Start · 1 of 2')).toBeVisible();
  await fireEvent(screen.getByLabelText('Exercise images'), 'momentumScrollEnd', {
    nativeEvent: { contentOffset: { x: 320, y: 0 }, layoutMeasurement: { width: 320 } },
  });
  expect(screen.getByText('Peak · 2 of 2')).toBeVisible();
});

test('image loading and failure are independent of the other pose and exercise information', async () => {
  await openCatalog();
  await fireEvent.press(screen.getByRole('button', { name: /^View Bench press(?:\.|$)/ }));
  expect(screen.getByLabelText('Loading Start image')).toBeVisible();
  await fireEvent(screen.getByRole('image', { name: 'Bench press — Start image' }), 'error', { nativeEvent: { error: 'offline' } });
  expect(screen.getByText('Image unavailable')).toBeVisible();
  expect(screen.queryByLabelText('Loading Start image')).toBeNull();
  expect(screen.getByText('1. Lie on the bench.')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Next image' }));
  expect(screen.getByLabelText('Loading Peak image')).toBeVisible();
  await fireEvent(screen.getByRole('image', { name: 'Bench press — Peak image' }), 'load', { nativeEvent: {} });
  expect(screen.queryByLabelText('Loading Peak image')).toBeNull();
  expect(screen.getByRole('image', { name: 'Bench press — Peak image' })).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Previous image' }));
  expect(screen.getByText('Image unavailable')).toBeVisible();
});

test('main-only images use the large illustration without pose controls or missing instructions', async () => {
  await openCatalog([{ ...bench, instructions_en: undefined, images: { flat: { main: 'images/main.webp' } } }]);
  await fireEvent.press(screen.getByRole('button', { name: /^View Bench press(?:\.|$)/ }));
  expect(screen.getByRole('image', { name: 'Bench press — Illustration image' })).toHaveProp('source', [{ uri: 'https://exercise-dataset.com/images/main.webp' }]);
  expect(screen.queryByRole('button', { name: 'Next image' })).toBeNull();
  expect(screen.queryByText('Instructions')).toBeNull();
});

test('an exercise without imagery still opens its information with an unavailable placeholder', async () => {
  await openCatalog([{ ...bench, images: undefined }]);
  await fireEvent.press(screen.getByRole('button', { name: /^View Bench press(?:\.|$)/ }));
  expect(screen.getByText('Image unavailable')).toBeVisible();
  expect(screen.getByText('Equipment: Barbell')).toBeVisible();
  expect(screen.getByText('1. Lie on the bench.')).toBeVisible();
});

test('direct detail entry offers Open catalog without reloading until the user chooses it', async () => {
  const { loadPayload, app } = await openCatalog([bench], '/templates/catalog-exercise?catalogId=repdb%3Abench');
  expect(await screen.findByText('Open the catalog to view this exercise')).toBeVisible();
  expect(loadPayload).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: 'Open catalog' }));
  expect(app.getPathname()).toBe('/templates/catalog');
  expect(await screen.findByText('Bench press')).toBeVisible();
  expect(loadPayload).toHaveBeenCalledTimes(1);
});

test('detail survives tab changes and selecting another exercise starts its own gallery', async () => {
  const { loadPayload } = await openCatalog([bench, { ...bench, id: 'other', name_en: 'Incline press' }]);
  await fireEvent.press(screen.getByRole('button', { name: /^View Bench press(?:\.|$)/ }));
  await fireEvent.press(screen.getByRole('button', { name: 'Next image' }));
  await fireEvent.press(screen.getByRole('button', { name: /^Workouts, tab/ }));
  await fireEvent.press(screen.getByRole('button', { name: /^Templates, tab/ }));
  expect(screen.getByText('Peak · 2 of 2')).toBeVisible();
  await testRouter.back('/templates/catalog');
  await fireEvent.press(screen.getByRole('button', { name: /^View Incline press(?:\.|$)/ }));
  expect(screen.getByText('Start · 1 of 2')).toBeVisible();
  expect(screen.getByRole('image', { name: 'Incline press — Start image' })).toBeVisible();
  expect(loadPayload).toHaveBeenCalledTimes(1);
});
