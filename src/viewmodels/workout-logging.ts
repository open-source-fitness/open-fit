import { randomUUID } from 'expo-crypto';
import { useRef, useState } from 'react';
import type { SessionSet } from '../models/workout';
import type { SaveSessionSetInput, WorkoutService } from '../services/workout-service';

type SetLocation = Pick<SaveSessionSetInput, 'sessionId' | 'sessionExerciseId' | 'setNumber'>;
type ActualDraft = { weight: string; reps: string };
type WriteState =
  | { status: 'idle' }
  | { status: 'pending'; done: Promise<void> }
  | { status: 'failed'; message: string; retry?: { input: SaveSessionSetInput; replay: boolean } };

interface LoggingRow {
  location: SetLocation;
  saved: SessionSet;
  draft: ActualDraft | null;
  write: WriteState;
  validationError?: string;
}

function rowKey({ sessionId, sessionExerciseId, setNumber }: SetLocation) {
  return JSON.stringify([sessionId, sessionExerciseId, setNumber]);
}

function latestSet(saved: SessionSet, incoming: SessionSet) {
  return incoming.version >= saved.version ? incoming : saved;
}

function displayedValues({ draft, saved }: LoggingRow): ActualDraft {
  return draft ?? {
    weight: String(saved.actualWeight ?? saved.targetWeight),
    reps: String(saved.actualReps ?? saved.targetReps),
  };
}

function readRow(rows: ReadonlyMap<string, LoggingRow>, location: SetLocation, saved: SessionSet): LoggingRow {
  const row = rows.get(rowKey(location));
  return row
    ? { ...row, saved: latestSet(row.saved, saved) }
    : { location, saved, draft: null, write: { status: 'idle' } };
}

export function useWorkoutLogging(service: WorkoutService) {
  // Commands need the latest row immediately, before React renders another press.
  const current = useRef(new Map<string, LoggingRow>());
  const ending = useRef(new Set<string>());
  const [rows, setRows] = useState<ReadonlyMap<string, LoggingRow>>(current.current);

  function update(row: LoggingRow) {
    const next = new Map(current.current).set(rowKey(row.location), row);
    current.current = next;
    setRows(next);
  }

  function change(location: SetLocation, saved: SessionSet, field: keyof ActualDraft, value: string) {
    const row = readRow(current.current, location, saved);
    if (!canRecord(row)) return;
    update({ ...row, draft: { ...displayedValues(row), [field]: value }, validationError: undefined });
  }

  function canRecord(row: LoggingRow) {
    return !ending.current.has(row.location.sessionId) && row.write.status === 'idle' && row.saved.actualReps === null;
  }

  function record(location: SetLocation, saved: SessionSet) {
    const row = readRow(current.current, location, saved);
    if (!canRecord(row)) return;
    const draft = displayedValues(row);
    const actualWeight = Number(draft.weight);
    const actualReps = Number(draft.reps);
    if (!draft.weight.trim() || !draft.reps.trim()
        || !Number.isFinite(actualWeight) || actualWeight < 0
        || !Number.isInteger(actualReps) || actualReps < 0) {
      update({ ...row, validationError: 'Enter a nonnegative weight and whole reps.' });
      return;
    }

    return submit({ ...row, draft }, {
      ...location, actualWeight, actualReps, operationId: randomUUID(), expectedVersion: row.saved.version,
    }, false);
  }

  function submit(row: LoggingRow, input: SaveSessionSetInput, replay: boolean) {
    const done = Promise.resolve().then(async () => {
      try {
        const result = await service.saveSessionSet(input);
        if (result.ok) {
          let saved = latestSet(row.saved, result.set);
          if (replay) {
            // A receipt may describe an older write than the current saved set.
            const active = await service.getActiveSession();
            if (!active.ok) throw new Error(active.code);
            const latest = active.session?.id === input.sessionId
              ? active.session.exercises.find(exercise => exercise.id === input.sessionExerciseId)
                ?.sets.find(set => set.setNumber === input.setNumber)
              : undefined;
            if (latest) saved = latestSet(saved, latest);
          }
          update({ ...row, saved, draft: null, write: { status: 'idle' } });
        } else if (result.code === 'stale-set') {
          update({ ...row, saved: latestSet(row.saved, result.set), write: {
            status: 'failed', message: 'This set changed. Retry to save your entered values.', retry: { input, replay: false },
          } });
        } else if (result.code === 'storage-failure') {
          throw new Error(result.code);
        } else {
          update({ ...row, write: { status: 'failed', message: 'This set couldn’t be saved.' } });
        }
      } catch {
        update({ ...row, write: {
          status: 'failed', message: 'Couldn’t save this set.', retry: { input, replay: true },
        } });
      }
    });
    update({ ...row, validationError: undefined, write: { status: 'pending', done } });
    return done;
  }

  function retryRow(row: LoggingRow) {
    const retry = row.write.status === 'failed' ? row.write.retry : undefined;
    if (!retry) return;
    return submit(row, retry.replay ? retry.input : {
      ...retry.input, expectedVersion: row.saved.version, operationId: randomUUID(),
    }, retry.replay);
  }

  function retry(location: SetLocation, saved: SessionSet) {
    if (ending.current.has(location.sessionId)) return;
    return retryRow(readRow(current.current, location, saved));
  }

  function sessionRows(sessionId: string) {
    return [...current.current.values()].filter(row => row.location.sessionId === sessionId);
  }

  async function end(sessionId: string, retryFailed: boolean, action: (failures: { canRetry: boolean } | null) => Promise<boolean>) {
    if (ending.current.has(sessionId)) return;
    ending.current.add(sessionId);
    try {
      await Promise.all(sessionRows(sessionId).map(row =>
        row.write.status === 'pending' ? row.write.done : retryFailed ? retryRow(row) : undefined));
      const failures = sessionRows(sessionId).filter(row => row.write.status === 'failed');
      if (await action(failures.length ? {
        canRetry: failures.some(row => row.write.status === 'failed' && row.write.retry),
      } : null)) {
        const next = new Map(current.current);
        for (const row of sessionRows(sessionId)) next.delete(rowKey(row.location));
        current.current = next;
        setRows(next);
      }
    } finally {
      ending.current.delete(sessionId);
    }
  }

  function setRow(sessionId: string, sessionExerciseId: string, set: SessionSet) {
    const location = { sessionId, sessionExerciseId, setNumber: set.setNumber };
    const row = readRow(rows, location, set);
    return {
      values: displayedValues(row),
      checked: row.saved.actualReps !== null,
      attempted: row.saved.actualReps === 0,
      pending: row.write.status === 'pending',
      editable: row.write.status === 'idle' && row.saved.actualReps === null,
      error: row.write.status === 'failed' ? row.write.message : row.validationError ?? '',
      change: (field: keyof ActualDraft, value: string) => change(location, set, field, value),
      record: () => record(location, set),
      retry: row.write.status === 'failed' && row.write.retry ? () => retry(location, set) : undefined,
    };
  }

  return { setRow, end };
}
