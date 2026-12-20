import type { LiveRestDevice } from '../services/rest-alerts';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { RestAction, RestTimer } from '../models/rest-timer';
import type { SessionSetInput, WorkoutService } from '../services/workout-service';
import { maxRestSeconds, restStepSeconds } from '../services/rest-preference-store';
import { useRestDuration } from './rest-preferences';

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

const systemClock = () => Date.now();

export function useRestTimer(service: WorkoutService, live?: LiveRestDevice, clock = systemClock) {
  const duration = useRestDuration();
  const latestDuration = useRef(duration);
  const [active, setActive] = useState<RestTimer | null>(null);

  // Preserve a navigation hint only in memory when a rest expires off-screen.
  const [expired, setExpired] = useState<RestTimer | null>(null);
  const restored = useRef(false);
  const [recoveryComplete, setRecoveryComplete] = useState(false);
  const [cancelOnLaunch, setCancelOnLaunch] = useState<string | null>(null);
  const [targetRevision, setTargetRevision] = useState(0);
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
    // Retry a transient database failure once, unless a newer recording won the race.
    void service.getRest().catch(() => {
      if (!mounted || restored.current) return null;
      return service.getRest();
    }).then(saved => {
      if (!mounted || restored.current) return;
      restored.current = true;
      setRecoveryComplete(true);
      setRecoveryError(false);
      const actions = live?.takeActions?.(saved?.id) ?? [];
      if (!saved) return;
      const original = saved;
      const deadline = live?.pendingDeadline?.(saved.id);
      if (deadline != null) saved = deadline === 0 ? null : withDeadline(saved, deadline);
      for (const { id, action, timestamp } of actions) {
        if (!saved || id !== saved.id || timestamp >= saved.deadline) continue;
        saved = applyRestAction(saved, action, timestamp);
      }
      if (!duration || !saved || saved.deadline <= clock()) {
        if (duration && saved) setExpired(saved);
        // Android reschedules its own alarm. Buffered iOS taps can leave the old alert pending.
        const staleAlert = deadline == null && original.deadline > clock();
        if (!duration || !saved || staleAlert) setCancelOnLaunch(original.id);
        void persist(original.id, null);
        return;
      }
      if (saved === original) previous.current = saved;
      setActive(saved);
    }).catch(() => {
      if (mounted && !restored.current) setRecoveryError(true);
    });
    return () => { mounted = false; };
  }, [duration, service, persist, live, clock]);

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
      if (deadline > clock()) {
        if (deadline !== timer.deadline) setActive(withDeadline(timer, deadline));
        return;
      }
      if (deadline !== 0) setExpired(withDeadline(timer, deadline));
      setActive(null);
    }
    const timeout = setTimeout(reconcile, Math.max(0, active.deadline - clock()));
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') reconcile();
    });
    return () => {
      clearTimeout(timeout);
      subscription.remove();
    };
  }, [active, live, clock]);

  function recorded(input: SessionSetInput, committed: RestTimer | null) {
    // A later recording may already have replaced this operation in SQLite.
    if (committed && committed.id !== input.operationId) return;
    restored.current = true;
    setRecoveryComplete(true);
    if (committed && !latestDuration.current) {
      void persist(committed.id, null);
      return;
    }
    const elapsed = committed && committed.deadline <= clock() ? committed : null;
    if (elapsed) void persist(elapsed.id, null);
    const next = elapsed ? null : committed;
    if (next && previous.current?.id === next.id) return;
    previous.current = next;
    setExpired(elapsed);
    setActive(next);
  }

  function cleared(input: SessionSetInput) {
    const timer = previous.current;
    if (timer?.sessionId === input.sessionId && timer.sessionExerciseId === input.sessionExerciseId) {
      setTargetRevision(value => value + 1);
    }
    setActive(current => current?.sessionId === input.sessionId
      && current.sessionExerciseId === input.sessionExerciseId && current.setNumber === input.setNumber
      ? null : current);
  }

  const control = useCallback((id: string, action: RestAction) => {
    const now = clock();
    const deadline = live?.pendingDeadline?.(id);
    setActive(current => {
      if (current?.id !== id) return current;
      // Leave an overdue timer for normal expiry and its completion feedback.
      if (deadline == null) return now >= current.deadline ? current : applyRestAction(current, action, now);
      return deadline > now ? withDeadline(current, deadline) : null;
    });
  }, [live, clock]);

  function endSession(sessionId: string) {
    restored.current = true;
    setRecoveryComplete(true);
    setExpired(null);
    setActive(current => current?.sessionId === sessionId ? null : current);
  }

  return { clock, active, expired, recoveryComplete, cancelOnLaunch, targetRevision, recorded, cleared, control, endSession, duration, recoveryError };
}

export function useRemainingSeconds(deadline: number, clock: () => number) {
  const [now, setNow] = useState(clock);
  useEffect(() => {
    let tick: ReturnType<typeof setTimeout>;
    function refresh() {
      clearTimeout(tick);
      const time = clock();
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
  }, [deadline, clock]);
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}
