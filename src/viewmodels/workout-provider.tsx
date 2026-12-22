import type { LiveRestDevice } from '../services/rest-alerts';
import { createContext, useCallback, useContext, useRef, useState, type SetStateAction, type PropsWithChildren } from 'react';
import type { TemplateContent, TemplateSetInput, WorkoutTemplate } from '../models/workout';
import type { TemplateDraft } from './template-editor';
import { useWorkoutLogging } from './workout-logging';
import type { TemplateSaveContext, WorkoutService } from '../services/workout-service';

interface WorkoutContextValue {
  drafts: Readonly<Record<string, TemplateDraft>>;
  setDraft(id: string, update: SetStateAction<TemplateDraft | null>): void;
  nextDraftItemId(): number;
  service: WorkoutService;
  logging: ReturnType<typeof useWorkoutLogging>;
  templatesVersion: number;
  refreshTemplates(): void;
  savingTemplate: boolean;
  deleteTemplate(id: string): Promise<void>;
  saveTemplate(id: string | null, content: TemplateContent<TemplateSetInput>): Promise<WorkoutTemplate>;
}

const WorkoutContext = createContext<WorkoutContextValue | null>(null);

export function WorkoutProvider({ service, live, clock, children }: PropsWithChildren<{ service: WorkoutService; live?: LiveRestDevice; clock?: () => number }>) {
  const logging = useWorkoutLogging(service, live, clock);
  const [draftRecords, setDraftRecords] = useState<Record<string, { content: TemplateDraft; context: TemplateSaveContext }>>({});
  const drafts = Object.fromEntries(Object.entries(draftRecords).map(([id, draft]) => [id, draft.content]));
  const draftItemNumber = useRef(0);
  const nextDraftItemId = useCallback(() => ++draftItemNumber.current, []);
  const setDraft = useCallback((id: string, update: SetStateAction<TemplateDraft | null>) => {
    setDraftRecords((current) => {
      const draft = typeof update === 'function' ? update(current[id]?.content ?? null) : update;
      const next = { ...current };
      if (draft) next[id] = { content: draft, context: current[id]?.context ?? {} };
      else delete next[id];
      return next;
    });
  }, []);
  const [templatesVersion, setTemplatesVersion] = useState(0);
  const refreshTemplates = useCallback(() => setTemplatesVersion((value) => value + 1), []);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const saving = useRef(false);
  const mutate = useCallback(async <T,>(operation: () => Promise<T>) => {
    if (saving.current) throw new Error('A template change is already pending.');
    saving.current = true;
    setSavingTemplate(true);
    try {
      const result = await operation();
      refreshTemplates();
      return result;
    } finally {
      saving.current = false;
      setSavingTemplate(false);
    }
  }, [refreshTemplates]);
  const saveTemplate = useCallback((id: string | null, content: TemplateContent<TemplateSetInput>) =>
    mutate(() => id === null ? service.createTemplate(content, draftRecords.new?.context)
      : service.updateTemplate(id, content, draftRecords[id]?.context)), [mutate, service, draftRecords]);
  const deleteTemplate = useCallback((id: string) => mutate(() => service.deleteTemplate(id)), [mutate, service]);
  return (
    <WorkoutContext.Provider value={{ drafts, setDraft, nextDraftItemId, service, logging, templatesVersion, refreshTemplates, savingTemplate, saveTemplate, deleteTemplate }}>
      {children}
    </WorkoutContext.Provider>
  );
}

export function useWorkouts() {
  const value = useContext(WorkoutContext);
  if (!value) throw new Error('WorkoutProvider is required.');
  return value;
}
