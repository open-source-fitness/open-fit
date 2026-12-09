import { namedDisplayStore, renderLocalRouter } from '../test-support/local-router';
import { fireEvent, renderRouter, screen, testRouter, waitFor } from 'expo-router/testing-library';

import RootLayout from '../app/_layout';
import { createSampleWorkoutService } from '../src/services/sample-workout-service';

test('opens Home first and routes recent activity into History', async () => {
  const app = await renderLocalRouter({ initialUrl: '/' });
  const upperBody = await screen.findByRole('button', { name: /^Upper body/ });
  expect(app.getPathname()).toBe('/home');
  expect(screen.getByText('Recent activity')).toBeVisible();
  await fireEvent.press(upperBody);
  expect(app.getPathname()).toBe('/workouts/upper-nov-06');
  expect(screen.getByRole('button', { name: /^History, tab/, selected: true })).toBeVisible();
  await fireEvent.press(await screen.findByRole('button', { name: 'Bench press, 3 sets, Primary muscles · Chest · Secondary muscles · Triceps · Equipment · Barbell' }));
  expect(await screen.findByLabelText('Set 3. Target: 8 reps × 115 lb. Recorded: 6 reps × 115 lb.')).toBeVisible();
  expect(screen.getAllByLabelText(/Target: 8 reps × 115 lb/)).toHaveLength(2);
  await testRouter.back();
  expect(app.getPathname()).toBe('/workouts');

  await fireEvent.press(screen.getByRole('button', { name: /^Settings, tab/ }));
  expect(app.getPathname()).toBe('/settings');
  await fireEvent.press(screen.getByRole('radio', { name: 'Dark' }));
  await waitFor(() => expect(screen.getByRole('radio', { name: /Dark/ })).toBeChecked());
  expect(screen.getByText('Alex')).toBeVisible();
  expect(screen.getByRole('radio', { name: 'Light' })).toBeEnabled();
  expect(screen.getByRole('radio', { name: 'System' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Edit name' })).toBeVisible();
});

test('Home shows only the three most recently completed workouts, newest first', async () => {
  const service = createSampleWorkoutService();
  await renderRouter({
    appDir: './app',
    overrides: { _layout: () => <RootLayout displayNameStore={namedDisplayStore} workoutServiceFactory={() => ({
      ...service,
      async listSessions() {
        return [2, 4, 1, 3].map((day) => ({
          id: String(day),
          title: `Workout ${day}`,
          startedAt: `2026-11-0${day}T10:00:00Z`,
          endedAt: `2026-11-0${day}T11:00:00Z`,
          exercises: [],
          status: 'completed' as const,
        }));
      },
    })} /> },
  });

  expect((await screen.findAllByRole('button', { name: /^Workout \d/ }))
    .map((row) => row.props.accessibilityLabel.split('.')[0]))
    .toEqual(['Workout 4', 'Workout 3', 'Workout 2']);
});

test('an unknown template shows a useful missing-record state', async () => {
  await renderLocalRouter( { initialUrl: '/templates/missing' });
  expect(await screen.findByText('This template couldn’t be found.')).toBeVisible();
});

test('session exercises expand independently, survive tab changes, and reset on reopening', async () => {
  await renderLocalRouter( { initialUrl: '/workouts' });
  await fireEvent.press(await screen.findByRole('button', { name: /Upper body/ }));
  const bench = await screen.findByRole('button', { name: 'Bench press, 3 sets, Primary muscles · Chest · Secondary muscles · Triceps · Equipment · Barbell', expanded: false });
  expect(screen.queryByLabelText(/Recorded: 6 reps × 115 lb/)).toBeNull();
  await fireEvent.press(bench);
  await fireEvent.press(screen.getByRole('button', { name: 'Dumbbell row, 2 sets, Primary muscles · Back · Secondary muscles · Biceps · Equipment · Dumbbell' }));
  expect(screen.getByRole('button', { name: 'Bench press, 3 sets, Primary muscles · Chest · Secondary muscles · Triceps · Equipment · Barbell', expanded: true })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Dumbbell row, 2 sets, Primary muscles · Back · Secondary muscles · Biceps · Equipment · Dumbbell', expanded: true })).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: /^Templates, tab/ }));
  await fireEvent.press(screen.getByRole('button', { name: /^History, tab/ }));
  expect(screen.getByLabelText('Set 3. Target: 8 reps × 115 lb. Recorded: 6 reps × 115 lb.')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Bench press, 3 sets, Primary muscles · Chest · Secondary muscles · Triceps · Equipment · Barbell' }));
  expect(screen.getByRole('button', { name: 'Dumbbell row, 2 sets, Primary muscles · Back · Secondary muscles · Biceps · Equipment · Dumbbell', expanded: true })).toBeVisible();
  await testRouter.back('/workouts');
  await fireEvent.press(screen.getByRole('button', { name: /Upper body/ }));
  expect(await screen.findByRole('button', { name: 'Bench press, 3 sets, Primary muscles · Chest · Secondary muscles · Triceps · Equipment · Barbell', expanded: false })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Dumbbell row, 2 sets, Primary muscles · Back · Secondary muscles · Biceps · Equipment · Dumbbell', expanded: false })).toBeVisible();
});
