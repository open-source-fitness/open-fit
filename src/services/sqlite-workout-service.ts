import { startRest, type RestTimer } from '../models/rest-timer';
import {
  createSessionExercise, hasRecordedSets, resolveTemplateSets, validateTemplate, validateTemplateDetails,
  type ActiveWorkoutSession, type SessionSet, type SessionSetPerformance,
  type TemplateContent, type TemplateDetails, type TemplateExercise, type TemplateSet, type TemplateSetInput,
  type WorkoutSession, type WorkoutTemplate,
} from '../models/workout';
import type { CatalogExerciseId } from '../models/exercise';
import type { createLocalDatabase, LocalSqliteConnection } from './local-database';
import {
  requireSavedTemplate, SessionHistoryStorageError, type RemoveExerciseMaximumInput, type RemoveExerciseMaximumResult,
  type SessionSetInput, type SessionSetMutationResult,
  type TemplateSaveContext, type TemplateSaveInput, type TemplateSaveResult, type WorkoutService,
} from './workout-service';

interface TemplateRow {
  id: string;
  created_at: string;
  content: string;
}

type SessionSnapshot = Pick<ActiveWorkoutSession, 'title' | 'exercises'>;
type StoredSet = Pick<SessionSet, 'setNumber' | 'targetWeight' | 'targetReps' | 'targetMode' | 'targetPercentage'>
  & SessionSetPerformance & { version?: number };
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

type ActiveSessionRow = SessionWithProgressRow & { status: 'active'; ended_at: null; active_rest: string | null };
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

function readRest(row: ActiveSessionRow | null): RestTimer | null {
  return row?.active_rest ? JSON.parse(row.active_rest) as RestTimer : null;
}

function findActiveSession(db: LocalSqliteConnection) {
  return db.getFirstAsync<ActiveSessionRow>(
    `SELECT ${sessionColumns}, active_rest FROM workout_sessions WHERE status = 'active'`);
}

function findSession(db: LocalSqliteConnection, id: string) {
  return db.getFirstAsync<SavedSessionRow>(
    `SELECT ${sessionColumns}, active_rest FROM workout_sessions WHERE id = ?`, id);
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
  operation?: { id: string; intent: string };
}

type TemplateSave = TemplateSaveInput | { mode: 'update'; id: string; details: TemplateDetails };

function encodeTemplateSaveIntent(
  { title, description }: TemplateDetails,
  exercises: readonly TemplateExercise<TemplateSetInput>[] | null,
): string {
  // A retry matches what the user entered, even if the calculated weight has since changed.
  return JSON.stringify({
    title,
    description,
    exercises: exercises?.map(exercise => ({
      ...exercise,
      sets: exercise.sets.map(({ targetWeight, targetPercentage, targetMode, setNumber, targetReps }) =>
        targetMode === 'percentage'
          ? { setNumber, targetReps, targetMode, targetPercentage }
          : { setNumber, targetReps, targetWeight }),
    })),
  });
}

const savedPlacementId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type StoredTemplateSet = Pick<TemplateSet, 'setNumber' | 'targetReps'> & {
  targetWeight: number | { mode: 'fixed'; pounds: number; percentage?: number }
    | { mode: 'percentage'; pounds: number; percentage: number };
};

type StoredTemplateContent = TemplateContent<StoredTemplateSet>;

function decodeTemplate(payload: string): TemplateContent {
  const content: StoredTemplateContent = JSON.parse(payload);
  const exercises = content.exercises.map(exercise => ({
    ...exercise,
    sets: exercise.sets.map(({ targetWeight: target, ...set }): TemplateSet => {
      if (typeof target === 'number') return { ...set, targetWeight: target };
      if (target.mode === 'percentage') {
        return { ...set, targetMode: 'percentage', targetWeight: target.pounds, targetPercentage: target.percentage };
      }
      return {
        ...set, targetWeight: target.pounds,
        ...(target.percentage === undefined ? {} : { targetPercentage: target.percentage }),
      };
    }),
  }));
  return { title: content.title, description: content.description, exercises };
}

function readTemplate(row: TemplateRow): WorkoutTemplate {
  return { ...decodeTemplate(row.content), id: row.id, createdAt: row.created_at };
}

function encodeTemplate(content: TemplateContent): string {
  const stored: StoredTemplateContent = {
    ...content,
    exercises: content.exercises.map(exercise => ({
      ...exercise,
      sets: exercise.sets.map(({ targetMode, targetWeight, targetPercentage, ...set }): StoredTemplateSet => ({
        ...set, targetWeight: targetMode === 'percentage'
          ? { mode: 'percentage', pounds: targetWeight, percentage: targetPercentage }
          : { mode: 'fixed', pounds: targetWeight, percentage: targetPercentage },
      })),
    })),
  };
  return JSON.stringify(stored);
}

function findTemplate(db: LocalSqliteConnection, id: string) {
  return db.getFirstAsync<TemplateRow>('SELECT id, created_at, content FROM workout_templates WHERE id = ?', id);
}

async function readExerciseMaximum(db: LocalSqliteConnection, catalogId: CatalogExerciseId) {
  const row = await db.getFirstAsync<{ pounds: number }>(
    'SELECT pounds FROM exercise_maximums WHERE catalog_id = ?', catalogId);
  return row?.pounds ?? null;
}

function hasPercentageTargets(sets: readonly TemplateSet[]): boolean {
  return sets.some(set => set.targetMode === 'percentage');
}

function updateTargetsForMaximum(exercise: TemplateExercise, pounds: number | null, operationId: string): TemplateExercise {
  if (pounds !== null) {
    return { ...exercise, sets: resolveTemplateSets(exercise.sets, pounds) };
  }

  // Removal keeps the last planned pounds and drops the percentage from every set.
  const fixedSets = exercise.sets.map(({ setNumber, targetWeight, targetReps }) => ({ setNumber, targetWeight, targetReps }));
  const targetConversionId = hasPercentageTargets(exercise.sets) ? operationId : exercise.targetConversionId;
  return { ...exercise, targetConversionId, sets: fixedSets };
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
    restSeconds?: number | null,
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
          const result = replaySetMutation(receipt, { sessionId, sessionExerciseId, setNumber, expectedVersion }, actual);
          if (!result.ok || restSeconds === undefined) return result;
          // An old receipt must never restart a replaced or dismissed countdown.
          const session = await findSession(db, sessionId);
          return { ...result, committedRest: session?.status === 'active' ? readRest(session) : null };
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
        // A process interruption must never leave the new set paired with the old countdown.
        let rest = readRest(row);
        if (previous.actualReps === null && updatedSet.actualReps !== null) {
          const hasRemaining = exercise?.sets.some(set => set !== previous && set.actualReps === null);
          rest = restSeconds && hasRemaining
            ? startRest({ sessionId, sessionExerciseId, setNumber, operationId }, restSeconds, clock().getTime())
            : null;
        } else if (actual.actualReps === null && rest?.sessionExerciseId === sessionExerciseId && rest.setNumber === setNumber) {
          rest = null;
        }
        await db.runAsync('UPDATE workout_sessions SET current_snapshot = ?, active_rest = ? WHERE id = ?',
          JSON.stringify({ ...snapshot, exercises }), rest ? JSON.stringify(rest) : null, sessionId);
        await db.runAsync(
          'INSERT INTO session_set_receipts (operation_id, session_id, session_exercise_id, set_snapshot) VALUES (?, ?, ?, ?)',
          operationId, sessionId, sessionExerciseId, JSON.stringify(updatedSet));
        return { ok: true, set: updatedSet, committedRest: restSeconds === undefined ? undefined : rest };
      });
    } catch {
      return { ok: false, code: 'storage-failure' };
    }
  }

  function save(change: TemplateSave, context: TemplateSaveContext): Promise<TemplateSaveResult> {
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

      const { title, description, exercises } = 'content' in change
        ? validateTemplate(change.content)
        : { ...validateTemplateDetails(change.details), exercises: null };
      const intent = encodeTemplateSaveIntent({ title, description }, exercises);
      if (draft.operation?.intent !== intent) draft.operation = { id: newId(), intent };
      const operationId = draft.operation.id;

      if (existing) {
        const receipt = await db.getFirstAsync<{ content: string }>(
          'SELECT content FROM template_save_receipts WHERE template_id = ? AND operation_id = ?', id, operationId);
        if (receipt) return { ok: true, template: readTemplate({ ...existing, content: receipt.content }) };
      }

      const savedExercises = mode === 'update' && existing ? readTemplate(existing).exercises : [];
      const savedPlacements = new Map(savedExercises.map(exercise => [exercise.id, exercise]));
      if (mode === 'update' && exercises?.some(({ id }) => savedPlacementId.test(id) && !savedPlacements.has(id))) {
        throw new Error('This exercise placement does not belong to this template.');
      }

      const maximums = new Map<CatalogExerciseId, number | null>();
      const resolvedExercises = [];
      for (const exercise of exercises ?? savedExercises) {
        let maximum = maximums.get(exercise.catalogId);
        if (maximum === undefined) {
          maximum = await readExerciseMaximum(db, exercise.catalogId);
          maximums.set(exercise.catalogId, maximum);
        }
        const sets = resolveTemplateSets(exercise.sets, maximum);
        if (!sets) return { ok: false, code: 'missing-maximum', catalogId: exercise.catalogId };
        const usesSavedId = mode === 'update' && (!exercises || savedPlacementId.test(exercise.id));
        const placementId = placements.get(exercise.id) ?? (usesSavedId ? exercise.id : newId());
        const targetConversionId = savedPlacements.get(placementId)?.targetConversionId;
        const draftPredatesConversion = targetConversionId !== undefined && exercise.targetConversionId !== targetConversionId;
        if (draftPredatesConversion && hasPercentageTargets(sets)) {
          return { ok: false, code: 'target-conflict' };
        }
        placements.set(exercise.id, placementId);
        resolvedExercises.push({ ...exercise, id: placementId, sets, targetConversionId });
      }
      const payload = encodeTemplate({ title, description, exercises: resolvedExercises });
      const createdAt = existing?.created_at ?? new Date().toISOString();
      if (existing) {
        await db.runAsync('UPDATE workout_templates SET content = ? WHERE id = ?', payload, id);
      } else {
        await db.runAsync('INSERT INTO workout_templates (id, created_at, content) VALUES (?, ?, ?)',
          id, createdAt, payload);
      }
      await db.runAsync('INSERT INTO template_save_receipts (operation_id, template_id, content) VALUES (?, ?, ?)',
        operationId, id, payload);
      return { ok: true, template: readTemplate({ id, created_at: createdAt, content: payload }) };
    });
  }

  // A null receipt records a removal and shares the operation ID space with saves.
  function writeExerciseMaximum({ catalogId, pounds, operationId, confirmed }: RemoveExerciseMaximumInput & {
    pounds: number | null;
  }) {
    return database.write<RemoveExerciseMaximumResult>(async db => {
      const receipt = await db.getFirstAsync<{ catalog_id: string; pounds: number | null }>(
        'SELECT catalog_id, pounds FROM exercise_maximum_write_receipts WHERE operation_id = ?', operationId);
      if (receipt) {
        if (receipt.catalog_id !== catalogId || receipt.pounds !== pounds) {
          const operation = receipt.pounds === null ? 'removal' : 'save';
          throw new Error(`This operation ID belongs to another exercise maximum ${operation}.`);
        }
        return { ok: true };
      }

      const absentRemoval = pounds === null && await readExerciseMaximum(db, catalogId) === null;
      const rows = absentRemoval ? [] : await db.getAllAsync<Pick<TemplateRow, 'id' | 'content'>>(
        'SELECT id, content FROM workout_templates');
      const templates = rows.map(row => ({ id: row.id, content: decodeTemplate(row.content) }));
      if (pounds === null && !confirmed) {
        const convertsTargets = templates.some(({ content }) => content.exercises.some(exercise =>
          exercise.catalogId === catalogId && hasPercentageTargets(exercise.sets)));
        if (convertsTargets) return { ok: false, code: 'confirmation-required' };
      }

      await db.runAsync('INSERT INTO exercise_maximum_write_receipts (operation_id, catalog_id, pounds) VALUES (?, ?, ?)',
        operationId, catalogId, pounds);
      if (absentRemoval) return { ok: true };

      if (pounds === null) {
        await db.runAsync('DELETE FROM exercise_maximums WHERE catalog_id = ?', catalogId);
      } else {
        await db.runAsync(
          `INSERT INTO exercise_maximums (catalog_id, pounds) VALUES (?, ?)
           ON CONFLICT (catalog_id) DO UPDATE SET pounds = excluded.pounds`, catalogId, pounds);
      }
      for (const { id, content: template } of templates) {
        if (!template.exercises.some(exercise => exercise.catalogId === catalogId)) continue;
        const exercises = template.exercises.map(exercise => exercise.catalogId === catalogId
          ? updateTargetsForMaximum(exercise, pounds, operationId)
          : exercise);
        await db.runAsync('UPDATE workout_templates SET content = ? WHERE id = ?',
          encodeTemplate({ ...template, exercises }), id);
      }
      return { ok: true };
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
      return requireSavedTemplate(save({ mode: 'create', content }, context));
    },
    updateTemplate(id, content, context = {}) {
      return requireSavedTemplate(save({ mode: 'update', id, content }, context));
    },
    updateTemplateDetails(id, details, context = {}) {
      return requireSavedTemplate(save({ mode: 'update', id, details }, context));
    },
    saveTemplate(input, context = {}) {
      return save(input, context);
    },
    getExerciseMaximum(catalogId) {
      return database.read(db => readExerciseMaximum(db, catalogId));
    },
    async saveExerciseMaximum({ catalogId, pounds, operationId }) {
      if (!Number.isFinite(pounds) || pounds <= 0) {
        throw new Error('Enter a positive exercise maximum in pounds.');
      }
      if (!operationId.trim()) throw new Error('An exercise maximum save requires an operation ID.');

      await writeExerciseMaximum({ catalogId, pounds, operationId });
      return pounds;
    },
    async removeExerciseMaximum({ catalogId, operationId, confirmed }) {
      if (!operationId.trim()) throw new Error('An exercise maximum removal requires an operation ID.');
      return writeExerciseMaximum({ catalogId, pounds: null, operationId, confirmed });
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
          const exercises = template.exercises.map(({ targetConversionId: _conversion, ...exercise }) => {
            const exerciseId = newId();
            const sets: SessionSet[] = exercise.sets.map(({ setNumber, targetWeight, targetReps, targetPercentage, targetMode }) => ({
              setNumber, targetWeight, targetReps, actualWeight: null, actualReps: null, version: 0,
              ...(targetPercentage === undefined ? {} : { targetPercentage }),
              ...(targetMode === 'percentage' ? { targetMode } : {}),
            }));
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
    getRest() {
      return database.read(async db => {
        const active = await findActiveSession(db);
        return readRest(active);
      });
    },
    updateRest(id, rest) {
      return database.write(async db => {
        await db.runAsync(`UPDATE workout_sessions SET active_rest = ?
          WHERE status = 'active' AND json_extract(active_rest, '$.id') = ?`,
          rest ? JSON.stringify(rest) : null, id);
      });
    },
    async saveSessionSet(input, restSeconds) {
      const { actualWeight, actualReps } = input;
      if (!Number.isFinite(actualWeight) || actualWeight < 0 || !Number.isInteger(actualReps) || actualReps < 0) {
        return { ok: false, code: 'invalid-input' };
      }
      // Match the JSON representation on the first response and on retry.
      return mutateSessionSet(input, { actualWeight: actualWeight + 0, actualReps: actualReps + 0 }, restSeconds);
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
          await db.runAsync('UPDATE workout_sessions SET status = ?, ended_at = ?, active_rest = NULL WHERE id = ?', outcome, endedAt, sessionId);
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
