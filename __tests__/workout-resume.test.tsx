/// <reference types="node" />

import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { act, cleanup, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { AppState, DeviceEventEmitter, type AppStateStatus } from 'react-native';
import RootLayout from '../app/_layout';
import type { TemplateExercise } from '../src/models/workout';
import { createLocalDatabase } from '../src/services/local-database';
import { createSqliteWorkoutService } from '../src/services/sqlite-workout-service';
import type { WorkoutService } from '../src/services/workout-service';
import { namedDisplayStore } from '../test-support/local-router';

const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
const startedAt = new Date('2026-11-30T12:00:00Z');
const bench: TemplateExercise = {
  id: 'bench', catalogId: 'repdb:bench', name: 'Bench press', primaryMuscles: [], secondaryMuscles: [],
  equipment: { kind: 'required', name: 'Barbell' },
  sets: [{ setNumber: 1, targetWeight: 95, targetReps: 8 }],
};

let directory: string;
let connections: InstanceType<typeof DatabaseSync>[];
const initialAppState = AppState.currentState;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openfit-resume-'));
  connections = [];
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-11-30T12:01:05Z'));
  AppState.currentState = 'active';
  jest.spyOn(AppState, 'addEventListener').mockImplementation((type, listener) =>
    DeviceEventEmitter.addListener(`app-state-${type}`, listener));
});

afterEach(async () => {
  await cleanup();
  AppState.currentState = initialAppState;
  jest.restoreAllMocks();
  jest.useRealTimers();
  closeConnections();
  rmSync(directory, { recursive: true, force: true });
});

function closeConnections() {
  for (const db of connections.splice(0)) db.close();
}

function openStore() {
  return createSqliteWorkoutService(createLocalDatabase(async () => {
    const db = new DatabaseSync(join(directory, 'training.db'));
    connections.push(db);
    return {
      async execAsync(sql) { db.exec(sql); },
      async getAllAsync<T>(sql: string, ...params: (string | number)[]) { return db.prepare(sql).all(...params) as T[]; },
      async getFirstAsync<T>(sql: string, ...params: (string | number)[]) {
        return (db.prepare(sql).get(...params) as T | undefined) ?? null;
      },
      async runAsync(sql, ...params) { db.prepare(sql).run(...params); },
      async closeAsync() { db.close(); connections.splice(connections.indexOf(db), 1); },
    };
  }), randomUUID, () => startedAt);
}

async function startWorkout(store: WorkoutService) {
  const template = await store.createTemplate({ title: 'Training plan', description: '', exercises: [
    bench, { ...bench, id: 'row', name: 'Barbell row' },
  ] });
  const started = await store.startSession({ templateId: template.id, operationId: 'start' });
  if (!started.ok) throw new Error(started.code);
  return started.session;
}

function launch(store: WorkoutService) {
  return renderRouter({
    appDir: './app',
    overrides: { _layout: () => <RootLayout displayNameStore={namedDisplayStore} workoutServiceFactory={() => store} /> },
  });
}

async function changeAppState(state: AppStateStatus) {
  AppState.currentState = state;
  await act(() => DeviceEventEmitter.emit('app-state-change', state));
}

test('foregrounding from History returns to the active set', async () => {
  const store = openStore();
  const session = await startWorkout(store);
  await changeAppState('active');
  const app = await launch(store);
  await fireEvent.press(await screen.findByRole('button', { name: 'Resume workout' }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Next set' }));
  await waitFor(() => expect(app.getPathname()).toBe('/templates/active-workout'));
  await fireEvent.press(screen.getByRole('button', { name: /^History, tab/ }));
  expect(await screen.findByText('No workouts yet.')).toBeVisible();

  await changeAppState('inactive');
  await changeAppState('background');
  expect(app.getPathname()).toBe('/workouts');
  await changeAppState('active');

  expect(await screen.findByText('Barbell row')).toBeVisible();
  expect(app.getPathname()).toBe('/templates/active-workout');
  expect(app.getSearchParams().sessionId).toBe(session.id);
});

test('foregrounding during logging keeps the same exercise and refreshes its pinned clock', async () => {
  const store = openStore();
  const session = await startWorkout(store);
  const app = await launch(store);
  await fireEvent.press(await screen.findByRole('button', { name: 'Resume workout' }));
  expect(await screen.findByLabelText('Elapsed time, 0 hours, 1 minutes, 5 seconds')).toHaveTextContent(/01:05$/);
  await fireEvent.press(await screen.findByRole('button', { name: 'Next set' }));
  const clock = await screen.findByLabelText('Elapsed time, 0 hours, 1 minutes, 5 seconds');
  expect(clock).toHaveTextContent(/01:05$/);
  for (let ancestor = clock.parent; ancestor; ancestor = ancestor.parent) {
    expect(ancestor.type).not.toBe('RCTScrollView');
  }

  await changeAppState('inactive');
  jest.setSystemTime(new Date('2026-11-30T13:03:17Z'));
  await changeAppState('active');

  expect(app.getPathname()).toBe('/templates/active-workout');
  expect(app.getSearchParams().sessionId).toBe(session.id);
  expect(screen.getByText('Barbell row')).toBeVisible();
  expect(screen.getByLabelText('Elapsed time, 1 hours, 3 minutes, 17 seconds')).toHaveTextContent(/1:03:17$/);
});

test('a fresh launch offers Resume workout and reopens the session with its committed performance', async () => {
  jest.setSystemTime(new Date('2026-11-30T12:25:42Z'));
  const store = openStore();
  const session = await startWorkout(store);
  const exercise = session.exercises[0];
  const recorded = { actualWeight: 97.5, actualReps: 0 };
  expect(await store.saveSessionSet({
    ...recorded, sessionId: session.id, sessionExerciseId: exercise.id, setNumber: 1,
    expectedVersion: 0, operationId: 'record-row',
  })).toMatchObject({ ok: true, set: { ...recorded, version: 1 } });
  closeConnections();

  const reopened = openStore();
  AppState.currentState = null;
  const app = await launch(reopened);
  const resume = await screen.findByRole('button', { name: 'Resume workout' });
  await changeAppState('active');
  expect(app.getPathname()).toBe('/home');
  await fireEvent.press(resume);
  expect(await screen.findByLabelText('Elapsed time, 0 hours, 25 minutes, 42 seconds')).toHaveTextContent(/25:42$/);
  expect(await screen.findByText('Barbell row')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Previous set' }));
  expect(await screen.findByLabelText('Elapsed time, 0 hours, 25 minutes, 42 seconds')).toBeVisible();
  expect(app.getPathname()).toBe('/templates/active-workout');
  expect(app.getSearchParams().sessionId).toBe(session.id);
  expect(screen.getByText('Bench press')).toBeVisible();
  expect(screen.getByRole('checkbox', { name: 'Record set 1', checked: true })).toBeVisible();
  expect(screen.getByLabelText('Set 1 actual weight (lb)')).toHaveDisplayValue('97.5');
  expect(screen.getByLabelText('Set 1 actual reps')).toHaveDisplayValue('0');
  expect(screen.getByText('Attempted')).toBeVisible();
  expect(await reopened.getActiveSession()).toMatchObject({
    ok: true,
    session: { id: session.id, exercises: [
      { id: exercise.id, sets: [{ ...recorded, version: 1 }] },
      { sets: [{ actualWeight: null, actualReps: null }] },
    ] },
  });
});
