import type { CatalogExercise } from './exercise';
// Keep the existing repetition limit in the editor across the storage cutover.
const MAX_TARGET_REPS = 2147483647;

interface PlannedSet {
  readonly setNumber: number;
  readonly targetWeight: number;
  readonly targetReps: number;
}

interface FixedTemplateSet extends PlannedSet {
  // Numeric callers and legacy templates default to fixed pounds.
  readonly targetMode?: 'fixed';
  readonly targetPercentage?: number;
}

interface PercentageTemplateSet extends PlannedSet {
  readonly targetMode: 'percentage';
  readonly targetPercentage: number;
}

export type TemplateSet = FixedTemplateSet | PercentageTemplateSet;

export type TemplateSetInput = FixedTemplateSet | (Omit<PercentageTemplateSet, 'targetWeight'> & {
  // An optional draft preview. Saving recalculates pounds from the current maximum.
  readonly targetWeight?: number;
});

function decimalParts(value: number) {
  const [coefficient, exponent = '0'] = value.toString().split('e');
  const [whole, fraction = ''] = coefficient.split('.');
  return { digits: BigInt(whole + fraction), scale: Number(exponent) - fraction.length };
}

// Round the scaled ratio to whole tenths using exact decimal arithmetic.
function roundRatioToTenths(numerator: bigint, denominator: bigint, tenthsScale: number): number {
  if (tenthsScale >= 0) numerator *= 10n ** BigInt(tenthsScale);
  else denominator *= 10n ** BigInt(-tenthsScale);
  const roundedTenths = (2n * numerator + denominator) / (2n * denominator);
  return Number(`${roundedTenths}e-1`);
}

export function deriveFixedTargetPercentage(pounds: number, maximum: number): number | undefined {
  if (pounds > maximum) return undefined;
  const weight = decimalParts(pounds);
  const maximumWeight = decimalParts(maximum);
  // Multiply the weight ratio by 100 for percent and by 10 for tenths.
  const tenthsScale = weight.scale - maximumWeight.scale + 3;
  return roundRatioToTenths(weight.digits, maximumWeight.digits, tenthsScale);
}

// Takes a validated whole percentage and finite positive maximum.
export function calculatePercentageTargetPounds(percentage: number, maximum: number): number {
  const maximumWeight = decimalParts(maximum);
  // Divide by 100 for percent of the maximum and multiply by 10 for tenths.
  return roundRatioToTenths(maximumWeight.digits * BigInt(percentage), 1n, maximumWeight.scale - 1);
}

export function resolveTemplateSets(sets: readonly TemplateSetInput[], maximum: number): TemplateSet[];
export function resolveTemplateSets(sets: readonly TemplateSetInput[], maximum: number | null): TemplateSet[] | null;
export function resolveTemplateSets(sets: readonly TemplateSetInput[], maximum: number | null): TemplateSet[] | null {
  const resolvedSets: TemplateSet[] = [];
  for (const set of sets) {
    if (set.targetMode === 'percentage') {
      if (maximum === null) return null;
      const targetWeight = calculatePercentageTargetPounds(set.targetPercentage, maximum);
      resolvedSets.push({ ...set, targetWeight });
      continue;
    }

    const { targetPercentage: _previous, ...fixedTarget } = set;
    const derivedPercentage = maximum === null ? undefined : deriveFixedTargetPercentage(fixedTarget.targetWeight, maximum);
    resolvedSets.push(derivedPercentage === undefined ? fixedTarget : { ...fixedTarget, targetPercentage: derivedPercentage });
  }
  return resolvedSets;
}

export type SessionSetPerformance =
  | { readonly actualWeight: number; readonly actualReps: number }
  | { readonly actualWeight: null; readonly actualReps: null };

export type SessionSet = PlannedSet & {
  readonly version: number;
  readonly targetPercentage?: number;
  readonly targetMode?: 'fixed' | 'percentage';
} & SessionSetPerformance;

export function isTargetPercentage(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= 100;
}

export interface TemplateExercise<Set = TemplateSet> extends CatalogExercise {
  readonly id: string;
  // Identifies the latest maximum removal that converted a target in this placement.
  readonly targetConversionId?: string;
  readonly sets: readonly Set[];
}

export interface SessionExercise extends CatalogExercise {
  readonly id: string;
  readonly sets: readonly SessionSet[];
}

function snapshotExercise(exercise: CatalogExercise): CatalogExercise {
  return {
    ...exercise,
    primaryMuscles: [...exercise.primaryMuscles],
    secondaryMuscles: [...exercise.secondaryMuscles],
    equipment: { ...exercise.equipment },
    ...(exercise.instructions ? { instructions: [...exercise.instructions] } : {}),
    ...(exercise.translations ? {
      translations: Object.fromEntries(Object.entries(exercise.translations).flatMap(([locale, content]) => content ? [[locale, {
        ...content,
        ...(content.instructions ? { instructions: [...content.instructions] } : {}),
      }]] : [])),
    } : {}),
    ...(exercise.images ? {
      images: exercise.images.preferred === 'pair'
        ? { ...exercise.images, pair: { ...exercise.images.pair } }
        : { ...exercise.images },
    } : {}),
  };
}

export function createTemplateExercise(
  id: string, exercise: CatalogExercise, sets: readonly TemplateSet[],
): TemplateExercise {
  return { ...snapshotExercise(exercise), id, sets: sets.map((set) => ({ ...set })) };
}

export function createSessionExercise(
  id: string, exercise: CatalogExercise, sets: readonly SessionSet[],
): SessionExercise {
  return { ...snapshotExercise(exercise), id, sets: sets.map((set) => ({ ...set })) };
}

export interface WorkoutTemplate {
  readonly createdAt?: string;
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly exercises: readonly TemplateExercise[];
}

export type TemplateDetails = Pick<WorkoutTemplate, 'title' | 'description'>;

export function validateTemplateDetails(details: TemplateDetails): TemplateDetails {
  const title = details.title.trim();
  if (!title) throw new Error('Enter a title for this template.');
  return { title, description: details.description };
}

// Session values are snapshots; editing a template must not change history.
interface WorkoutSessionSnapshot {
  readonly id: string;
  readonly title: string;
  readonly startedAt: string;
  readonly exercises: readonly SessionExercise[];
}

export interface ActiveWorkoutSession extends WorkoutSessionSnapshot {
  readonly status: 'active';
}

export interface WorkoutSession extends WorkoutSessionSnapshot {
  readonly status: 'completed' | 'stopped';
  readonly endedAt: string;
}

export function hasRecordedSets(session: Pick<WorkoutSessionSnapshot, 'exercises'>): boolean {
  for (const exercise of session.exercises) {
    if (exercise.sets.some(set => set.actualReps !== null)) return true;
  }
  return false;
}

export type TemplateContent<Set = TemplateSet> = Omit<WorkoutTemplate, 'id' | 'exercises'> & {
  readonly exercises: readonly TemplateExercise<Set>[];
};

export function snapshotTemplate(template: WorkoutTemplate): WorkoutTemplate {
  return { ...template, exercises: template.exercises.map((exercise) =>
    createTemplateExercise(exercise.id, exercise, exercise.sets)) };
}

export function validateTemplate(content: TemplateContent): TemplateContent;
export function validateTemplate(content: TemplateContent<TemplateSetInput>): TemplateContent<TemplateSetInput>;
export function validateTemplate(content: TemplateContent<TemplateSetInput>): TemplateContent<TemplateSetInput> {
  const details = validateTemplateDetails(content);
  if (!content.exercises.length) throw new Error('Add at least one exercise.');
  const ids = new Set<string>();
  const exercises = content.exercises.map((exercise, index) => {
    if (!exercise.id || ids.has(exercise.id)) throw new Error('Exercise placements must have unique identities.');
    ids.add(exercise.id);
    if (!exercise.sets.length) throw new Error(`Add at least one set to exercise ${index + 1}.`);
    const sets = exercise.sets.map((set, setIndex) => {
      if (set.targetMode === 'percentage') {
        if (!isTargetPercentage(set.targetPercentage))
          throw new Error(`Exercise ${index + 1}, set ${setIndex + 1}: enter a whole percentage from 1 to 100.`);
      } else if (!Number.isFinite(set.targetWeight) || set.targetWeight < 0) {
        throw new Error(`Exercise ${index + 1}, set ${setIndex + 1}: enter a weight of zero or more.`);
      }
      if (!Number.isInteger(set.targetReps) || set.targetReps < 1)
        throw new Error(`Exercise ${index + 1}, set ${setIndex + 1}: enter a positive whole number of reps.`);
      if (set.targetReps > MAX_TARGET_REPS)
        throw new Error(`Exercise ${index + 1}, set ${setIndex + 1}: enter ${MAX_TARGET_REPS} reps or fewer.`);
      if (set.targetMode === 'percentage') return { ...set, setNumber: setIndex + 1 };
      const { targetPercentage: _derived, targetMode: _fixed, ...planned } = set;
      return { ...planned, setNumber: setIndex + 1 };
    });
    return { ...snapshotExercise(exercise), id: exercise.id, sets };
  });
  return { ...details, exercises };
}
