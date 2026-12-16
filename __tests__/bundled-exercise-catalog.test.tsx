import { fireEvent, screen, testRouter, within } from 'expo-router/testing-library';
import { renderLocalRouter } from '../test-support/local-router';

afterEach(() => jest.restoreAllMocks());

test('the default catalog can be searched and inspected without a network connection', async () => {
  const fetch = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Offline'));
  const app = await renderLocalRouter({ initialUrl: '/templates' });
  await fireEvent.press(await screen.findByRole('button', { name: 'Exercise catalog' }));
  expect(await screen.findByRole('link', { name: 'Exercise data by RepDB' })).toBeVisible();
  await fireEvent.changeText(await screen.findByRole('search', { name: 'Search exercises' }), 'BARBELL BENCH PRESS');
  await fireEvent.press(screen.getByRole('button', { name: 'Muscle group: All muscles' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Chest' }));
  await fireEvent.press(screen.getByRole('button', { name: /^View Barbell Bench Press\./ }));
  expect(app.getPathname()).toBe('/templates/catalog-exercise');
  expect(screen.getByText('1. Lie flat on a bench with your eyes under the bar.')).toBeVisible();
  await testRouter.back('/templates/catalog');
  expect(screen.getByRole('search', { name: 'Search exercises' })).toHaveDisplayValue('BARBELL BENCH PRESS');
  expect(screen.getByRole('button', { name: 'Muscle group: Chest' })).toBeVisible();
  expect(fetch).not.toHaveBeenCalled();
});

test('both poses use packaged images when browsing and after saving a template', async () => {
  const app = await renderLocalRouter({ initialUrl: '/templates' });
  await fireEvent.press(await screen.findByRole('button', { name: 'Create template' }));
  await fireEvent.changeText(screen.getByLabelText('Template title'), 'Paired poses');
  await fireEvent.press(screen.getByRole('button', { name: 'Add exercise' }));
  await fireEvent.changeText(await screen.findByRole('search', { name: 'Search exercises' }), 'BARBELL BENCH PRESS');
  const catalogRow = screen.getByRole('button', { name: /^View Barbell Bench Press\./ });
  const catalogThumbnail = within(catalogRow).getByTestId('exercise-thumbnail', { includeHiddenElements: true });
  const startSource = catalogThumbnail.props.source;
  await fireEvent.press(catalogRow);
  expect(app.getSearchParams().catalogId).toBe('repdb:bench-press');
  expect(screen.getByRole('image', { name: 'Barbell Bench Press — Start image' })).toHaveProp('source', startSource);
  await expectBundledPoses();
  expect(screen.queryByRole('button', { name: 'Add to template' })).toBeNull();
  await testRouter.back();
  expect(app.getPathname()).toBe('/templates/catalog');
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Select Barbell Bench Press' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Add 1 exercise' }));
  expect(screen.queryByTestId('exercise-thumbnail', { includeHiddenElements: true })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Sets for exercise 1' }));
  await fireEvent.changeText(screen.getByLabelText('Exercise 1 set 1 weight (lb)'), '10');
  await fireEvent.changeText(screen.getByLabelText('Exercise 1 set 1 reps'), '8');
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  const exercise = await screen.findByRole('button', { name: 'Barbell Bench Press' });
  expect(screen.getByTestId('exercise-thumbnail', { includeHiddenElements: true })).toHaveProp('source', startSource);
  await fireEvent.press(exercise);
  expect(app.getPathname()).toBe('/templates/exercise');
  expect(screen.getByLabelText('Set 1: 8 reps × 10 lb')).toBeVisible();
  await expectBundledPoses();
});

async function expectBundledPoses() {
  const localSource = [expect.objectContaining({ __packager_asset: true })];
  expect(screen.getByRole('image', { name: 'Barbell Bench Press — Start image' })).toHaveProp('source', localSource);
  await fireEvent.press(screen.getByRole('button', { name: 'Next image' }));
  expect(screen.getByRole('image', { name: 'Barbell Bench Press — Peak image' })).toHaveProp('source', localSource);
}

test('equipment totals cover the entire bundled catalog in stable order during a search', async () => {
  await renderLocalRouter({ initialUrl: '/templates' });
  await fireEvent.press(await screen.findByRole('button', { name: 'Exercise catalog' }));
  await fireEvent.changeText(await screen.findByRole('search', { name: 'Search exercises' }), 'Barbell bench press');
  await fireEvent.press(screen.getByRole('button', { name: 'Equipment: All' }));
  expect(screen.getAllByRole('checkbox').map(row => row.props.accessibilityLabel)).toEqual([
    'No equipment, 217 exercises', 'Barbell, 98 exercises', 'Dumbbells, 88 exercises',
    'Kettlebells, 68 exercises', 'Other equipment, 68 exercises', 'Strength machines, 40 exercises',
    'Resistance bands, 34 exercises', 'Cable machines, 33 exercises', 'EZ bar, 21 exercises',
    'Smith machine, 19 exercises', 'TRX bands, 12 exercises', 'Cardio equipment, 10 exercises',
  ]);
});

test('template selection summarizes partial equipment choices and can clear them', async () => {
  await renderLocalRouter({ initialUrl: '/templates' });
  await fireEvent.press(await screen.findByRole('button', { name: 'Create template' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Add exercise' }));
  await fireEvent.changeText(await screen.findByRole('search', { name: 'Search exercises' }), 'BARBELL BENCH PRESS');
  await fireEvent.press(screen.getByRole('button', { name: 'Equipment: All' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Barbell types' }));
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Flat bench' }));
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Dumbbells, 88 exercises' }));
  expect(screen.getByText('No matching exercises')).toBeVisible();
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Barbell' }));
  expect(screen.getByRole('checkbox', { name: 'Select Barbell Bench Press' })).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Equipment: Barbell + 2 more' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Clear equipment' }));
  expect(screen.getByRole('button', { name: 'Equipment: All', expanded: false })).toBeVisible();
  expect(screen.getByRole('search', { name: 'Search exercises' })).toHaveDisplayValue('BARBELL BENCH PRESS');
});
