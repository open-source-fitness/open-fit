import { Stack, useIsFocused, useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { Alert, View } from 'react-native';
import type { ActiveWorkoutSession } from '../models/workout';
import { useActiveWorkout, useEndWorkout, useWorkoutElapsedTime } from '../viewmodels/active-workout';
import { WorkoutSetRows } from './workout-set-rows';
import { Button, Card, Copy, FormError, LinkCard, Resource, RuledList, Screen } from './ui';
import { WorkoutClock } from './workout-clock';

function WorkoutTimer({ startedAt }: { startedAt: string }) {
  const elapsed = useWorkoutElapsedTime(startedAt, useIsFocused());
  return <View accessible accessibilityLabel={elapsed.label} style={{ alignSelf: 'center' }}>
    <Copy kind="value">{elapsed.clock}</Copy>
  </View>;
}

function WorkoutUnavailable() {
  const router = useRouter();
  return <Card>
    <Copy>This active workout couldn’t be found.</Copy>
    <Button label="Open templates" onPress={() => router.dismissTo('/templates')} />
  </Card>;
}

export function ActiveWorkoutScreen() {
  const { sessionId = '' } = useLocalSearchParams<{ sessionId?: string }>();
  const resource = useActiveWorkout(sessionId);
  return <Screen>
    <Resource {...resource}>{session => session
      ? <ActiveWorkout key={session.id} session={session} />
      : <WorkoutUnavailable />}</Resource>
  </Screen>;
}

function ActiveWorkout({ session }: { session: ActiveWorkoutSession }) {
  const router = useRouter();
  const focused = useIsFocused();
  const model = useEndWorkout(session.id);
  const retryingCompletion = model.retryAction === 'complete';
  const completionLabel = retryingCompletion ? 'Retry completion' : 'Complete workout';
  const endingOrFinished = model.ending || model.finished !== null;
  usePreventRemove(model.ending, () => {});
  useEffect(() => {
    if (!model.finished || !focused) return;
    router.dismissTo('/templates');
    if (model.finished === 'completed') {
      router.navigate({ pathname: '/workouts/[id]', params: { id: session.id } });
    }
  }, [model.finished, focused, router, session.id]);

  function showEmptyWorkoutPrompt() {
    Alert.alert('No recorded sets', 'Discard this workout or keep logging.', [
      { text: 'Keep logging', style: 'cancel' },
      { text: 'Discard workout', style: 'destructive', onPress: () => void model.discard() },
    ]);
  }

  function complete(choice?: 'retry' | 'saved') {
    void model.complete(showEmptyWorkoutPrompt, choice);
  }

  return <>
    <Stack.Screen options={{ gestureEnabled: !model.ending, headerBackVisible: !model.ending }} />
    <WorkoutTimer startedAt={session.startedAt} />
    <Copy kind="title">{session.title}</Copy>
    <RuledList>
      {session.exercises.map(exercise => (
        <LinkCard key={exercise.id} title={exercise.name}
          detail={`${exercise.sets.length} ${exercise.sets.length === 1 ? 'set' : 'sets'}`}
          disabled={endingOrFinished || retryingCompletion}
          onPress={() => router.push({
            pathname: '/templates/active-exercise', params: { sessionId: session.id, exerciseId: exercise.id },
          })} />
      ))}
    </RuledList>
    <View style={{ alignSelf: 'flex-start' }}>
      <Button label="Templates" disabled={model.ending} onPress={() => router.dismissTo('/templates')} />
    </View>
    <FormError message={model.error} />
    {model.failedSets && <>
      <FormError message="Some sets couldn’t be saved. Retry or complete the workout using the last saved values." />
      {model.failedSets.canRetry &&
        <Button label="Retry failed sets" onPress={() => complete('retry')} disabled={model.ending} />}
      <Button label="Use last saved values" onPress={() => complete('saved')} disabled={model.ending} />
    </>}
    {model.retryAction === 'discard'
      ? <Button label="Retry discard" variant="danger" disabled={model.ending} onPress={() => void model.discard()} />
      : <Button label={completionLabel}
          variant="primary" disabled={endingOrFinished}
          onPress={() => complete(retryingCompletion ? 'saved' : undefined)} />}
  </>;
}

export function ActiveExerciseScreen() {
  const { sessionId = '', exerciseId } = useLocalSearchParams<{ sessionId?: string; exerciseId?: string }>();
  const focused = useIsFocused();
  const resource = useActiveWorkout(sessionId);
  return <Screen>
    <Resource {...resource}>{session => {
      const exercise = session?.exercises.find(({ id }) => id === exerciseId);
      if (!session || !exercise) return <WorkoutUnavailable />;
      return <>
        <Stack.Screen options={{
          title: exercise.name,
          headerRight: () => <WorkoutClock startedAt={session.startedAt} focused={focused} />,
        }} />
        <Copy kind="title">{exercise.name}</Copy>
        <WorkoutSetRows sessionId={session.id} exercise={exercise} />
      </>;
    }}</Resource>
  </Screen>;
}
