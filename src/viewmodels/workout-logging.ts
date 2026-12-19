import type { LiveRestDevice } from '../services/rest-alerts';
import { randomUUID } from 'expo-crypto';
import { useRef, useState } from 'react';
import { useRestTimer } from './rest-timer';
import type { RestTimer } from '../models/rest-timer';
import type { SessionSet } from '../models/workout';
import type { SaveSessionSetInput, SessionSetInput, WorkoutService } from '../services/workout-service';

type SetLocation = Pick<SessionSetInput, 'sessionId' | 'sessionExerciseId' | 'setNumber'>;
type SetRequest = SessionSetInput | SaveSessionSetInput;
type ActualDraft = { weight: string; reps: string };
type WriteAttempt = 'new' | 'retry';
type WriteRetry = { input: SetRequest; strategy: 'same-request' | 'latest-version' };
type FailedWrite = { status: 'failed'; message: string; retry?: WriteRetry };
type WriteState =
  | { status: 'idle' }
  | { status: 'pending'; done: Promise<void>; clearState?: 'queued' | 'submitted' }
  | FailedWrite;

type SetWriteResult =
  | { saved: SessionSet; committedRest?: RestTimer | null; failure?: never }
  | { saved?: SessionSet; failure: FailedWrite };

type FailedSets = { canRetry: boolean };
type EndWritePolicy = 'wait-for-pending' | 'retry-failed';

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
  if (row) return { ...row, saved: latestSet(row.saved, saved) };
  return { location, saved, draft: null, write: { status: 'idle' } };
}

function summarizeFailures(rows: readonly LoggingRow[]): FailedSets | null {
  let hasFailure = false;
  for (const { write } of rows) {
    if (write.status !== 'failed') continue;
    if (write.retry) return { canRetry: true };
    hasFailure = true;
  }
  return hasFailure ? { canRetry: false } : null;
}

export function useWorkoutLogging(service: WorkoutService, live?: LiveRestDevice, clock?: () => number) {
  const rest = useRestTimer(service, live, clock);
  // Commands need the latest row immediately, before React renders another press.
  const current = useRef(new Map<string, LoggingRow>());
  const latestRecording = useRef<string | null>(null);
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
    if (write.status === 'failed') {
      const failedRequest = write.retry?.input;
      return failedRequest !== undefined && 'actualReps' in failedRequest;
    }
    return write.status === 'idle' || write.clearState === undefined;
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
      const write: WriteState = { ...row.write, clearState: 'queued' };
      update({ ...row, draft: null, write });
      return row.write.done;
    }
    return clearRow(row);
  }

  function clearRow(row: LoggingRow) {
    const input = newWriteInput(row);
    return submit({ ...row, draft: null }, input);
  }

  function newWriteInput(row: LoggingRow): SessionSetInput {
    return {
      sessionId: row.location.sessionId,
      sessionExerciseId: row.location.sessionExerciseId,
      setNumber: row.location.setNumber,
      operationId: randomUUID(),
      expectedVersion: row.saved.version,
    };
  }

  function save(row: LoggingRow) {
    const draft = displayedValues(row);
    const actualWeight = Number(draft.weight);
    const actualReps = Number(draft.reps);
    const validWeight = draft.weight.trim() !== '' && Number.isFinite(actualWeight) && actualWeight >= 0;
    const validReps = draft.reps.trim() !== '' && Number.isInteger(actualReps) && actualReps >= 0;
    if (!validWeight || !validReps) {
      update({ ...row, validationError: 'Enter a nonnegative weight and whole reps.' });
      return;
    }
    if (row.saved.actualWeight === actualWeight && row.saved.actualReps === actualReps) {
      update({ ...row, draft: null, validationError: undefined });
      return;
    }

    const input: SaveSessionSetInput = { ...newWriteInput(row), actualWeight, actualReps };
    return submit({ ...row, draft }, input);
  }

  async function refreshRetriedSet(location: SetLocation, receipt: SessionSet) {
    // A receipt may describe an older write than the current saved set.
    const active = await service.getActiveSession();
    if (!active.ok) throw new Error(active.code);
    if (active.session?.id !== location.sessionId) return receipt;

    const exercise = active.session.exercises.find(item => item.id === location.sessionExerciseId);
    const saved = exercise?.sets.find(set => set.setNumber === location.setNumber);
    return saved ? latestSet(receipt, saved) : receipt;
  }

  async function writeSet(input: SetRequest, attempt: WriteAttempt, recording: boolean): Promise<SetWriteResult> {
    const saving = 'actualReps' in input;
    const failureMessage = saving ? 'Couldn’t save this set.' : 'Couldn’t clear this set.';
    try {
      const result = saving ? await service.saveSessionSet(input, rest.duration) : await service.clearSessionSet(input);
      if (result.ok) {
        // A retry may wait for a refreshed set while another recording replaces its timer.
        if (recording) latestRecording.current = result.committedRest?.id ?? input.operationId;
        const saved = attempt === 'retry' ? await refreshRetriedSet(input, result.set) : result.set;
        return { saved, committedRest: recording ? result.committedRest : undefined };
      }
      if (result.code === 'stale-set') {
        const failure: FailedWrite = {
          status: 'failed',
          message: saving ? 'This set changed. Retry to save your entered values.' : 'This set changed. Retry to clear it.',
          retry: { input, strategy: 'latest-version' },
        };
        return { saved: result.set, failure };
      }
      if (result.code !== 'storage-failure') {
        const message = saving ? 'This set couldn’t be saved.' : 'This set couldn’t be cleared.';
        return { failure: { status: 'failed', message } };
      }
    } catch {
      // A rejected request or reconciliation read can be retried with the same operation ID.
    }
    const failure: FailedWrite = {
      status: 'failed',
      message: failureMessage,
      retry: { input, strategy: 'same-request' },
    };
    return { failure };
  }

  function submit(row: LoggingRow, input: SetRequest, attempt: WriteAttempt = 'new'): Promise<void> {
    // Publish the pending row before starting the async write.
    const done = Promise.resolve().then(async () => {
      const recording = 'actualReps' in input && row.saved.actualReps === null;
      const result = await writeSet(input, attempt, recording);
      const currentRow = readRow(current.current, row.location, row.saved);
      const next: LoggingRow = {
        ...currentRow,
        saved: result.saved ? latestSet(currentRow.saved, result.saved) : currentRow.saved,
        draft: result.failure ? currentRow.draft : null,
        write: result.failure ?? { status: 'idle' },
      };
      if (currentRow.write.status === 'pending' && currentRow.write.clearState === 'queued') {
        return clearRow(next);
      }
      update(next);
      // A reconciled receipt can refer to an older version of this set.
      if (result.failure || next.saved.version !== input.expectedVersion + 1) return;
      if (next.saved.actualReps === null) {
        rest.cleared(input);
      } else if (result.committedRest !== undefined && latestRecording.current === input.operationId) {
        rest.recorded(input, result.committedRest);
      }
    });
    const write: WriteState = {
      status: 'pending',
      done,
      clearState: 'actualReps' in input ? undefined : 'submitted',
    };
    update({ ...row, validationError: undefined, write });
    return done;
  }

  function retryRow(row: LoggingRow) {
    if (row.write.status !== 'failed' || !row.write.retry) return;

    const { input, strategy } = row.write.retry;
    if (strategy === 'same-request') return submit(row, input, 'retry');
    return submit(row, { ...input, ...newWriteInput(row) });
  }

  function retry(location: SetLocation, saved: SessionSet) {
    if (ending.current.has(location.sessionId)) return;
    return retryRow(readRow(current.current, location, saved));
  }

  function sessionRows(sessionId: string) {
    return [...current.current.values()].filter(row => row.location.sessionId === sessionId);
  }

  async function end(
    sessionId: string,
    writePolicy: EndWritePolicy,
    action: (failures: FailedSets | null) => Promise<boolean>,
  ) {
    if (ending.current.has(sessionId)) return;
    ending.current.add(sessionId);
    setEndingWorkout(true);
    try {
      const writes = sessionRows(sessionId).map(row => {
        if (row.write.status === 'pending') return row.write.done;
        if (writePolicy === 'retry-failed') return retryRow(row);
        return undefined;
      });
      await Promise.all(writes);

      const failures = summarizeFailures(sessionRows(sessionId));
      const ended = await action(failures);
      if (!ended) return;
      rest.endSession(sessionId);

      const remainingRows = new Map(current.current);
      for (const row of sessionRows(sessionId)) remainingRows.delete(rowKey(row.location));
      current.current = remainingRows;
      setRows(remainingRows);
    } finally {
      ending.current.delete(sessionId);
      setEndingWorkout(ending.current.size > 0);
    }
  }

  function setRow(sessionId: string, sessionExerciseId: string, set: SessionSet) {
    const location = { sessionId, sessionExerciseId, setNumber: set.setNumber };
    const row = readRow(rows, location, set);
    const checked = row.saved.actualReps !== null;
    const editable = canEdit(row);
    const failure = row.write.status === 'failed' ? row.write : undefined;
    return {
      values: displayedValues(row),
      checked,
      attempted: row.saved.actualReps === 0,
      pending: row.write.status === 'pending',
      editable,
      canToggle: checked ? canClear(row) : editable,
      error: failure?.message ?? row.validationError ?? '',
      change: (field: keyof ActualDraft, value: string) => change(location, set, field, value),
      correct: () => correct(location, set),
      record: () => record(location, set),
      clear: () => clear(location, set),
      retry: failure?.retry ? () => retry(location, set) : undefined,
    };
  }

  return { rest, setRow, end, endingWorkout, hasPendingEnd: () => ending.current.size > 0 };
}
