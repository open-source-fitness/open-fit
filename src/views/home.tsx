import { useNavigation, useRouter } from 'expo-router';
import { useState } from 'react';
import { useActiveWorkout, useStartWorkout } from '../viewmodels/active-workout';
import { useDisplayName } from '../viewmodels/display-name';
import { useSessionsViewModel, useTemplatesViewModel } from '../viewmodels/workouts';
import { Button, Card, Copy, FormError, LinkCard, Resource, RuledList, Screen } from './ui';
import { WorkoutHistoryList } from './workouts';

export function HomeScreen() {
  const router = useRouter();
  const { displayName } = useDisplayName();
  const recentActivity = useSessionsViewModel();
  const active = useActiveWorkout();
  const session = active.state.status === 'ready' ? active.state.data : null;

  return (
    <Screen>
      <Copy kind="title">Hi, {displayName}!</Copy>
      {session ? (
        <Button label="Resume workout" icon="play-outline" variant="primary" onPress={() => router.navigate({
          pathname: '/templates/active-workout',
          params: { sessionId: session.id },
        })} />
      ) : (
        <Button label="Start workout" icon="play-outline" variant="primary" onPress={() => router.push('/home/start-workout')} />
      )}
      <Copy kind="heading">Recent activity</Copy>
      <Resource {...recentActivity}>
        {(sessions) => sessions.length ? (
          <WorkoutHistoryList sessions={[...sessions]
            .sort((first, second) => Date.parse(second.endedAt) - Date.parse(first.endedAt))
            .slice(0, 3)} />
        ) : (
          <Card><Copy>No workouts yet.</Copy></Card>
        )}
      </Resource>
    </Screen>
  );
}

export function WorkoutTemplatePickerScreen() {
  const router = useRouter();
  const navigation = useNavigation();
  const templates = useTemplatesViewModel();
  const workout = useStartWorkout();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  async function startWorkout(templateId: string) {
    if (workout.starting) return;
    setSelectedId(templateId);
    const sessionId = await workout.start(templateId);
    if (!sessionId || !navigation.isFocused()) return;
    router.dismissTo('/home');
    router.navigate({ pathname: '/templates/active-workout', params: { sessionId } });
  }

  return (
    <Screen>
      <Copy kind="title">Choose a template</Copy>
      <FormError message={workout.error} />
      {workout.canRetry && selectedId && (
        <Button label="Retry start" variant="primary" disabled={workout.starting} onPress={() => void startWorkout(selectedId)} />
      )}
      <Resource {...templates}>
        {(items) => items.length ? (
          <RuledList>
            {items.map((template) => (
              <LinkCard
                key={template.id}
                title={template.title}
                subtitle={template.description}
                detail={template.summary}
                disabled={workout.starting}
                onPress={() => void startWorkout(template.id)}
              />
            ))}
          </RuledList>
        ) : (
          <Card>
            <Copy>Create a template to start a workout.</Copy>
            <Button label="Create template" variant="primary" onPress={() => router.navigate('/templates/new')} />
          </Card>
        )}
      </Resource>
    </Screen>
  );
}
