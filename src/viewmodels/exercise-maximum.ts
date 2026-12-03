import { randomUUID } from 'expo-crypto';
import { useCallback, useRef, useState } from 'react';
import type { CatalogExerciseId } from '../models/exercise';
import type { SaveExerciseMaximumInput } from '../services/workout-service';
import { useWorkouts } from './workout-provider';
import { useResource } from './workouts';

const errors = {
  invalidWeight: 'Enter a positive weight in pounds.',
  saveFailed: 'Couldn’t save the maximum. Please try again.',
};

export function useExerciseMaximumViewModel(catalogId: CatalogExerciseId) {
  const { service, refreshTemplates } = useWorkouts();
  const maximum = useResource(useCallback(() => service.getExerciseMaximum(catalogId), [service, catalogId]));
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<keyof typeof errors | null>(null);
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const operation = useRef<SaveExerciseMaximumInput | null>(null);

  function edit() {
    if (maximum.state.status !== 'ready') return;
    setDraft(maximum.state.data === null ? '' : String(maximum.state.data));
  }

  function change(value: string) {
    if (pending.current) return;
    setDraft(value);
    setError(null);
  }

  function cancel() {
    if (pending.current) return;
    setDraft(null);
    setError(null);
    if (operation.current) {
      operation.current = null;
      maximum.retry();
      refreshTemplates();
    }
  }

  async function save() {
    if (pending.current || draft === null) return;
    const input = draft.trim().replace(',', '.');
    const pounds = Number(input);
    if (!/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(input) || !Number.isFinite(pounds) || pounds <= 0) {
      setError('invalidWeight');
      return;
    }

    pending.current = true;
    setSaving(true);
    setError(null);
    try {
      // A lost response can leave a receipt for this exact write.
      if (operation.current?.pounds !== pounds) {
        operation.current = { catalogId, pounds, operationId: randomUUID() };
      }
      await service.saveExerciseMaximum(operation.current);
      operation.current = null;
      setDraft(null);
      // The receipt may describe an earlier save, so read the current value.
      maximum.retry();
      refreshTemplates();
    } catch {
      setError('saveFailed');
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  return {
    maximum, draft, error: error ? errors[error] : '', canRetrySave: error === 'saveFailed',
    saving, edit, change, cancel, save,
  };
}
