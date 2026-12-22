import { useEffect, useRef, useState } from 'react';
import { useRouter, usePathname } from 'expo-router';
import { AppState, Platform } from 'react-native';
import { notificationId, type RestAlerts, type RestDestination } from '../services/rest-alerts';
import { useRestPreferences } from './rest-preferences';
import { nextUncheckedIndex } from '../models/rest-timer';
import { useTheme } from './theme';
import { useWorkouts } from './workout-provider';

function useNotificationNavigation(alerts: RestAlerts) {
  const { service, logging: { rest: { active, expired, recoveryComplete } } } = useWorkouts();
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
}

function useLiveCountdown(alerts: RestAlerts, androidGranted: boolean) {
  const { service, logging: { rest: { active, expired, control, clock, targetRevision, recoveryComplete } } } = useWorkouts();
  const pending = useRef(Promise.resolve());
  const live = alerts.live;
  const { colors, ready } = useTheme();
  useEffect(() => live?.onAction(control), [live, control]);

  useEffect(() => {
    if (!live || (active && !ready)) return;
    // Do not remove a native countdown while SQLite is still loading.
    if (!active && !expired && !recoveryComplete) return;
    let current = true;
    pending.current = pending.current.then(async () => {
      if (!current) return;
      if (!active) {
        await live.publish(null);
        return;
      }
      const result = await service.getActiveSession();
      if (!current || !result.ok) return;
      const session = result.session;
      const exercise = session?.id === active.sessionId
        ? session.exercises.find(item => item.id === active.sessionExerciseId) : undefined;
      const sets = exercise?.sets ?? [];
      const next = sets[nextUncheckedIndex(sets, active.setNumber, index => sets[index].actualReps !== null)];
      await live.publish(exercise && next && clock() < active.deadline ? {
        ...active, notificationId: notificationId(active.id), exerciseName: exercise.name,
        backgroundColor: colors.background, textColor: colors.text,
        completedSets: sets.filter(set => set.actualReps !== null).length, totalSets: sets.length,
        nextSetNumber: next.setNumber, targetReps: next.targetReps, targetWeight: next.targetWeight,
      } : null, clock);
    }).catch(() => {
      // The app countdown remains usable when system surfaces are unavailable.
    });
    return () => { current = false; };
  }, [active, expired, live, service, clock, targetRevision, recoveryComplete, androidGranted, colors, ready]);
}

export function RestAlertSync({ alerts }: { alerts: RestAlerts }) {
  useNotificationNavigation(alerts);
  const [androidGranted, setAndroidGranted] = useState(false);
  useLiveCountdown(alerts, androidGranted);
  const { preferences, preciseAlerts, notificationDenied, setNotificationDenied } = useRestPreferences();
  const { logging: { rest: { active, expired, clock, cancelOnLaunch } } } = useWorkouts();
  const [permissionRevision, setPermissionRevision] = useState(0);
  useEffect(() => {
    if (!active || !preferences.notifications || !notificationDenied) return;
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active' && active.deadline > clock()) setPermissionRevision(value => value + 1);
    });
    return () => subscription.remove();
  }, [active, preferences.notifications, notificationDenied, clock]);

  const previous = useRef(active);
  const scheduled = useRef(new Set<string>());
  useEffect(() => {
    if (cancelOnLaunch) scheduled.current.add(cancelOnLaunch);
  }, [cancelOnLaunch]);
  const pending = useRef(Promise.resolve());

  useEffect(() => {
    const prior = previous.current;
    previous.current = active;
    if (!prior || !expired || prior.id !== expired.id || active) return;
    const elapsed = clock() - expired.deadline;
    // Only a foreground expiry produces an in-app cue. Recovery never replays one.
    if (AppState.currentState !== 'background' && AppState.currentState !== 'inactive' &&
      elapsed >= 0 && elapsed < 1000) alerts.feedback(preferences);
  }, [active, expired, alerts, preferences, clock]);

  useEffect(() => {
    let current = true;
    // Serialize notification changes separately so permission dialogs and
    // failed writes cannot hold up live controls or their cleanup.
    pending.current = pending.current.then(async () => {
      if (!current) return;
      for (const id of scheduled.current) {
        if (cancelOnLaunch === id || expired?.id !== id || AppState.currentState === 'active') {
          try {
            await alerts.cancel(id);
          } catch {
            // Keep the identifier for the next sync if the retry also fails.
            try { await alerts.cancel(id); } catch { continue; }
          }
        }
        scheduled.current.delete(id);
      }
      if (!current || !active || !preferences.notifications) return;
      const granted = await alerts.requestPermission(preferences).catch(() => false);
      if (current) {
        setNotificationDenied(!granted);
        // The first ongoing notification may have been hidden during the prompt.
        if (Platform.OS === 'android') setAndroidGranted(granted);
      }
      if (current && granted && active.deadline > clock()) {
        // The device may accept a request even if its response is lost.
        scheduled.current.add(active.id);
        await alerts.schedule(active, preferences);
      }
    }).catch(() => {
      // Foreground feedback and live controls do not depend on notification delivery.
    });
    return () => { current = false; };
  }, [active, expired, preferences, preciseAlerts, permissionRevision, alerts, setNotificationDenied, clock, cancelOnLaunch]);
  return null;
}
