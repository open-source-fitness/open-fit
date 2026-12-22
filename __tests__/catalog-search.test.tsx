import { namedDisplayStore } from '../test-support/local-router';
import { fireEvent, renderRouter, screen, testRouter } from 'expo-router/testing-library';
import RootLayout from '../app/_layout';
import { createSampleWorkoutService } from '../src/services/sample-workout-service';
import { createExerciseCatalogService } from '../src/services/exercise-catalog-service';

const exercises = [
  { id: 'z', name_en: 'Z press', equipment: 'dumbbell', primary_muscles: ['anterior_deltoid'] },
  { id: 'bench', name_en: 'Bench press', equipment: 'barbell', primary_muscles: ['pectoralis_major', 'triceps_brachii'] },
  { id: 'row', name_en: 'Cable row', equipment: 'cable', primary_muscles: ['latissimus_dorsi', 'rhomboids'] },
  { id: 'pushup', name_en: 'Push-up', is_bodyweight: true, primary_muscles: ['pectoralis_major'], secondary_muscles: ['triceps_brachii'] },
];

async function openCatalog(payload = exercises) {
  const loadPayload = jest.fn(async () => ({ schema_version: 3, count: payload.length, exercises: payload }));
  const catalogService = createExerciseCatalogService(loadPayload);
  await renderRouter({ appDir: './app', overrides: { _layout: () => <RootLayout workoutServiceFactory={createSampleWorkoutService} displayNameStore={namedDisplayStore} catalogService={catalogService} /> } }, { initialUrl: '/templates' });
  await fireEvent.press(await screen.findByRole('button', { name: 'Exercise catalog' }));
  await screen.findByText('Bench press');
  return loadPayload;
}

test('case-insensitive name search narrows the loaded catalog without another load', async () => {
  const loadPayload = await openCatalog();
  expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
  expect(screen.queryByRole('button', { name: 'Add exercises' })).toBeNull();
  await fireEvent.changeText(screen.getByRole('search', { name: 'Search exercises' }), 'PRESS');
  expect(screen.getAllByText(/^(Bench press|Z press)$/).map((node) => node.props.children)).toEqual(['Bench press', 'Z press']);
  expect(screen.queryByText('Cable row')).toBeNull();
  expect(screen.queryByText('Push-up')).toBeNull();
  expect(loadPayload).toHaveBeenCalledTimes(1);
});

test('one primary group combines with name search and excludes secondary-only targets', async () => {
  const loadPayload = await openCatalog();
  await fireEvent.press(screen.getByRole('button', { name: 'Muscle group: All muscles' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Triceps', selected: false }));
  expect(screen.getByText('Bench press')).toBeVisible();
  expect(screen.queryByText('Push-up')).toBeNull();
  expect(screen.queryByText('Z press')).toBeNull();
  await fireEvent.changeText(screen.getByRole('search', { name: 'Search exercises' }), 'PRESS');
  expect(screen.getByText('Bench press')).toBeVisible();
  expect(screen.queryByText('Z press')).toBeNull();
  await fireEvent.changeText(screen.getByRole('search', { name: 'Search exercises' }), '');
  await fireEvent.press(screen.getByRole('button', { name: 'Muscle group: Triceps' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Upper back', selected: false }));
  expect(screen.getByText('Cable row')).toBeVisible();
  expect(screen.queryByText('Bench press')).toBeNull();
  expect(loadPayload).toHaveBeenCalledTimes(1);
});

test('no matching exercises can be cleared without reloading the catalog', async () => {
  const loadPayload = await openCatalog();
  await fireEvent.press(screen.getByRole('button', { name: 'Muscle group: All muscles' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Chest' }));
  await fireEvent.changeText(screen.getByRole('search', { name: 'Search exercises' }), 'row');
  expect(screen.getByText('No matching exercises')).toBeVisible();
  expect(screen.queryByText('Cable row')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Clear search and filter' }));
  expect(screen.getByRole('search', { name: 'Search exercises' })).toHaveDisplayValue('');
  expect(screen.getByRole('button', { name: 'Muscle group: All muscles' })).toBeVisible();
  expect(screen.getByText('Cable row')).toBeVisible();
  expect(screen.getByText('Push-up')).toBeVisible();
  expect(loadPayload).toHaveBeenCalledTimes(1);
});

test('search and group selection survive tab changes but reset on a fresh visit', async () => {
  const loadPayload = await openCatalog();
  await fireEvent.changeText(screen.getByRole('search', { name: 'Search exercises' }), 'press');
  await fireEvent.press(screen.getByRole('button', { name: 'Muscle group: All muscles' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Chest' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Equipment: All' }));
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Barbell, 1 exercise' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Equipment: Barbell' }));
  await fireEvent.press(screen.getByRole('button', { name: /^View Bench press/ }));
  await testRouter.back('/templates/catalog');
  expect(screen.getByRole('button', { name: 'Equipment: Barbell' })).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: /^History, tab/ }));
  await fireEvent.press(screen.getByRole('button', { name: /^Templates, tab/ }));
  expect(screen.getByRole('search', { name: 'Search exercises' })).toHaveDisplayValue('press');
  expect(screen.getByRole('button', { name: 'Muscle group: Chest' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Equipment: Barbell' })).toBeVisible();
  expect(screen.queryByText('Z press')).toBeNull();
  expect(loadPayload).toHaveBeenCalledTimes(1);
  await testRouter.back('/templates');
  await fireEvent.press(screen.getByRole('button', { name: 'Exercise catalog' }));
  expect(await screen.findByText('Push-up')).toBeVisible();
  expect(screen.getByRole('search', { name: 'Search exercises' })).toHaveDisplayValue('');
  expect(screen.getByRole('button', { name: 'Muscle group: All muscles' })).toBeVisible();
  expect(screen.getByText('Z press')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Equipment: All' })).toBeVisible();
  expect(loadPayload).toHaveBeenCalledTimes(2);
});

test('focusing search dismisses the muscle menu without clearing the selected group', async () => {
  await openCatalog();
  await fireEvent.press(screen.getByRole('button', { name: 'Muscle group: All muscles' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Chest' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Muscle group: Chest', expanded: false }));
  expect(screen.getByRole('button', { name: 'Chest', selected: true })).toBeVisible();
  await fireEvent(screen.getByRole('search', { name: 'Search exercises' }), 'focus');
  expect(screen.queryByRole('button', { name: 'Chest' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Muscle group: Chest', expanded: false })).toBeVisible();
});

test('equipment alternatives combine with primary group and search, and clear independently', async () => {
  await openCatalog();
  await fireEvent.press(screen.getByRole('button', { name: 'Equipment: All' }));
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Dumbbells, 1 exercise' }));
  expect(screen.getByText('Z press')).toBeVisible();
  expect(screen.queryByText('Push-up')).toBeNull();
  await fireEvent.press(screen.getByRole('checkbox', { name: 'No equipment, 1 exercise' }));
  expect(screen.getByText('Push-up')).toBeVisible();
  expect(screen.getByText('Z press')).toBeVisible();
  expect(screen.queryByText('Bench press')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Muscle group: All muscles' }));
  expect(screen.queryByRole('checkbox')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Chest' }));
  expect(screen.getByText('Push-up')).toBeVisible();
  expect(screen.queryByText('Z press')).toBeNull();
  await fireEvent.changeText(screen.getByRole('search', { name: 'Search exercises' }), 'press');
  expect(screen.getByText('No matching exercises')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Clear equipment' }));
  expect(screen.getByText('Bench press')).toBeVisible();
  expect(screen.queryByText('Z press')).toBeNull();
  expect(screen.queryByText('Push-up')).toBeNull();
});

test('unknown equipment is selectable as Other while missing data alone never qualifies', async () => {
  await openCatalog([...exercises,
    { id: 'new', name_en: 'New movement', equipment: 'new_device', primary_muscles: ['pectoralis_major'] },
    { id: 'invalid', name_en: 'Missing device', is_bodyweight: false, primary_muscles: ['pectoralis_major'], secondary_muscles: [] },
  ]);
  await fireEvent.press(screen.getByRole('button', { name: 'Equipment: All' }));
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Other equipment, 1 exercise' }));
  expect(screen.getByRole('button', { name: /^View New movement.*New device/ })).toBeVisible();
  expect(screen.queryByText('Push-up')).toBeNull();
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Other equipment, 1 exercise' }));
  await fireEvent.press(screen.getByRole('checkbox', { name: 'No equipment, 1 exercise' }));
  expect(screen.getByText('Push-up')).toBeVisible();
  expect(screen.queryByText('Missing device')).toBeNull();
});

test('expanding a category and selecting one type supports mixed, full and cleared states', async () => {
  await openCatalog([...exercises,
    { id: 'dip', name_en: 'Bench dip', equipment: 'flat_bench', primary_muscles: ['triceps_brachii'] },
  ]);
  await fireEvent.press(screen.getByRole('button', { name: 'Equipment: All' }));
  expect(screen.queryByRole('button', { name: 'Dumbbells types' })).toBeNull();
  expect(screen.queryByRole('checkbox', { name: 'Flat bench' })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Barbell types', expanded: false }));
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Flat bench' }));
  const barbell = () => screen.getByRole('checkbox', { name: 'Barbell, 2 exercises' });
  expect(barbell()).toBePartiallyChecked();
  expect(screen.getByText('Bench dip')).toBeVisible();
  expect(screen.queryByText('Bench press')).toBeNull();
  expect(screen.getByRole('button', { name: 'Equipment: Flat bench' })).toBeVisible();
  await fireEvent.press(barbell());
  expect(barbell()).toBeChecked();
  expect(screen.getByText('Bench press')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Equipment: Barbell' })).toBeVisible();
  await fireEvent.press(barbell());
  expect(barbell()).not.toBeChecked();
  expect(screen.getByText('Push-up')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Clear equipment' })).toBeNull();
});
