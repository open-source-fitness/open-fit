import { renderLocalRouter, namedDisplayStore } from '../test-support/local-router';
import { fireEvent, renderRouter, screen, testRouter } from 'expo-router/testing-library';
import RootLayout from '../app/_layout';
import { createSampleWorkoutService } from '../src/services/sample-workout-service';
import { createExerciseCatalogService } from '../src/services/exercise-catalog-service';

test('saved template exercise opens current catalog details and its maximum without browsing the catalog', async () => {
  const service = {
    ...createSampleWorkoutService(),
    async getExerciseMaximum(catalogId: string) { return catalogId === 'repdb:bench-press' ? 140.5 : null; },
  };
  const catalog = createExerciseCatalogService(async () => ({
    schema_version: 3, count: 1, exercises: [{
      id: 'bench-press', name_en: 'Barbell bench press', equipment: 'barbell',
      instructions_en: ['Press the bar upward.'],
    }],
  }));
  const app = await renderRouter({
    appDir: './app',
    overrides: { _layout: () => <RootLayout workoutServiceFactory={() => service} displayNameStore={namedDisplayStore} catalogService={catalog} /> },
  }, { initialUrl: '/templates' });
  await fireEvent.press(await screen.findByRole('button', { name: /Upper body/ }));
  await fireEvent.press(screen.getByRole('button', { name: 'Bench press' }));
  await fireEvent.press(await screen.findByRole('button', { name: 'View catalog exercise' }));
  expect(app.getPathname()).toBe('/templates/catalog-exercise');
  expect(await screen.findByText('Barbell bench press')).toBeVisible();
  expect(screen.getByText('1. Press the bar upward.')).toBeVisible();
  expect(await screen.findByText('140.5 lb')).toBeVisible();
  await testRouter.back();
  expect(await screen.findByLabelText('Set 1: 8 reps × 95 lb')).toBeVisible();
});

test('retired exercise placements show their saved details and share one maximum', async () => {
  const service = {
    ...createSampleWorkoutService(),
    async getExerciseMaximum(catalogId: string) { return catalogId === 'repdb:retired-press' ? 125.25 : null; },
  };
  const [template] = await service.listTemplates();
  const retired = {
    ...template.exercises[0],
    catalogId: 'repdb:retired-press' as const,
    name: 'Retired press',
    instructions: ['Use the tall rack.'],
    images: { preferred: 'main' as const, main: 'https://example.org/retired-press.webp' },
  };
  await service.updateTemplate(template.id, {
    ...template, exercises: [retired, { ...retired, id: 'second-press', name: 'Earlier press name' }],
  });
  const catalog = createExerciseCatalogService(async () => ({
    schema_version: 3, count: 1, exercises: [{ id: 'press', name_en: 'Retired press', equipment: 'dumbbell' }],
  }));
  await renderRouter({
    appDir: './app',
    overrides: { _layout: () => <RootLayout workoutServiceFactory={() => service} displayNameStore={namedDisplayStore} catalogService={catalog} /> },
  }, { initialUrl: '/templates' });
  await fireEvent.press(await screen.findByRole('button', { name: /Upper body/ }));
  await fireEvent.press(screen.getByRole('button', { name: 'Retired press' }));
  await fireEvent.press(await screen.findByRole('button', { name: 'View catalog exercise' }));
  expect(await screen.findByRole('image', { name: 'Retired press — Illustration image' })).toHaveProp(
    'source', [{ uri: 'https://example.org/retired-press.webp' }],
  );
  expect(screen.getByText('Equipment: Barbell')).toBeVisible();
  expect(screen.getByText('1. Use the tall rack.')).toBeVisible();
  expect(await screen.findByText('125.25 lb')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Edit maximum' })).toBeVisible();
  await testRouter.back();
  await testRouter.back();
  await fireEvent.press(screen.getByRole('button', { name: 'Earlier press name' }));
  await fireEvent.press(await screen.findByRole('button', { name: 'View catalog exercise' }));
  expect(await screen.findByText('Earlier press name')).toBeVisible();
  expect(await screen.findByText('125.25 lb')).toBeVisible();
});

test('saved template overview opens an exercise image and compact read-only sets from saved snapshots', async () => {
  const service = createSampleWorkoutService();
  const template = (await service.listTemplates())[0];
  await service.updateTemplate(template.id, { ...template, exercises: template.exercises.map((exercise) => ({
    ...exercise, images: { preferred: 'main', main: 'https://example.org/saved-exercise.webp' },
  })) });
  const app = await renderRouter({ appDir: './app', overrides: { _layout: () => <RootLayout workoutServiceFactory={() => service} displayNameStore={namedDisplayStore} /> } }, { initialUrl: '/templates' });
  await fireEvent.press(await screen.findByRole('button', { name: /Upper body/ }));
  expect(screen.getByRole('button', { name: 'Bench press' })).toBeVisible();
  expect(screen.queryByLabelText('Set 1: 8 reps × 95 lb')).toBeNull();
  expect(screen.queryByText('3 sets')).toBeNull();
  expect(screen.queryByRole('image')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Bench press' }));
  expect(app.getPathname()).toBe('/templates/exercise');
  expect(await screen.findByRole('image', { name: 'Bench press — Illustration image' })).toHaveProp('source', [{ uri: 'https://example.org/saved-exercise.webp' }]);
  expect(screen.getByText('Primary muscles · Chest')).toBeVisible();
  expect(screen.getByText('Secondary muscles · Triceps')).toBeVisible();
  expect(screen.getByLabelText('Set 1: 8 reps × 95 lb')).toBeVisible();
  expect(screen.getByLabelText('Set 3: 8 reps × 115 lb')).toBeVisible();
  expect(screen.queryByLabelText('Exercise 1 set 1 reps')).toBeNull();
  expect(screen.queryByRole('button', { name: /Add set|Remove.*set/ })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: /^History, tab/ }));
  await fireEvent.press(screen.getByRole('button', { name: /^Templates, tab/ }));
  expect(screen.getByLabelText('Set 1: 8 reps × 95 lb')).toBeVisible();
  await testRouter.back();
  expect(app.getPathname()).toBe('/templates/upper-body');
  expect(screen.getByRole('button', { name: 'Dumbbell row' })).toBeVisible();
});

test('saved exercise detail handles missing imagery and missing placements without exposing editors', async () => {
  await renderLocalRouter({ initialUrl: '/templates/exercise?templateId=upper-body&exerciseId=placement-bench-press' });
  expect(await screen.findByText('Image unavailable')).toBeVisible();
  expect(screen.getByLabelText('Set 1: 8 reps × 95 lb')).toBeVisible();
  expect(screen.queryByRole('button', { name: /Add set|Save|Sets for/ })).toBeNull();
});

test('an earlier RepDB snapshot uses a matching packaged image and keeps its saved name and targets', async () => {
  const service = createSampleWorkoutService();
  const template = (await service.listTemplates())[0];
  await service.updateTemplate(template.id, {
    ...template,
    exercises: template.exercises.map((exercise) => ({
      ...exercise,
      name: 'Saved bench press',
      images: { preferred: 'main', main: 'https://exercise-dataset.com/images/flat/bench-press-start.webp' },
    })),
  });
  await renderRouter({
    appDir: './app',
    overrides: { _layout: () => <RootLayout workoutServiceFactory={() => service} displayNameStore={namedDisplayStore} /> },
  }, { initialUrl: '/templates/exercise?templateId=upper-body&exerciseId=placement-bench-press' });
  expect(await screen.findByRole('image', { name: 'Saved bench press — Illustration image' })).toHaveProp(
    'source', [expect.objectContaining({ __packager_asset: true })],
  );
  expect(screen.getByLabelText('Set 1: 8 reps × 95 lb')).toBeVisible();
});

test.each([
  'templateId=missing&exerciseId=placement-bench-press',
  'templateId=upper-body&exerciseId=missing',
])('saved exercise detail offers a return path when the record is missing: %s', async (query) => {
  const app = await renderLocalRouter({ initialUrl: `/templates/exercise?${query}` });
  expect(await screen.findByText('This template exercise couldn’t be found.')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Open templates' }));
  expect(app.getPathname()).toBe('/templates');
});
