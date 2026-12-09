import { randomUUID } from 'expo-crypto';
import { useIsFocused } from 'expo-router';
import { AppState } from 'react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useWorkouts } from './workout-provider';
import { useResource } from './workouts';

export function useActiveWorkout(sessionId?: string) {
  const { service } = useWorkouts();
  const focused = useIsFocused();
  return useResource(useCallback(async () => {
    const result = await service.getActiveSession();
    if (!result.ok) throw new Error(result.code);
    if (sessionId !== undefined && result.session?.id !== sessionId) return null;
    return result.session;
  }, [service, sessionId]), sessionId !== undefined || focused);
}

export function useStartWorkout() {
  const { service } = useWorkouts();
  const request = useRef<{ templateId: string; operationId: string } | null>(null);
  const pending = useRef(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const [canRetry, setCanRetry] = useState(false);

  async function start(templateId: string) {
    if (pending.current) return null;
    pending.current = true;
    setStarting(true);
    setError('');
    try {
      if (request.current?.templateId !== templateId) {
        request.current = { templateId, operationId: randomUUID() };
      }
      const result = await service.startSession(request.current);
      const retry = !result.ok && result.code === 'storage-failure';
      setCanRetry(retry);
      if (!retry) request.current = null;
      if (result.ok) return result.session.id;
      setError(result.code === 'active-session-conflict'
        ? 'End your current workout before starting another. Resume it from Templates.'
        : 'Couldn’t start the workout.');
      return null;
    } finally {
      pending.current = false;
      setStarting(false);
    }
  }

  return { start, starting, error, canRetry };
}

export function useEndWorkout(sessionId: string) {
  const { service, logging } = useWorkouts();
  const pending = useRef(false);
  const [ending, setEnding] = useState(false);
  const [finished, setFinished] = useState<'completed' | 'discarded' | null>(null);
  const [retryAction, setRetryAction] = useState<'complete' | 'discard' | null>(null);
  const [failedSets, setFailedSets] = useState<{ canRetry: boolean } | null>(null);
  const [error, setError] = useState('');

  async function run(action: () => Promise<void>) {
    if (pending.current || finished) return;
    pending.current = true;
    setEnding(true);
    setError('');
    setFailedSets(null);
    try {
      await action();
    } finally {
      pending.current = false;
      setEnding(false);
    }
  }

  async function finalize(onEmpty: () => void) {
    const result = await service.finalizeSession({ sessionId, outcome: 'completed' })
      .catch(() => ({ ok: false, code: 'storage-failure' } as const));
    setRetryAction(!result.ok && result.code === 'storage-failure' ? 'complete' : null);
    if (result.ok) {
      setFinished('completed');
      return true;
    }
    if (result.code === 'no-recorded-sets') onEmpty();
    else setError('Couldn’t complete the workout.');
    return false;
  }

  function complete(onEmpty: () => void, choice?: 'retry' | 'saved') {
    const writePolicy = choice === 'retry' ? 'retry-failed' : 'wait-for-pending';
    return run(() => logging.end(sessionId, writePolicy, async failures => {
      if (failures && choice !== 'saved') {
        setFailedSets(failures);
        return false;
      }
      return finalize(onEmpty);
    }));
  }

  async function discardSession() {
    const result = await service.discardSession(sessionId);
    setRetryAction(!result.ok && result.code === 'storage-failure' ? 'discard' : null);
    if (result.ok) {
      setFinished('discarded');
      return true;
    }
    setError(result.code === 'recorded-sets-conflict'
      ? 'A workout with recorded sets can’t be discarded.'
      : 'Couldn’t discard the workout.');
    return false;
  }

  function discard() {
    return run(() => logging.end(sessionId, 'wait-for-pending', discardSession));
  }

  return { complete, discard, ending, finished, retryAction, failedSets, error };
}

export function useWorkoutElapsedTime(startedAt: string, focused: boolean) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!focused) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    function updateClock(state: typeof AppState.currentState) {
      clearInterval(timer);
      if (state === 'inactive' || state === 'background') return;
      setNow(Date.now());
      timer = setInterval(() => setNow(Date.now()), 1000);
    }
    const subscription = AppState.addEventListener('change', updateClock);
    updateClock(AppState.currentState);
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [focused]);

  const elapsedSeconds = Math.max(0, Math.floor((now - Date.parse(startedAt)) / 1000));
  const hours = Math.floor(elapsedSeconds / 3600);
  const minutes = Math.floor(elapsedSeconds / 60) % 60;
  const seconds = elapsedSeconds % 60;
  const clock = [minutes, seconds].map(part => String(part).padStart(2, '0')).join(':');
  return {
    clock: hours > 0 ? `${hours}:${clock}` : clock,
    label: `Elapsed time, ${hours} hours, ${minutes} minutes, ${seconds} seconds`,
  };
}
