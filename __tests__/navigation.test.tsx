import { namedDisplayStore, renderLocalRouter } from '../test-support/local-router';
import { fireEvent, renderRouter, screen, testRouter, waitFor } from 'expo-router/testing-library';

import RootLayout from '../app/_layout';
import type { WorkoutSession } from '../src/models/workout';
import { createSampleWorkoutService } from '../src/services/sample-workout-service';

afterEach(() => jest.restoreAllMocks());

test('opens Home first and routes a calendar day with one workout to its History entry', async () => {
  jest.spyOn(Date, 'now').mockReturnValue(new Date('2026-11-07T12:00:00Z').getTime());
  const app = await renderLocalRouter({ initialUrl: '/' });
  const upperBody = await screen.findByRole('button', { name: /1 completed workout, 42 minutes/ });
  expect(app.getPathname()).toBe('/home');
  expect(screen.getByText('Recent activity')).toBeVisible();
  await fireEvent.press(upperBody);
  expect(app.getPathname()).toBe('/workouts/upper-nov-06');
  expect(screen.getByRole('button', { name: /^History, tab/, selected: true })).toBeVisible();
  await fireEvent.press(await screen.findByRole('button', { name: 'Bench press, 3 sets, Equipment · Barbell' }));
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

test('Home totals completed workouts by local finish day across seven dates', async () => {
  const today = new Date(2027, 0, 3, 12);
  jest.spyOn(Date, 'now').mockReturnValue(today.getTime());
  function session(id: string, endedAt: Date, seconds: number, status: WorkoutSession['status'] = 'completed'): WorkoutSession {
    return { id, title: `Workout ${id}`, startedAt: new Date(endedAt.getTime() - seconds * 1000).toISOString(),
      endedAt: endedAt.toISOString(), exercises: [], status };
  }
  const service = createSampleWorkoutService();
  await renderRouter({
    appDir: './app',
    overrides: { _layout: () => <RootLayout displayNameStore={namedDisplayStore} workoutServiceFactory={() => ({
      ...service,
      async listSessions() {
        return [
          session('recent', new Date(2027, 0, 3, 0, 0, 5), 10),
          session('outside', new Date(2026, 11, 27, 12), 600),
          session('first', new Date(2026, 11, 28, 12), 900),
          session('yesterday-morning', new Date(2027, 0, 2, 9), 20 * 60 + 24),
          session('yesterday-afternoon', new Date(2027, 0, 2, 15), 20 * 60 + 24),
          session('stopped', new Date(2027, 0, 1, 12), 600, 'stopped'),
        ];
      },
    })} /> },
  });

  const days = await screen.findAllByLabelText(/completed workout/);
  const dates = Array.from({ length: 7 }, (_, index) => new Date(2027, 0, index - 3)
    .toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }));
  expect(days.map(day => day.props.accessibilityLabel.split('. ')[0])).toEqual([
    ...dates.slice(0, 6), `Today, ${dates[6]}`,
  ]);
  expect(days[4]).toHaveProp('accessibilityLabel', `${dates[4]}. No completed workouts.`);
  expect(screen.getByRole('button', { name: /^Today, .*1 completed workout, 1 minute\./ })).toBeVisible();
  expect(screen.getByText('15 min')).toBeVisible();
  expect(screen.getByText('41 min')).toBeVisible();
  expect(screen.getByText('1 min')).toBeVisible();
  expect(screen.queryByText('10 min')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: /2 completed workouts, 41 minutes/ }));
  expect(screen.getByText('Workout history')).toBeVisible();
});

test('an unknown template shows a useful missing-record state', async () => {
  await renderLocalRouter( { initialUrl: '/templates/missing' });
  expect(await screen.findByText('This template couldn’t be found.')).toBeVisible();
});

test('session exercises expand independently, survive tab changes, and reset on reopening', async () => {
  await renderLocalRouter( { initialUrl: '/workouts' });
  await fireEvent.press(await screen.findByRole('button', { name: /Upper body/ }));
  const bench = await screen.findByRole('button', { name: 'Bench press, 3 sets, Equipment · Barbell', expanded: false });
  expect(screen.queryByLabelText(/Recorded: 6 reps × 115 lb/)).toBeNull();
  await fireEvent.press(bench);
  await fireEvent.press(screen.getByRole('button', { name: 'Dumbbell row, 2 sets, Equipment · Dumbbell' }));
  expect(screen.getByRole('button', { name: 'Bench press, 3 sets, Equipment · Barbell', expanded: true })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Dumbbell row, 2 sets, Equipment · Dumbbell', expanded: true })).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: /^Templates, tab/ }));
  await fireEvent.press(screen.getByRole('button', { name: /^History, tab/ }));
  expect(screen.getByLabelText('Set 3. Target: 8 reps × 115 lb. Recorded: 6 reps × 115 lb.')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Bench press, 3 sets, Equipment · Barbell' }));
  expect(screen.getByRole('button', { name: 'Dumbbell row, 2 sets, Equipment · Dumbbell', expanded: true })).toBeVisible();
  await testRouter.back('/workouts');
  await fireEvent.press(screen.getByRole('button', { name: /Upper body/ }));
  expect(await screen.findByRole('button', { name: 'Bench press, 3 sets, Equipment · Barbell', expanded: false })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Dumbbell row, 2 sets, Equipment · Dumbbell', expanded: false })).toBeVisible();
});
