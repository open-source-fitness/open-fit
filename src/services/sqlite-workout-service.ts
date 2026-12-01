import {
  createSessionExercise, hasRecordedSets, validateTemplate,
  type ActiveWorkoutSession, type SessionSet, type SessionSetPerformance, type TemplateContent, type TemplateDetails, type TemplateSet,
  type WorkoutSession, type WorkoutTemplate,
} from '../models/workout';
import type { createLocalDatabase, LocalSqliteConnection } from './local-database';
import {
  SessionHistoryStorageError,
  type SessionSetInput, type SessionSetMutationResult, type TemplateSaveContext, type WorkoutService,
} from './workout-service';

interface TemplateRow {
  id: string;
  created_at: string;
  content: string;
}

type SessionSnapshot = Pick<ActiveWorkoutSession, 'title' | 'exercises'>;
type StoredSet = TemplateSet & SessionSetPerformance & { version?: number };
type StoredSnapshot = Omit<SessionSnapshot, 'exercises'> & {
  exercises: readonly (Omit<SessionSnapshot['exercises'][number], 'sets'> & { sets: readonly StoredSet[] })[];
};

interface SessionRow {
  id: string;
  started_at: string;
  start_snapshot: string;
}

type SessionWithProgressRow = SessionRow & {
  current_snapshot: string | null;
};

type ActiveSessionRow = SessionWithProgressRow & { status: 'active'; ended_at: null };
type FinalizedSessionRow = SessionWithProgressRow & { status: WorkoutSession['status']; ended_at: string };
type SavedSessionRow = ActiveSessionRow | FinalizedSessionRow;

const sessionColumns = 'id, started_at, start_snapshot, current_snapshot, status, ended_at';

interface SessionSetReceipt {
  session_id: string;
  session_exercise_id: string;
  set_snapshot: string;
}

function readSet(set: StoredSet): SessionSet {
  // Snapshots and receipts written before versioning start at version zero.
  return { ...set, version: set.version ?? 0 };
}

function replaySetMutation(
  receipt: SessionSetReceipt,
  input: Omit<SessionSetInput, 'operationId'>,
  actual: SessionSetPerformance,
): SessionSetMutationResult {
  const saved: StoredSet = JSON.parse(receipt.set_snapshot);
  // A versioned receipt stores the post-write version. Older receipts had no version.
  const originalVersion = saved.version === undefined ? 0 : saved.version - 1;
  if (receipt.session_id !== input.sessionId
      || receipt.session_exercise_id !== input.sessionExerciseId
      || saved.setNumber !== input.setNumber
      || saved.actualWeight !== actual.actualWeight
      || saved.actualReps !== actual.actualReps
      || originalVersion !== input.expectedVersion) {
    return { ok: false, code: 'invalid-input' };
  }
  return { ok: true, set: readSet(saved) };
}

function parseSnapshot(content: string): SessionSnapshot {
  const snapshot: StoredSnapshot = JSON.parse(content);
  return {
    ...snapshot,
    exercises: snapshot.exercises.map(exercise => ({
      ...exercise, sets: exercise.sets.map(readSet),
    })),
  };
}

function readSessionSnapshot(row: SessionRow, content: string) {
  return { ...parseSnapshot(content), id: row.id, startedAt: row.started_at };
}

function findActiveSession(db: LocalSqliteConnection) {
  return db.getFirstAsync<ActiveSessionRow>(
    `SELECT ${sessionColumns} FROM workout_sessions WHERE status = 'active'`);
}

function findSession(db: LocalSqliteConnection, id: string) {
  return db.getFirstAsync<SavedSessionRow>(
    `SELECT ${sessionColumns} FROM workout_sessions WHERE id = ?`, id);
}

function readStartResult(row: SessionRow): ActiveWorkoutSession {
  return { ...readSessionSnapshot(row, row.start_snapshot), status: 'active' };
}

function readActiveSession(row: ActiveSessionRow): ActiveWorkoutSession {
  return { ...readSessionSnapshot(row, row.current_snapshot ?? row.start_snapshot), status: 'active' };
}

function readFinalizedSession(row: FinalizedSessionRow): WorkoutSession {
  return {
    ...readSessionSnapshot(row, row.current_snapshot ?? row.start_snapshot),
    status: row.status, endedAt: row.ended_at,
  };
}

interface SaveDraft {
  id: string;
  mode: 'create' | 'update';
  placements: Map<string, string>;
  operation?: { id: string; content: string };
  metadataExercises?: TemplateContent['exercises'];
}

type TemplateSave =
  | { mode: 'create'; content: TemplateContent }
  | { mode: 'update'; id: string; content: TemplateContent }
  | { mode: 'update'; id: string; details: TemplateDetails };

const savedPlacementId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function readTemplate(row: TemplateRow): WorkoutTemplate {
  const content: TemplateContent = JSON.parse(row.content);
  return { ...content, id: row.id, createdAt: row.created_at };
}

function findTemplate(db: LocalSqliteConnection, id: string) {
  return db.getFirstAsync<TemplateRow>('SELECT id, created_at, content FROM workout_templates WHERE id = ?', id);
}

export function createSqliteWorkoutService(
  database: ReturnType<typeof createLocalDatabase>,
  newId: () => string,
  clock: () => Date = () => new Date(),
): WorkoutService {
  const drafts = new WeakMap<TemplateSaveContext, SaveDraft>();

  async function readHistory<T>(read: (db: LocalSqliteConnection) => Promise<T>): Promise<T> {
    try {
      return await database.read(read);
    } catch (cause) {
      throw new SessionHistoryStorageError(cause);
    }
  }

  async function mutateSessionSet(
    { sessionId, sessionExerciseId, setNumber, operationId, expectedVersion }: SessionSetInput,
    actual: SessionSetPerformance,
  ): Promise<SessionSetMutationResult> {
    if (!sessionId.trim() || !sessionExerciseId.trim() || !operationId.trim()
        || !Number.isInteger(setNumber) || setNumber < 1
        || !Number.isSafeInteger(expectedVersion) || expectedVersion < 0) {
      return { ok: false, code: 'invalid-input' };
    }

    try {
      return await database.write(async db => {
        // Replay a committed mutation without changing the current set, even after finalization.
        const receipt = await db.getFirstAsync<SessionSetReceipt>(
          'SELECT session_id, session_exercise_id, set_snapshot FROM session_set_receipts WHERE operation_id = ?',
          operationId);
        if (receipt) {
          return replaySetMutation(receipt, { sessionId, sessionExerciseId, setNumber, expectedVersion }, actual);
        }

        const row = await findSession(db, sessionId);
        if (!row) return { ok: false, code: 'session-not-found' };
        if (row.status !== 'active') return { ok: false, code: 'finalized-session-conflict' };

        const snapshot = parseSnapshot(row.current_snapshot ?? row.start_snapshot);
        const exercise = snapshot.exercises.find(({ id }) => id === sessionExerciseId);
        const previous = exercise?.sets.find(set => set.setNumber === setNumber);
        if (!previous) return { ok: false, code: 'set-not-found' };
        if (previous.version !== expectedVersion) return { ok: false, code: 'stale-set', set: previous };

        const updatedSet: SessionSet = { ...previous, ...actual, version: previous.version + 1 };
        const exercises = snapshot.exercises.map(placement => {
          if (placement !== exercise) return placement;
          const sets = placement.sets.map(set => set === previous ? updatedSet : set);
          return { ...placement, sets };
        });
        await db.runAsync('UPDATE workout_sessions SET current_snapshot = ? WHERE id = ?',
          JSON.stringify({ ...snapshot, exercises }), sessionId);
        await db.runAsync(
          'INSERT INTO session_set_receipts (operation_id, session_id, session_exercise_id, set_snapshot) VALUES (?, ?, ?, ?)',
          operationId, sessionId, sessionExerciseId, JSON.stringify(updatedSet));
        return { ok: true, set: updatedSet };
      });
    } catch {
      return { ok: false, code: 'storage-failure' };
    }
  }

  function save(change: TemplateSave, context: TemplateSaveContext) {
    const { mode } = change;

    return database.write(async db => {
      let draft = drafts.get(context);
      if (!draft) {
        draft = { id: mode === 'create' ? newId() : change.id, mode, placements: new Map() };
        drafts.set(context, draft);
      }
      if (draft.mode !== mode || (mode === 'update' && draft.id !== change.id)) {
        throw new Error('This draft belongs to another template.');
      }
      const { id, placements } = draft;
      const existing = await findTemplate(db, id);
      if (!existing) {
        const mustExist = mode === 'update' || await db.getFirstAsync(
          'SELECT 1 FROM deleted_workout_templates WHERE id = ?', id);
        if (mustExist) throw new Error('This template couldn’t be found.');
      }

      let content: TemplateContent;
      if ('content' in change) {
        content = change.content;
      } else {
        if (!existing) throw new Error('This template couldn’t be found.');
        // Reuse the original exercises on retry so an intervening edit cannot change the receipt lookup.
        draft.metadataExercises ??= readTemplate(existing).exercises;
        const { title, description } = change.details;
        content = { title, description, exercises: draft.metadataExercises };
      }
      const validated = validateTemplate(content);
      const exercises = validated.exercises.map(exercise => {
        const usesSavedId = mode === 'update' && savedPlacementId.test(exercise.id);
        const savedId = placements.get(exercise.id) ?? (usesSavedId ? exercise.id : newId());
        placements.set(exercise.id, savedId);
        return { ...exercise, id: savedId };
      });
      const payload = JSON.stringify({ ...validated, exercises });
      if (draft.operation?.content !== payload) draft.operation = { id: newId(), content: payload };
      const operationId = draft.operation.id;

      if (existing) {
        const receipt = await db.getFirstAsync<{ content: string }>(
          'SELECT content FROM template_save_receipts WHERE template_id = ? AND operation_id = ?', id, operationId);
        if (receipt) return readTemplate({ ...existing, content: receipt.content });

        if (mode === 'update') {
          const savedPlacements = new Set(readTemplate(existing).exercises.map(exercise => exercise.id));
          if (validated.exercises.some(({ id }) => savedPlacementId.test(id) && !savedPlacements.has(id))) {
            throw new Error('This exercise placement does not belong to this template.');
          }
        }
      }

      const createdAt = existing?.created_at ?? new Date().toISOString();
      if (existing) {
        await db.runAsync('UPDATE workout_templates SET content = ? WHERE id = ?', payload, id);
      } else {
        await db.runAsync('INSERT INTO workout_templates (id, created_at, content) VALUES (?, ?, ?)',
          id, createdAt, payload);
      }
      await db.runAsync('INSERT INTO template_save_receipts (operation_id, template_id, content) VALUES (?, ?, ?)',
        operationId, id, payload);
      return readTemplate({ id, created_at: createdAt, content: payload });
    });
  }

  return {
    listTemplates() {
      return database.read(async db => {
        const rows = await db.getAllAsync<TemplateRow>(
          'SELECT id, created_at, content FROM workout_templates ORDER BY sequence');
        return rows.map(readTemplate);
      });
    },
    getTemplate(id) {
      return database.read(async db => {
        const row = await findTemplate(db, id);
        return row ? readTemplate(row) : null;
      });
    },
    createTemplate(content, context = {}) {
      return save({ mode: 'create', content }, context);
    },
    updateTemplate(id, content, context = {}) {
      return save({ mode: 'update', id, content }, context);
    },
    updateTemplateDetails(id, details, context = {}) {
      return save({ mode: 'update', id, details }, context);
    },
    deleteTemplate(id) {
      return database.write(async db => {
        // A delayed creation retry needs only the deleted template's ID.
        await db.runAsync(`INSERT OR IGNORE INTO deleted_workout_templates (id)
          SELECT id FROM workout_templates WHERE id = ?`, id);
        await db.runAsync('DELETE FROM workout_templates WHERE id = ?', id);
        await db.runAsync('DELETE FROM template_save_receipts WHERE template_id = ?', id);
      });
    },
    async startSession({ templateId, operationId }) {
      if (!templateId.trim() || !operationId.trim()) return { ok: false, code: 'invalid-input' };

      try {
        return await database.write(async db => {
          const previous = await db.getFirstAsync<SessionRow & { template_id: string }>(
            'SELECT id, template_id, started_at, start_snapshot FROM workout_sessions WHERE start_operation_id = ?',
            operationId);
          if (previous) {
            if (previous.template_id !== templateId) return { ok: false, code: 'invalid-input' };
            return { ok: true, session: readStartResult(previous) };
          }

          const discarded = await db.getFirstAsync(
            'SELECT id FROM discarded_workout_sessions WHERE start_operation_id = ?', operationId);
          if (discarded) return { ok: false, code: 'discarded-session-conflict' };

          const active = await findActiveSession(db);
          if (active) return { ok: false, code: 'active-session-conflict', session: readActiveSession(active) };

          const row = await findTemplate(db, templateId);
          if (!row) return { ok: false, code: 'template-not-found' };
          const template = readTemplate(row);
          const id = newId();
          const startedAt = clock().toISOString();
          const exercises = template.exercises.map(exercise => {
            const exerciseId = newId();
            const sets = exercise.sets.map(set => ({ ...set, actualWeight: null, actualReps: null, version: 0 }));
            return createSessionExercise(exerciseId, exercise, sets);
          });
          const snapshot: SessionSnapshot = { title: template.title, exercises };
          await db.runAsync(
            `INSERT INTO workout_sessions (id, start_operation_id, template_id, started_at, start_snapshot)
             VALUES (?, ?, ?, ?, ?)`,
            id, operationId, templateId, startedAt, JSON.stringify(snapshot));
          return { ok: true, session: { ...snapshot, id, startedAt, status: 'active' } };
        });
      } catch {
        return { ok: false, code: 'storage-failure' };
      }
    },
    async getActiveSession() {
      try {
        return await database.read(async db => {
          const active = await findActiveSession(db);
          return { ok: true, session: active ? readActiveSession(active) : null };
        });
      } catch {
        return { ok: false, code: 'storage-failure' };
      }
    },
    async discardSession(sessionId) {
      if (!sessionId.trim()) return { ok: false, code: 'invalid-input' };
      try {
        return await database.write(async db => {
          const row = await findSession(db, sessionId);
          if (!row) {
            const discarded = await db.getFirstAsync('SELECT id FROM discarded_workout_sessions WHERE id = ?', sessionId);
            return discarded ? { ok: true } : { ok: false, code: 'session-not-found' };
          }
          if (row.status !== 'active') return { ok: false, code: 'finalized-session-conflict' };
          if (hasRecordedSets(readActiveSession(row))) return { ok: false, code: 'recorded-sets-conflict' };

          // Keep only the identities needed to replay discard and reject delayed starts.
          await db.runAsync(`INSERT INTO discarded_workout_sessions (id, start_operation_id)
            SELECT id, start_operation_id FROM workout_sessions WHERE id = ?`, sessionId);
          await db.runAsync('DELETE FROM session_set_receipts WHERE session_id = ?', sessionId);
          await db.runAsync('DELETE FROM workout_sessions WHERE id = ?', sessionId);
          return { ok: true };
        });
      } catch {
        return { ok: false, code: 'storage-failure' };
      }
    },
    async saveSessionSet(input) {
      const { actualWeight, actualReps } = input;
      if (!Number.isFinite(actualWeight) || actualWeight < 0 || !Number.isInteger(actualReps) || actualReps < 0) {
        return { ok: false, code: 'invalid-input' };
      }
      // Match the JSON representation on the first response and on retry.
      return mutateSessionSet(input, { actualWeight: actualWeight + 0, actualReps: actualReps + 0 });
    },
    clearSessionSet(input) {
      return mutateSessionSet(input, { actualWeight: null, actualReps: null });
    },
    async finalizeSession({ sessionId, outcome }) {
      if (!sessionId.trim() || (outcome !== 'completed' && outcome !== 'stopped')) {
        return { ok: false, code: 'invalid-input' };
      }
      try {
        return await database.write(async db => {
          const row = await findSession(db, sessionId);
          if (!row) return { ok: false, code: 'session-not-found' };
          if (row.status === outcome) return { ok: true, session: readFinalizedSession(row) };
          if (row.status !== 'active') return { ok: false, code: 'finalized-session-conflict' };

          if (outcome === 'completed' && !hasRecordedSets(readActiveSession(row))) {
            return { ok: false, code: 'no-recorded-sets' };
          }

          const endedAt = clock().toISOString();
          await db.runAsync('UPDATE workout_sessions SET status = ?, ended_at = ? WHERE id = ?', outcome, endedAt, sessionId);
          return { ok: true, session: readFinalizedSession({ ...row, status: outcome, ended_at: endedAt }) };
        });
      } catch {
        return { ok: false, code: 'storage-failure' };
      }
    },
    listSessions() {
      return readHistory(async db => {
        const rows = await db.getAllAsync<FinalizedSessionRow>(
          `SELECT ${sessionColumns} FROM workout_sessions WHERE status IN ('completed', 'stopped')
           ORDER BY ended_at DESC, id ASC`);
        return rows.map(readFinalizedSession);
      });
    },
    getSession(id) {
      return readHistory(async db => {
        const row = await db.getFirstAsync<FinalizedSessionRow>(
          `SELECT ${sessionColumns} FROM workout_sessions WHERE status IN ('completed', 'stopped') AND id = ?`, id);
        return row ? readFinalizedSession(row) : null;
      });
    },
  };
}
