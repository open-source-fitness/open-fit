import type { ActiveWorkoutSession, SessionSet, TemplateContent, TemplateDetails, WorkoutSession, WorkoutTemplate } from '../models/workout';
import type { CatalogExerciseId } from '../models/exercise';

// One context belongs to one open draft, independent of its changing content.
export type TemplateSaveContext = object;

export interface SaveExerciseMaximumInput {
  readonly catalogId: CatalogExerciseId;
  readonly pounds: number;
  // Generate once per intended save and reuse with the same inputs on retry.
  readonly operationId: string;
}

export interface StartSessionInput {
  readonly templateId: string;
  // Generate once per intended start and reuse on every retry.
  readonly operationId: string;
}

type SessionStorageFailure = { ok: false; code: 'storage-failure' };

export type GetActiveSessionResult =
  | { ok: true; session: ActiveWorkoutSession | null }
  | SessionStorageFailure;

export type StartSessionResult =
  | { ok: true; session: ActiveWorkoutSession }
  | { ok: false; code: 'active-session-conflict'; session: ActiveWorkoutSession }
  | { ok: false; code: 'invalid-input' | 'template-not-found' }
  | SessionStorageFailure;

export interface SessionSetInput {
  readonly sessionId: string;
  readonly sessionExerciseId: string;
  readonly setNumber: number;
  // Generate once per intended set change and reuse with the same inputs on retry.
  readonly operationId: string;
}

export interface SaveSessionSetInput extends SessionSetInput {
  readonly actualWeight: number;
  readonly actualReps: number;
}

export type SessionSetMutationResult =
  | { ok: true; set: SessionSet }
  | { ok: false; code: 'invalid-input' | 'session-not-found' | 'set-not-found' | 'finalized-session-conflict' }
  | SessionStorageFailure;

export interface WorkoutService {
  listTemplates(): Promise<readonly WorkoutTemplate[]>;
  getTemplate(id: string): Promise<WorkoutTemplate | null>;
  deleteTemplate(id: string): Promise<void>;
  createTemplate(content: TemplateContent, context?: TemplateSaveContext): Promise<WorkoutTemplate>;
  updateTemplate(id: string, content: TemplateContent, context?: TemplateSaveContext): Promise<WorkoutTemplate>;
  updateTemplateDetails(id: string, details: TemplateDetails, context?: TemplateSaveContext): Promise<WorkoutTemplate>;
  getExerciseMaximum(catalogId: CatalogExerciseId): Promise<number | null>;
  saveExerciseMaximum(input: SaveExerciseMaximumInput): Promise<number>;
  startSession(input: StartSessionInput): Promise<StartSessionResult>;
  getActiveSession(): Promise<GetActiveSessionResult>;
  saveSessionSet(input: SaveSessionSetInput): Promise<SessionSetMutationResult>;
  clearSessionSet(input: SessionSetInput): Promise<SessionSetMutationResult>;
  listSessions(): Promise<readonly WorkoutSession[]>;
  getSession(id: string): Promise<WorkoutSession | null>;
}
