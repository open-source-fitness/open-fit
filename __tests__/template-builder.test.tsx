import { namedDisplayStore } from '../test-support/local-router';
import { Alert } from 'react-native';
import { act, fireEvent, renderRouter, screen, testRouter, waitFor } from 'expo-router/testing-library';
import RootLayout from '../app/_layout';
import { createSampleWorkoutService } from '../src/services/sample-workout-service';
import { createExerciseCatalogService } from '../src/services/exercise-catalog-service';
import type { WorkoutService } from '../src/services/workout-service';

const bench = { id: 'bench', name_en: 'Catalog press', equipment: 'barbell', primary_muscles: ['pectoralis_major'] };
const catalog = [bench,
  { id: 'row', name_en: 'Catalog row', equipment: 'cable', primary_muscles: ['latissimus_dorsi'] },
  { id: 'squat', name_en: 'Catalog squat', equipment: 'barbell', primary_muscles: ['quadriceps'] },
  { id: 'curl', name_en: 'Catalog curl', equipment: 'dumbbell', primary_muscles: ['biceps_brachii'] },
];
async function builder(service = createSampleWorkoutService(), failure = false) {
  const catalogService = createExerciseCatalogService(async () => {
    if (failure) throw new Error('Catalog unavailable');
    return { schema_version: 3, exercises: catalog };
  });
  const app = await renderRouter({ appDir: './app', overrides: { _layout: () => <RootLayout workoutServiceFactory={() => service} catalogService={catalogService} displayNameStore={namedDisplayStore} /> } }, { initialUrl: '/templates' });
  return { app, service };
}
async function editSample() {
  await fireEvent.press(await screen.findByRole('button', { name: /Upper body/ }));
  await fireEvent.press(screen.getByRole('button', { name: 'Edit Template' }));
}
async function addCatalogExercise() {
  await fireEvent.press(screen.getByRole('button', { name: 'Add exercise' }));
  await fireEvent.press(await screen.findByRole('checkbox', { name: 'Select Catalog press', checked: false }));
  await fireEvent.press(screen.getByRole('button', { name: 'Add 1 exercise' }));
}
afterEach(() => jest.restoreAllMocks());

test('adds a batch in selection order across searches and detail visits', async () => {
  const { app, service } = await builder();
  await editSample();
  await fireEvent.press(screen.getByRole('button', { name: 'Add exercise' }));
  const squat = await screen.findByRole('checkbox', { name: 'Select Catalog squat', checked: false });
  expect(screen.getByRole('button', { name: 'Add exercises' })).toBeDisabled();
  await fireEvent.press(squat);
  expect(screen.getByRole('button', { name: 'Add 1 exercise' })).toBeEnabled();
  await fireEvent.changeText(screen.getByRole('search', { name: 'Search exercises' }), 'press');
  expect(screen.queryByRole('checkbox', { name: 'Select Catalog squat' })).toBeNull();
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Select Catalog press' }));
  await fireEvent.press(screen.getByRole('button', { name: /^View Catalog press/ }));
  expect(screen.queryByRole('button', { name: 'Add to template' })).toBeNull();
  await testRouter.back();
  expect(screen.getByRole('search', { name: 'Search exercises' })).toHaveDisplayValue('press');
  expect(screen.getByRole('checkbox', { name: 'Select Catalog press', checked: true })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Add 2 exercises' })).toBeEnabled();
  await fireEvent.changeText(screen.getByRole('search', { name: 'Search exercises' }), '');
  await fireEvent.press(screen.getByRole('button', { name: 'Muscle group: All muscles' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Upper back' }));
  expect(screen.getByRole('button', { name: 'Add 2 exercises' })).toBeEnabled();
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Select Catalog row' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Muscle group: Upper back' }));
  await fireEvent.press(screen.getByRole('button', { name: 'All muscles' }));
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Select Catalog curl' }));
  expect(screen.getByRole('button', { name: 'Add 4 exercises' })).toBeEnabled();
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Select Catalog curl', checked: true }));
  await fireEvent.press(screen.getByRole('button', { name: 'Add 3 exercises' }));

  expect(app.getPathname()).toBe('/templates/upper-body');
  expect(screen.getAllByText(/^Catalog (squat|press|row)$/).map((row) => row.props.children))
    .toEqual(['Catalog squat', 'Catalog press', 'Catalog row']);
  expect(screen.queryByText('Catalog curl')).toBeNull();
  expect((await service.getTemplate('upper-body'))?.exercises).toHaveLength(2);
  for (const exercise of [3, 4, 5]) {
    await fireEvent.press(screen.getByRole('button', { name: `Sets for exercise ${exercise}` }));
    const weight = screen.getByLabelText(`Exercise ${exercise} set 1 weight (lb)`);
    expect(weight).toHaveDisplayValue('');
    await fireEvent.changeText(weight, String(exercise * 10));
    await fireEvent.changeText(screen.getByLabelText(`Exercise ${exercise} set 1 reps`), '8');
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  }
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await screen.findByRole('button', { name: 'Edit Template' });
  const added = (await service.getTemplate('upper-body'))?.exercises.slice(2) ?? [];
  expect(added.map((exercise) => exercise.catalogId)).toEqual(['repdb:squat', 'repdb:bench', 'repdb:row']);
  expect(new Set(added.map((exercise) => exercise.id)).size).toBe(3);
});

test('adds selected exercises to a new template draft', async () => {
  const { app, service } = await builder();
  await fireEvent.press(await screen.findByRole('button', { name: 'Create template' }));
  await fireEvent.changeText(screen.getByLabelText('Template title'), 'Batch plan');
  await fireEvent.press(screen.getByRole('button', { name: 'Add exercise' }));
  await fireEvent.press(await screen.findByRole('checkbox', { name: 'Select Catalog press' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Equipment: All' }));
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Cable machines, 1 exercise' }));
  expect(screen.queryByRole('checkbox', { name: 'Select Catalog press' })).toBeNull();
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Select Catalog row' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Add 2 exercises' }));

  expect(app.getPathname()).toBe('/templates/new');
  expect(screen.getByDisplayValue('Batch plan')).toBeVisible();
  expect(screen.getByText('Catalog press')).toBeVisible();
  expect(screen.getByText('Catalog row')).toBeVisible();
  expect((await service.listTemplates()).some((template) => template.title === 'Batch plan')).toBe(false);
});

test('catalog browsing and explicit addition preserve drafts and add independent repeated placements', async () => {
  const { service } = await builder();
  await editSample();
  await fireEvent.changeText(screen.getByLabelText('Template title'), 'My changed draft');
  await fireEvent.press(screen.getByRole('button', { name: 'Add exercise' }));
  await fireEvent.press(await screen.findByRole('checkbox', { name: 'Select Catalog press' }));
  await testRouter.back();
  expect(screen.getByDisplayValue('My changed draft')).toBeVisible();
  await addCatalogExercise();
  await fireEvent.press(screen.getByRole('button', { name: 'Sets for exercise 3' }));
  expect(screen.getByLabelText('Exercise 3 set 1 weight (lb)')).toHaveDisplayValue('');
  await fireEvent.changeText(screen.getByLabelText('Exercise 3 set 1 weight (lb)'), '10');
  await fireEvent.changeText(screen.getByLabelText('Exercise 3 set 1 reps'), '8');
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await addCatalogExercise();
  await fireEvent.press(screen.getByRole('button', { name: 'Sets for exercise 4' }));
  await fireEvent.changeText(screen.getByLabelText('Exercise 4 set 1 weight (lb)'), '20');
  await fireEvent.changeText(screen.getByLabelText('Exercise 4 set 1 reps'), '6');
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('My changed draft')).toBeVisible();
  const saved = await service.getTemplate('upper-body');
  expect(saved?.exercises.slice(2).map((exercise) => ({ catalogId: exercise.catalogId, sets: exercise.sets }))).toEqual([
    { catalogId: 'repdb:bench', sets: [{ setNumber: 1, targetWeight: 10, targetReps: 8 }] },
    { catalogId: 'repdb:bench', sets: [{ setNumber: 1, targetWeight: 20, targetReps: 6 }] },
  ]);
  expect(saved?.exercises[2].id).not.toBe(saved?.exercises[3].id);
});

test('catalog failure and standalone browsing cannot lose or mutate the open draft', async () => {
  await builder(createSampleWorkoutService(), true);
  await editSample();
  await fireEvent.changeText(screen.getByLabelText('Template title'), 'Keep me');
  await fireEvent.press(screen.getByRole('button', { name: 'Add exercise' }));
  await screen.findByText('We couldn’t load the exercise catalog.');
  await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
  expect(screen.getByDisplayValue('Keep me')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: /^History, tab/ }));
  await fireEvent.press(screen.getByRole('button', { name: /^Templates, tab/ }));
  expect(screen.getByDisplayValue('Keep me')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  await testRouter.back('/templates');
  await fireEvent.press(screen.getByRole('button', { name: 'Exercise catalog' }));
  await screen.findByText('We couldn’t load the exercise catalog.');
  expect(screen.queryByRole('button', { name: 'Add to template' })).toBeNull();
});

test('create from an empty draft, retry an atomic save and reopen the new template', async () => {
  const storage = createSampleWorkoutService();
  let rejectSave: (error: Error) => void = () => {};
  const pending = new Promise<void>((_, reject) => { rejectSave = reject; });
  let first = true;
  const service: WorkoutService = { ...storage, async createTemplate(content) {
    if (first) { first = false; await pending; }
    return storage.createTemplate(content);
  } };
  const { app } = await builder(service);
  await fireEvent.press(await screen.findByRole('button', { name: 'Create template' }));
  expect(screen.getByLabelText('Template title')).toHaveDisplayValue('');
  await fireEvent.changeText(screen.getByLabelText('Template title'), 'Upper body');
  await addCatalogExercise();
  await fireEvent.press(screen.getByRole('button', { name: 'Sets for exercise 1' }));
  await fireEvent.changeText(screen.getByLabelText('Exercise 1 set 1 weight (lb)'), '0');
  await fireEvent.changeText(screen.getByLabelText('Exercise 1 set 1 reps'), '12');
  await fireEvent.press(screen.getByRole('button', { name: /^History, tab/ }));
  await fireEvent.press(screen.getByRole('button', { name: /^Templates, tab/ }));
  expect(screen.getByLabelText('Exercise 1 set 1 reps')).toHaveDisplayValue('12');
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('button', { name: 'Saving…' })).toBeDisabled();
  expect(screen.getByRole('button', { name: /^History, tab/ })).toBeDisabled();
  expect(await storage.listTemplates()).toHaveLength(2);
  await act(async () => rejectSave(new Error('Failed')));
  expect(await screen.findByRole('button', { name: 'Retry save' })).toBeEnabled();
  await fireEvent.press(screen.getByRole('button', { name: 'Sets for exercise 1' }));
  expect(screen.getByLabelText('Exercise 1 set 1 weight (lb)')).toHaveDisplayValue('0');
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Retry save' }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Catalog press' }));
  expect(await screen.findByLabelText('Set 1: 12 reps × 0 lb')).toBeVisible();
  expect(app.getPathname()).not.toBe('/templates/new');
  await testRouter.back();
  await testRouter.back('/templates');
  expect(await screen.findByRole('button', { name: /Upper body.*1 exercise · 1 set/ })).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: /Upper body.*1 exercise · 1 set/ }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Catalog press' }));
  expect(await screen.findByLabelText('Set 1: 12 reps × 0 lb')).toBeVisible();
});

test('new draft validation, discard and Cancel do not create records', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const { service, app } = await builder();
  await fireEvent.press(await screen.findByRole('button', { name: 'Create template' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  expect(screen.getByText('Enter a title for this template.')).toBeVisible();
  await fireEvent.changeText(screen.getByLabelText('Template title'), 'Unsaved');
  await testRouter.back();
  expect(app.getPathname()).toBe('/templates/new');
  expect(alert).toHaveBeenCalled();
  await act(async () => alert.mock.calls.at(-1)?.[2]?.find((button) => button.text === 'Discard changes')?.onPress?.());
  await waitFor(() => expect(app.getPathname()).toBe('/templates'));
  await fireEvent.press(screen.getByRole('button', { name: 'Create template' }));
  expect(screen.getByLabelText('Template title')).toHaveDisplayValue('');
  await fireEvent.changeText(screen.getByLabelText('Template title'), 'Cancel me');
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(app.getPathname()).toBe('/templates'));
  expect(await service.listTemplates()).toHaveLength(2);
});

test('a repetition target outside storage range is correctable before saving', async () => {
  const { service } = await builder();
  await editSample();
  await fireEvent.press(screen.getByRole('button', { name: 'Sets for exercise 1' }));
  await fireEvent.changeText(screen.getByLabelText('Exercise 1 set 1 reps'), '2147483648');
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  expect(screen.getByText('Exercise 1, set 1: enter 2147483647 reps or fewer.')).toBeVisible();
  expect((await service.getTemplate('upper-body'))?.exercises[0].sets[0].targetReps).toBe(8);
  await fireEvent.press(screen.getByRole('button', { name: 'Sets for exercise 1' }));
  await fireEvent.changeText(screen.getByLabelText('Exercise 1 set 1 reps'), '2147483647');
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Retry save' }));
  await screen.findByRole('button', { name: 'Edit Template' });
  expect((await service.getTemplate('upper-body'))?.exercises[0].sets[0].targetReps).toBe(2147483647);
});

test('reordering uses edit-only handles and saves placement order with the original targets', async () => {
  const { service } = await builder();
  await fireEvent.press(await screen.findByRole('button', { name: /Upper body/ }));
  expect(screen.queryByRole('button', { name: 'Reorder exercise 1' })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Edit Template' }));
  expect(screen.getByRole('button', { name: 'Reorder exercise 1' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Move exercise 1 up' })).toBeDisabled();
  await fireEvent.press(screen.getByRole('button', { name: 'Move exercise 2 up' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Sets for exercise 1' }));
  expect(screen.getByLabelText('Exercise 1 set 1 weight (lb)')).toHaveDisplayValue('35');
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('button', { name: 'Edit Template' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Reorder exercise 1' })).toBeNull();
  const saved = await service.getTemplate('upper-body');
  expect(saved?.exercises.map((exercise) => exercise.id)).toEqual(['placement-dumbbell-row', 'placement-bench-press']);
  expect(saved?.exercises[0].sets[0]).toEqual({ setNumber: 1, targetWeight: 35, targetReps: 10 });
  await fireEvent.press(screen.getByRole('button', { name: 'Edit Template' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Move exercise 1 down' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  expect((await service.getTemplate('upper-body'))?.exercises[0].id).toBe('placement-dumbbell-row');
});

test('delete confirms by name, retains detail on failure, and can remove the last template', async () => {
  const storage = createSampleWorkoutService();
  let first = true;
  const service: WorkoutService = { ...storage, async deleteTemplate(id) {
    if (first) { first = false; throw new Error('Unavailable'); }
    await storage.deleteTemplate(id);
  } };
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const { app } = await builder(service);
  await fireEvent.press(await screen.findByRole('button', { name: /Upper body/ }));
  await fireEvent.press(screen.getByRole('button', { name: 'Delete template' }));
  expect(alert.mock.calls.at(-1)?.[1]).toContain('Upper body');
  await act(async () => alert.mock.calls.at(-1)?.[2]?.find((button) => button.text === 'Cancel')?.onPress?.());
  expect(await storage.listTemplates()).toHaveLength(2);
  await fireEvent.press(screen.getByRole('button', { name: 'Delete template' }));
  await act(async () => alert.mock.calls.at(-1)?.[2]?.find((button) => button.text === 'Delete')?.onPress?.());
  expect(await screen.findByText('This template couldn’t be deleted. Please try again.')).toBeVisible();
  expect(app.getPathname()).toBe('/templates/upper-body');
  await fireEvent.press(screen.getByRole('button', { name: 'Retry delete' }));
  await act(async () => alert.mock.calls.at(-1)?.[2]?.find((button) => button.text === 'Delete')?.onPress?.());
  await waitFor(() => expect(app.getPathname()).toBe('/templates'));
  expect(screen.queryByRole('button', { name: /Upper body/ })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: /Lower body/ }));
  await fireEvent.press(screen.getByRole('button', { name: 'Delete template' }));
  await act(async () => alert.mock.calls.at(-1)?.[2]?.find((button) => button.text === 'Delete')?.onPress?.());
  expect(await screen.findByText('No templates yet.')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Create template' }));
  expect(screen.getByLabelText('Template title')).toHaveDisplayValue('');
});

test('pending deletion disables duplicate changes and navigation until it settles', async () => {
  const storage = createSampleWorkoutService();
  let finish: () => void = () => {};
  const pending = new Promise<void>((resolve) => { finish = resolve; });
  const service: WorkoutService = { ...storage, async deleteTemplate(id) {
    await pending;
    await storage.deleteTemplate(id);
  } };
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const { app } = await builder(service);
  await fireEvent.press(await screen.findByRole('button', { name: /Upper body/ }));
  await fireEvent.press(screen.getByRole('button', { name: 'Delete template' }));
  await act(async () => alert.mock.calls.at(-1)?.[2]?.find((button) => button.text === 'Delete')?.onPress?.());
  expect(screen.getByRole('button', { name: 'Deleting…' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Edit Template' })).toBeDisabled();
  expect(screen.getByRole('button', { name: /^History, tab/ })).toBeDisabled();
  await testRouter.back();
  expect(app.getPathname()).toBe('/templates/upper-body');
  await act(async () => finish());
  await waitFor(() => expect(app.getPathname()).toBe('/templates'));
});
