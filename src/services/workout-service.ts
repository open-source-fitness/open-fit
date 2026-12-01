import type { ActiveWorkoutSession, SessionSet, TemplateContent, TemplateDetails, WorkoutSession, WorkoutTemplate } from '../models/workout';

// One context belongs to one open draft, independent of its changing content.
export type TemplateSaveContext = object;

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
  | { ok: true; set: SessionSet }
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
  createTemplate(content: TemplateContent, context?: TemplateSaveContext): Promise<WorkoutTemplate>;
  updateTemplate(id: string, content: TemplateContent, context?: TemplateSaveContext): Promise<WorkoutTemplate>;
  updateTemplateDetails(id: string, details: TemplateDetails, context?: TemplateSaveContext): Promise<WorkoutTemplate>;
  startSession(input: StartSessionInput): Promise<StartSessionResult>;
  getActiveSession(): Promise<GetActiveSessionResult>;
  discardSession(sessionId: string): Promise<DiscardSessionResult>;
  saveSessionSet(input: SaveSessionSetInput): Promise<SessionSetMutationResult>;
  clearSessionSet(input: SessionSetInput): Promise<SessionSetMutationResult>;
  finalizeSession(input: FinalizeSessionInput): Promise<FinalizeSessionResult>;
  /** @throws {SessionHistoryStorageError} If the history list could not be read. */
  listSessions(): Promise<readonly WorkoutSession[]>;
  /** @throws {SessionHistoryStorageError} If history detail could not be read. */
  getSession(id: string): Promise<WorkoutSession | null>;
}
