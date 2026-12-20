import type { LiveRestDevice } from '../services/rest-alerts';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { startRest, type RestTimer } from '../models/rest-timer';
import type { SessionSetInput, WorkoutService } from '../services/workout-service';
import { maxRestSeconds, restStepSeconds } from '../services/rest-preference-store';
import { useRestDuration } from './rest-preferences';

export type RestAction = 'shorten' | 'extend' | 'skip';

function withDeadline(rest: RestTimer, deadline: number): RestTimer {
  // Keep the start instant fixed so the ring reflects the adjusted interval.
  const durationSeconds = rest.durationSeconds + (deadline - rest.deadline) / 1000;
  return { ...rest, deadline, durationSeconds };
}

export function applyRestAction(rest: RestTimer, action: RestAction, now: number): RestTimer | null {
  if (action === 'skip' || now >= rest.deadline) return null;
  const step = restStepSeconds * 1000;
  const deadline = action === 'extend'
    ? Math.min(rest.deadline + step, now + maxRestSeconds * 1000)
    : rest.deadline - step;
  if (deadline <= now) return null;
  return withDeadline(rest, deadline);
}

export function useRestTimer(service: WorkoutService, live?: LiveRestDevice) {
  const duration = useRestDuration();
  const latestDuration = useRef(duration);
  const [active, setActive] = useState<RestTimer | null>(null);

  // Preserve a navigation hint only in memory when a rest expires off-screen.
  const [expired, setExpired] = useState<RestTimer | null>(null);
  const restored = useRef(false);
  const [recoveryComplete, setRecoveryComplete] = useState(false);
  const previous = useRef<RestTimer | null>(null);
  const [recoveryError, setRecoveryError] = useState(false);
  const revision = useRef(0);

  const persist = useCallback(async (id: string, value: RestTimer | null) => {
    // Retry one interrupted write, but never replay it over a newer adjustment.
    const write = ++revision.current;
    try {
      await service.updateRest(id, value);
    } catch {
      if (write !== revision.current) return;
      try {
        await service.updateRest(id, value);
      } catch {
        if (write === revision.current) setRecoveryError(true);
        return;
      }
    }
    if (write === revision.current) setRecoveryError(false);
  }, [service]);

  useEffect(() => {
    if (duration === undefined || restored.current) return;
    let mounted = true;
    void service.getRest().then(saved => {
      if (!mounted || restored.current) return;
      restored.current = true;
      setRecoveryComplete(true);
      if (!saved) return;
      const deadline = live?.pendingDeadline?.(saved.id);
      if (deadline != null) saved = withDeadline(saved, deadline);
      if (!duration || saved.deadline <= Date.now()) {
        if (duration) setExpired(saved);
        void persist(saved.id, null);
        return;
      }
      if (deadline == null) previous.current = saved;
      setActive(saved);
    }).catch(() => {
      if (mounted && !restored.current) setRecoveryError(true);
    });
    return () => { mounted = false; };
  }, [duration, service, persist, live]);

  useEffect(() => {
    const prior = previous.current;
    previous.current = active;
    if (prior === active) return;
    if (active) void persist(active.id, active);
    else if (prior) void persist(prior.id, null);
  }, [active, persist]);

  useLayoutEffect(() => {
    latestDuration.current = duration;
    if (duration === null) setActive(null);
  }, [duration]);

  useEffect(() => {
    if (!active) return;
    const timer = active;
    function reconcile() {
      if (previous.current !== timer) return;
      const deadline = live?.pendingDeadline?.(timer.id) ?? timer.deadline;
      if (deadline > Date.now()) {
        if (deadline !== timer.deadline) setActive(withDeadline(timer, deadline));
        return;
      }
      if (deadline !== 0) setExpired(withDeadline(timer, deadline));
      setActive(null);
    }
    const timeout = setTimeout(reconcile, Math.max(0, active.deadline - Date.now()));
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') reconcile();
    });
    return () => {
      clearTimeout(timeout);
      subscription.remove();
    };
  }, [active, live]);

  function recorded(input: SessionSetInput, hasRemaining: boolean) {
    restored.current = true;
    setRecoveryComplete(true);
    setExpired(null);
    const durationSeconds = latestDuration.current;
    if (!durationSeconds || !hasRemaining) {
      setActive(null);
      return;
    }
    const rest = startRest(input, durationSeconds, Date.now());
    setActive(current => current?.id === rest.id ? current : rest);
  }

  function cleared(input: SessionSetInput) {
    setActive(current => current?.sessionId === input.sessionId
      && current.sessionExerciseId === input.sessionExerciseId && current.setNumber === input.setNumber
      ? null : current);
  }

  const control = useCallback((id: string, action: RestAction) => {
    const now = Date.now();
    const deadline = live?.pendingDeadline?.(id);
    setActive(current => {
      if (current?.id !== id) return current;
      if (deadline == null) return applyRestAction(current, action, now);
      return deadline > now ? withDeadline(current, deadline) : null;
    });
  }, [live]);

  function endSession(sessionId: string) {
    restored.current = true;
    setRecoveryComplete(true);
    setExpired(null);
    setActive(current => current?.sessionId === sessionId ? null : current);
  }

  return { active, expired, recoveryComplete, recorded, cleared, control, endSession, duration, recoveryError };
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
