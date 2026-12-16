import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { SessionSetInput } from '../services/workout-service';
import { maxRestSeconds, restStepSeconds } from '../services/rest-preference-store';
import { useRestDuration } from './rest-preferences';

export interface RestTimer {
  id: string;
  sessionId: string;
  sessionExerciseId: string;
  setNumber: number;
  durationSeconds: number;
  deadline: number;
}

export type RestAction = 'shorten' | 'extend' | 'skip';

export function applyRestAction(rest: RestTimer, action: RestAction, now: number): RestTimer | null {
  if (action === 'skip' || now >= rest.deadline) return null;
  const step = restStepSeconds * 1000;
  const deadline = action === 'extend'
    ? Math.min(rest.deadline + step, now + maxRestSeconds * 1000)
    : rest.deadline - step;
  if (deadline <= now) return null;
  // Keep the start instant fixed so the ring reflects the adjusted interval.
  const durationSeconds = rest.durationSeconds + (deadline - rest.deadline) / 1000;
  return { ...rest, deadline, durationSeconds };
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

  function control(id: string, action: RestAction) {
    const now = Date.now();
    setActive(current => current?.id === id ? applyRestAction(current, action, now) : current);
  }

  function endSession(sessionId: string) {
    setActive(current => current?.sessionId === sessionId ? null : current);
  }

  return { active, recorded, cleared, control, endSession };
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
