import type { ActiveWorkoutSession, TemplateContent, TemplateDetails, WorkoutSession, WorkoutTemplate } from '../models/workout';

// One context belongs to one open draft, independent of its changing content.
export type TemplateSaveContext = object;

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

export interface WorkoutService {
  listTemplates(): Promise<readonly WorkoutTemplate[]>;
  getTemplate(id: string): Promise<WorkoutTemplate | null>;
  deleteTemplate(id: string): Promise<void>;
  createTemplate(content: TemplateContent, context?: TemplateSaveContext): Promise<WorkoutTemplate>;
  updateTemplate(id: string, content: TemplateContent, context?: TemplateSaveContext): Promise<WorkoutTemplate>;
  updateTemplateDetails(id: string, details: TemplateDetails, context?: TemplateSaveContext): Promise<WorkoutTemplate>;
  startSession(input: StartSessionInput): Promise<StartSessionResult>;
  getActiveSession(): Promise<GetActiveSessionResult>;
  listSessions(): Promise<readonly WorkoutSession[]>;
  getSession(id: string): Promise<WorkoutSession | null>;
}
