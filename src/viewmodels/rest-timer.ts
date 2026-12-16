import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { SessionSetInput } from '../services/workout-service';
import { useRestDuration } from './rest-preferences';

export interface RestTimer {
  id: string;
  sessionId: string;
  sessionExerciseId: string;
  setNumber: number;
  durationSeconds: number;
  deadline: number;
}

export function useRestTimer() {
  const duration = useRestDuration();
  const latestDuration = useRef(duration);
  const [active, setActive] = useState<RestTimer | null>(null);

  useLayoutEffect(() => {
    latestDuration.current = duration;
    if (duration === null) setActive(null);
  }, [duration]);

  useEffect(() => {
    if (!active) return;
    function expire() {
      setActive(current => current === active ? null : current);
    }
    const timeout = setTimeout(expire, Math.max(0, active.deadline - Date.now()));
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active' && Date.now() >= active.deadline) expire();
    });
    return () => {
      clearTimeout(timeout);
      subscription.remove();
    };
  }, [active]);

  function recorded(input: SessionSetInput, hasRemaining: boolean) {
    const durationSeconds = latestDuration.current;
    if (!durationSeconds || !hasRemaining) {
      setActive(null);
      return;
    }
    const { sessionId, sessionExerciseId, setNumber, operationId } = input;
    const deadline = Date.now() + durationSeconds * 1000;
    setActive(current => current?.id === operationId ? current : {
      id: operationId, sessionId, sessionExerciseId, setNumber, durationSeconds, deadline,
    });
  }

  function cleared(input: SessionSetInput) {
    setActive(current => current?.sessionId === input.sessionId
      && current.sessionExerciseId === input.sessionExerciseId && current.setNumber === input.setNumber
      ? null : current);
  }

  return { active, recorded, cleared };
}

export function useRemainingSeconds(deadline: number) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let tick: ReturnType<typeof setTimeout>;
    function refresh() {
      clearTimeout(tick);
      const time = Date.now();
      setNow(time);
      const remaining = deadline - time;
      if (remaining > 0) tick = setTimeout(refresh, remaining % 1000 || 1000);
    }
    refresh();
    const subscription = AppState.addEventListener('change', refresh);
    return () => {
      clearTimeout(tick);
      subscription.remove();
    };
  }, [deadline]);
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}
