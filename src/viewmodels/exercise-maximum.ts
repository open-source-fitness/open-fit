import { randomUUID } from 'expo-crypto';
import { useCallback, useRef, useState } from 'react';
import type { CatalogExerciseId } from '../models/exercise';
import type { RemoveExerciseMaximumInput, SaveExerciseMaximumInput } from '../services/workout-service';
import { useWorkouts } from './workout-provider';
import { useResource } from './workouts';

const errors = {
  invalidWeight: 'Enter a positive weight in pounds.',
  saveFailed: 'Couldn’t save the maximum. Please try again.',
};

const weightInputPattern = /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

export function useExerciseMaximumViewModel(catalogId: CatalogExerciseId) {
  const { service, refreshTemplates } = useWorkouts();
  const maximum = useResource(useCallback(() => service.getExerciseMaximum(catalogId), [service, catalogId]));
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<keyof typeof errors | null>(null);
  const [saving, setSaving] = useState(false);
  const [removalStatus, setRemovalStatus] = useState<'removing' | 'confirm' | 'failed' | null>(null);
  const pending = useRef(false);
  const operation = useRef<SaveExerciseMaximumInput | null>(null);
  const removal = useRef<RemoveExerciseMaximumInput | null>(null);

  function refreshMaximumAndTargets() {
    // A committed write may have lost its response or been followed by a newer write.
    maximum.retry();
    refreshTemplates();
  }

  function edit() {
    if (pending.current || maximum.state.status !== 'ready') return;
    setDraft(maximum.state.data === null ? '' : String(maximum.state.data));
  }

  async function remove({ confirmed = false } = {}) {
    if (pending.current || draft !== null) return;
    pending.current = true;
    setRemovalStatus('removing');
    try {
      removal.current ??= { catalogId, operationId: randomUUID() };
      if (confirmed) removal.current = { ...removal.current, confirmed: true };
      const result = await service.removeExerciseMaximum(removal.current);
      if (!result.ok) {
        setRemovalStatus('confirm');
        return;
      }
      removal.current = null;
      setRemovalStatus(null);
      refreshMaximumAndTargets();
    } catch {
      setRemovalStatus('failed');
    } finally {
      pending.current = false;
    }
  }

  function cancelRemoval() {
    if (pending.current) return;
    removal.current = null;
    setRemovalStatus(null);
    if (removalStatus === 'failed') refreshMaximumAndTargets();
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
      refreshMaximumAndTargets();
    }
  }

  async function save() {
    if (pending.current || draft === null) return;
    const input = draft.trim().replace(',', '.');
    const pounds = Number(input);
    if (!weightInputPattern.test(input) || !Number.isFinite(pounds) || pounds <= 0) {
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
      refreshMaximumAndTargets();
      return true;
    } catch {
      setError('saveFailed');
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  return {
    maximum, draft, error: error ? errors[error] : '', canRetrySave: error === 'saveFailed',
    saving, edit, change, cancel, save, removalStatus, remove, cancelRemoval,
  };
}
