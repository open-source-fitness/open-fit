import { useIsFocused } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import type { WorkoutSession } from '../models/workout';

const minuteMs = 60_000;

function localDayKey(date: Date) {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

export function recentActivityDays(sessions: readonly WorkoutSession[], today: Date) {
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + index - 6);
    return { date, key: localDayKey(date), isToday: index === 6, sessionIds: [] as string[], durationMs: 0 };
  });
  const byDay = new Map(days.map(day => [day.key, day]));

  for (const session of sessions) {
    if (session.status !== 'completed') continue;
    const end = new Date(session.endedAt);
    const day = byDay.get(localDayKey(end));
    if (!day) continue;
    day.sessionIds.push(session.id);
    const duration = end.getTime() - Date.parse(session.startedAt);
    if (Number.isFinite(duration) && duration > 0) day.durationMs += duration;
  }

  return days.map(({ durationMs, ...day }) => ({
    ...day,
    minutes: day.sessionIds.length ? Math.max(1, Math.round(durationMs / minuteMs)) : null,
  }));
}

export function useActivityDate() {
  const focused = useIsFocused();
  const [today, setToday] = useState(() => new Date(Date.now()));
  useEffect(() => {
    if (!focused) return;
    let timer: ReturnType<typeof setTimeout>;
    function updateDate() {
      clearTimeout(timer);
      const now = new Date(Date.now());
      const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      setToday(now);
      timer = setTimeout(updateDate, tomorrow.getTime() - now.getTime());
    }
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') updateDate();
      else clearTimeout(timer);
    });
    updateDate();
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [focused]);
  return today;
}
