import { randomUUID } from 'expo-crypto';
import { useIsFocused } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { hasRecordedSets } from '../models/workout';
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

export function useStartWorkout(templateId: string) {
  const { service } = useWorkouts();
  const operationId = useRef<string | null>(null);
  const pending = useRef(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const [canRetry, setCanRetry] = useState(false);

  async function start() {
    if (pending.current) return null;
    pending.current = true;
    setStarting(true);
    setError('');
    try {
      const result = await service.startSession({ templateId, operationId: operationId.current ??= randomUUID() });
      const retry = !result.ok && result.code === 'storage-failure';
      setCanRetry(retry);
      if (!retry) operationId.current = null;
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

export function useEndEmptyWorkout(sessionId: string) {
  const { service } = useWorkouts();
  const pending = useRef(false);
  const [ending, setEnding] = useState(false);
  const [discarded, setDiscarded] = useState(false);
  const [canRetry, setCanRetry] = useState(false);
  const [error, setError] = useState('');

  async function run(action: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setEnding(true);
    setError('');
    try {
      await action();
    } finally {
      pending.current = false;
      setEnding(false);
    }
  }

  function check(onEmpty: () => void) {
    return run(async () => {
      const result = await service.getActiveSession();
      if (!result.ok) {
        setError('Couldn’t check the workout. Try again.');
      } else if (result.session?.id !== sessionId) {
        setError('This workout is no longer active.');
      } else if (hasRecordedSets(result.session)) {
        setError('A workout with recorded sets can’t be discarded.');
      } else {
        onEmpty();
      }
    });
  }

  function discard() {
    return run(async () => {
      const result = await service.discardSession(sessionId);
      setCanRetry(!result.ok && result.code === 'storage-failure');
      if (result.ok) {
        setDiscarded(true);
      } else {
        setError(result.code === 'recorded-sets-conflict'
          ? 'A workout with recorded sets can’t be discarded.'
          : 'Couldn’t discard the workout.');
      }
    });
  }

  return { check, discard, ending, discarded, canRetry, error };
}

export function useWorkoutElapsedTime(startedAt: string) {
  const [now, setNow] = useState(Date.now);
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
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
