/// <reference types="node" />

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTemplateExercise, type TemplateContent } from '../src/models/workout';
import { createDisplayNameStore } from '../src/services/display-name-store';
import { createLocalDatabase, type LocalSqliteConnection } from '../src/services/local-database';
import { createSqliteWorkoutService } from '../src/services/sqlite-workout-service';
import { SessionHistoryStorageError } from '../src/services/workout-service';

const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
const startTime = '2026-11-28T15:00:00.000Z';
const squat = {
  name: 'Back squat',
  catalogId: 'repdb:squat',
  primaryMuscles: ['Quads'],
  secondaryMuscles: ['Glutes'],
  equipment: { kind: 'required', name: 'Barbell' },
  instructions: ['Brace before descending.'],
  translations: { de: { name: 'Kniebeuge', instructions: ['Rumpf anspannen.'] } },
} as const;
const plan: TemplateContent = {
  title: 'Leg day',
  description: 'Squat twice.',
  exercises: [
    createTemplateExercise('warmup', squat, [
      { setNumber: 1, targetWeight: 45, targetReps: 10 },
      { setNumber: 2, targetWeight: 95, targetReps: 8 },
    ]),
    createTemplateExercise('working', squat, [
      { setNumber: 1, targetWeight: 135, targetReps: 5 },
    ]),
  ],
};

let directory: string;
let file: string;
let connections: Set<InstanceType<typeof DatabaseSync>>;
let nextId: number;
let now: string;
let failCommit: 'before' | 'after' | undefined;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'openfit-sessions-'));
  file = join(directory, 'training.db');
  connections = new Set();
  nextId = 0;
  now = startTime;
  failCommit = undefined;
});

function closeConnections() {
  for (const db of connections) db.close();
  connections.clear();
}

afterEach(() => {
  closeConnections();
  rmSync(directory, { recursive: true, force: true });
});

function openConnection(): LocalSqliteConnection {
  const db = new DatabaseSync(file);
  connections.add(db);
  return {
    async execAsync(sql) {
      const fault = sql === 'COMMIT' ? failCommit : undefined;
      if (fault) failCommit = undefined;
      if (fault === 'before') throw new Error('Commit interrupted');
      if (sql === 'BEGIN IMMEDIATE') {
        // Let the other connection progress while simulating Expo's async busy wait.
        const deadline = Date.now() + 3000;
        while (true) {
          try {
            db.exec(sql);
            break;
          } catch (error) {
            if (!(error && typeof error === 'object' && 'errcode' in error && error.errcode === 5)
                || Date.now() >= deadline) throw error;
            await new Promise(resolve => setTimeout(resolve, 5));
          }
        }
      } else {
        db.exec(sql);
        if (sql.startsWith('PRAGMA busy_timeout')) db.exec('PRAGMA busy_timeout = 0');
      }
      if (fault === 'after') throw new Error('Commit response lost');
    },
    async getAllAsync<T>(sql: string, ...params: (string | number)[]) {
      return db.prepare(sql).all(...params) as T[];
    },
    async getFirstAsync<T>(sql: string, ...params: (string | number)[]) {
      return (db.prepare(sql).get(...params) as T | undefined) ?? null;
    },
    async runAsync(sql, ...params) { return db.prepare(sql).run(...params); },
    async closeAsync() {
      db.close();
      connections.delete(db);
    },
  };
}

function openWorkoutStore() {
  const database = createLocalDatabase(async () => openConnection());
  const service = createSqliteWorkoutService(database, () => `id-${++nextId}`, () => new Date(now));
  return { service, database };
}

async function startLegSession(service: ReturnType<typeof createSqliteWorkoutService>) {
  const template = await service.createTemplate(plan);
  const input = { templateId: template.id, operationId: 'start-legs' };
  const started = await service.startSession(input);
  if (!started.ok) throw new Error(started.code);
  return { input, started, session: started.session };
}

test('checks, corrects, and clears a set while preserving targets and the original start response', async () => {
  const { service } = openWorkoutStore();
  const { input, started, session } = await startLegSession(service);
  const set = { sessionId: session.id, sessionExerciseId: session.exercises[0].id, setNumber: 1 };
  const attempted = { setNumber: 1, targetWeight: 45, targetReps: 10, version: 1, actualWeight: 47.5, actualReps: 0 };

  expect(await service.saveSessionSet({ ...set, operationId: 'check', expectedVersion: 0, actualWeight: 47.5, actualReps: 0 }))
    .toEqual({ ok: true, set: attempted });
  closeConnections();
  const reopened = openWorkoutStore().service;
  expect(await reopened.getActiveSession()).toMatchObject({
    ok: true, session: { startedAt: startTime, exercises: expect.arrayContaining([
      expect.objectContaining({ id: set.sessionExerciseId, sets: expect.arrayContaining([attempted]) }),
    ]) },
  });
  expect(await reopened.startSession(input)).toEqual(started);

  const corrected = { ...attempted, version: 2, actualWeight: 0, actualReps: 8 };
  expect(await reopened.saveSessionSet({ ...set, operationId: 'correct', expectedVersion: 1, actualWeight: 0, actualReps: 8 }))
    .toEqual({ ok: true, set: corrected });
  closeConnections();
  const afterCorrection = openWorkoutStore().service;
  const active = await afterCorrection.getActiveSession();
  if (!active.ok || !active.session) throw new Error('Expected an active session');
  expect(active.session.exercises[0].sets[0]).toEqual(corrected);
  expect(await afterCorrection.startSession({ ...input, operationId: 'competing-start' }))
    .toEqual({ ok: false, code: 'active-session-conflict', session: active.session });

  const cleared = { ...session.exercises[0].sets[0], version: 3 };
  expect(await afterCorrection.clearSessionSet({ ...set, operationId: 'clear', expectedVersion: 2 }))
    .toEqual({ ok: true, set: cleared });
  closeConnections();
  expect(await openWorkoutStore().service.getActiveSession()).toMatchObject({
    ok: true, session: { exercises: [{ sets: [cleared, session.exercises[0].sets[1]] }, session.exercises[1]] },
  });
});

test('replays a lost check response after a newer correction and clear without replacing either', async () => {
  const { service } = openWorkoutStore();
  const { session } = await startLegSession(service);
  const set = { sessionId: session.id, sessionExerciseId: session.exercises[0].id, setNumber: 1 };
  const check = { ...set, operationId: 'check', expectedVersion: 0, actualWeight: 45, actualReps: 10 };
  const checked = { ...session.exercises[0].sets[0], version: 1, actualWeight: 45, actualReps: 10 };

  failCommit = 'after';
  expect(await service.saveSessionSet(check)).toEqual({ ok: false, code: 'storage-failure' });
  closeConnections();
  const reopened = openWorkoutStore().service;
  const corrected = { ...checked, version: 2, actualWeight: 55, actualReps: 6 };
  expect(await reopened.getActiveSession()).toMatchObject({
    ok: true, session: { exercises: expect.arrayContaining([
      expect.objectContaining({ id: set.sessionExerciseId, sets: expect.arrayContaining([checked]) }),
    ]) },
  });
  expect(await reopened.saveSessionSet({ ...set, operationId: 'correct', expectedVersion: 1, actualWeight: 55, actualReps: 6 }))
    .toEqual({ ok: true, set: corrected });
  expect(await reopened.saveSessionSet(check)).toEqual({ ok: true, set: checked });
  const active = await reopened.getActiveSession();
  if (!active.ok || !active.session) throw new Error('Expected an active session');
  expect(active.session.exercises[0].sets[0]).toEqual(corrected);
  expect(await reopened.saveSessionSet({ ...check, expectedVersion: 2 })).toEqual({ ok: false, code: 'invalid-input' });
  expect(await reopened.saveSessionSet({ ...check, actualReps: 9 })).toEqual({ ok: false, code: 'invalid-input' });
  expect(await reopened.saveSessionSet({ ...check, setNumber: 2 })).toEqual({ ok: false, code: 'invalid-input' });
  expect(await reopened.clearSessionSet(check)).toEqual({ ok: false, code: 'invalid-input' });

  await reopened.clearSessionSet({ ...set, operationId: 'clear', expectedVersion: 2 });
  expect(await reopened.saveSessionSet(check)).toEqual({ ok: true, set: checked });
  closeConnections();
  expect(await openWorkoutStore().service.getActiveSession()).toMatchObject({
    ok: true, session: { exercises: [
      { sets: [{ ...session.exercises[0].sets[0], version: 3 }, session.exercises[0].sets[1]] }, session.exercises[1],
    ] },
  });
});

test('retries a rolled-back correction after reopening without losing the previous performance', async () => {
  const { service } = openWorkoutStore();
  const { session } = await startLegSession(service);
  const set = { sessionId: session.id, sessionExerciseId: session.exercises[0].id, setNumber: 1 };
  await service.saveSessionSet({ ...set, operationId: 'check', expectedVersion: 0, actualWeight: 45, actualReps: 8 });
  const before = await service.getActiveSession();
  const correction = { ...set, operationId: 'correction', expectedVersion: 1, actualWeight: 50, actualReps: 7 };

  failCommit = 'before';
  expect(await service.saveSessionSet(correction)).toEqual({ ok: false, code: 'storage-failure' });
  closeConnections();
  const reopened = openWorkoutStore().service;
  expect(await reopened.getActiveSession()).toEqual(before);
  expect(await reopened.saveSessionSet(correction)).toEqual({
    ok: true, set: { setNumber: 1, targetWeight: 45, targetReps: 10, version: 2, actualWeight: 50, actualReps: 7 },
  });
  closeConnections();
  const active = await openWorkoutStore().service.getActiveSession();
  if (!active.ok || !active.session) throw new Error('Expected an active session');
  expect(active.session.exercises[0].sets[0]).toMatchObject({ actualWeight: 50, actualReps: 7 });
});

test('replays a lost clear response after the set was checked again', async () => {
  const { service } = openWorkoutStore();
  const { session } = await startLegSession(service);
  const set = { sessionId: session.id, sessionExerciseId: session.exercises[0].id, setNumber: 1 };
  const check = { ...set, operationId: 'check', expectedVersion: 0, actualWeight: 45, actualReps: 8 };
  await service.saveSessionSet(check);

  const clear = { ...set, operationId: 'clear', expectedVersion: 1 };
  failCommit = 'after';
  expect(await service.clearSessionSet(clear)).toEqual({ ok: false, code: 'storage-failure' });
  closeConnections();
  const reopened = openWorkoutStore().service;
  const cleared = { ...session.exercises[0].sets[0], version: 2 };
  expect(await reopened.getActiveSession()).toMatchObject({
    ok: true, session: { exercises: [{ sets: [cleared, session.exercises[0].sets[1]] }, session.exercises[1]] },
  });
  await reopened.saveSessionSet({ ...check, operationId: 'check-again', expectedVersion: 2 });
  const checkedAgain = await reopened.getActiveSession();
  expect(checkedAgain).toMatchObject({
    ok: true, session: { exercises: [
      { sets: [{ ...session.exercises[0].sets[0], version: 3, actualWeight: 45, actualReps: 8 }, session.exercises[0].sets[1]] },
      session.exercises[1],
    ] },
  });
  expect(await reopened.clearSessionSet(clear)).toEqual({ ok: true, set: cleared });
  expect(await reopened.getActiveSession()).toEqual(checkedAgain);
});

test.each(['edit', 'clear'] as const)('rejects a rolled-back %s after a newer change to the same set', async action => {
  const { service } = openWorkoutStore();
  const { session } = await startLegSession(service);
  const set = { sessionId: session.id, sessionExerciseId: session.exercises[0].id, setNumber: 1 };
  const check = { ...set, operationId: 'check', expectedVersion: 0, actualWeight: 45, actualReps: 8 };
  expect(await service.saveSessionSet(check)).toMatchObject({ ok: true });
  const pending = { ...set, operationId: 'interrupted', expectedVersion: 1, actualWeight: 50, actualReps: 7 };
  const mutate = (store: typeof service) => action === 'edit'
    ? store.saveSessionSet(pending) : store.clearSessionSet(pending);

  failCommit = 'before';
  expect(await mutate(service)).toEqual({ ok: false, code: 'storage-failure' });
  closeConnections();
  const { service: reopened } = openWorkoutStore();
  const newer = { ...pending, operationId: 'newer', actualWeight: 55, actualReps: 6 };
  const saved = action === 'edit' ? await reopened.clearSessionSet(newer) : await reopened.saveSessionSet(newer);
  if (!saved.ok) throw new Error(saved.code);
  expect(await mutate(reopened)).toEqual({ ok: false, code: 'stale-set', set: saved.set });
  const active = await reopened.getActiveSession();
  if (!active.ok || !active.session) throw new Error('Expected an active session');
  expect(active.session.exercises[0].sets[0]).toEqual(saved.set);
});

test('keeps rapid writes to different sets independent across SQLite connections', async () => {
  const { service } = openWorkoutStore();
  const { session } = await startLegSession(service);
  const second = openWorkoutStore().service;
  await second.getActiveSession();
  const warmup = { sessionId: session.id, sessionExerciseId: session.exercises[0].id };
  const working = { sessionId: session.id, sessionExerciseId: session.exercises[1].id };
  const duplicate = { ...working, setNumber: 1, operationId: 'working', expectedVersion: 0, actualWeight: 135, actualReps: 5 };

  const results = await Promise.all([
    service.saveSessionSet({ ...warmup, setNumber: 1, operationId: 'warmup-1', expectedVersion: 0, actualWeight: 45, actualReps: 10 }),
    second.saveSessionSet(duplicate),
    service.saveSessionSet({ ...warmup, setNumber: 2, operationId: 'warmup-2', expectedVersion: 0, actualWeight: 95, actualReps: 8 }),
    service.saveSessionSet(duplicate),
  ]);
  expect(results.map(result => result.ok)).toEqual([true, true, true, true]);
  expect(results[3]).toEqual(results[1]);
  closeConnections();
  const active = await openWorkoutStore().service.getActiveSession();
  if (!active.ok || !active.session) throw new Error('Expected an active session');
  expect(active.session.exercises.map(exercise => exercise.sets)).toEqual([
    [
      { setNumber: 1, targetWeight: 45, targetReps: 10, version: 1, actualWeight: 45, actualReps: 10 },
      { setNumber: 2, targetWeight: 95, targetReps: 8, version: 1, actualWeight: 95, actualReps: 8 },
    ],
    [{ setNumber: 1, targetWeight: 135, targetReps: 5, version: 1, actualWeight: 135, actualReps: 5 }],
  ]);
});

test('rejects invalid performance, missing sessions, and unknown sets without changing saved performance', async () => {
  const { service } = openWorkoutStore();
  const { session } = await startLegSession(service);
  const set = { sessionId: session.id, sessionExerciseId: session.exercises[0].id, setNumber: 1 };
  await service.saveSessionSet({ ...set, operationId: 'check', expectedVersion: 0, actualWeight: 45, actualReps: 8 });
  const before = await service.getActiveSession();
  const edit = { ...set, operationId: 'edit', expectedVersion: 1, actualWeight: 55, actualReps: 9 };

  for (const invalid of [
    { actualWeight: -0.5 }, { actualWeight: Infinity }, { actualWeight: NaN },
    { actualReps: -1 }, { actualReps: 1.5 }, { actualReps: Infinity }, { actualReps: NaN },
    { expectedVersion: -1 }, { expectedVersion: 0.5 }, { expectedVersion: NaN },
    { operationId: ' ' }, { sessionId: '' }, { sessionExerciseId: ' ' }, { setNumber: 0 }, { setNumber: 1.5 },
  ]) {
    expect(await service.saveSessionSet({ ...edit, ...invalid })).toEqual({ ok: false, code: 'invalid-input' });
  }
  expect(await service.saveSessionSet({ ...edit, sessionId: 'missing' }))
    .toEqual({ ok: false, code: 'session-not-found' });
  expect(await service.saveSessionSet({ ...edit, sessionExerciseId: squat.catalogId }))
    .toEqual({ ok: false, code: 'set-not-found' });
  expect(await service.clearSessionSet({ ...edit, setNumber: 3 }))
    .toEqual({ ok: false, code: 'set-not-found' });
  expect(await service.getActiveSession()).toEqual(before);
});

test('captures fixed and percentage targets for a session independently of later maximum changes', async () => {
  const { service } = openWorkoutStore();
  await service.saveExerciseMaximum({ catalogId: squat.catalogId, pounds: 200, operationId: 'initial-maximum' });
  const template = await service.createTemplate({
    ...plan, exercises: [createTemplateExercise('working', squat, [
      { setNumber: 1, targetWeight: 160, targetReps: 5 },
      { setNumber: 2, targetWeight: 0, targetMode: 'percentage', targetPercentage: 80, targetReps: 5 },
    ])],
  });
  const started = await service.startSession({ templateId: template.id, operationId: 'start-percentages' });
  expect(started).toMatchObject({ ok: true, session: { exercises: [{ sets: [
    { targetWeight: 160, targetPercentage: 80 },
    { targetWeight: 160, targetPercentage: 80, targetMode: 'percentage' },
  ] }] } });
  await service.saveExerciseMaximum({ catalogId: squat.catalogId, pounds: 220, operationId: 'new-maximum' });
  const reopened = openWorkoutStore().service;
  expect(await reopened.getActiveSession()).toEqual(started);
});

test('starts from the saved template and reopens its independent ordered snapshot after template changes', async () => {
  const { service } = openWorkoutStore();
  const template = await service.createTemplate(plan);
  expect(await service.getActiveSession()).toEqual({ ok: true, session: null });

  const started = await service.startSession({ templateId: template.id, operationId: 'start-legs' });
  expect(started.ok).toBe(true);
  if (!started.ok) throw new Error(started.code);
  const { session } = started;
  expect(session).toEqual({
    id: expect.any(String), status: 'active', title: 'Leg day', startedAt: startTime,
    exercises: [
      { ...squat, id: expect.any(String), sets: [
        { setNumber: 1, targetWeight: 45, targetReps: 10, version: 0, actualWeight: null, actualReps: null },
        { setNumber: 2, targetWeight: 95, targetReps: 8, version: 0, actualWeight: null, actualReps: null },
      ] },
      { ...squat, id: expect.any(String), sets: [
        { setNumber: 1, targetWeight: 135, targetReps: 5, version: 0, actualWeight: null, actualReps: null },
      ] },
    ],
  });
  const placementIds = session.exercises.map(({ id }) => id);
  expect(new Set([...template.exercises.map(({ id }) => id), ...placementIds]).size).toBe(4);

  await service.updateTemplate(template.id, {
    ...plan, title: 'New leg day', exercises: [{
      ...template.exercises[1],
      instructions: ['New instructions.'],
      sets: [{ setNumber: 1, targetWeight: 145, targetReps: 3 }],
    }],
  });
  expect(await service.getActiveSession()).toEqual(started);
  await service.deleteTemplate(template.id);

  closeConnections();
  now = '2026-11-28T16:00:00.000Z';
  const reopened = openWorkoutStore().service;
  expect(await reopened.getTemplate(template.id)).toBeNull();
  expect(await reopened.getActiveSession()).toEqual(started);
});

test('replays the original start after a lost commit response, reopen, and template deletion', async () => {
  const { service } = openWorkoutStore();
  const { id: templateId } = await service.createTemplate(plan);
  const input = { templateId, operationId: 'lost-response' };
  failCommit = 'after';
  expect(await service.startSession(input)).toEqual({ ok: false, code: 'storage-failure' });

  now = '2026-11-28T16:00:00.000Z';
  const reopened = openWorkoutStore().service;
  const active = await reopened.getActiveSession();
  expect(active).toMatchObject({ ok: true, session: { title: 'Leg day', startedAt: startTime } });
  await reopened.deleteTemplate(templateId);

  expect(await reopened.startSession(input)).toEqual(active);
  expect(await reopened.getActiveSession()).toEqual(active);
});

test('retries a rolled-back start with the same operation ID and a new start time', async () => {
  const { service } = openWorkoutStore();
  const { id: templateId } = await service.createTemplate(plan);
  const input = { templateId, operationId: 'interrupted-start' };
  failCommit = 'before';
  expect(await service.startSession(input)).toEqual({ ok: false, code: 'storage-failure' });

  closeConnections();
  now = '2026-11-28T16:00:00.000Z';
  const reopened = openWorkoutStore().service;
  expect(await reopened.getActiveSession()).toEqual({ ok: true, session: null });
  const retried = await reopened.startSession(input);
  expect(retried).toMatchObject({ ok: true, session: { startedAt: now } });
  expect(await reopened.getActiveSession()).toEqual(retried);
  expect(await reopened.startSession(input)).toEqual(retried);
});

test('competing starts on independent connections report the same winning session', async () => {
  const first = openWorkoutStore().service;
  const second = openWorkoutStore().service;
  const left = await first.createTemplate(plan);
  const right = await second.createTemplate({ ...plan, title: 'Another plan' });
  const inputs = [
    { templateId: left.id, operationId: 'start-left' },
    { templateId: right.id, operationId: 'start-right' },
  ] as const;

  const results = await Promise.all([first.startSession(inputs[0]), second.startSession(inputs[1])]);
  const winner = results.find(result => result.ok);
  expect(winner).toMatchObject({ ok: true });
  if (!winner) throw new Error('Expected a winning session');
  expect(results).toContainEqual({ ok: false, code: 'active-session-conflict', session: winner.session });

  closeConnections();
  const reopened = openWorkoutStore().service;
  expect(await reopened.getActiveSession()).toEqual(winner);
});

test('concurrent deliveries of the same start intent return one result', async () => {
  const first = openWorkoutStore().service;
  const second = openWorkoutStore().service;
  const { id: templateId } = await first.createTemplate(plan);
  await second.getActiveSession();
  const input = { templateId, operationId: 'duplicate-start' };

  const [started, duplicate] = await Promise.all([first.startSession(input), second.startSession(input)]);
  expect(started.ok).toBe(true);
  expect(duplicate).toEqual(started);
  expect(await second.getActiveSession()).toEqual(started);
});

test('rejects invalid start input and a reused operation ID for another template', async () => {
  const { service } = openWorkoutStore();
  const { id: templateId } = await service.createTemplate(plan);
  const other = await service.createTemplate({ ...plan, title: 'Another plan' });
  const input = { templateId, operationId: 'start-legs' };

  expect(await service.startSession({ ...input, templateId: 'missing' }))
    .toEqual({ ok: false, code: 'template-not-found' });
  expect(await service.startSession({ ...input, operationId: ' ' }))
    .toEqual({ ok: false, code: 'invalid-input' });
  expect(await service.startSession({ ...input, templateId: '' }))
    .toEqual({ ok: false, code: 'invalid-input' });
  expect(await service.getActiveSession()).toEqual({ ok: true, session: null });

  const started = await service.startSession(input);
  expect(started.ok).toBe(true);
  expect(await service.startSession({ ...input, templateId: other.id }))
    .toEqual({ ok: false, code: 'invalid-input' });
  expect(await service.getActiveSession()).toEqual(started);
});

test('upgrades a version 4 database and starts a session from its preserved template', async () => {
  const previous = new DatabaseSync(file);
  try {
    previous.exec(`
      CREATE TABLE workout_templates (
        sequence INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL, content TEXT NOT NULL
      );
      CREATE TABLE template_save_receipts (
        operation_id TEXT PRIMARY KEY NOT NULL, template_id TEXT NOT NULL, content TEXT NOT NULL
      );
      CREATE INDEX template_creation_receipts_template ON template_save_receipts (template_id);
      CREATE TABLE local_profile (
        id INTEGER PRIMARY KEY CHECK (id = 1), display_name TEXT NOT NULL CHECK (length(trim(display_name)) > 0)
      );
      CREATE TABLE deleted_workout_templates (id TEXT PRIMARY KEY NOT NULL);
      INSERT INTO local_profile (id, display_name) VALUES (1, 'Jamie');
      PRAGMA user_version = 4;
    `);
    previous.prepare('INSERT INTO workout_templates (id, created_at, content) VALUES (?, ?, ?)')
      .run('earlier-plan', '2026-10-01T00:00:00Z', JSON.stringify(plan));
  } finally {
    previous.close();
  }

  const { database, service } = openWorkoutStore();
  expect(await createDisplayNameStore(database).read()).toBe('Jamie');
  expect(await service.listTemplates()).toEqual([{ ...plan, id: 'earlier-plan', createdAt: '2026-10-01T00:00:00Z' }]);
  expect(await service.startSession({ templateId: 'earlier-plan', operationId: 'start-earlier-plan' }))
    .toMatchObject({ ok: true, session: { title: 'Leg day', startedAt: startTime } });
});

test('upgrades an existing version 5 active session and records its first set', async () => {
  const previous = new DatabaseSync(file);
  const set = { setNumber: 1, targetWeight: 45, targetReps: 10, actualWeight: null, actualReps: null };
  const snapshot = { title: 'Earlier session', exercises: [{ ...squat, id: 'earlier-placement', sets: [set] }] };
  try {
    previous.exec(`
      CREATE TABLE workout_sessions (
        id TEXT PRIMARY KEY NOT NULL,
        start_operation_id TEXT NOT NULL UNIQUE,
        template_id TEXT NOT NULL,
        started_at TEXT NOT NULL,
        start_snapshot TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'stopped'))
      );
      CREATE UNIQUE INDEX one_active_workout_session ON workout_sessions (status) WHERE status = 'active';
      PRAGMA user_version = 5;
    `);
    previous.prepare(`
      INSERT INTO workout_sessions (id, start_operation_id, template_id, started_at, start_snapshot)
      VALUES ('earlier-session', 'earlier-start', 'earlier-template', ?, ?)
    `).run(startTime, JSON.stringify(snapshot));
  } finally {
    previous.close();
  }

  const { service } = openWorkoutStore();
  const earlier = await service.getActiveSession();
  expect(earlier).toEqual({
    ok: true, session: {
      ...snapshot, id: 'earlier-session', startedAt: startTime, status: 'active',
      exercises: [{ ...snapshot.exercises[0], sets: [{ ...set, version: 0 }] }],
    },
  });
  expect(await service.saveSessionSet({
    sessionId: 'earlier-session', sessionExerciseId: 'earlier-placement',
    setNumber: 1, operationId: 'record-earlier-set', expectedVersion: 0, actualWeight: 50, actualReps: 9,
  })).toEqual({ ok: true, set: { ...set, version: 1, actualWeight: 50, actualReps: 9 } });
  expect(await service.startSession({ templateId: 'earlier-template', operationId: 'earlier-start' })).toEqual(earlier);
});

test('uses version zero for previously recorded sets and replays their existing receipts', async () => {
  const { service } = openWorkoutStore();
  const { session } = await startLegSession(service);
  const { id: sessionExerciseId, sets } = session.exercises[0];
  const { setNumber, targetWeight, targetReps } = sets[0];
  const recorded = { setNumber, targetWeight, targetReps, actualWeight: 45, actualReps: 8 };
  const legacySnapshot = { title: session.title, exercises: [
    { ...session.exercises[0], sets: [recorded, sets[1]] }, session.exercises[1],
  ] };
  closeConnections();
  const previous = new DatabaseSync(file);
  try {
    previous.prepare('UPDATE workout_sessions SET current_snapshot = ? WHERE id = ?')
      .run(JSON.stringify(legacySnapshot), session.id);
    previous.prepare(`INSERT INTO session_set_receipts (operation_id, session_id, session_exercise_id, set_snapshot)
      VALUES (?, ?, ?, ?)`).run('legacy-check', session.id, sessionExerciseId, JSON.stringify(recorded));
  } finally {
    previous.close();
  }

  const { service: reopened } = openWorkoutStore();
  const active = await reopened.getActiveSession();
  if (!active.ok || !active.session) throw new Error('Expected an active session');
  const saved = active.session.exercises[0].sets[0];
  expect(saved).toEqual({ ...recorded, version: 0 });
  const input = { sessionId: session.id, sessionExerciseId, setNumber, expectedVersion: saved.version };
  const cleared = await reopened.clearSessionSet({ ...input, operationId: 'clear' });
  expect(cleared).toMatchObject({ ok: true, set: { version: 1, actualWeight: null, actualReps: null } });
  expect(await reopened.saveSessionSet({ ...input, ...recorded, operationId: 'legacy-check' }))
    .toEqual({ ok: true, set: saved });
  expect(await reopened.getActiveSession()).toMatchObject({ ok: true, session: {
    exercises: [{ sets: [{ version: 1, actualWeight: null, actualReps: null }, sets[1]] }, session.exercises[1]],
  } });
});

test('finalizes behind queued writes and keeps the session snapshot after template changes and reopen', async () => {
  const { service } = openWorkoutStore();
  const { input, started, session } = await startLegSession(service);
  const setInput = {
    sessionId: session.id, sessionExerciseId: session.exercises[0].id,
    setNumber: 1, operationId: 'queued-set', expectedVersion: 0, actualWeight: 47.5, actualReps: 0,
  };
  const request = { sessionId: session.id, outcome: 'completed' } as const;
  const endedAt = now = '2026-11-28T15:27:00.000Z';
  failCommit = 'before';
  const rolledBack = service.saveSessionSet({ ...setInput, operationId: 'rolled-back-set', setNumber: 2 });
  const save = service.saveSessionSet(setInput);
  const finish = service.finalizeSession(request);
  expect(await rolledBack).toEqual({ ok: false, code: 'storage-failure' });
  expect(await save).toMatchObject({ ok: true });
  const finalized = await finish;
  const expected = {
    ...session, status: 'completed', endedAt,
    exercises: [
      { ...session.exercises[0], sets: [
        { setNumber: 1, targetWeight: 45, targetReps: 10, version: 1, actualWeight: 47.5, actualReps: 0 },
        session.exercises[0].sets[1],
      ] },
      session.exercises[1],
    ],
  };
  expect(finalized).toEqual({ ok: true, session: expected });
  expect(await service.getActiveSession()).toEqual({ ok: true, session: null });
  expect(await service.saveSessionSet({ ...setInput, operationId: 'new-edit' }))
    .toEqual({ ok: false, code: 'finalized-session-conflict' });
  expect(await service.saveSessionSet(setInput)).toEqual(await save);
  expect(await service.finalizeSession({ ...request, outcome: 'stopped' }))
    .toEqual({ ok: false, code: 'finalized-session-conflict' });
  expect(await service.startSession(input)).toEqual(started);

  await service.updateTemplate(input.templateId, { ...plan, title: 'Revised plan', exercises: [plan.exercises[1]] });
  expect(await service.getSession(session.id)).toEqual(expected);
  const restarted = await service.startSession({ ...input, operationId: 'start-again' });
  expect(restarted).toMatchObject({ ok: true, session: { status: 'active', title: 'Revised plan' } });
  if (!restarted.ok) throw new Error(restarted.code);
  expect(restarted.session.id).not.toBe(session.id);
  await service.deleteTemplate(input.templateId);

  closeConnections();
  const { service: reopened } = openWorkoutStore();
  expect(await reopened.getSession(session.id)).toEqual(expected);
  expect(await reopened.listSessions()).toEqual([expected]);
  expect(await reopened.getSession(restarted.session.id)).toBeNull();
});

test.each(['before', 'after'] as const)('retries completion after a failure %s commit and reopen', async fault => {
  const { service } = openWorkoutStore();
  const { session } = await startLegSession(service);
  const { id: sessionExerciseId } = session.exercises[0];
  await service.saveSessionSet({
    sessionId: session.id, sessionExerciseId, setNumber: 1, operationId: 'attempt',
    expectedVersion: 0, actualWeight: 47.5, actualReps: 0,
  });
  const active = await service.getActiveSession();
  if (!active.ok || !active.session) throw new Error('Expected an active session');
  const input = { sessionId: session.id, outcome: 'completed' } as const;
  const firstEnd = now = '2026-11-28T15:05:00.000Z';
  failCommit = fault;
  expect(await service.finalizeSession(input)).toEqual({ ok: false, code: 'storage-failure' });

  closeConnections();
  const { service: reopened } = openWorkoutStore();
  expect(await reopened.getActiveSession()).toEqual({ ok: true, session: fault === 'before' ? active.session : null });
  now = '2026-11-28T15:10:00.000Z';
  const expected = { ...active.session, status: 'completed', endedAt: fault === 'before' ? now : firstEnd };
  expect(await reopened.finalizeSession(input)).toEqual({ ok: true, session: expected });
  now = '2026-11-28T15:15:00.000Z';
  expect(await reopened.finalizeSession(input)).toEqual({ ok: true, session: expected });
  expect(await reopened.listSessions()).toEqual([expected]);
  expect(await reopened.finalizeSession({ ...input, sessionId: 'missing' }))
    .toEqual({ ok: false, code: 'session-not-found' });
  expect(await reopened.finalizeSession({ ...input, sessionId: ' ' })).toEqual({ ok: false, code: 'invalid-input' });
});

test('rejects empty completion and still orders previously stopped sessions with tied end times', async () => {
  const { service } = openWorkoutStore();
  const { input, session } = await startLegSession(service);
  const ids = [session.id];
  expect(await service.finalizeSession({ sessionId: session.id, outcome: 'completed' }))
    .toEqual({ ok: false, code: 'no-recorded-sets' });
  expect(await service.getActiveSession()).toEqual({ ok: true, session });
  expect(await service.listSessions()).toEqual([]);
  expect(await service.finalizeSession({ sessionId: session.id, outcome: 'stopped' })).toMatchObject({ ok: true });
  for (const operationId of ['second', 'third']) {
    const next = await service.startSession({ ...input, operationId });
    if (!next.ok) throw new Error(next.code);
    ids.push(next.session.id);
    expect(await service.finalizeSession({ sessionId: next.session.id, outcome: 'stopped' })).toMatchObject({ ok: true });
  }
  closeConnections();
  const { service: reopened } = openWorkoutStore();
  expect((await reopened.listSessions()).map(({ id }) => id)).toEqual(ids.sort());
});

test('reports history storage failures separately from empty history and missing detail', async () => {
  const cause = new Error('Unable to open SQLite');
  let unavailable = true;
  const database = createLocalDatabase(async () => {
    if (unavailable) throw cause;
    return openConnection();
  });
  const service = createSqliteWorkoutService(database, () => `id-${++nextId}`);
  for (const read of [service.listSessions(), service.getSession('missing')]) {
    await expect(read).rejects.toBeInstanceOf(SessionHistoryStorageError);
    await expect(read).rejects.toMatchObject({ code: 'storage-failure', cause });
  }

  unavailable = false;
  await expect(service.listSessions()).resolves.toEqual([]);
  await expect(service.getSession('missing')).resolves.toBeNull();
});

test.each([8, 9, 10])('reconciles schema version %i and preserves workout and maximum data', async version => {
  const prior = new DatabaseSync(file);
  try {
    prior.exec(`
      CREATE TABLE workout_sessions (
        id TEXT PRIMARY KEY NOT NULL, start_operation_id TEXT NOT NULL UNIQUE, template_id TEXT NOT NULL,
        started_at TEXT NOT NULL, start_snapshot TEXT NOT NULL, status TEXT NOT NULL, current_snapshot TEXT,
        ended_at TEXT CHECK ((status = 'active' AND ended_at IS NULL) OR (status <> 'active' AND ended_at IS NOT NULL))
      );
      INSERT INTO workout_sessions (id, start_operation_id, template_id, started_at, start_snapshot, status)
      VALUES ('active', 'start', 'template', '2026-11-28T15:00:00Z', '{"title":"Leg day","exercises":[]}', 'active');
      CREATE TABLE session_set_receipts (
        operation_id TEXT PRIMARY KEY NOT NULL, session_id TEXT NOT NULL REFERENCES workout_sessions (id),
        session_exercise_id TEXT NOT NULL, set_snapshot TEXT NOT NULL
      );
      PRAGMA user_version = ${version};
    `);
    if (version === 8) {
      prior.exec(`
        CREATE TABLE discarded_workout_sessions (id TEXT PRIMARY KEY NOT NULL, start_operation_id TEXT NOT NULL UNIQUE);
        INSERT INTO discarded_workout_sessions VALUES ('discarded', 'old-start');
      `);
    } else {
      prior.exec(`
        CREATE TABLE exercise_maximums (catalog_id TEXT PRIMARY KEY NOT NULL, pounds REAL NOT NULL CHECK (pounds > 0));
        CREATE TABLE exercise_maximum_write_receipts (
          operation_id TEXT PRIMARY KEY NOT NULL, catalog_id TEXT NOT NULL, pounds REAL CHECK (pounds > 0)
        );
        INSERT INTO exercise_maximums VALUES ('repdb:squat', 180);
        INSERT INTO exercise_maximum_write_receipts VALUES ('max', 'repdb:squat', 175);
      `);
    }
    if (version === 10) {
      // Another worktree has applied a different migration at the current schema version.
      prior.exec(`
        CREATE TABLE schema_migrations (id TEXT PRIMARY KEY NOT NULL);
        INSERT INTO schema_migrations VALUES ('reconcile-session-end-time-and-maximums'), ('other-worktree-schema');
      `);
    }
  } finally {
    prior.close();
  }

  const { service, database } = openWorkoutStore();
  expect(await service.getActiveSession()).toMatchObject({ ok: true, session: { id: 'active', title: 'Leg day' } });
  if (version === 8) {
    expect(await service.discardSession('discarded')).toEqual({ ok: true });
    expect(await service.startSession({ templateId: 'template', operationId: 'old-start' }))
      .toEqual({ ok: false, code: 'discarded-session-conflict' });
    expect(await service.getExerciseMaximum(squat.catalogId)).toBeNull();
  } else {
    expect(await service.saveExerciseMaximum({ catalogId: squat.catalogId, pounds: 175, operationId: 'max' })).toBe(175);
    expect(await service.getExerciseMaximum(squat.catalogId)).toBe(180);
  }
  expect(await service.discardSession('active')).toEqual({ ok: true });
  if (version === 10) {
    expect(await database.read(db => db.getAllAsync('SELECT id FROM schema_migrations ORDER BY id'))).toEqual([
      { id: 'active-rest-deadline' },
      { id: 'create-discarded-workout-sessions' },
      { id: 'other-worktree-schema' },
      { id: 'reconcile-session-end-time-and-maximums' },
    ]);
  }

  closeConnections();
  const { service: reopened } = openWorkoutStore();
  expect(await reopened.getActiveSession()).toEqual({ ok: true, session: null });
  expect(await reopened.discardSession('active')).toEqual({ ok: true });
});

test.each(['before', 'after'] as const)('retries discard after a failure %s commit and reopen', async fault => {
  const { service } = openWorkoutStore();
  const { input, session } = await startLegSession(service);
  const setInput = {
    sessionId: session.id, sessionExerciseId: session.exercises[0].id,
    setNumber: 1, operationId: 'record', expectedVersion: 0, actualWeight: 20, actualReps: 0,
  };
  expect(await service.saveSessionSet(setInput)).toMatchObject({ ok: true });
  const clearInput = { ...setInput, operationId: 'clear', expectedVersion: 1 };
  expect(await service.clearSessionSet(clearInput)).toMatchObject({ ok: true });

  failCommit = fault;
  expect(await service.discardSession(session.id)).toEqual({ ok: false, code: 'storage-failure' });
  closeConnections();

  const { service: reopened } = openWorkoutStore();
  if (fault === 'before') {
    expect(await reopened.getActiveSession()).toMatchObject({ ok: true, session: { id: session.id } });
    expect(await reopened.clearSessionSet(clearInput)).toMatchObject({ ok: true, set: { version: 2 } });
  } else {
    expect(await reopened.getActiveSession()).toEqual({ ok: true, session: null });
  }
  expect(await reopened.discardSession(session.id)).toEqual({ ok: true });
  expect(await reopened.getActiveSession()).toEqual({ ok: true, session: null });
  expect(await reopened.listSessions()).toEqual([]);
  expect(await reopened.startSession(input)).toEqual({ ok: false, code: 'discarded-session-conflict' });
  expect(await reopened.saveSessionSet(setInput)).toEqual({ ok: false, code: 'session-not-found' });
  expect(await reopened.clearSessionSet(clearInput)).toEqual({ ok: false, code: 'session-not-found' });

  const next = await reopened.startSession({ ...input, operationId: 'new-start' });
  expect(next).toMatchObject({ ok: true });
  expect(await reopened.discardSession(session.id)).toEqual({ ok: true });
  expect(await reopened.getActiveSession()).toEqual(next);
});

test('discard only removes the specified active session after committed sets settle', async () => {
  const { service } = openWorkoutStore();
  const { input, session: old } = await startLegSession(service);
  const stopped = await service.finalizeSession({ sessionId: old.id, outcome: 'stopped' });
  const next = await service.startSession({ ...input, operationId: 'start-current' });
  if (!next.ok) throw new Error(next.code);
  const { session } = next;

  expect(await service.discardSession(' ')).toEqual({ ok: false, code: 'invalid-input' });
  expect(await service.discardSession('missing')).toEqual({ ok: false, code: 'session-not-found' });
  expect(await service.discardSession(old.id)).toEqual({ ok: false, code: 'finalized-session-conflict' });

  const recording = service.saveSessionSet({
    sessionId: session.id, sessionExerciseId: session.exercises[0].id, setNumber: 1,
    operationId: 'zero-rep-attempt', expectedVersion: 0, actualWeight: 45, actualReps: 0,
  });
  const discarding = service.discardSession(session.id);
  expect(await recording).toMatchObject({ ok: true });
  expect(await discarding).toEqual({ ok: false, code: 'recorded-sets-conflict' });
  expect(await service.getActiveSession()).toMatchObject({
    ok: true, session: { id: session.id, exercises: [
      { sets: [{ actualReps: 0 }, session.exercises[0].sets[1]] }, session.exercises[1],
    ] },
  });
  expect(await service.listSessions()).toEqual(stopped.ok ? [stopped.session] : []);
});

test('replaying a lost set receipt returns the current countdown and never restarts dismissed rest', async () => {
  const { service } = openWorkoutStore();
  const { session } = await startLegSession(service);
  const input = {
    sessionId: session.id, sessionExerciseId: session.exercises[0].id, setNumber: 1,
    operationId: 'first', expectedVersion: 0, actualWeight: 45, actualReps: 10,
  };
  failCommit = 'after';
  expect(await service.saveSessionSet(input, 45)).toEqual({ ok: false, code: 'storage-failure' });
  await service.clearSessionSet({ ...input, expectedVersion: 1, operationId: 'clear' });
  await service.saveSessionSet({ ...input, expectedVersion: 2, operationId: 'replacement' }, 45);
  expect(await service.saveSessionSet(input, 45)).toMatchObject({
    ok: true, set: { version: 1 }, committedRest: { id: 'replacement' },
  });
  await service.updateRest('replacement', null);
  expect(await service.saveSessionSet(input, 45)).toMatchObject({ ok: true, committedRest: null });
});
