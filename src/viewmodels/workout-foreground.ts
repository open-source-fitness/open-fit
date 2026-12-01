import { useNavigationContainerRef, usePathname, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useWorkouts } from './workout-provider';

export function useResumeWorkoutOnForeground() {
  const { service } = useWorkouts();
  const navigation = useNavigationContainerRef();
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    let previous = AppState.currentState;
    let transition = 0;
    const alreadyInWorkout = pathname === '/templates/active-workout' || pathname === '/templates/active-exercise';

    const subscription = AppState.addEventListener('change', async (next) => {
      if (previous === next) return;
      const returning = next === 'active' && (previous === 'background' || previous === 'inactive');
      previous = next;
      const request = ++transition;
      if (!returning || alreadyInWorkout) return;

      const origin = navigation.getRootState();
      const result = await service.getActiveSession();
      if (request !== transition || navigation.getRootState() !== origin) return;
      if (!result.ok || !result.session) return;

      router.navigate({
        pathname: '/templates/active-workout',
        params: { sessionId: result.session.id },
      });
    });

    return () => {
      transition++;
      subscription.remove();
    };
  }, [navigation, pathname, router, service]);
}
