import { randomUUID } from 'expo-crypto';
import { useRef, useState } from 'react';
import type { SessionSet } from '../models/workout';
import type { SaveSessionSetInput, SessionSetInput, WorkoutService } from '../services/workout-service';

type SetLocation = Pick<SessionSetInput, 'sessionId' | 'sessionExerciseId' | 'setNumber'>;
type SetRequest = SessionSetInput | SaveSessionSetInput;
type ActualDraft = { weight: string; reps: string };
type WriteState =
  | { status: 'idle' }
  | { status: 'pending'; done: Promise<void>; clear?: 'queued' | 'submitted' }
  | { status: 'failed'; message: string; retry?: { input: SetRequest; replay: boolean } };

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
  const [endingWorkout, setEndingWorkout] = useState(false);
  const [rows, setRows] = useState<ReadonlyMap<string, LoggingRow>>(current.current);

  function update(row: LoggingRow) {
    const next = new Map(current.current).set(rowKey(row.location), row);
    current.current = next;
    setRows(next);
  }

  function change(location: SetLocation, saved: SessionSet, field: keyof ActualDraft, value: string) {
    const row = readRow(current.current, location, saved);
    if (!canEdit(row)) return;
    update({ ...row, draft: { ...displayedValues(row), [field]: value }, validationError: undefined });
  }

  function canEdit(row: LoggingRow) {
    return !ending.current.has(row.location.sessionId) && row.write.status === 'idle';
  }

  function canClear(row: LoggingRow) {
    if (ending.current.has(row.location.sessionId) || row.saved.actualReps === null) return false;
    const { write } = row;
    if (write.status === 'failed') return !!write.retry && 'actualReps' in write.retry.input;
    return write.status === 'idle' || write.clear === undefined;
  }

  function record(location: SetLocation, saved: SessionSet) {
    const row = readRow(current.current, location, saved);
    if (!canEdit(row) || row.saved.actualReps !== null) return;
    return save(row);
  }

  function correct(location: SetLocation, saved: SessionSet) {
    const row = readRow(current.current, location, saved);
    if (!canEdit(row) || row.saved.actualReps === null || !row.draft) return;
    return save(row);
  }

  function clear(location: SetLocation, saved: SessionSet) {
    const row = readRow(current.current, location, saved);
    if (!canClear(row)) return;
    if (row.write.status === 'pending') {
      // A checkbox press may arrive after blur has already submitted a correction.
      update({ ...row, draft: null, write: { ...row.write, clear: 'queued' } });
      return row.write.done;
    }
    return clearRow(row);
  }

  function clearRow(row: LoggingRow) {
    return submit({ ...row, draft: null }, {
      ...row.location, operationId: randomUUID(), expectedVersion: row.saved.version,
    }, false);
  }

  function save(row: LoggingRow) {
    const draft = displayedValues(row);
    const actualWeight = Number(draft.weight);
    const actualReps = Number(draft.reps);
    if (!draft.weight.trim() || !draft.reps.trim()
        || !Number.isFinite(actualWeight) || actualWeight < 0
        || !Number.isInteger(actualReps) || actualReps < 0) {
      update({ ...row, validationError: 'Enter a nonnegative weight and whole reps.' });
      return;
    }
    if (row.saved.actualWeight === actualWeight && row.saved.actualReps === actualReps) {
      update({ ...row, draft: null, validationError: undefined });
      return;
    }

    return submit({ ...row, draft }, {
      ...row.location, actualWeight, actualReps, operationId: randomUUID(), expectedVersion: row.saved.version,
    }, false);
  }

  async function writeSet(input: SetRequest, replay: boolean): Promise<{
    saved?: SessionSet;
    write: Exclude<WriteState, { status: 'pending' }>;
  }> {
    const saving = 'actualReps' in input;
    try {
      const result = saving ? await service.saveSessionSet(input) : await service.clearSessionSet(input);
      if (result.ok) {
        let saved = result.set;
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
        return { saved, write: { status: 'idle' } };
      }
      if (result.code === 'stale-set') {
        return { saved: result.set, write: {
          status: 'failed',
          message: saving ? 'This set changed. Retry to save your entered values.' : 'This set changed. Retry to clear it.',
          retry: { input, replay: false },
        } };
      }
      if (result.code !== 'storage-failure') {
        return { write: { status: 'failed', message: saving ? 'This set couldn’t be saved.' : 'This set couldn’t be cleared.' } };
      }
    } catch {
      // A rejected request or reconciliation read can be retried with the same operation ID.
    }
    return { write: {
      status: 'failed', message: saving ? 'Couldn’t save this set.' : 'Couldn’t clear this set.', retry: { input, replay: true },
    } };
  }

  function submit(row: LoggingRow, input: SetRequest, replay: boolean): Promise<void> {
    const done = Promise.resolve().then(async () => {
      const result = await writeSet(input, replay);
      const currentRow = readRow(current.current, row.location, row.saved);
      const next = {
        ...currentRow,
        saved: result.saved ? latestSet(currentRow.saved, result.saved) : currentRow.saved,
        draft: result.write.status === 'idle' ? null : currentRow.draft,
        write: result.write,
      };
      if (currentRow.write.status === 'pending' && currentRow.write.clear === 'queued') return clearRow(next);
      update(next);
    });
    update({ ...row, validationError: undefined, write: { status: 'pending', done,
      clear: 'actualReps' in input ? undefined : 'submitted',
    } });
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
    setEndingWorkout(true);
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
      setEndingWorkout(ending.current.size > 0);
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
      editable: canEdit(row),
      canToggle: row.saved.actualReps === null ? canEdit(row) : canClear(row),
      error: row.write.status === 'failed' ? row.write.message : row.validationError ?? '',
      change: (field: keyof ActualDraft, value: string) => change(location, set, field, value),
      correct: () => correct(location, set),
      record: () => record(location, set),
      clear: () => clear(location, set),
      retry: row.write.status === 'failed' && row.write.retry ? () => retry(location, set) : undefined,
    };
  }

  return { setRow, end, endingWorkout, hasPendingEnd: () => ending.current.size > 0 };
}
