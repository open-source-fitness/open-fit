/// <reference types="node" />

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID as mockRandomUUID } from 'node:crypto';
import { openDatabaseAsync } from 'expo-sqlite';
import { Alert } from 'react-native';
import { act, cleanup, fireEvent, renderRouter, screen, testRouter } from 'expo-router/testing-library';
import RootLayout from '../app/_layout';
import type { TemplateContent, TemplateExercise } from '../src/models/workout';
import { createExerciseCatalogService } from '../src/services/exercise-catalog-service';
import { createLocalDatabase } from '../src/services/local-database';
import { createSqliteWorkoutService } from '../src/services/sqlite-workout-service';
import { namedDisplayStore } from '../test-support/local-router';

jest.mock('expo-crypto', () => ({ randomUUID: () => mockRandomUUID() }));

jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: jest.fn((name: string) => mockOpenDatabase(name)),
}));

// Jest replaces the native bridge. SQL still runs against a real, disposable database file.
const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
let directory: string;
let connections: InstanceType<typeof DatabaseSync>[];
let beforeWrite: ((sql: string) => Promise<void>) | undefined;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openfit-sqlite-'));
  connections = [];
  beforeWrite = undefined;
});

afterEach(async () => {
  await cleanup();
  jest.restoreAllMocks();
  for (const connection of connections) connection.close();
  rmSync(directory, { recursive: true, force: true });
});

async function mockOpenDatabase(name: string, loseSaveResponse?: () => boolean, beforeRead?: (sql: string) => void) {
  const db = new DatabaseSync(join(directory, name));
  connections.push(db);
  return {
    async execAsync(sql: string) {
      db.exec(sql);
      if (sql === 'COMMIT' && loseSaveResponse?.()) throw new Error('Save response lost after commit');
    },
    async getAllAsync<T>(sql: string, ...params: (string | number)[]) {
      beforeRead?.(sql);
      return db.prepare(sql).all(...params) as T[];
    },
    async getFirstAsync<T>(sql: string, ...params: (string | number)[]) {
      beforeRead?.(sql);
      return (db.prepare(sql).get(...params) as T | undefined) ?? null;
    },
    async runAsync(sql: string, ...params: (string | number)[]) {
      if (beforeWrite) await beforeWrite(sql);
      db.prepare(sql).run(...params);
    },
    async closeAsync() { db.close(); connections.splice(connections.indexOf(db), 1); },
  };
}

function service(loseSaveResponse?: () => boolean, beforeRead?: (sql: string) => void) {
  const database = createLocalDatabase(() => mockOpenDatabase('training.db', loseSaveResponse, beforeRead));
  return createSqliteWorkoutService(database, mockRandomUUID);
}

function openVersionTwoDatabase(name: string) {
  const db = new DatabaseSync(join(directory, name));
  db.exec(`
    CREATE TABLE workout_templates (
      sequence INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL, content TEXT NOT NULL
    );
    CREATE TABLE template_save_receipts (operation_id TEXT PRIMARY KEY NOT NULL, template_id TEXT NOT NULL, content TEXT NOT NULL);
    CREATE INDEX template_creation_receipts_template ON template_save_receipts (template_id);
    PRAGMA user_version = 2;
  `);
  return db;
}

test('requires a local name, then saves and reopens a template with the bundled catalog and no fetch', async () => {
  const fetch = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Offline'));
  await renderRouter('./app', { initialUrl: '/workouts' });
  const notice = 'Training data is stored on this device. OpenFit doesn’t offer backup or recovery yet.';
  expect(await screen.findByText(notice)).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Got it' }));
  expect(screen.queryByText(notice)).toBeNull();
  const name = await screen.findByLabelText('Display name');
  expect(screen.queryByRole('button', { name: /^Workouts, tab/ })).toBeNull();
  await fireEvent.changeText(name, '   ');
  await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a display name.');

  await fireEvent.changeText(name, '  Alex  ');
  await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
  expect(await screen.findByText('Hi, Alex!')).toBeVisible();
  expect(await screen.findByText('No templates yet.')).toBeVisible();
  await startDraft('Offline plan');
  await fireEvent.press(screen.getByRole('button', { name: 'Add exercise' }));
  await fireEvent.changeText(await screen.findByRole('search', { name: 'Search exercises' }), 'Barbell bench press');
  await fireEvent.press(screen.getByRole('button', { name: /^View Barbell Bench Press\./ }));
  expect(screen.getByRole('image', { name: 'Barbell Bench Press — Start image' })).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Next image' }));
  expect(screen.getByRole('image', { name: 'Barbell Bench Press — Peak image' })).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Add to template' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Sets for exercise 1' }));
  await fireEvent.changeText(screen.getByLabelText('Exercise 1 set 1 weight (lb)'), '25');
  await fireEvent.changeText(screen.getByLabelText('Exercise 1 set 1 reps'), '8');
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await screen.findByRole('button', { name: 'Edit Template' });
  await fireEvent.press(screen.getByRole('button', { name: /^Workouts, tab/ }));
  expect(await screen.findByText('No workouts yet.')).toBeVisible();
  expect(screen.queryByText('Sample workouts')).toBeNull();

  await cleanup();
  for (const connection of connections.splice(0)) connection.close();
  const app = await renderRouter('./app');
  expect(await screen.findByText('Hi, Alex!')).toBeVisible();
  expect(app.getPathname()).toBe('/templates');
  await fireEvent.press(await screen.findByRole('button', { name: /^Offline plan/ }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Edit Template' }));
  await fireEvent.changeText(screen.getByLabelText('Template title'), 'Revised plan');
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Revised plan')).toBeVisible();
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await fireEvent.press(screen.getByRole('button', { name: 'Delete template' }));
  await act(async () => alert.mock.lastCall?.[2]?.find(button => button.text === 'Delete')?.onPress?.());
  expect(await screen.findByText('No templates yet.')).toBeVisible();
  expect(fetch).not.toHaveBeenCalled();
});

test('history routes retry failed reads and show reopened sessions with independently expandable set results', async () => {
  let now = '2026-11-28T15:00:00.000Z';
  const storage = createSqliteWorkoutService(
    createLocalDatabase(() => mockOpenDatabase('training.db')), mockRandomUUID, () => new Date(now),
  );
  const bench: TemplateExercise = {
    id: 'bench', catalogId: 'repdb:bench', name: 'Bench press', primaryMuscles: [], secondaryMuscles: [],
    equipment: { kind: 'required', name: 'Barbell' },
    sets: [{ setNumber: 1, targetWeight: 95, targetReps: 8 }],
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
    sessionId: second.id, sessionExerciseId: second.exercises[0].id, setNumber: 1,
    operationId: 'attempt', expectedVersion: 0, actualReps: 0, actualWeight: 97.5,
  });
  now = '2026-11-28T15:35:00.000Z';
  expect(await storage.finalizeSession({ sessionId: second.id, outcome: 'completed' })).toMatchObject({ ok: true });
  await storage.updateTemplateDetails(template.id, { title: 'Active training', description: '' });
  const active = await start('third');
  for (const connection of connections.splice(0)) connection.close();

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
  await fireEvent.press(screen.getByRole('button', { name: /^Bench press,/, expanded: false }));
  await fireEvent.press(screen.getByRole('button', { name: /^Barbell row,/, expanded: false }));
  expect(screen.getByText('Attempted')).toBeVisible();
  expect(screen.getByText('0 reps × 97.5 lb')).toBeVisible();
  expect(screen.getByLabelText('Set 1. Target: 8 reps × 95 lb. Recorded: Attempted, 0 reps × 97.5 lb.')).toBeVisible();
  expect(screen.getByText('Unrecorded')).toBeVisible();
  expect(screen.getByLabelText('Set 1. Target: 8 reps × 95 lb. Recorded: Unrecorded.')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: /^Bench press,/, expanded: true }));
  expect(screen.queryByText('Attempted')).toBeNull();
  expect(screen.getByText('Unrecorded')).toBeVisible();

  await testRouter.back('/workouts');
  await fireEvent.press(screen.getByRole('button', { name: /^Settings, tab/ }));
  expect(await reopened.finalizeSession({ sessionId: active.id, outcome: 'stopped' })).toMatchObject({ ok: true });
  await fireEvent.press(screen.getByRole('button', { name: /^Workouts, tab/ }));
  expect(await screen.findByRole('button', { name: /Active training.*Stopped/ })).toBeVisible();
});

test('a failed SQLite open gates a direct training link until the user retries', async () => {
  jest.mocked(openDatabaseAsync).mockRejectedValueOnce(new Error('Database unavailable'));
  await renderRouter('./app', { initialUrl: '/workouts' });
  expect(await screen.findByRole('alert')).toHaveTextContent('Your local data couldn’t be opened. Please try again.');
  expect(screen.queryByLabelText('Display name')).toBeNull();
  expect(screen.queryByRole('button', { name: /^Workouts, tab/ })).toBeNull();

  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Got it' }));
  expect(await screen.findByLabelText('Display name')).toBeVisible();
});

test('a failed SQLite display-name save retains the input and gates Templates until retry succeeds', async () => {
  await renderRouter('./app');
  await fireEvent.press(await screen.findByRole('button', { name: 'Got it' }));
  const name = await screen.findByLabelText('Display name');
  await fireEvent.changeText(name, '  Alex Rivera  ');
  let rejectWrite!: (error: Error) => void;
  const pendingWrite = new Promise<void>((_resolve, reject) => { rejectWrite = reject; });
  beforeWrite = () => pendingWrite;
  await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
  expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
  expect(screen.getByLabelText('Display name')).toBeDisabled();
  expect(screen.queryByRole('button', { name: /^Templates, tab/ })).toBeNull();
  await act(() => rejectWrite(new Error('Database write unavailable')));
  beforeWrite = undefined;
  expect(await screen.findByRole('alert')).toHaveTextContent('Your display name couldn’t be saved. Please try again.');
  expect(screen.getByLabelText('Display name')).toHaveDisplayValue('  Alex Rivera  ');
  expect(screen.queryByRole('button', { name: /^Templates, tab/ })).toBeNull();

  await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
  expect(await screen.findByText('Hi, Alex Rivera!')).toBeVisible();
});

test('an earlier SQLite database keeps its template through onboarding, a rename, and relaunch', async () => {
  const previous = openVersionTwoDatabase('open-fit.db');
  try {
    previous.prepare('INSERT INTO workout_templates (id, created_at, content) VALUES (?, ?, ?)').run(
      '10000000-0000-4000-8000-000000000001', '2026-11-19T00:00:00.000Z', JSON.stringify({
        title: 'Earlier plan', description: 'Saved in schema version 2',
        exercises: [{
          id: '20000000-0000-4000-8000-000000000001', catalogId: 'repdb:press', name: 'Saved press',
          primaryMuscles: [], secondaryMuscles: [], equipment: { kind: 'none' },
          sets: [{ setNumber: 1, targetWeight: 12.5, targetReps: 8 }],
        }],
      }),
    );
    previous.exec(`
      INSERT INTO template_save_receipts (operation_id, template_id, content)
      SELECT 'saved-operation', id, content FROM workout_templates;
      INSERT INTO template_save_receipts (operation_id, template_id, content)
      VALUES ('deleted-operation', 'deleted-template', '{"title":"Deleted plan"}');
    `);
  } finally {
    previous.close();
  }

  await renderRouter('./app');
  await fireEvent.press(await screen.findByRole('button', { name: 'Got it' }));
  const name = await screen.findByLabelText('Display name');
  await fireEvent.changeText(name, 'Alex');
  await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
  expect(await screen.findByRole('button', { name: /^Earlier plan/ })).toBeVisible();
  const migrated = new DatabaseSync(join(directory, 'open-fit.db'));
  try {
    expect(migrated.prepare('SELECT operation_id FROM template_save_receipts').all())
      .toEqual([{ operation_id: 'saved-operation' }]);
    expect(migrated.prepare('SELECT id FROM deleted_workout_templates').all())
      .toEqual([{ id: 'deleted-template' }]);
  } finally {
    migrated.close();
  }

  await fireEvent.press(screen.getByRole('button', { name: /^Settings, tab/ }));
  await fireEvent.press(screen.getByRole('button', { name: 'Edit name' }));
  expect(screen.getByLabelText('Display name')).toHaveDisplayValue('Alex');
  await fireEvent.changeText(screen.getByLabelText('Display name'), 'Discard me');
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Edit name' }));
  expect(screen.getByLabelText('Display name')).toHaveDisplayValue('Alex');
  await fireEvent.changeText(screen.getByLabelText('Display name'), ' Blair ');
  await fireEvent.press(screen.getByRole('button', { name: 'Save name' }));
  expect(await screen.findByText('Blair')).toBeVisible();
  await fireEvent.press(screen.getByRole('radio', { name: 'Dark' }));
  expect(screen.getByRole('radio', { name: 'Dark' })).toBeChecked();
  await fireEvent.press(screen.getByRole('button', { name: /^Templates, tab/ }));
  expect(await screen.findByText('Hi, Blair!')).toBeVisible();

  await cleanup();
  for (const connection of connections.splice(0)) connection.close();
  await renderRouter('./app');
  expect(await screen.findByText('Hi, Blair!')).toBeVisible();
  await fireEvent.press(await screen.findByRole('button', { name: /^Earlier plan/ }));
  expect(await screen.findByText('Saved in schema version 2')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Saved press' }));
  expect(await screen.findByLabelText('Set 1: 8 reps × 12.5 lb')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: /^Settings, tab/ }));
  expect(screen.getByRole('radio', { name: 'Dark' })).toBeChecked();
});

async function templates(storage = service(), catalogAvailable = true) {
  const catalogService = createExerciseCatalogService(async () => {
    if (!catalogAvailable) throw new Error('Catalog unavailable');
    return { schema_version: 3, exercises: [{
      id: 'press', name_en: 'Catalog press', equipment: 'barbell',
      primary_muscles: ['pectoralis_major'], instructions_en: ['Lower slowly.'],
      images: { flat: { start: 'images/flat/bench-press-start.webp', peak: 'images/flat/bench-press-peak.webp' } },
    }, { id: 'row', name_en: 'Catalog row', equipment: 'dumbbell' }] };
  });
  await renderRouter({ appDir: './app', overrides: { _layout: () => <RootLayout
    workoutServiceFactory={() => storage} catalogService={catalogService} displayNameStore={namedDisplayStore} /> } });
}

async function startDraft(title: string) {
  await fireEvent.press(await screen.findByRole('button', { name: 'Create template' }));
  await fireEvent.changeText(screen.getByLabelText('Template title'), title);
}

async function addExercise(name: string, placement: number, targets: [string, string][]) {
  await fireEvent.press(screen.getByRole('button', { name: 'Add exercise' }));
  await fireEvent.press(await screen.findByRole('button', { name: new RegExp(`^View ${name}`) }));
  await fireEvent.press(screen.getByRole('button', { name: 'Add to template' }));
  await fireEvent.press(screen.getByRole('button', { name: `Sets for exercise ${placement}` }));
  for (const [index, [weight, reps]] of targets.entries()) {
    if (index > 0) await fireEvent.press(screen.getByRole('button', { name: 'Add set' }));
    await fireEvent.changeText(screen.getByLabelText(`Exercise ${placement} set ${index + 1} weight (lb)`), weight);
    await fireEvent.changeText(screen.getByLabelText(`Exercise ${placement} set ${index + 1} reps`), reps);
  }
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
}

test('opens a complete saved template after closing the app and reopening the database', async () => {
  const storage = service();
  await templates(storage);
  expect(await screen.findByText('No templates yet.')).toBeVisible();
  await startDraft('Gym plan');
  await fireEvent.changeText(screen.getByLabelText('Template description'), 'First day');
  await addExercise('Catalog press', 1, [['12.5', '8'], ['15', '6']]);
  await addExercise('Catalog row', 2, [['20', '5']]);
  await addExercise('Catalog press', 3, [['0', '12']]);
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await screen.findByRole('button', { name: 'Edit Template' });
  const [saved] = await storage.listTemplates();
  expect(new Set(saved.exercises.map(exercise => exercise.id)).size).toBe(3);

  await testRouter.back('/templates');
  await startDraft('Another plan');
  await addExercise('Catalog press', 1, [['0', '5']]);
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await screen.findByRole('button', { name: 'Edit Template' });

  await cleanup();
  for (const connection of connections.splice(0)) connection.close();
  let failList = true;
  const reopened = service(undefined, sql => {
    if (!failList || !sql.includes('ORDER BY sequence')) return;
    failList = false;
    throw new Error('Template list unavailable');
  });
  await templates(reopened, false);
  expect(await screen.findByText('We couldn’t load this. Please try again.')).toBeVisible();
  expect(screen.queryByText('No templates yet.')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('button', { name: /^Another plan/ })).toBeVisible();
  expect((await reopened.listTemplates()).map(template => template.title)).toEqual(['Gym plan', 'Another plan']);
  await fireEvent.press(await screen.findByRole('button', { name: /Gym plan.*3 exercises · 4 sets/ }));
  expect(await screen.findByText('First day')).toBeVisible();
  expect(screen.getAllByRole('button', { name: /^Catalog (press|row)$/ })
    .map(button => button.props.accessibilityLabel)).toEqual([
    'Catalog press', 'Catalog row', 'Catalog press',
  ]);
  await fireEvent.press(screen.getAllByRole('button', { name: 'Catalog press' })[0]);
  expect(await screen.findByLabelText('Set 1: 8 reps × 12.5 lb')).toBeVisible();
  expect(screen.getByLabelText('Set 2: 6 reps × 15 lb')).toBeVisible();
  const packagedImage = [expect.objectContaining({ __packager_asset: true })];
  expect(screen.getByRole('image', { name: 'Catalog press — Start image' })).toHaveProp('source', packagedImage);
  await fireEvent.press(screen.getByRole('button', { name: 'Next image' }));
  expect(screen.getByRole('image', { name: 'Catalog press — Peak image' })).toHaveProp('source', packagedImage);
  expect(await reopened.getTemplate(saved.id)).toEqual(saved);
});


test.each([false, true])('retries a lost save response with the same identity (edited draft: %s)', async (edited) => {
  let loseResponse = false;
  const storage = service(() => {
    const lose = loseResponse;
    loseResponse = false;
    return lose;
  });
  await templates(storage);
  await startDraft('Retry plan');
  await addExercise('Catalog press', 1, [['12.5', '8']]);

  loseResponse = true;
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await screen.findByRole('button', { name: 'Retry save' });
  expect(screen.getByLabelText('Template title')).toHaveDisplayValue('Retry plan');
  const committed = await storage.listTemplates();
  expect(committed).toHaveLength(1);
  const title = edited ? 'Corrected plan' : 'Retry plan';
  if (edited) await fireEvent.changeText(screen.getByLabelText('Template title'), title);

  await fireEvent.press(screen.getByRole('button', { name: 'Retry save' }));
  await screen.findByRole('button', { name: 'Edit Template' });
  expect(await storage.listTemplates()).toEqual([{ ...committed[0], title }]);
});

test('Cancel after a lost creation response gives the next draft its own saved template', async () => {
  let loseResponse = false;
  await templates(service(() => {
    const lose = loseResponse;
    loseResponse = false;
    return lose;
  }));
  await startDraft('First plan');
  await addExercise('Catalog press', 1, [['12.5', '8']]);
  loseResponse = true;
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await screen.findByRole('button', { name: 'Retry save' });
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));

  await startDraft('Second plan');
  await addExercise('Catalog press', 1, [['25', '6']]);
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await screen.findByRole('button', { name: 'Edit Template' });

  await cleanup();
  await templates(service());
  await fireEvent.press(await screen.findByRole('button', { name: /^First plan/ }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Catalog press' }));
  expect(await screen.findByLabelText('Set 1: 8 reps × 12.5 lb')).toBeVisible();
  await testRouter.back();
  await testRouter.back('/templates');
  await fireEvent.press(await screen.findByRole('button', { name: /^Second plan/ }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Catalog press' }));
  expect(await screen.findByLabelText('Set 1: 6 reps × 25 lb')).toBeVisible();
});

test('rolls back the complete save when SQLite rejects the creation receipt', async () => {
  const storage = service();
  await templates(storage);
  expect(await screen.findByText('No templates yet.')).toBeVisible();
  await startDraft('Atomic plan');
  await addExercise('Catalog press', 1, [['0', '12'], ['20', '6']]);

  // Fail after the aggregate has been written, before the transaction can commit.
  const fixture = new DatabaseSync(join(directory, 'training.db'));
  try {
    fixture.exec(`CREATE TRIGGER fail_receipt BEFORE INSERT ON template_save_receipts
      BEGIN SELECT RAISE(ABORT, 'injected write failure'); END;`);
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('button', { name: 'Retry save' });
    expect(await service().listTemplates()).toEqual([]);
    fixture.exec('DROP TRIGGER fail_receipt');
  } finally {
    fixture.close();
  }

  await fireEvent.press(screen.getByRole('button', { name: 'Retry save' }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Catalog press' }));
  expect(await screen.findByLabelText('Set 1: 12 reps × 0 lb')).toBeVisible();
  expect(screen.getByLabelText('Set 2: 6 reps × 20 lb')).toBeVisible();
  expect(await service().listTemplates()).toHaveLength(1);
});

test('cancels a draft and durably saves reordered and replaced exercises in the existing list position', async () => {
  const storage = service();
  await templates(storage);
  await startDraft('Original plan');
  await addExercise('Catalog press', 1, [['12.5', '8'], ['15', '6']]);
  await addExercise('Catalog row', 2, [['20', '5']]);
  await addExercise('Catalog press', 3, [['0', '12']]);
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await screen.findByRole('button', { name: 'Edit Template' });
  const [original] = await storage.listTemplates();
  await storage.createTemplate({ ...original, title: 'Another plan' });

  await fireEvent.press(screen.getByRole('button', { name: 'Edit Template' }));
  await fireEvent.changeText(screen.getByLabelText('Template title'), 'Discarded title');
  await fireEvent.press(screen.getByRole('button', { name: 'Move exercise 3 up' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  expect(await screen.findByText('Original plan')).toBeVisible();
  expect(await storage.getTemplate(original.id)).toEqual(original);

  await fireEvent.press(screen.getByRole('button', { name: 'Edit Template' }));
  await fireEvent.changeText(screen.getByLabelText('Template title'), 'Edited plan');
  await fireEvent.changeText(screen.getByLabelText('Template description'), 'Second day');
  await fireEvent.press(screen.getByRole('button', { name: 'Move exercise 3 up' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Move exercise 2 up' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Remove exercise 3' }));
  await addExercise('Catalog row', 3, [['25', '10']]);
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await screen.findByRole('button', { name: 'Edit Template' });

  await cleanup();
  for (const connection of connections.splice(0)) connection.close();
  const reopened = service();
  await templates(reopened, false);
  const [edited, other] = await reopened.listTemplates();
  expect(edited).toMatchObject({
    id: original.id, createdAt: original.createdAt, title: 'Edited plan', description: 'Second day',
    exercises: [original.exercises[2], original.exercises[0], {
      name: 'Catalog row', sets: [{ setNumber: 1, targetWeight: 25, targetReps: 10 }],
    }],
  });
  expect(edited.exercises[2].id).toMatch(/^[a-f0-9-]{36}$/);
  expect(original.exercises.map(exercise => exercise.id)).not.toContain(edited.exercises[2].id);
  expect(other.title).toBe('Another plan');
  await fireEvent.press(await screen.findByRole('button', { name: /Edited plan.*3 exercises · 4 sets/ }));
  await fireEvent.press((await screen.findAllByRole('button', { name: 'Catalog press' }))[0]);
  expect(await screen.findByLabelText('Set 1: 12 reps × 0 lb')).toBeVisible();
});

test.each(['foreign', 'invented'])('rejects a saved placement with a %s UUID without changing the target template', async (identity) => {
  const storage = service();
  const content: TemplateContent = {
    title: 'Saved plan', description: '',
    exercises: [{
      id: 'draft-press', catalogId: 'repdb:press', name: 'Saved press', primaryMuscles: [], secondaryMuscles: [],
      equipment: { kind: 'none' }, sets: [{ setNumber: 1, targetWeight: 12.5, targetReps: 8 }],
    }],
  };
  const saved = await storage.createTemplate(content);
  const other = await storage.createTemplate({ ...content, title: 'Other plan' });
  const id = identity === 'foreign' ? other.exercises[0].id : '10000000-0000-4000-8000-000000000001';

  await expect(storage.updateTemplate(saved.id, {
    ...content, title: 'Changed plan', exercises: [{ ...content.exercises[0], id }],
  })).rejects.toThrow('This exercise placement does not belong to this template.');
  expect(await storage.listTemplates()).toEqual([saved, other]);
});

test('replays a metadata save after a lost response without reverting a newer whole-template edit', async () => {
  let loseResponse = false;
  const storage = service(() => {
    const lose = loseResponse;
    loseResponse = false;
    return lose;
  });
  await templates(storage);
  await startDraft('Original plan');
  await addExercise('Catalog press', 1, [['12.5', '8']]);
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await screen.findByRole('button', { name: 'Edit Template' });
  const [original] = await storage.listTemplates();
  const context = {};
  const details = { title: '  Renamed plan  ', description: 'Saved description' };

  loseResponse = true;
  await expect(storage.updateTemplateDetails(original.id, details, context)).rejects.toThrow('Save response lost after commit');
  const renamed = { ...original, title: 'Renamed plan', description: 'Saved description' };
  expect(await storage.getTemplate(original.id)).toEqual(renamed);

  const other = service();
  const newer = await other.updateTemplate(original.id, {
    ...renamed, title: 'Latest plan', exercises: [{
      ...original.exercises[0], sets: [{ setNumber: 1, targetWeight: 25, targetReps: 6 }],
    }],
  });
  expect(await storage.updateTemplateDetails(original.id, details, context)).toEqual(renamed);
  expect(await other.getTemplate(original.id)).toEqual(newer);

  await cleanup();
  await templates(service(), false);
  await fireEvent.press(await screen.findByRole('button', { name: /^Latest plan/ }));
  expect(await screen.findByText('Saved description')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Catalog press' }));
  expect(await screen.findByLabelText('Set 1: 6 reps × 25 lb')).toBeVisible();
});

test('retains details after a lost delete response and retries without restoring a deleted template', async () => {
  let loseResponse = false;
  const storage = service(() => {
    const lose = loseResponse;
    loseResponse = false;
    return lose;
  });
  const creation = {};
  const content: TemplateContent = {
    title: 'Saved plan', description: '',
    exercises: [{
      id: 'draft-press', catalogId: 'repdb:press', name: 'Saved press', primaryMuscles: [], secondaryMuscles: [],
      equipment: { kind: 'none' }, sets: [{ setNumber: 1, targetWeight: 12.5, targetReps: 8 }],
    }],
  };
  const saved = await storage.createTemplate(content, creation);
  const edit = {};
  const changes = { ...saved, title: 'Edited plan' };
  await storage.updateTemplate(saved.id, changes, edit);
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  try {
    await templates(storage);
    await fireEvent.press(await screen.findByRole('button', { name: /^Edited plan/ }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete template' }));
    expect(alert).toHaveBeenLastCalledWith('Delete template?', 'Delete “Edited plan”?', expect.any(Array));
    await act(async () => alert.mock.calls.at(-1)?.[2]?.find(button => button.text === 'Cancel')?.onPress?.());
    expect(await storage.getTemplate(saved.id)).toEqual(changes);

    loseResponse = true;
    await fireEvent.press(screen.getByRole('button', { name: 'Delete template' }));
    await act(async () => alert.mock.calls.at(-1)?.[2]?.find(button => button.text === 'Delete')?.onPress?.());
    await screen.findByRole('button', { name: 'Retry delete' });
    expect(screen.getByText('Edited plan')).toBeVisible();
    expect(await service().getTemplate(saved.id)).toBeNull();
    const persisted = new DatabaseSync(join(directory, 'training.db'));
    try {
      expect(persisted.prepare('SELECT content FROM template_save_receipts WHERE template_id = ?').all(saved.id))
        .toEqual([]);
    } finally {
      persisted.close();
    }
    await expect(storage.updateTemplate(saved.id, changes, edit)).rejects.toThrow('couldn’t be found');
    await expect(storage.updateTemplate(saved.id, { ...changes, title: 'Stale draft' })).rejects.toThrow('couldn’t be found');
    await expect(storage.updateTemplateDetails(saved.id, changes)).rejects.toThrow('couldn’t be found');
    await expect(storage.createTemplate(content, creation)).rejects.toThrow('couldn’t be found');

    await fireEvent.press(screen.getByRole('button', { name: 'Retry delete' }));
    await act(async () => alert.mock.calls.at(-1)?.[2]?.find(button => button.text === 'Delete')?.onPress?.());
    expect(await screen.findByText('No templates yet.')).toBeVisible();
    await cleanup();
    for (const connection of connections.splice(0)) connection.close();
    await templates(service());
    expect(await screen.findByText('No templates yet.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Create template' })).toBeEnabled();
    await testRouter.navigate(`/templates/${saved.id}`);
    expect(await screen.findByText('This template couldn’t be found.')).toBeVisible();
  } finally {
    alert.mockRestore();
  }
});

test('retries a rolled-back edit and separately recovers a failed reload after the save', async () => {
  let failReloadAfterCommit = false;
  let failReload = false;
  const storage = service(() => {
    failReload = failReloadAfterCommit;
    return false;
  }, sql => {
    if (!failReload || !sql.includes('FROM workout_templates WHERE id =')) return;
    failReload = false;
    throw new Error('Template detail unavailable');
  });
  await templates(storage);
  await startDraft('Original plan');
  await addExercise('Catalog press', 1, [['12.5', '8']]);
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Edit Template' }));
  const [original] = await storage.listTemplates();
  await fireEvent.changeText(screen.getByLabelText('Template title'), 'Edited plan');
  await addExercise('Catalog row', 2, [['25', '6']]);
  await fireEvent.press(screen.getByRole('button', { name: 'Move exercise 2 up' }));

  const fixture = new DatabaseSync(join(directory, 'training.db'));
  try {
    fixture.exec(`CREATE TRIGGER fail_receipt BEFORE INSERT ON template_save_receipts
      BEGIN SELECT RAISE(ABORT, 'injected write failure'); END;`);
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('button', { name: 'Retry save' });
    expect(await service().getTemplate(original.id)).toEqual(original);
    expect(screen.getByLabelText('Template title')).toHaveDisplayValue('Edited plan');
    expect(screen.getByText('Catalog row')).toBeVisible();
  } finally {
    fixture.exec('DROP TRIGGER IF EXISTS fail_receipt');
    fixture.close();
  }

  failReloadAfterCommit = true;
  await fireEvent.press(screen.getByRole('button', { name: 'Retry save' }));
  expect(await screen.findByText('We couldn’t load this. Please try again.')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('Edited plan')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Retry save' })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Catalog row' }));
  expect(await screen.findByLabelText('Set 1: 6 reps × 25 lb')).toBeVisible();
});

test('recovers a lost whole-template save after a newer save removes a saved placement', async () => {
  let loseResponse = false;
  const storage = service(() => {
    const lose = loseResponse;
    loseResponse = false;
    return lose;
  });
  await templates(storage);
  await startDraft('Original plan');
  await addExercise('Catalog press', 1, [['12.5', '8']]);
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Edit Template' }));
  const [original] = await storage.listTemplates();
  await fireEvent.changeText(screen.getByLabelText('Template title'), 'First edit');
  await addExercise('Catalog row', 2, [['25', '6']]);

  loseResponse = true;
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await screen.findByRole('button', { name: 'Retry save' });
  expect(screen.getByLabelText('Template title')).toHaveDisplayValue('First edit');
  const [committed] = await service().listTemplates();
  expect(committed).toMatchObject({
    id: original.id, title: 'First edit',
    exercises: [original.exercises[0], { name: 'Catalog row' }],
  });
  const other = service();
  const newer = await other.updateTemplate(original.id, {
    ...committed, title: 'Newer edit', exercises: committed.exercises.slice(1),
  });
  await fireEvent.press(screen.getByRole('button', { name: 'Retry save' }));
  expect(await screen.findByText('Newer edit')).toBeVisible();
  expect(screen.queryByText('Catalog press')).toBeNull();
  expect(await service().getTemplate(original.id)).toEqual(newer);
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

  await fireEvent.press(await screen.findByRole('button', { name: /^Training plan/ }));
  loseResponse = true;
  await fireEvent.press(await screen.findByRole('button', { name: 'Start workout' }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Retry start' }));
  const benchRow = await screen.findByRole('button', { name: 'Bench press. 1 set' });
  const row = screen.getByRole('button', { name: 'Barbell row. 2 sets' });
  expect(screen.getAllByRole('button', { name: /^(Bench press|Barbell row)\./ })).toEqual([benchRow, row]);
  expect(screen.getByLabelText(/^Elapsed time/)).toBeVisible();
  await fireEvent.press(row);
  expect(await screen.findByText('6 reps × 105 lb')).toBeVisible();
  await act(() => testRouter.back());
  await fireEvent.press(await screen.findByRole('button', { name: 'Templates' }));

  const resume = await screen.findByRole('button', { name: 'Resume workout' });
  expect(resume).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: /^Another plan/ }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Start workout' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/End your current workout before starting another\./);
  await act(() => testRouter.back());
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
  await fireEvent.press(screen.getByRole('button', { name: /^Workouts, tab/ }));
  expect(await screen.findByText('No workouts yet.')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: /^Templates, tab/ }));
  await fireEvent.press(await screen.findByRole('button', { name: /^Another plan/ }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Start workout' }));
  expect(await screen.findByRole('button', { name: 'Complete workout' })).toBeVisible();
});

async function loggingRoute(storage = service()) {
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
    overrides: { _layout: () => <RootLayout displayNameStore={namedDisplayStore} workoutServiceFactory={() => storage} /> },
  });
  await fireEvent.press(await screen.findByRole('button', { name: /^Logging plan/ }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Start workout' }));
  await screen.findByRole('button', { name: 'Complete workout' });
  const openExercise = (index = 0) => fireEvent.press(screen.getAllByRole('button', { name: 'Bench press. 3 sets' })[index]);
  await openExercise();
  return { app, template, openExercise };
}

test('logs independent sets while a write is pending, waits to complete, and reopens partial history', async () => {
  let now = '2026-11-28T15:00:00.000Z';
  const storage = createSqliteWorkoutService(
    createLocalDatabase(() => mockOpenDatabase('training.db')), mockRandomUUID, () => new Date(now),
  );
  const save = storage.saveSessionSet;
  let releaseWrite!: () => void;
  const pending = new Promise<void>(resolve => { releaseWrite = resolve; });
  const writes = jest.spyOn(storage, 'saveSessionSet').mockImplementation(async input => {
    if (input.setNumber === 1) await pending;
    return save(input);
  });
  const { app, template, openExercise } = await loggingRoute(storage);
  expect(await screen.findByText('8 reps × 95 lb')).toBeVisible();
  expect(screen.getByLabelText('Set 1 actual weight (lb)')).toHaveDisplayValue('95');
  expect(screen.getByLabelText('Set 1 actual reps')).toHaveDisplayValue('8');
  await fireEvent.changeText(screen.getByLabelText('Set 1 actual weight (lb)'), '97.5');
  await fireEvent.changeText(screen.getByLabelText('Set 1 actual reps'), '0');
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Record set 1', checked: false }));
  expect(screen.getByRole('checkbox', { name: 'Record set 1', checked: false })).toBeDisabled();
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Record set 2' }));
  expect(await screen.findByRole('checkbox', { name: 'Record set 2', checked: true })).toBeVisible();
  expect(writes).toHaveBeenCalledTimes(2);
  await fireEvent.changeText(screen.getByLabelText('Set 3 actual reps'), '2');
  await act(() => testRouter.back());
  await openExercise(1);
  expect(await screen.findByRole('checkbox', { name: 'Record set 2', checked: false })).toBeVisible();
  expect(screen.getByLabelText('Set 3 actual reps')).toHaveDisplayValue('4');
  await act(() => testRouter.back());
  await openExercise();
  expect(await screen.findByRole('checkbox', { name: 'Record set 2', checked: true })).toBeVisible();
  expect(screen.getByLabelText('Set 3 actual reps')).toHaveDisplayValue('2');

  await act(() => testRouter.back());
  await fireEvent.press(screen.getByRole('button', { name: 'Complete workout' }));
  expect(screen.getByRole('button', { name: 'Complete workout' })).toBeDisabled();
  expect(await storage.listSessions()).toEqual([]);
  now = '2026-11-28T15:27:00.000Z';
  await act(() => releaseWrite());
  expect(await screen.findByText(/Completed.*27 min/)).toBeVisible();
  const [completed] = await storage.listSessions();
  expect(app.getPathname()).toBe(`/workouts/${completed.id}`);
  await fireEvent.press(screen.getAllByRole('button', { name: /^Bench press,/ })[0]);
  expect(screen.getByText('Attempted')).toBeVisible();
  expect(screen.getByText('0 reps × 97.5 lb')).toBeVisible();
  expect(screen.getByText('Unrecorded')).toBeVisible();
  await fireEvent.press(screen.getByRole('button', { name: /^Templates, tab/ }));
  expect(await screen.findByRole('button', { name: /^Logging plan/ })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Resume workout' })).toBeNull();

  await storage.deleteTemplate(template.id);
  await cleanup();
  for (const connection of connections.splice(0)) connection.close();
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
  await screen.findByRole('checkbox', { name: 'Record set 1', checked: true });
  await fireEvent.changeText(screen.getByLabelText('Set 2 actual reps'), '5');
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Record set 2' }));
  const retry = await screen.findByRole('button', { name: 'Retry set 2' });
  expect(screen.getByLabelText('Set 2 actual reps')).toHaveDisplayValue('5');
  expect(screen.getByRole('checkbox', { name: 'Record set 2', checked: false })).toBeVisible();
  await fireEvent.press(retry);
  expect(writes.mock.calls[1][0]).toEqual(writes.mock.calls[2][0]);

  await act(() => testRouter.back());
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
  expect(await screen.findByText('Attempted')).toBeVisible();
  const [, [stale], [retried]] = writes.mock.calls;
  expect(stale).toMatchObject({ expectedVersion: 0, actualWeight: 95, actualReps: 0 });
  expect(retried).toMatchObject({ expectedVersion: 1, actualWeight: 95, actualReps: 0 });
  expect(retried.operationId).not.toBe(stale.operationId);

  await act(() => testRouter.back());
  loseResponse = true;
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
  expect(await screen.findByRole('checkbox', { name: 'Record set 1', checked: true })).toBeVisible();
  expect(screen.getByLabelText('Set 1 actual weight (lb)')).toHaveDisplayValue('99.5');
  expect(screen.getByLabelText('Set 1 actual reps')).toHaveDisplayValue('3');
  expect(screen.queryByText('Attempted')).toBeNull();
});

test('saves a fractional personal exercise maximum for a retired catalog exercise across reopen', async () => {
  const storage = service();
  const catalogId = 'repdb:retired-press';
  expect(await storage.getExerciseMaximum(catalogId)).toBeNull();
  expect(await storage.saveExerciseMaximum({ catalogId, pounds: 125.5, operationId: 'set-retired-press' }))
    .toBe(125.5);

  for (const connection of connections.splice(0)) connection.close();
  const reopened = service();
  expect(await reopened.getExerciseMaximum(catalogId)).toBe(125.5);
  expect(await reopened.getExerciseMaximum('repdb:press')).toBeNull();
});

const retiredPress = {
  id: 'retired-press', catalogId: 'repdb:retired-press', name: 'Retired press',
  primaryMuscles: [], secondaryMuscles: [], equipment: { kind: 'none' },
  sets: [{ setNumber: 1, targetWeight: 100.5, targetReps: 8 }],
} as const;

function percentagePress(percentage: number, preview?: number) {
  return {
    title: 'Mixed press', description: '', exercises: [{
      ...retiredPress,
      sets: [...retiredPress.sets, {
        setNumber: 2, targetMode: 'percentage', targetPercentage: percentage, targetWeight: preview, targetReps: 6,
      }],
    }],
  } as const;
}

test('saves and reopens mixed targets using the current maximum instead of the draft preview', async () => {
  const storage = service();
  const catalogId = retiredPress.catalogId;
  await storage.saveExerciseMaximum({ catalogId, pounds: 100, operationId: 'initial' });
  const draft = percentagePress(80, 80);
  await storage.saveExerciseMaximum({ catalogId, pounds: 120.0625, operationId: 'latest' });

  const result = await storage.saveTemplate({ mode: 'create', content: draft });
  if (!result.ok) throw new Error(result.code);
  expect(result.template.exercises[0].sets).toEqual([
    { ...retiredPress.sets[0], targetPercentage: 83.7 },
    { setNumber: 2, targetMode: 'percentage', targetPercentage: 80, targetWeight: 96.1, targetReps: 6 },
  ]);
  for (const connection of connections.splice(0)) connection.close();
  expect(await service().getTemplate(result.template.id)).toEqual(result.template);
});

test('identifies the missing maximum, leaves the template intact, and allows the same draft to retry', async () => {
  const storage = service();
  const original = await storage.createTemplate({ title: 'Original press', description: '', exercises: [retiredPress] });
  const draft = percentagePress(1);
  const input = { mode: 'update', id: original.id, content: draft } as const;
  const context = {};

  expect(await storage.saveTemplate(input, context)).toEqual({
    ok: false, code: 'missing-maximum', catalogId: retiredPress.catalogId,
  });
  expect(await storage.getTemplate(original.id)).toEqual(original);
  await storage.saveExerciseMaximum({ catalogId: retiredPress.catalogId, pounds: 0.1, operationId: 'small' });
  const result = await storage.saveTemplate(input, context);
  if (!result.ok) throw new Error(result.code);
  expect(result.template.exercises[0].sets[1]).toEqual({
    setNumber: 2, targetWeight: 0, targetReps: 6, targetMode: 'percentage', targetPercentage: 1,
  });
});

test('rejects invalid entered percentages without saving a template', async () => {
  const storage = service();
  await storage.saveExerciseMaximum({ catalogId: retiredPress.catalogId, pounds: 100, operationId: 'max' });
  for (const percentage of [-1, 0, 1.5, 101, NaN, Infinity]) {
    await expect(storage.saveTemplate({ mode: 'create', content: percentagePress(percentage) }))
      .rejects.toThrow('enter a whole percentage from 1 to 100');
  }
  expect(await storage.listTemplates()).toEqual([]);
});

test('replays the original mixed-target receipt before reading maximums when the draft preview changes', async () => {
  let loseResponse = false;
  let maximumLookupUnavailable = false;
  const storage = service(() => loseResponse, sql => {
    if (maximumLookupUnavailable && sql.includes('FROM exercise_maximums')) {
      throw new Error('Maximum lookup unavailable');
    }
  });
  const catalogId = retiredPress.catalogId;
  const context = {};
  await storage.saveExerciseMaximum({ catalogId, pounds: 100, operationId: 'initial' });

  loseResponse = true;
  await expect(storage.saveTemplate({ mode: 'create', content: percentagePress(80, 80) }, context))
    .rejects.toThrow('Save response lost after commit');
  loseResponse = false;

  const other = service();
  await other.saveExerciseMaximum({ catalogId, pounds: 120, operationId: 'latest' });
  maximumLookupUnavailable = true;
  const replayed = await storage.saveTemplate({ mode: 'create', content: percentagePress(80, 96) }, context);
  if (!replayed.ok) throw new Error(replayed.code);
  expect(replayed.template.exercises[0].sets[1].targetWeight).toBe(80);
  expect((await other.getTemplate(replayed.template.id))?.exercises[0].sets[1].targetWeight).toBe(96);
  expect(await other.listTemplates()).toHaveLength(1);

  maximumLookupUnavailable = false;
  const edited = await storage.saveTemplate({ mode: 'create', content: percentagePress(100, 96) }, context);
  if (!edited.ok) throw new Error(edited.code);
  expect(edited.template.id).toBe(replayed.template.id);
  expect(edited.template.exercises[0].sets[1].targetWeight).toBe(120);
});

test('refreshes fixed targets for repeated catalog placements across templates and reopen', async () => {
  const storage = service();
  const first = await storage.createTemplate({
    title: 'Press and row', description: '', exercises: [
      retiredPress,
      { ...retiredPress, id: 'second-press', sets: [
        { setNumber: 1, targetWeight: 0, targetReps: 8 },
        { setNumber: 2, targetWeight: 210, targetReps: 6 },
      ] },
      { ...retiredPress, id: 'row', catalogId: 'repdb:row', name: 'Row' },
    ],
  });
  const second = await storage.createTemplate({ title: 'Press again', description: '', exercises: [retiredPress] });
  await storage.saveExerciseMaximum({ catalogId: retiredPress.catalogId, pounds: 200, operationId: 'max-200' });
  for (const connection of connections.splice(0)) connection.close();

  const reopened = service();
  const refreshed = await reopened.getTemplate(first.id);
  expect(refreshed?.exercises.map(({ sets }) => sets)).toEqual([
    [{ setNumber: 1, targetWeight: 100.5, targetReps: 8, targetPercentage: 50.3 }],
    [{ setNumber: 1, targetWeight: 0, targetReps: 8, targetPercentage: 0 },
      { setNumber: 2, targetWeight: 210, targetReps: 6 }],
    retiredPress.sets,
  ]);
  expect((await reopened.getTemplate(second.id))?.exercises[0].sets[0].targetPercentage).toBe(50.3);

  await reopened.saveExerciseMaximum({ catalogId: retiredPress.catalogId, pounds: 100.5, operationId: 'max-100.5' });
  expect((await reopened.getTemplate(first.id))?.exercises[0].sets[0].targetPercentage).toBe(100);
  await reopened.saveExerciseMaximum({ catalogId: retiredPress.catalogId, pounds: 100, operationId: 'max-100' });
  expect((await reopened.getTemplate(second.id))?.exercises[0].sets).toEqual(retiredPress.sets);
});

test('writes explicit fixed targets from numeric callers and calculates percentages with the latest maximum', async () => {
  const storage = service();
  const catalogId = retiredPress.catalogId;
  await storage.saveExerciseMaximum({ catalogId, pounds: 200, operationId: 'initial' });
  const original = await storage.createTemplate({ title: 'Press', description: '', exercises: [retiredPress] });
  expect(original.exercises[0].sets[0]).toEqual({ ...retiredPress.sets[0], targetPercentage: 50.3 });

  await storage.saveExerciseMaximum({ catalogId, pounds: 50, operationId: 'latest' });
  const saved = await storage.updateTemplate(original.id, original);
  expect(saved.exercises[0].sets).toEqual(retiredPress.sets);

  // The persisted encoding is an upgrade contract, separate from the numeric service representation.
  const db = new DatabaseSync(join(directory, 'training.db'));
  try {
    const readWeight = ({ content }: Record<string, unknown>) =>
      JSON.parse(String(content)).exercises[0].sets[0].targetWeight;
    const rows = db.prepare('SELECT content FROM workout_templates').all();
    expect(rows.map(readWeight)).toEqual([{ mode: 'fixed', pounds: 100.5 }]);
    const receipts = db.prepare('SELECT content FROM template_save_receipts').all();
    expect(receipts.map(readWeight)).toEqual(expect.arrayContaining([
      { mode: 'fixed', pounds: 100.5, percentage: 50.3 },
      { mode: 'fixed', pounds: 100.5 },
    ]));
  } finally {
    db.close();
  }
});

test('replays a template save receipt after a maximum refresh', async () => {
  let loseResponse = false;
  const storage = service(() => loseResponse);
  const catalogId = retiredPress.catalogId;
  await storage.saveExerciseMaximum({ catalogId, pounds: 200, operationId: 'initial' });
  const draft = { title: 'Press', description: '', exercises: [retiredPress] };
  const context = {};

  loseResponse = true;
  await expect(storage.createTemplate(draft, context)).rejects.toThrow('Save response lost after commit');
  loseResponse = false;

  const other = service();
  await other.saveExerciseMaximum({ catalogId, pounds: 100.5, operationId: 'latest' });
  const receipt = await storage.createTemplate(draft, context);
  expect(receipt.exercises[0].sets[0].targetPercentage).toBe(50.3);
  expect((await other.getTemplate(receipt.id))?.exercises[0].sets[0].targetPercentage).toBe(100);
  expect(await other.listTemplates()).toHaveLength(1);
});

test('replays a committed maximum save after a newer one, across reopen', async () => {
  let loseResponse = false;
  const storage = service(() => loseResponse);
  const catalogId = retiredPress.catalogId;
  const template = await storage.createTemplate({ title: 'Press', description: '', exercises: [retiredPress] });
  const first = { catalogId, pounds: 200, operationId: 'lost-response' };

  loseResponse = true;
  await expect(storage.saveExerciseMaximum(first)).rejects.toThrow('Save response lost after commit');
  const other = service();
  expect(await other.getExerciseMaximum(catalogId)).toBe(200);
  await other.saveExerciseMaximum({ catalogId, pounds: 100.5, operationId: 'latest' });
  for (const connection of connections.splice(0)) connection.close();

  const reopened = service();
  expect(await reopened.saveExerciseMaximum(first)).toBe(200);
  await expect(reopened.saveExerciseMaximum({ ...first, pounds: 300 })).rejects.toThrow();
  expect(await reopened.getExerciseMaximum(catalogId)).toBe(100.5);
  expect((await reopened.getTemplate(template.id))?.exercises[0].sets[0].targetPercentage).toBe(100);
});

test('upgrades numeric templates and decodes an older receipt without replacing refreshed targets', async () => {
  const id = mockRandomUUID();
  const operationId = mockRandomUUID();
  const placement = { ...retiredPress, id: mockRandomUUID() };
  const legacy = { title: 'Legacy press', description: '', exercises: [placement] };
  const prior = openVersionTwoDatabase('training.db');
  try {
    prior.prepare('INSERT INTO workout_templates (id, created_at, content) VALUES (?, ?, ?)')
      .run(id, '2026-11-19T00:00:00.000Z', JSON.stringify(legacy));
    prior.prepare('INSERT INTO template_save_receipts (operation_id, template_id, content) VALUES (?, ?, ?)')
      .run(operationId, id, JSON.stringify(legacy));
  } finally {
    prior.close();
  }

  const database = createLocalDatabase(() => mockOpenDatabase('training.db'));
  const storage = createSqliteWorkoutService(database, () => operationId);
  expect((await storage.getTemplate(id))?.exercises[0].sets).toEqual(retiredPress.sets);
  await storage.saveExerciseMaximum({ catalogId: placement.catalogId, pounds: 200, operationId: 'max' });
  const replayed = await storage.updateTemplate(id, legacy);
  expect(replayed.exercises[0].sets).toEqual(retiredPress.sets);
  expect((await storage.getTemplate(id))?.exercises[0].sets[0].targetPercentage).toBe(50.3);
});

test('rolls back a failed maximum refresh of multiple templates and retries the same operation', async () => {
  const storage = service();
  const catalogId = retiredPress.catalogId;
  await storage.saveExerciseMaximum({ catalogId, pounds: 200, operationId: 'initial' });
  const draft = percentagePress(80);
  for (const title of ['First press', 'Second press']) {
    const result = await storage.saveTemplate({ mode: 'create', content: { ...draft, title } });
    if (!result.ok) throw new Error(result.code);
  }
  const original = await storage.listTemplates();
  const started = await storage.startSession({ templateId: original[0].id, operationId: 'start' });
  if (!started.ok) throw new Error(started.code);
  expect(started.session.exercises[0].sets[1]).toEqual({
    setNumber: 2, targetWeight: 160, targetReps: 6, actualWeight: null, actualReps: null, version: 0,
  });
  const change = { catalogId, pounds: 100.5, operationId: 'change' };

  let refreshes = 0;
  beforeWrite = async (sql) => {
    if (sql.startsWith('UPDATE workout_templates') && ++refreshes === 2) throw new Error('Template refresh failed');
  };
  await expect(storage.saveExerciseMaximum(change)).rejects.toThrow('Template refresh failed');
  beforeWrite = undefined;
  for (const connection of connections.splice(0)) connection.close();

  const reopened = service();
  expect(await reopened.getExerciseMaximum(catalogId)).toBe(200);
  expect(await reopened.listTemplates()).toEqual(original);
  await expect(reopened.saveExerciseMaximum(change)).resolves.toBe(100.5);
  for (const template of await reopened.listTemplates()) {
    expect(template.exercises[0].sets).toEqual([
      { ...retiredPress.sets[0], targetPercentage: 100 },
      { setNumber: 2, targetWeight: 80.4, targetReps: 6, targetMode: 'percentage', targetPercentage: 80 },
    ]);
  }
  expect(await reopened.getActiveSession()).toEqual(started);
});

test('rejects invalid maximums without replacing the saved maximum', async () => {
  const storage = service();
  const catalogId = retiredPress.catalogId;
  await storage.saveExerciseMaximum({ catalogId, pounds: 125.5, operationId: 'valid' });
  for (const pounds of [0, -1, NaN, Infinity, -Infinity]) {
    await expect(storage.saveExerciseMaximum({ catalogId, pounds, operationId: 'invalid' })).rejects
      .toThrow('Enter a positive exercise maximum in pounds.');
  }
  expect(await storage.getExerciseMaximum(catalogId)).toBe(125.5);
});

test('removes a maximum and preserves exact planned pounds across reopen and re-addition', async () => {
  const storage = service();
  const catalogId = retiredPress.catalogId;
  const unrelated = { ...retiredPress, id: 'other-press', catalogId: 'repdb:other-press' } as const;
  await storage.saveExerciseMaximum({ catalogId, pounds: 120.0625, operationId: 'initial' });
  await storage.saveExerciseMaximum({ catalogId: unrelated.catalogId, pounds: 100.5, operationId: 'other' });
  const draft = percentagePress(80);
  const result = await storage.saveTemplate({
    mode: 'create',
    content: {
      ...draft,
      exercises: [draft.exercises[0], { ...draft.exercises[0], id: 'repeat-press' }, unrelated],
    },
  });
  if (!result.ok) throw new Error(result.code);
  const { template } = result;

  await expect(storage.removeExerciseMaximum({ catalogId, operationId: 'remove' })).resolves.toBeUndefined();
  for (const connection of connections.splice(0)) connection.close();
  const reopened = service();
  const converted = [
    { setNumber: 1, targetWeight: 100.5, targetReps: 8 },
    { setNumber: 2, targetWeight: 96.1, targetReps: 6 },
  ];
  expect(await reopened.getExerciseMaximum(catalogId)).toBeNull();
  expect(await reopened.getTemplate(template.id)).toEqual({
    ...template,
    exercises: template.exercises.map(exercise => exercise.catalogId === catalogId
      ? { ...exercise, sets: converted, targetConversionId: 'remove' }
      : exercise),
  });
  expect(await reopened.getExerciseMaximum(unrelated.catalogId)).toBe(100.5);

  await reopened.saveExerciseMaximum({ catalogId, pounds: 100, operationId: 're-add' });
  expect((await reopened.getTemplate(template.id))?.exercises.map(exercise => exercise.sets)).toEqual([
    [converted[0], { ...converted[1], targetPercentage: 96.1 }],
    [converted[0], { ...converted[1], targetPercentage: 96.1 }],
    template.exercises[2].sets,
  ]);
});

test('removes an absent maximum without rewriting templates and records the no-op for retry', async () => {
  const storage = service();
  const catalogId = retiredPress.catalogId;
  const template = await storage.createTemplate({ title: 'Press', description: '', exercises: [retiredPress] });
  const removal = { catalogId, operationId: 'absent' };

  let writes = 0;
  beforeWrite = async () => {
    if (++writes > 1) throw new Error('Unexpected write after recording absent removal');
  };
  await expect(storage.removeExerciseMaximum(removal)).resolves.toBeUndefined();
  beforeWrite = undefined;
  expect(await storage.getTemplate(template.id)).toEqual(template);

  await storage.saveExerciseMaximum({ catalogId, pounds: 200, operationId: 'newer' });
  await expect(storage.removeExerciseMaximum(removal)).resolves.toBeUndefined();
  expect(await storage.getExerciseMaximum(catalogId)).toBe(200);
  expect((await storage.getTemplate(template.id))?.exercises[0].sets[0].targetPercentage).toBe(50.3);
});

test('rolls back removal of a maximum, its template conversions, and its receipt together', async () => {
  const storage = service();
  const catalogId = retiredPress.catalogId;
  await storage.saveExerciseMaximum({ catalogId, pounds: 120.0625, operationId: 'initial' });
  for (const title of ['First press', 'Second press']) {
    const result = await storage.saveTemplate({ mode: 'create', content: { ...percentagePress(80), title } });
    if (!result.ok) throw new Error(result.code);
  }
  const original = await storage.listTemplates();
  const removal = { catalogId, operationId: 'remove' };

  let conversions = 0;
  beforeWrite = async (sql) => {
    if (sql.startsWith('UPDATE workout_templates') && ++conversions === 2) throw new Error('Second template conversion failed');
  };
  await expect(storage.removeExerciseMaximum(removal)).rejects.toThrow('Second template conversion failed');
  beforeWrite = undefined;
  for (const connection of connections.splice(0)) connection.close();

  const reopened = service();
  expect(await reopened.getExerciseMaximum(catalogId)).toBe(120.0625);
  expect(await reopened.listTemplates()).toEqual(original);
  await expect(reopened.removeExerciseMaximum(removal)).resolves.toBeUndefined();
  expect(await reopened.getExerciseMaximum(catalogId)).toBeNull();
  expect((await reopened.listTemplates()).map(template => template.exercises[0].sets[1])).toEqual([
    { setNumber: 2, targetWeight: 96.1, targetReps: 6 },
    { setNumber: 2, targetWeight: 96.1, targetReps: 6 },
  ]);
});

test('rejects a stale percentage draft after removal and preserves the original template save receipt', async () => {
  const storage = service();
  const catalogId = retiredPress.catalogId;
  await storage.saveExerciseMaximum({ catalogId, pounds: 120.0625, operationId: 'initial' });
  const draft = { mode: 'create', content: percentagePress(80) } as const;
  const saveContext = {};
  const saved = await storage.saveTemplate(draft, saveContext);
  if (!saved.ok) throw new Error(saved.code);
  const { id } = saved.template;
  const staleDraft = { mode: 'update', id, content: { ...saved.template, title: 'Edited press' } } as const;
  const editContext = {};
  await service().removeExerciseMaximum({ catalogId, operationId: 'remove' });

  const converted = await storage.getTemplate(id);
  if (!converted) throw new Error('Expected the converted template');
  await expect(storage.saveTemplate(staleDraft, editContext)).resolves.toEqual({
    ok: false, code: 'missing-maximum', catalogId,
  });
  expect(await storage.getTemplate(id)).toEqual(converted);
  expect(await storage.saveTemplate(draft, saveContext)).toEqual(saved);
  expect(await storage.getTemplate(id)).toEqual(converted);
  await expect(storage.saveTemplate({
    ...staleDraft, content: { ...staleDraft.content, exercises: converted.exercises },
  }, editContext)).resolves.toEqual({ ok: true, template: { ...converted, title: 'Edited press' } });
});

test('replays a committed removal after a newer maximum and percentage target are saved', async () => {
  let loseResponse = false;
  const storage = service(() => loseResponse);
  const catalogId = retiredPress.catalogId;
  const removal = { catalogId, operationId: 'lost-removal' };
  const initial = { catalogId, pounds: 120.0625, operationId: 'initial' };
  await storage.saveExerciseMaximum(initial);
  const draft = percentagePress(80);
  const result = await storage.saveTemplate({ mode: 'create', content: draft });
  if (!result.ok) throw new Error(result.code);

  loseResponse = true;
  await expect(storage.removeExerciseMaximum(removal)).rejects.toThrow('Save response lost after commit');
  const other = service();
  expect(await other.getExerciseMaximum(catalogId)).toBeNull();
  expect((await other.getTemplate(result.template.id))?.exercises[0].sets[1]).toEqual({
    setNumber: 2, targetWeight: 96.1, targetReps: 6,
  });
  await other.saveExerciseMaximum({ catalogId, pounds: 150, operationId: 'newer' });
  const current = await other.getTemplate(result.template.id);
  if (!current) throw new Error('Expected the converted template');
  const updated = await other.saveTemplate({
    mode: 'update', id: result.template.id, content: {
      ...draft, exercises: [{ ...current.exercises[0], sets: draft.exercises[0].sets }],
    },
  });
  if (!updated.ok) throw new Error(updated.code);
  expect(updated.template.exercises[0].sets[1]).toEqual({
    setNumber: 2, targetMode: 'percentage', targetPercentage: 80, targetWeight: 120, targetReps: 6,
  });
  for (const connection of connections.splice(0)) connection.close();

  const reopened = service();
  await expect(reopened.removeExerciseMaximum(removal)).resolves.toBeUndefined();
  await expect(reopened.saveExerciseMaximum({ ...removal, pounds: 200 })).rejects.toThrow('another exercise maximum removal');
  await expect(reopened.removeExerciseMaximum(initial)).rejects.toThrow('another exercise maximum save');
  await expect(reopened.saveExerciseMaximum(initial)).resolves.toBe(120.0625);
  expect(await reopened.getExerciseMaximum(catalogId)).toBe(150);
  expect(await reopened.getTemplate(result.template.id)).toEqual(updated.template);
});

test('flags a stale percentage draft after removal and re-addition until the user reloads', async () => {
  const storage = service();
  const catalogId = retiredPress.catalogId;
  await storage.saveExerciseMaximum({ catalogId, pounds: 100, operationId: 'initial' });
  const original = await storage.saveTemplate({ mode: 'create', content: percentagePress(80) });
  if (!original.ok) throw new Error(original.code);
  const { id } = original.template;
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await templates(storage);
  await fireEvent.press(await screen.findByRole('button', { name: new RegExp(`^${original.template.title}`) }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Edit Template' }));
  await storage.removeExerciseMaximum({ catalogId, operationId: 'remove' });
  const reopened = service();
  await reopened.saveExerciseMaximum({ catalogId, pounds: 120, operationId: 're-add' });
  const current = await reopened.getTemplate(id);
  if (!current) throw new Error('Expected the converted template');

  await expect(reopened.saveTemplate({ mode: 'update', id, content: { ...original.template, title: 'Draft edit' } }))
    .resolves.toEqual({ ok: false, code: 'target-conflict' });
  expect(await reopened.getTemplate(id)).toEqual(current);

  await fireEvent.changeText(screen.getByLabelText('Template title'), 'Draft edit');
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText(/A saved target changed to fixed weight/)).toBeVisible();
  expect(screen.getByLabelText('Template title')).toHaveDisplayValue('Draft edit');
  await fireEvent.press(screen.getByRole('button', { name: 'Reload saved template' }));
  expect(alert).toHaveBeenLastCalledWith('Reload saved template?', expect.stringContaining('discards'), expect.any(Array));
  await act(async () => alert.mock.calls.at(-1)?.[2]?.find(button => button.text === 'Keep editing')?.onPress?.());
  expect(screen.getByLabelText('Template title')).toHaveDisplayValue('Draft edit');
  await fireEvent.press(screen.getByRole('button', { name: 'Reload saved template' }));
  await act(async () => alert.mock.calls.at(-1)?.[2]?.find(button => button.text === 'Discard and reload')?.onPress?.());
  await fireEvent.press(await screen.findByRole('button', { name: 'Edit Template' }));
  expect(screen.getByLabelText('Template title')).toHaveDisplayValue(current.title);

  const latest = await reopened.saveTemplate({ mode: 'update', id, content: { ...current, title: 'Draft edit' } });
  expect(latest).toEqual({ ok: true, template: { ...current, title: 'Draft edit' } });
});

test.each(['use fixed pounds', 'remove set', 'remove exercise'] as const)(
  'saves a stale draft with an unrelated percentage target after choosing to %s', async resolution => {
    const storage = service();
    const press = percentagePress(80);
    const other = { ...press.exercises[0], id: 'squat', catalogId: 'repdb:squat' } as const;
    await storage.saveExerciseMaximum({ catalogId: retiredPress.catalogId, pounds: 100, operationId: 'press-maximum' });
    await storage.saveExerciseMaximum({ catalogId: other.catalogId, pounds: 200, operationId: 'squat-maximum' });
    const saved = await storage.saveTemplate({ mode: 'create', content: { ...press, exercises: [...press.exercises, other] } });
    if (!saved.ok) throw new Error(saved.code);
    const [benchPress, squat] = saved.template.exercises;

    await storage.removeExerciseMaximum({ catalogId: retiredPress.catalogId, operationId: 'remove-press-maximum' });
    await storage.saveExerciseMaximum({ catalogId: retiredPress.catalogId, pounds: 120, operationId: 'new-press-maximum' });
    const fixed = { setNumber: 2, targetWeight: 80, targetReps: 6 };
    const sets = resolution === 'use fixed pounds' ? [benchPress.sets[0], fixed] : [benchPress.sets[0]];
    const exercises = resolution === 'remove exercise' ? [squat] : [{ ...benchPress, sets }, squat];
    const result = await storage.saveTemplate({ mode: 'update', id: saved.template.id, content: { ...saved.template, exercises } });

    if (!result.ok) throw new Error(result.code);
    expect(result.template.exercises.map(exercise => exercise.id)).toEqual(exercises.map(exercise => exercise.id));
    expect(result.template.exercises.at(-1)?.sets).toEqual(squat.sets);
    expect(result.template.exercises.find(exercise => exercise.id === benchPress.id)?.sets.some(set => set.targetMode === 'percentage'))
      .toBe(resolution === 'remove exercise' ? undefined : false);
  },
);

test('opens the main version 7 database and preserves saved workout history', async () => {
  const prior = new DatabaseSync(join(directory, 'open-fit.db'));
  try {
    prior.exec(`
      CREATE TABLE local_profile (id INTEGER PRIMARY KEY, display_name TEXT NOT NULL);
      INSERT INTO local_profile VALUES (1, 'Jamie');
      CREATE TABLE workout_sessions (
        id TEXT PRIMARY KEY NOT NULL, start_operation_id TEXT NOT NULL UNIQUE, template_id TEXT NOT NULL,
        started_at TEXT NOT NULL, start_snapshot TEXT NOT NULL, status TEXT NOT NULL, current_snapshot TEXT,
        ended_at TEXT CHECK ((status = 'active' AND ended_at IS NULL) OR (status <> 'active' AND ended_at IS NOT NULL))
      );
      INSERT INTO workout_sessions (id, start_operation_id, template_id, started_at, start_snapshot, status, ended_at)
      VALUES ('saved-session', 'start', 'template', '2026-11-28T15:00:00Z', '{"title":"Saved press","exercises":[]}',
        'completed', '2026-11-28T15:40:00Z');
      PRAGMA user_version = 7;
    `);
  } finally {
    prior.close();
  }

  await renderRouter('./app', { initialUrl: '/workouts' });
  expect(await screen.findByText('Saved press')).toBeVisible();
  const storage = createSqliteWorkoutService(createLocalDatabase(() => mockOpenDatabase('open-fit.db')), mockRandomUUID);
  const catalogId = retiredPress.catalogId;
  expect(await storage.getExerciseMaximum(catalogId)).toBeNull();
});

test.each([7, 8])('upgrades exercise maximums version %i and replays its save receipts', async version => {
  const catalogId = retiredPress.catalogId;
  const save = { catalogId, pounds: 120.0625, operationId: 'original-save' };
  const receiptTable = version === 7 ? 'exercise_maximum_save_receipts' : 'exercise_maximum_write_receipts';
  const prior = new DatabaseSync(join(directory, 'training.db'));
  try {
    prior.exec(`
      CREATE TABLE workout_sessions (
        id TEXT PRIMARY KEY NOT NULL, start_operation_id TEXT NOT NULL UNIQUE, template_id TEXT NOT NULL,
        started_at TEXT NOT NULL, start_snapshot TEXT NOT NULL, status TEXT NOT NULL, current_snapshot TEXT
      );
      INSERT INTO workout_sessions (id, start_operation_id, template_id, started_at, start_snapshot, status)
      VALUES ('active-session', 'start', 'template', '2026-11-28T15:00:00Z', '{"title":"Active press","exercises":[]}', 'active');
      CREATE TABLE exercise_maximums (
        catalog_id TEXT PRIMARY KEY NOT NULL,
        pounds REAL NOT NULL CHECK (pounds > 0)
      );
      CREATE TABLE ${receiptTable} (
        operation_id TEXT PRIMARY KEY NOT NULL,
        catalog_id TEXT NOT NULL,
        pounds REAL ${version === 7 ? 'NOT NULL' : ''} CHECK (pounds > 0)
      );
      PRAGMA user_version = ${version};
    `);
    prior.prepare('INSERT INTO exercise_maximums (catalog_id, pounds) VALUES (?, ?)').run(catalogId, 150);
    prior.prepare(`INSERT INTO ${receiptTable} (operation_id, catalog_id, pounds) VALUES (?, ?, ?)`)
      .run(save.operationId, catalogId, save.pounds);
  } finally {
    prior.close();
  }

  const storage = service();
  await expect(storage.saveExerciseMaximum(save)).resolves.toBe(120.0625);
  expect(await storage.getExerciseMaximum(catalogId)).toBe(150);
  await expect(storage.getActiveSession()).resolves.toMatchObject({ ok: true, session: { id: 'active-session' } });
});
