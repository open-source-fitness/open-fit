import {
  createSessionExercise, resolveTemplateSets, validateTemplate, validateTemplateDetails,
  type ActiveWorkoutSession, type SessionSet, type TemplateContent, type TemplateDetails, type TemplateSet, type WorkoutTemplate,
} from '../models/workout';
import type { CatalogExerciseId } from '../models/exercise';
import type { createLocalDatabase, LocalSqliteConnection } from './local-database';
import { createSampleWorkoutService } from './sample-workout-service';
import {
  requireSavedTemplate, type SessionSetInput, type SessionSetMutationResult,
  type TemplateSaveContext, type TemplateSaveInput, type TemplateSaveResult, type WorkoutService,
} from './workout-service';

interface TemplateRow {
  id: string;
  created_at: string;
  content: string;
}

type StartSnapshot = Pick<ActiveWorkoutSession, 'title' | 'exercises'>;

interface SessionRow {
  id: string;
  started_at: string;
  start_snapshot: string;
}

interface SavedSessionRow extends SessionRow {
  current_snapshot: string | null;
  status: 'active' | 'completed' | 'stopped';
}

interface SessionSetReceipt {
  session_id: string;
  session_exercise_id: string;
  set_snapshot: string;
}

function readActiveSession(row: SessionRow, content = row.start_snapshot): ActiveWorkoutSession {
  const snapshot: StartSnapshot = JSON.parse(content);
  return { ...snapshot, id: row.id, startedAt: row.started_at, status: 'active' };
}

function findActiveSession(db: LocalSqliteConnection) {
  return db.getFirstAsync<SavedSessionRow>(
    "SELECT id, started_at, start_snapshot, current_snapshot, status FROM workout_sessions WHERE status = 'active'");
}

function readCurrentSession(row: SavedSessionRow): ActiveWorkoutSession {
  return readActiveSession(row, row.current_snapshot ?? row.start_snapshot);
}

type ActualPerformance = { actualWeight: number; actualReps: number }
  | { actualWeight: null; actualReps: null };

interface SaveDraft {
  id: string;
  mode: 'create' | 'update';
  placements: Map<string, string>;
  operation?: { id: string; intent: string };
}

type TemplateSave = TemplateSaveInput | { mode: 'update'; id: string; details: TemplateDetails };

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
  return { ...content, exercises };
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

export function createSqliteWorkoutService(
  database: ReturnType<typeof createLocalDatabase>,
  newId: () => string,
  clock: () => Date = () => new Date(),
): WorkoutService {
  const samples = createSampleWorkoutService();
  const drafts = new WeakMap<TemplateSaveContext, SaveDraft>();

  async function mutateSessionSet(
    { sessionId, sessionExerciseId, setNumber, operationId }: SessionSetInput,
    actual: ActualPerformance,
  ): Promise<SessionSetMutationResult> {
    if (!sessionId.trim() || !sessionExerciseId.trim() || !operationId.trim()
        || !Number.isInteger(setNumber) || setNumber < 1) {
      return { ok: false, code: 'invalid-input' };
    }

    try {
      return await database.write(async db => {
        // Replay a committed mutation without changing the current set, even after finalization.
        const receipt = await db.getFirstAsync<SessionSetReceipt>(
          'SELECT session_id, session_exercise_id, set_snapshot FROM session_set_receipts WHERE operation_id = ?',
          operationId);
        if (receipt) {
          const set: SessionSet = JSON.parse(receipt.set_snapshot);
          if (receipt.session_id !== sessionId || receipt.session_exercise_id !== sessionExerciseId
              || set.setNumber !== setNumber || set.actualWeight !== actual.actualWeight || set.actualReps !== actual.actualReps) {
            return { ok: false, code: 'invalid-input' };
          }
          return { ok: true, set };
        }

        const row = await db.getFirstAsync<SavedSessionRow>(
          'SELECT id, started_at, start_snapshot, current_snapshot, status FROM workout_sessions WHERE id = ?', sessionId);
        if (!row) return { ok: false, code: 'session-not-found' };
        if (row.status !== 'active') return { ok: false, code: 'finalized-session-conflict' };

        const snapshot: StartSnapshot = JSON.parse(row.current_snapshot ?? row.start_snapshot);
        const exercise = snapshot.exercises.find(({ id }) => id === sessionExerciseId);
        const previous = exercise?.sets.find(set => set.setNumber === setNumber);
        if (!previous) return { ok: false, code: 'set-not-found' };

        const set: SessionSet = { ...previous, ...actual };
        const exercises = snapshot.exercises.map(placement => placement === exercise
          ? { ...placement, sets: placement.sets.map(item => item === previous ? set : item) }
          : placement);
        await db.runAsync('UPDATE workout_sessions SET current_snapshot = ? WHERE id = ?',
          JSON.stringify({ ...snapshot, exercises }), sessionId);
        await db.runAsync(
          'INSERT INTO session_set_receipts (operation_id, session_id, session_exercise_id, set_snapshot) VALUES (?, ?, ?, ?)',
          operationId, sessionId, sessionExerciseId, JSON.stringify(set));
        return { ok: true, set };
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
      const draftConversionId = 'content' in change ? change.content.targetConversionId : undefined;
      // Identity follows the entered target in each mode. Metadata edits only own the details.
      const intent = JSON.stringify({
        title,
        description,
        targetConversionId: draftConversionId,
        exercises: exercises?.map(exercise => ({
          ...exercise,
          sets: exercise.sets.map(set => {
            const { targetWeight, targetPercentage, targetMode, setNumber, targetReps } = set;
            return targetMode === 'percentage'
              ? { setNumber, targetReps, targetMode, targetPercentage }
              : { setNumber, targetReps, targetWeight };
          }),
        })),
      });
      if (draft.operation?.intent !== intent) draft.operation = { id: newId(), intent };
      const operationId = draft.operation.id;

      if (existing) {
        const receipt = await db.getFirstAsync<{ content: string }>(
          'SELECT content FROM template_save_receipts WHERE template_id = ? AND operation_id = ?', id, operationId);
        if (receipt) return { ok: true, template: readTemplate({ ...existing, content: receipt.content }) };
      }

      const savedTemplate = mode === 'update' && existing ? readTemplate(existing) : null;
      const savedExercises = savedTemplate?.exercises ?? [];
      if (mode === 'update' && exercises) {
        const savedPlacements = new Set(savedExercises.map(exercise => exercise.id));
        if (exercises.some(({ id }) => savedPlacementId.test(id) && !savedPlacements.has(id))) {
          throw new Error('This exercise placement does not belong to this template.');
        }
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
        placements.set(exercise.id, placementId);
        resolvedExercises.push({ ...exercise, id: placementId, sets });
      }
      const targetConversionId = savedTemplate?.targetConversionId;
      if (savedTemplate && draftConversionId !== targetConversionId
          && exercises?.some(exercise => exercise.sets.some(set => set.targetMode === 'percentage'))) {
        return { ok: false, code: 'target-conflict' };
      }
      const payload = encodeTemplate({ title, description, exercises: resolvedExercises, targetConversionId });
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
  function writeExerciseMaximum(catalogId: CatalogExerciseId, pounds: number | null, operationId: string) {
    return database.write(async db => {
      const receipt = await db.getFirstAsync<{ catalog_id: string; pounds: number | null }>(
        'SELECT catalog_id, pounds FROM exercise_maximum_write_receipts WHERE operation_id = ?', operationId);
      if (receipt) {
        if (receipt.catalog_id !== catalogId || receipt.pounds !== pounds) {
          const operation = receipt.pounds === null ? 'removal' : 'save';
          throw new Error(`This operation ID belongs to another exercise maximum ${operation}.`);
        }
        return;
      }

      await db.runAsync('INSERT INTO exercise_maximum_write_receipts (operation_id, catalog_id, pounds) VALUES (?, ?, ?)',
        operationId, catalogId, pounds);
      if (pounds === null) {
        if (await readExerciseMaximum(db, catalogId) === null) return;
        await db.runAsync('DELETE FROM exercise_maximums WHERE catalog_id = ?', catalogId);
      } else {
        await db.runAsync(
          `INSERT INTO exercise_maximums (catalog_id, pounds) VALUES (?, ?)
           ON CONFLICT (catalog_id) DO UPDATE SET pounds = excluded.pounds`, catalogId, pounds);
      }
      const rows = await db.getAllAsync<Pick<TemplateRow, 'id' | 'content'>>('SELECT id, content FROM workout_templates');
      for (const row of rows) {
        const template = decodeTemplate(row.content);
        if (!template.exercises.some(exercise => exercise.catalogId === catalogId)) continue;
        const convertedPercentage = pounds === null && template.exercises.some(exercise => exercise.catalogId === catalogId
          && exercise.sets.some(set => set.targetMode === 'percentage'));
        const exercises = template.exercises.map(exercise => exercise.catalogId === catalogId
          ? {
            ...exercise,
            sets: pounds === null
              ? exercise.sets.map(({ setNumber, targetWeight, targetReps }) => ({ setNumber, targetWeight, targetReps }))
              : resolveTemplateSets(exercise.sets, pounds),
          }
          : exercise);
        await db.runAsync('UPDATE workout_templates SET content = ? WHERE id = ?',
          encodeTemplate({ ...template, exercises,
            targetConversionId: convertedPercentage ? operationId : template.targetConversionId,
          }), row.id);
      }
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

      await writeExerciseMaximum(catalogId, pounds, operationId);
      return pounds;
    },
    async removeExerciseMaximum({ catalogId, operationId }) {
      if (!operationId.trim()) throw new Error('An exercise maximum removal requires an operation ID.');
      await writeExerciseMaximum(catalogId, null, operationId);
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
            return { ok: true, session: readActiveSession(previous) };
          }

          const active = await findActiveSession(db);
          if (active) return { ok: false, code: 'active-session-conflict', session: readCurrentSession(active) };

          const row = await findTemplate(db, templateId);
          if (!row) return { ok: false, code: 'template-not-found' };
          const template = readTemplate(row);
          const id = newId();
          const startedAt = clock().toISOString();
          const snapshot: StartSnapshot = {
            title: template.title,
            exercises: template.exercises.map(exercise => createSessionExercise(newId(), exercise,
              exercise.sets.map(({ setNumber, targetWeight, targetReps }) => ({
                setNumber, targetWeight, targetReps, actualWeight: null, actualReps: null,
              })))),
          };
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
          return { ok: true, session: active ? readCurrentSession(active) : null };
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
    listSessions: samples.listSessions,
    getSession: samples.getSession,
  };
}
