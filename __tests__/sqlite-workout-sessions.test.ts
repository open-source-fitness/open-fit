/// <reference types="node" />

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTemplateExercise, type TemplateContent } from '../src/models/workout';
import { createDisplayNameStore } from '../src/services/display-name-store';
import { createLocalDatabase, type LocalSqliteConnection } from '../src/services/local-database';
import { createSqliteWorkoutService } from '../src/services/sqlite-workout-service';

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
        { setNumber: 1, targetWeight: 45, targetReps: 10, actualWeight: null, actualReps: null },
        { setNumber: 2, targetWeight: 95, targetReps: 8, actualWeight: null, actualReps: null },
      ] },
      { ...squat, id: expect.any(String), sets: [
        { setNumber: 1, targetWeight: 135, targetReps: 5, actualWeight: null, actualReps: null },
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
