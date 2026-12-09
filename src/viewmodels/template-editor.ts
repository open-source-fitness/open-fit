import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type SetStateAction } from 'react';
import {
  calculatePercentageTargetPounds, createTemplateExercise, deriveFixedTargetPercentage, isTargetPercentage, validateTemplate,
  type TemplateContent, type TemplateSetInput,
} from '../models/workout';
import type { CatalogExercise } from '../models/exercise';
import { MissingExerciseMaximumError, TemplateTargetConflictError } from '../services/workout-service';
import { useWorkouts } from './workout-provider';
import { useResource, useTemplateViewModel } from './workouts';

export interface DraftSet {
  readonly rowKey: string;
  weight: string;
  reps: string;
  legacyMode?: TargetMode;
  percentage?: string;
}

export type TargetMode = 'fixed' | 'percentage';
type SetField = 'weight' | 'reps' | 'percentage';

function readPercentage(value: string | undefined) {
  const input = value?.trim() ?? '';
  return /^\d+$/.test(input) ? Number(input) : NaN;
}

export interface TemplateDraft {
  title: string;
  description: string;
  exercises: readonly (Omit<TemplateContent['exercises'][number], 'sets'> & {
    readonly targetMode: TargetMode | 'mixed';
    readonly sets: readonly DraftSet[];
  })[];
}

function toDraft(template: TemplateContent): TemplateDraft {
  return { ...template, exercises: template.exercises.map((exercise) => {
    const hasPercentage = exercise.sets.some(set => set.targetMode === 'percentage');
    const hasFixed = exercise.sets.some(set => set.targetMode !== 'percentage');
    const targetMode = hasPercentage ? (hasFixed ? 'mixed' : 'percentage') : 'fixed';
    return { ...exercise, targetMode, sets: exercise.sets.map((set, index) => ({
      rowKey: `saved-${index}`,
      weight: String(set.targetWeight), reps: String(set.targetReps),
      ...(targetMode === 'mixed' ? { legacyMode: set.targetMode ?? 'fixed' } : {}),
      ...(set.targetMode === 'percentage' ? { percentage: String(set.targetPercentage) } : {}),
    })) };
  }) };
}

function toSetInput(set: DraftSet, index: number, mode: TargetMode): TemplateSetInput {
  const targetReps = set.reps.trim() === '' ? NaN : Number(set.reps);
  const planned = { setNumber: index + 1, targetReps };
  if (mode === 'percentage') {
    return { ...planned, targetMode: 'percentage', targetPercentage: readPercentage(set.percentage) };
  }
  const targetWeight = set.weight.trim() === '' ? NaN : Number(set.weight);
  return { ...planned, targetWeight };
}

function toContent(draft: TemplateDraft): TemplateContent<TemplateSetInput> {
  return validateTemplate({ ...draft, exercises: draft.exercises.map(({ targetMode, ...exercise }) => ({ ...exercise,
    sets: exercise.sets.map((set, index) => toSetInput(set, index, targetMode === 'mixed' ? set.legacyMode ?? 'fixed' : targetMode)),
  })) });
}

function convertSetMode(set: DraftSet, previous: TargetMode, next: TargetMode, maximum: number | null): DraftSet {
  const { legacyMode: _legacyMode, ...values } = set;
  if (previous === next) return values;
  if (next === 'fixed') {
    const percentage = readPercentage(set.percentage);
    const weight = maximum !== null && isTargetPercentage(percentage)
      ? String(calculatePercentageTargetPounds(percentage, maximum)) : set.weight;
    return { ...values, weight, percentage: undefined };
  }
  const weight = Number(set.weight);
  const percentage = maximum !== null && Number.isFinite(weight) && weight > 0
    ? deriveFixedTargetPercentage(weight, maximum) : undefined;
  // Prefill only targets that round-trip to the same pounds.
  const exact = maximum !== null && percentage !== undefined && isTargetPercentage(percentage)
    && calculatePercentageTargetPounds(percentage, maximum) === weight;
  return { ...values, percentage: exact ? String(percentage) : undefined };
}

function comparableDraft(draft: TemplateDraft) {
  // Row keys keep inputs mounted during reflow and aren't part of the workout plan.
  return JSON.stringify(draft, (name, value) => name === 'rowKey' ? undefined : value);
}

export function useTemplateEditorViewModel(id: string) {
  const isNew = id === 'new';
  const resource = useTemplateViewModel(isNew ? null : id);
  const { savingTemplate, saveTemplate, deleteTemplate, setDraft: updateDraft } = useWorkouts();
  const draftEditor = useTemplateDraftViewModel(id);
  const { draft } = draftEditor;
  const setDraft = (update: SetStateAction<TemplateDraft | null>) => updateDraft(id, update);
  const [deleted, setDeleted] = useState(false);
  const [createdId, setCreatedId] = useState<string | null>(null);
  useEffect(() => {
    if (isNew) updateDraft(id, (current) => current ?? { title: '', description: '', exercises: [] });
    return () => updateDraft(id, null);
  }, [id, isNew, updateDraft]);
  const [error, setError] = useState<string | null>(null);
  const [targetConflict, setTargetConflict] = useState(false);
  const saving = useRef(false);
  const template = resource.state.status === 'ready' ? resource.state.data : null;

  function startEditing() {
    if (!template || saving.current) return;
    setDraft(toDraft(template));
    setError(null);
    setTargetConflict(false);
  }
  function cancelEditing() {
    if (saving.current) return;
    setDraft(null);
    setError(null);
    setTargetConflict(false);
  }
  function reloadSavedTemplate() {
    if (saving.current) return;
    cancelEditing();
    resource.retry();
  }
  async function save() {
    if (!draft || saving.current || savingTemplate) return;
    let content: TemplateContent<TemplateSetInput>;
    try { content = toContent(draft); }
    catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Check your template.');
      return;
    }
    saving.current = true;
    setError(null);
    setTargetConflict(false);
    try {
      const saved = await saveTemplate(isNew ? null : id, content);
      setDraft(null);
      if (isNew) setCreatedId(saved.id);
    } catch (cause) {
      if (cause instanceof TemplateTargetConflictError) {
        setTargetConflict(true);
        setError(cause.message);
      } else if (cause instanceof MissingExerciseMaximumError) {
        const exercise = draft.exercises.find(item => item.catalogId === cause.catalogId);
        setError(exercise ? `Record a maximum for ${exercise.name} in its set editor before saving.` : cause.message);
      } else {
        setError('Your changes couldn’t be saved. Please try again.');
      }
    } finally { saving.current = false; }
  }
  async function removeTemplate() {
    if (saving.current || savingTemplate || draft || isNew) return;
    saving.current = true;
    setError(null);
    try {
      await deleteTemplate(id);
      setDeleted(true);
    } catch { setError('This template couldn’t be deleted. Please try again.'); }
    finally { saving.current = false; }
  }
  const baseline = isNew ? { title: '', description: '', exercises: [] } : template ? toDraft(template) : null;
  const dirty = !!draft && !!baseline && comparableDraft(draft) !== comparableDraft(baseline);
  return { ...resource, id, deleted, removeTemplate, createdId, error, dirty, targetConflict, reloadSavedTemplate,
    ...draftEditor, startEditing, cancelEditing, save };
}

// A catalog route can add only to a still-open draft identified by its owner route.
export function useTemplateCatalogSelection(draftId: string | undefined) {
  const { drafts, setDraft, nextDraftItemId, savingTemplate } = useWorkouts();
  const router = useRouter();
  const submitted = useRef(false);
  const available = !!draftId && !!drafts[draftId] && !savingTemplate;
  function add(exercises: readonly CatalogExercise[]) {
    if (!available || !draftId || submitted.current || !exercises.length) return;
    submitted.current = true;
    const placements = exercises.map((exercise) => ({
      ...createTemplateExercise(`placement-${nextDraftItemId()}`, exercise, []),
      targetMode: 'fixed' as const,
      sets: [{ rowKey: 'initial', weight: '', reps: '' }],
    }));
    setDraft(draftId, (draft) => draft && { ...draft, exercises: [...draft.exercises, ...placements] });
    router.dismissTo(draftId === 'new' ? '/templates/new' : {
      pathname: '/templates/[id]', params: { id: draftId },
    });
  }
  return { available, add };
}

// These operations edit the shared draft without owning its lifetime or saving it.
// The template overview remains mounted while an exercise screen is open.
export function useTemplateDraftViewModel(id: string) {
  const { drafts, setDraft: updateDraft, nextDraftItemId, savingTemplate } = useWorkouts();
  const draft = drafts[id] ?? null;
  const setDraft = (update: SetStateAction<TemplateDraft | null>) => updateDraft(id, update);
  function edit(update: (value: TemplateDraft) => TemplateDraft) {
    if (!savingTemplate) setDraft((current) => current ? update(current) : current);
  }
  function change(field: 'title' | 'description', value: string) {
    edit((current) => ({ ...current, [field]: value }));
  }
  function editExercise(exerciseId: string, update: (exercise: TemplateDraft['exercises'][number]) => TemplateDraft['exercises'][number]) {
    edit((current) => ({
      ...current,
      exercises: current.exercises.map((exercise) => {
        if (exercise.id !== exerciseId) return exercise;
        return update(exercise);
      }),
    }));
  }
  function editSet(exerciseId: string, index: number, update: (set: DraftSet) => DraftSet) {
    editExercise(exerciseId, (exercise) => ({
      ...exercise,
      sets: exercise.sets.map((set, position) => position === index ? update(set) : set),
    }));
  }
  function addSet(exerciseId: string) {
    const rowKey = `added-${nextDraftItemId()}`;
    editExercise(exerciseId, (exercise) => ({
      ...exercise,
      sets: [...exercise.sets, { ...(exercise.sets.at(-1) ?? { weight: '', reps: '' }), rowKey }],
    }));
  }
  function removeSet(exerciseId: string, index: number) {
    editExercise(exerciseId, (exercise) => ({
      ...exercise,
      sets: exercise.sets.filter((_, position) => position !== index),
    }));
  }
  function removeExercise(exerciseId: string) {
    edit((current) => ({ ...current, exercises: current.exercises.filter((exercise) => exercise.id !== exerciseId) }));
  }
  function moveExercise(exerciseId: string, target: number) {
    edit((current) => {
      const exercises = [...current.exercises];
      const source = exercises.findIndex((exercise) => exercise.id === exerciseId);
      if (source < 0 || target < 0 || target >= exercises.length) return current;
      const [exercise] = exercises.splice(source, 1);
      exercises.splice(target, 0, exercise);
      return { ...current, exercises };
    });
  }
  return { draft, saving: savingTemplate, change, editExercise, editSet, addSet, removeSet, removeExercise, moveExercise };
}

export function useTemplateExerciseEditorViewModel(draftId: string, exerciseId: string) {
  const editor = useTemplateDraftViewModel(draftId);
  const index = editor.draft?.exercises.findIndex((exercise) => exercise.id === exerciseId) ?? -1;
  const exercise = index >= 0 ? editor.draft?.exercises[index] : undefined;
  const { service, templatesVersion } = useWorkouts();
  const catalogId = exercise?.catalogId;
  const maximum = useResource(useCallback(() => {
    // Maximum writes invalidate template targets through this same revision.
    return catalogId ? service.getExerciseMaximum(catalogId) : Promise.resolve(null);
  }, [service, catalogId, templatesVersion]), catalogId !== undefined);
  const pounds = maximum.state.status === 'ready' ? maximum.state.data : null;
  const targetMode = exercise?.targetMode ?? 'fixed';
  const sets = exercise?.sets.map(set => {
    const percentage = readPercentage(set.percentage);
    const calculatedPounds = (targetMode === 'percentage' || set.legacyMode === 'percentage')
      && pounds !== null && isTargetPercentage(percentage)
      ? calculatePercentageTargetPounds(percentage, pounds) : undefined;
    return { ...set, calculatedPounds };
  }) ?? [];
  return {
    exercise,
    sets,
    targetMode,
    maximum,
    needsMaximum: maximum.state.status === 'ready' && pounds === null
      && (targetMode === 'percentage' || sets.some(set => set.legacyMode === 'percentage')),
    exerciseNumber: index + 1,
    saving: editor.saving,
    changeSet: (set: number, field: SetField, value: string) => editor.editSet(exerciseId, set, current => ({ ...current, [field]: value })),
    changeMode(next: TargetMode) {
      editor.editExercise(exerciseId, current => current.targetMode === next ? current : {
        ...current,
        targetMode: next,
        sets: current.sets.map(set => convertSetMode(set, current.targetMode === 'mixed' ? set.legacyMode ?? 'fixed' : current.targetMode, next, pounds)),
      });
    },
    addSet: () => editor.addSet(exerciseId),
    removeSet: (set: number) => editor.removeSet(exerciseId, set),
  };
}
