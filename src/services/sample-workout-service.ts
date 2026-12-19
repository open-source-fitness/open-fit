import { snapshotTemplate, validateTemplate, resolveTemplateSets, createSessionExercise, createTemplateExercise, type TemplateContent, type WorkoutSession, type WorkoutTemplate } from '../models/workout';
import { requireSavedTemplate, type TemplateSaveInput, type TemplateSaveResult, type WorkoutService } from './workout-service';

const templates: readonly WorkoutTemplate[] = [
  {
    id: 'upper-body',
    title: 'Upper body',
    description: 'A little push. A little pull.',
    exercises: [
      createTemplateExercise('placement-bench-press', {
        catalogId: 'repdb:bench-press',
        name: 'Bench press',
        primaryMuscles: ['Chest'],
        secondaryMuscles: ['Triceps'],
        equipment: { kind: 'required', name: 'Barbell' },
      }, [
        { setNumber: 1, targetWeight: 95, targetReps: 8 },
        { setNumber: 2, targetWeight: 115, targetReps: 8 },
        { setNumber: 3, targetWeight: 115, targetReps: 8 },
      ]),
      createTemplateExercise('placement-dumbbell-row', {
        catalogId: 'repdb:dumbbell-row',
        name: 'Dumbbell row',
        primaryMuscles: ['Back'],
        secondaryMuscles: ['Biceps'],
        equipment: { kind: 'required', name: 'Dumbbell' },
      }, [
        { setNumber: 1, targetWeight: 35, targetReps: 10 },
        { setNumber: 2, targetWeight: 35, targetReps: 10 },
      ]),
    ],
  },
  {
    id: 'lower-body',
    title: 'Lower body',
    description: 'Build from the ground up.',
    exercises: [
      createTemplateExercise('placement-squat', {
        catalogId: 'repdb:squat',
        name: 'Back squat',
        primaryMuscles: ['Quads'],
        secondaryMuscles: ['Glutes'],
        equipment: { kind: 'required', name: 'Barbell' },
      }, [
        { setNumber: 1, targetWeight: 135, targetReps: 5 },
        { setNumber: 2, targetWeight: 135, targetReps: 5 },
        { setNumber: 3, targetWeight: 135, targetReps: 5 },
      ]),
      createTemplateExercise('placement-romanian-deadlift', {
        catalogId: 'repdb:romanian-deadlift',
        name: 'Romanian deadlift',
        primaryMuscles: ['Hamstrings'],
        secondaryMuscles: ['Glutes'],
        equipment: { kind: 'required', name: 'Barbell' },
      }, [
        { setNumber: 1, targetWeight: 95, targetReps: 10 },
        { setNumber: 2, targetWeight: 95, targetReps: 10 },
      ]),
    ],
  },
];

const sessions: readonly WorkoutSession[] = [
  {
    id: 'upper-nov-06',
    status: 'completed',
    title: 'Upper body',
    startedAt: '2026-11-06T17:00:00Z',
    endedAt: '2026-11-06T17:42:00Z',
    exercises: [
      createSessionExercise('session-bench-press', {
        catalogId: 'repdb:bench-press',
        name: 'Bench press',
        primaryMuscles: ['Chest'],
        secondaryMuscles: ['Triceps'],
        equipment: { kind: 'required', name: 'Barbell' },
      }, [
        { setNumber: 1, targetWeight: 95, targetReps: 8, version: 0, actualWeight: 95, actualReps: 8 },
        { setNumber: 2, targetWeight: 115, targetReps: 8, version: 0, actualWeight: 115, actualReps: 8 },
        { setNumber: 3, targetWeight: 115, targetReps: 8, version: 0, actualWeight: 115, actualReps: 6 },
      ]),
      createSessionExercise('session-dumbbell-row', {
        catalogId: 'repdb:dumbbell-row',
        name: 'Dumbbell row',
        primaryMuscles: ['Back'],
        secondaryMuscles: ['Biceps'],
        equipment: { kind: 'required', name: 'Dumbbell' },
      }, [
        { setNumber: 1, targetWeight: 35, targetReps: 10, version: 0, actualWeight: 35, actualReps: 10 },
        { setNumber: 2, targetWeight: 35, targetReps: 10, version: 0, actualWeight: 35, actualReps: 10 },
      ]),
    ],
  },
  {
    id: 'lower-nov-04',
    status: 'completed',
    title: 'Lower body',
    startedAt: '2026-11-04T17:00:00Z',
    endedAt: '2026-11-04T17:35:00Z',
    exercises: [
      createSessionExercise('session-squat', {
        catalogId: 'repdb:squat',
        name: 'Back squat',
        primaryMuscles: ['Quads'],
        secondaryMuscles: ['Glutes'],
        equipment: { kind: 'required', name: 'Barbell' },
      }, [
        { setNumber: 1, targetWeight: 135, targetReps: 5, version: 0, actualWeight: 135, actualReps: 5 },
        { setNumber: 2, targetWeight: 135, targetReps: 5, version: 0, actualWeight: 135, actualReps: 5 },
        { setNumber: 3, targetWeight: 135, targetReps: 5, version: 0, actualWeight: 135, actualReps: 5 },
      ]),
    ],
  },
];

// A new service instance starts a fresh app session, without changing the fixtures.
export function createSampleWorkoutService(): WorkoutService {
  let savedTemplates = templates.map(snapshotTemplate);
  let nextId = 1;
  async function saveTemplate(input: TemplateSaveInput): Promise<TemplateSaveResult> {
    if (input.mode === 'update' && !savedTemplates.some(template => template.id === input.id)) {
      throw new Error('This template couldn’t be found.');
    }
    const validated = validateTemplate(input.content);
    const exercises = [];
    for (const exercise of validated.exercises) {
      const sets = resolveTemplateSets(exercise.sets, null);
      if (!sets) return { ok: false, code: 'missing-maximum', catalogId: exercise.catalogId };
      exercises.push({ ...exercise, sets });
    }
    const template = { ...validated, exercises, id: input.mode === 'create' ? `template-${nextId++}` : input.id };
    savedTemplates = input.mode === 'create' ? [...savedTemplates, template]
      : savedTemplates.map(value => value.id === input.id ? template : value);
    return { ok: true, template: snapshotTemplate(template) };
  }

  function updateTemplate(id: string, content: Parameters<WorkoutService['updateTemplate']>[1]) {
    return requireSavedTemplate(saveTemplate({ mode: 'update', id, content }));
  }
  return {
    async deleteTemplate(id) {
      if (!savedTemplates.some((template) => template.id === id)) throw new Error('This template couldn’t be found.');
      savedTemplates = savedTemplates.filter((template) => template.id !== id);
    },
    createTemplate(content) {
      return requireSavedTemplate(saveTemplate({ mode: 'create', content }));
    },
    async listTemplates() {
      return savedTemplates.map(snapshotTemplate);
    },
    async getTemplate(id) {
      const template = savedTemplates.find((value) => value.id === id);
      return template ? snapshotTemplate(template) : null;
    },
    updateTemplate,
    saveTemplate,
    async updateTemplateDetails(id, details) {
      const template = savedTemplates.find((value) => value.id === id);
      if (!template) throw new Error('This template couldn’t be found.');
      return updateTemplate(id, { ...template, ...details });
    },
    async getExerciseMaximum() {
      return null;
    },
    async saveExerciseMaximum() {
      throw new Error('Exercise maximums require local storage.');
    },
    async removeExerciseMaximum() { return { ok: true }; },
    async startSession() {
      return { ok: false, code: 'storage-failure' };
    },
    async getActiveSession() {
      return { ok: true, session: null };
    },
    async discardSession() { return { ok: false, code: 'session-not-found' }; },
    async getRest() { return null; },
    async updateRest() {},
    async saveSessionSet() {
      return { ok: false, code: 'session-not-found' };
    },
    async clearSessionSet() {
      return { ok: false, code: 'session-not-found' };
    },
    async finalizeSession() {
      return { ok: false, code: 'session-not-found' };
    },
    async listSessions() {
      return sessions;
    },
    async getSession(id) {
      return sessions.find((session) => session.id === id) ?? null;
    },
  };
}
