import { useCallback, useEffect, useState } from 'react';
import { useIsFocused } from 'expo-router';
import type { TemplateExercise, WorkoutSession } from '../models/workout';
import { useWorkouts } from './workout-provider';

export type LoadState<T> =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: T };

export function useResource<T>(load: () => Promise<T>, enabled = true) {
  const [state, setState] = useState<LoadState<T>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setState({ status: 'loading' });
    load().then(
      (data) => {
        if (active) setState({ status: 'ready', data });
      },
      () => {
        if (active) setState({ status: 'error', message: 'We couldn’t load this. Please try again.' });
      },
    );
    return () => {
      active = false;
    };
  }, [load, attempt, enabled]);
  return { state, retry: () => setAttempt((value) => value + 1) };
}

export function useTemplatesViewModel() {
  const { service, templatesVersion } = useWorkouts();
  return useResource(
    useCallback(async () => {
      const templates = await service.listTemplates();
      return templates.map((template) => {
        const exercises = template.exercises.length;
        const sets = template.exercises.reduce((total, exercise) => total + exercise.sets.length, 0);
        return {
          ...template,
          summary: `${exercises} ${exercises === 1 ? 'exercise' : 'exercises'} · ${sets} ${sets === 1 ? 'set' : 'sets'}`,
        };
      });
    }, [service, templatesVersion]),
  );
}

export function useTemplateViewModel(id: string | null) {
  const { service, templatesVersion } = useWorkouts();
  return useResource(useCallback(() => id === null ? Promise.resolve(null) : service.getTemplate(id), [service, id, templatesVersion]));
}

export function useSessionsViewModel() {
  const { service } = useWorkouts();
  const focused = useIsFocused();
  return useResource(useCallback(() => service.listSessions(), [service]), focused);
}

export function useSessionViewModel(id: string) {
  const { service } = useWorkouts();
  return useResource(useCallback(() => service.getSession(id), [service, id]));
}

export function sessionSummary({ startedAt, endedAt, status }: WorkoutSession) {
  const date = new Date(startedAt).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const minutes = Math.round((Date.parse(endedAt) - Date.parse(startedAt)) / 60000);
  const outcome = status === 'completed' ? 'Completed' : 'Stopped';
  return `${date} · ${outcome} · ${minutes} min`;
}

export function useTemplateExerciseViewModel(templateId: string, exerciseId: string) {
  const resource = useTemplateViewModel(templateId);
  const state: LoadState<TemplateExercise | null> = resource.state.status === 'ready'
    ? { status: 'ready', data: resource.state.data?.exercises.find((exercise) => exercise.id === exerciseId) ?? null }
    : resource.state;
  return { ...resource, state };
}
