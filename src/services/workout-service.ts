import type { RestTimer } from '../models/rest-timer';
import type { ActiveWorkoutSession, SessionSet, TemplateContent, TemplateDetails, TemplateSetInput, WorkoutSession, WorkoutTemplate } from '../models/workout';
import type { CatalogExerciseId } from '../models/exercise';

// Reuse the same context on the same service for retries from an open draft.
export type TemplateSaveContext = object;

export type TemplateSaveInput =
  | { mode: 'create'; content: TemplateContent<TemplateSetInput> }
  | { mode: 'update'; id: string; content: TemplateContent<TemplateSetInput> };

export type TemplateSaveResult =
  | { ok: true; template: WorkoutTemplate }
  | { ok: false; code: 'target-conflict' }
  | { ok: false; code: 'missing-maximum'; catalogId: CatalogExerciseId };

export class TemplateTargetConflictError extends Error {
  constructor() {
    super('A saved target changed to fixed weight while this draft was open. Reload the saved template to review the changes.');
  }
}

export class MissingExerciseMaximumError extends Error {
  constructor(readonly catalogId: CatalogExerciseId) {
    super(`Save an exercise maximum for ${catalogId} first.`);
  }
}

export async function requireSavedTemplate(save: Promise<TemplateSaveResult>): Promise<WorkoutTemplate> {
  const result = await save;
  if (!result.ok) {
    if (result.code === 'target-conflict') throw new TemplateTargetConflictError();
    throw new MissingExerciseMaximumError(result.catalogId);
  }
  return result.template;
}

export interface SaveExerciseMaximumInput {
  readonly catalogId: CatalogExerciseId;
  readonly pounds: number;
  // Generate once per intended save and reuse with the same inputs on retry.
  readonly operationId: string;
}

export interface RemoveExerciseMaximumInput {
  readonly catalogId: CatalogExerciseId;
  // Reuse the ID after confirmation and on retry.
  readonly operationId: string;
  // Set after the user agrees to convert dependent percentage-based targets.
  readonly confirmed?: boolean;
}

export type RemoveExerciseMaximumResult = { ok: true } | { ok: false; code: 'confirmation-required' };

export interface StartSessionInput {
  readonly templateId: string;
  // Generate once per intended start and reuse on every retry.
  readonly operationId: string;
}

type SessionStorageFailure = { ok: false; code: 'storage-failure' };

export class SessionHistoryStorageError extends Error {
  readonly code = 'storage-failure';

  constructor(cause: unknown) {
    super('Workout history couldn’t be loaded.', { cause });
    this.name = 'SessionHistoryStorageError';
  }
}

export type GetActiveSessionResult =
  | { ok: true; session: ActiveWorkoutSession | null }
  | SessionStorageFailure;

export type StartSessionResult =
  | { ok: true; session: ActiveWorkoutSession }
  | { ok: false; code: 'active-session-conflict'; session: ActiveWorkoutSession }
  | { ok: false; code: 'invalid-input' | 'template-not-found' | 'discarded-session-conflict' }
  | SessionStorageFailure;

export type DiscardSessionResult =
  | { ok: true }
  | { ok: false; code: 'invalid-input' | 'session-not-found' | 'finalized-session-conflict' | 'recorded-sets-conflict' }
  | SessionStorageFailure;

export interface SessionSetInput {
  readonly sessionId: string;
  readonly sessionExerciseId: string;
  readonly setNumber: number;
  // Use the version of the saved set on which this change is based.
  readonly expectedVersion: number;
  // Generate once per intended set change and reuse with the same inputs on retry.
  readonly operationId: string;
}

export interface SaveSessionSetInput extends SessionSetInput {
  readonly actualWeight: number;
  readonly actualReps: number;
}

export type SessionSetMutationResult =
  | { ok: true; set: SessionSet; committedRest?: RestTimer | null }
  | { ok: false; code: 'stale-set'; set: SessionSet }
  | { ok: false; code: 'invalid-input' | 'session-not-found' | 'set-not-found' | 'finalized-session-conflict' }
  | SessionStorageFailure;

export interface FinalizeSessionInput {
  readonly sessionId: string;
  // Retry with the same outcome to recover the original end time.
  readonly outcome: WorkoutSession['status'];
}

export type FinalizeSessionResult =
  | { ok: true; session: WorkoutSession }
  | { ok: false; code: 'invalid-input' | 'session-not-found' | 'finalized-session-conflict' | 'no-recorded-sets' }
  | SessionStorageFailure;

export interface WorkoutService {
  listTemplates(): Promise<readonly WorkoutTemplate[]>;
  getTemplate(id: string): Promise<WorkoutTemplate | null>;
  deleteTemplate(id: string): Promise<void>;
  createTemplate(content: TemplateContent<TemplateSetInput>, context?: TemplateSaveContext): Promise<WorkoutTemplate>;
  updateTemplate(id: string, content: TemplateContent<TemplateSetInput>, context?: TemplateSaveContext): Promise<WorkoutTemplate>;
  updateTemplateDetails(id: string, details: TemplateDetails, context?: TemplateSaveContext): Promise<WorkoutTemplate>;
  saveTemplate(input: TemplateSaveInput, context?: TemplateSaveContext): Promise<TemplateSaveResult>;
  getExerciseMaximum(catalogId: CatalogExerciseId): Promise<number | null>;
  saveExerciseMaximum(input: SaveExerciseMaximumInput): Promise<number>;
  removeExerciseMaximum(input: RemoveExerciseMaximumInput): Promise<RemoveExerciseMaximumResult>;
  startSession(input: StartSessionInput): Promise<StartSessionResult>;
  getActiveSession(): Promise<GetActiveSessionResult>;
  discardSession(sessionId: string): Promise<DiscardSessionResult>;
  getRest(): Promise<RestTimer | null>;
  updateRest(id: string, rest: RestTimer | null): Promise<void>;
  saveSessionSet(input: SaveSessionSetInput, restSeconds?: number | null): Promise<SessionSetMutationResult>;
  clearSessionSet(input: SessionSetInput): Promise<SessionSetMutationResult>;
  finalizeSession(input: FinalizeSessionInput): Promise<FinalizeSessionResult>;
  /** @throws {SessionHistoryStorageError} If the history list could not be read. */
  listSessions(): Promise<readonly WorkoutSession[]>;
  /** @throws {SessionHistoryStorageError} If history detail could not be read. */
  getSession(id: string): Promise<WorkoutSession | null>;
}
