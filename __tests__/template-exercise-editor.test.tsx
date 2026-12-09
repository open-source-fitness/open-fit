import { randomUUID as mockRandomUUID } from 'node:crypto';
import { Alert } from 'react-native';
import { renderLocalRouter, namedDisplayStore } from '../test-support/local-router';
import { fireEvent, renderRouter, screen, testRouter } from 'expo-router/testing-library';
import RootLayout from '../app/_layout';
import { createSampleWorkoutService } from '../src/services/sample-workout-service';
import { createExerciseCatalogService } from '../src/services/exercise-catalog-service';
import { setupSqliteRouteHarness } from '../test-support/sqlite-route';

jest.mock('expo-crypto', () => ({ randomUUID: () => mockRandomUUID() }));

const sqlite = setupSqliteRouteHarness();

test('saving a maximum returns to the exercise editor and preserves the unsaved template draft', async () => {
  const service = sqlite.service();
  const [fixture] = await createSampleWorkoutService().listTemplates();
  const saved = await service.createTemplate(fixture);
  const catalogService = createExerciseCatalogService(async () => ({
    schema_version: 3, count: 1, exercises: [{ id: 'row', name_en: 'Row', equipment: 'dumbbell' }],
  }));
  const app = await renderRouter({
    appDir: './app',
    overrides: { _layout: () => <RootLayout workoutServiceFactory={() => service} displayNameStore={namedDisplayStore} catalogService={catalogService} /> },
  }, { initialUrl: '/templates' });
  await fireEvent.press(await screen.findByRole('button', { name: /Upper body/ }));
  await fireEvent.press(screen.getByRole('button', { name: 'Edit Template' }));
  await fireEvent.changeText(screen.getByLabelText('Template title'), 'Unsaved title');
  await fireEvent.press(screen.getByRole('button', { name: 'Sets for exercise 1' }));
  await fireEvent.changeText(screen.getByLabelText('Exercise 1 set 1 reps'), '12');
  await fireEvent.press(screen.getByRole('switch', { name: 'Percentage Based targets', checked: false }));
  await fireEvent.changeText(screen.getByLabelText('Exercise 1 set 1 percentage'), '80');
  await fireEvent.changeText(screen.getByLabelText('Exercise 1 set 2 percentage'), '70');
  await fireEvent.changeText(screen.getByLabelText('Exercise 1 set 3 percentage'), '90');
  expect(screen.queryByLabelText('Exercise 1 set 2 weight (lb)')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Record a maximum for Bench press in its set editor before saving.')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Sets for exercise 1' }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Record maximum' }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Record maximum' }));
  expect(screen.queryByRole('button', { name: 'Add to template' })).toBeNull();
  await fireEvent.changeText(screen.getByLabelText('Maximum weight (lb)'), '0');
  await fireEvent.press(screen.getByRole('button', { name: 'Save maximum' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Enter a positive weight in pounds.');
  expect(app.getPathname()).toBe('/templates/catalog-exercise');
  await fireEvent.changeText(screen.getByLabelText('Maximum weight (lb)'), '142.5');
  await fireEvent.press(screen.getByRole('button', { name: 'Save maximum' }));

  expect(await screen.findByLabelText('Exercise 1 set 1 reps')).toHaveDisplayValue('12');
  expect(screen.getByLabelText('Exercise 1 set 1 percentage')).toHaveDisplayValue('80');
  expect(await screen.findByText('114 lb calculated')).toBeVisible();
  expect(app.getPathname()).toBe('/templates/edit-exercise');
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  expect(screen.getByLabelText('Template title')).toHaveDisplayValue('Unsaved title');
  expect((await service.getTemplate(saved.id))?.title).toBe('Upper body');
  expect((await service.getTemplate(saved.id))?.exercises[0].sets[0].targetReps).toBe(8);
  expect(await sqlite.service().getExerciseMaximum('repdb:bench-press')).toBe(142.5);
  await fireEvent.press(screen.getByRole('button', { name: 'Retry save' }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Bench press' }));
  expect(await screen.findByLabelText('Set 1: 12 reps × 114 lb · 80% target')).toBeVisible();
  expect(screen.getByLabelText('Set 2: 8 reps × 99.8 lb · 70% target')).toBeVisible();
  expect(await sqlite.service().getTemplate(saved.id)).toMatchObject({
    title: 'Unsaved title',
    exercises: [{ sets: expect.arrayContaining([{ setNumber: 1, targetMode: 'percentage', targetReps: 12, targetWeight: 114, targetPercentage: 80 }]) }, expect.anything()],
  });
  await testRouter.back();
  await fireEvent.press(screen.getByRole('button', { name: 'Edit Template' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Sets for exercise 1' }));
  expect(await screen.findByText('114 lb calculated')).toBeVisible();
  expect(screen.getByRole('switch', { name: 'Percentage Based targets', checked: true })).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Add set' }));
  expect(screen.getByLabelText('Exercise 1 set 4 percentage')).toHaveDisplayValue('90');
  await fireEvent.press(screen.getByRole('button', { name: 'Remove exercise 1 set 4' }));
  await fireEvent.press(screen.getByRole('switch', { name: 'Percentage Based targets', checked: true }));
  expect(screen.getByLabelText('Exercise 1 set 1 weight (lb)')).toHaveDisplayValue('114');
  expect(screen.getByLabelText('Exercise 1 set 2 weight (lb)')).toHaveDisplayValue('99.8');
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Bench press' }));
  expect(await screen.findByLabelText('Set 1: 12 reps × 114 lb · 80% of max')).toBeVisible();
});

test('template overview opens a separate set editor and keeps edits in the shared draft until Save', async () => {
  const service = createSampleWorkoutService();
  const app = await renderRouter({ appDir: './app', overrides: { _layout: () => <RootLayout workoutServiceFactory={() => service} displayNameStore={namedDisplayStore} /> } }, { initialUrl: '/templates' });
  await fireEvent.press(await screen.findByRole('button', { name: /Upper body/ }));
  await fireEvent.press(screen.getByRole('button', { name: 'Edit Template' }));
  expect(screen.queryByLabelText('Exercise 1 set 1 reps')).toBeNull();
  expect(screen.getByText('3 sets')).toBeVisible();
  expect(screen.getAllByText('Sets')).toHaveLength(2);
  await fireEvent.press(screen.getByRole('button', { name: 'Sets for exercise 1' }));
  expect(app.getPathname()).toBe('/templates/edit-exercise');
  expect(screen.queryByLabelText('Template title')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Reorder exercise 1' })).toBeNull();
  expect(screen.getByRole('switch', { name: 'Percentage Based targets', checked: false })).toBeVisible();
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await fireEvent.press(screen.getByRole('button', { name: 'About percentage based targets' }));
  expect(alert).toHaveBeenCalledWith('Percentage Based targets', expect.stringContaining('75% of a 200 lb maximum is 150 lb'));
  expect(screen.getByLabelText('Exercise 1 set 1 reps')).toHaveProp('returnKeyType', 'done');
  expect(screen.getByLabelText('Exercise 1 set 1 weight (lb)')).toHaveProp('returnKeyType', 'done');
  await fireEvent.changeText(screen.getByLabelText('Exercise 1 set 1 reps'), '12');
  await fireEvent.changeText(screen.getByLabelText('Exercise 1 set 1 weight (lb)'), '0.5');
  await fireEvent.press(screen.getByRole('button', { name: 'Add set' }));
  await fireEvent.press(screen.getByRole('button', { name: /^History, tab/ }));
  await fireEvent.press(screen.getByRole('button', { name: /^Templates, tab/ }));
  expect(screen.getByLabelText('Exercise 1 set 1 reps')).toHaveDisplayValue('12');
  await testRouter.back();
  expect(screen.getByText('4 sets')).toBeVisible();
  expect((await service.getTemplate('upper-body'))?.exercises[0].sets[0].targetReps).toBe(8);
  await fireEvent.press(screen.getByRole('button', { name: 'Sets for exercise 1' }));
  expect(screen.getByLabelText('Exercise 1 set 1 reps')).toHaveDisplayValue('12');
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Bench press' }));
  expect(await screen.findByLabelText('Set 1: 12 reps × 0.5 lb')).toBeVisible();
});

test('removing every set and returning keeps an incomplete draft, while Cancel restores the saved template', async () => {
  const service = createSampleWorkoutService();
  await renderRouter({ appDir: './app', overrides: { _layout: () => <RootLayout workoutServiceFactory={() => service} displayNameStore={namedDisplayStore} /> } }, { initialUrl: '/templates' });
  await fireEvent.press(await screen.findByRole('button', { name: /Upper body/ }));
  await fireEvent.press(screen.getByRole('button', { name: 'Edit Template' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Sets for exercise 2' }));
  const remainingReps = screen.getByLabelText('Exercise 2 set 2 reps');
  await fireEvent.press(screen.getByRole('button', { name: 'Remove exercise 2 set 1' }));
  expect(screen.getByLabelText('Exercise 2 set 1 reps')).toBe(remainingReps);
  await fireEvent.press(screen.getByRole('button', { name: 'Remove exercise 2 set 1' }));
  expect(screen.getByText('0 sets')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  expect(screen.getByText('0 sets')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  expect(screen.getByText('Add at least one set to exercise 2.')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Sets for exercise 2' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Add set' }));
  expect(screen.getByLabelText('Exercise 2 set 1 weight (lb)')).toHaveDisplayValue('');
  expect(screen.getByLabelText('Exercise 2 set 1 reps')).toHaveDisplayValue('');
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Dumbbell row' }));
  expect(await screen.findByLabelText('Set 1: 10 reps × 35 lb')).toBeVisible();
  await testRouter.back();
  await fireEvent.press(screen.getByRole('button', { name: 'Edit Template' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Sets for exercise 2' }));
  expect(screen.getByLabelText('Exercise 2 set 1 reps')).toHaveDisplayValue('10');
  expect((await service.getTemplate('upper-body'))?.exercises[1].sets).toHaveLength(2);
});

test('direct exercise-editor entry without an active draft offers a safe return to Templates', async () => {
  const app = await renderLocalRouter({ initialUrl: '/templates/edit-exercise?draftId=upper-body&exerciseId=placement-bench-press' });
  expect(await screen.findByText('This exercise draft is no longer available.')).toBeVisible();
  expect(screen.queryByLabelText('Exercise 1 set 1 reps')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Open templates' }));
  expect(app.getPathname()).toBe('/templates');
});
