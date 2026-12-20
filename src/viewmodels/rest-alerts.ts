import { useEffect, useRef, useState } from 'react';
import { useRouter, usePathname } from 'expo-router';
import { AppState } from 'react-native';
import { notificationId, type RestAlerts, type RestDestination } from '../services/rest-alerts';
import { useRestPreferences } from './rest-preferences';
import { useWorkouts } from './workout-provider';

export function RestAlertSync({ alerts }: { alerts: RestAlerts }) {
  const { preferences, preciseAlerts, setNotificationDenied } = useRestPreferences();
  const { service, logging: { rest: { active, expired, control, recoveryComplete } } } = useWorkouts();
  const router = useRouter();
  const path = usePathname();
  const [opened, setOpened] = useState<{ id: string; destination?: RestDestination } | null>(null);
  useEffect(() => alerts.onOpen((id, destination) => setOpened({ id, destination })), [alerts]);

  // Cold launches may deliver the response before SQLite and the initial redirect finish.
  useEffect(() => {
    if (!opened || !recoveryComplete || path === '/') return;
    if (active?.id === opened.id) return;
    // A delivered alert can outlive both the expired countdown and the process.
    const target = expired ?? opened.destination;
    if (!target || (expired && opened.id !== expired.id) || active) {
      setOpened(null);
      return;
    }
    let current = true;
    void service.getActiveSession().then(result => {
      if (!current) return;
      setOpened(null);
      const session = result.ok && result.session;
      if (!session || session.id !== target.sessionId) return;
      const exercise = session.exercises.find(item => item.id === target.sessionExerciseId);
      if (!exercise?.sets.some(set => set.actualReps === null)) return;
      if (!exercise.sets.some(set => set.setNumber === target.setNumber && set.actualReps !== null)) return;
      router.navigate({ pathname: '/templates/active-exercise', params: { sessionId: session.id, exerciseId: exercise.id, afterSet: String(target.setNumber) } });
    }).catch(() => { if (current) setOpened(null); });
    return () => { current = false; };
  }, [active, expired, opened, path, recoveryComplete, router, service]);

  useEffect(() => alerts.live?.onAction(control), [alerts, control]);

  const previous = useRef(active);
  const hasRest = useRef(false);
  const scheduled = useRef<string | null>(null);
  const pending = useRef(Promise.resolve());

  useEffect(() => {
    const prior = previous.current;
    previous.current = active;
    if (!prior || !expired || prior.id !== expired.id || active) return;
    const elapsed = Date.now() - expired.deadline;
    // Only a foreground expiry produces an in-app cue. Recovery never replays one.
    if (AppState.currentState !== 'background' && AppState.currentState !== 'inactive' &&
      elapsed >= 0 && elapsed < 1000) alerts.feedback(preferences);
  }, [active, expired, alerts, preferences]);

  useEffect(() => {
    let current = true;
    // Initial null is provisional until SQLite has restored a running or expired rest.
    if (active || expired) hasRest.current = true;
    if (!hasRest.current) return;
    // Finish earlier native writes before scheduling their replacements.
    pending.current = pending.current.then(async () => {
      if (!current) return;
      if (scheduled.current) {
        if (expired?.id !== scheduled.current || AppState.currentState === 'active') {
          await alerts.cancel(scheduled.current);
        }
        scheduled.current = null;
      }
      if (!active) {
        await alerts.live?.publish(null);
        return;
      }
      if (preferences.notifications) {
        const granted = await alerts.requestPermission(preferences).catch(() => false);
        if (current) setNotificationDenied(!granted);
        if (current && granted && active.deadline > Date.now()) {
          scheduled.current = active.id;
          await alerts.schedule(active, preferences);
        }
      }
      if (!current || !alerts.live) return;
      const result = await service.getActiveSession();
      if (!current || !result.ok || result.session?.id !== active.sessionId || Date.now() >= active.deadline) return;
      const exercise = result.session.exercises.find(item => item.id === active.sessionExerciseId);
      const remaining = exercise?.sets.filter(set => set.actualReps === null);
      const next = remaining?.find(set => set.setNumber > active.setNumber) ?? remaining?.[0];
      await alerts.live.publish(exercise && next ? {
        ...active, notificationId: notificationId(active.id), exerciseName: exercise.name,
        nextSetNumber: next.setNumber, targetReps: next.targetReps, targetWeight: next.targetWeight,
      } : null);
    }).catch(() => {});
    return () => { current = false; };
  }, [active, expired, preferences, preciseAlerts, alerts, service, setNotificationDenied]);
  return null;
}
