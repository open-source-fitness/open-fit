import { Stack, useIsFocused, useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import { useEffect, useLayoutEffect, useState, type ComponentProps } from 'react';
import { Alert, Animated, Easing, Keyboard, StyleSheet, View } from 'react-native';
import type { ActiveWorkoutSession } from '../models/workout';
import { useActiveWorkout, useEndWorkout } from '../viewmodels/active-workout';
import { useWorkouts } from '../viewmodels/workout-provider';
import { CatalogExerciseImages } from './catalog-exercise-images';
import { WorkoutInstructions } from './workout-instructions';
import { WorkoutSetRow } from './workout-set-rows';
import { Button, Card, Copy, FormError, Resource, RuledList, Screen } from './ui';
import { useReduceMotion } from './use-reduce-motion';
import { WorkoutClock } from './workout-clock';

type SetSlide = {
  direction: 1 | -1;
  outgoing: Pick<ComponentProps<typeof WorkoutSetRow>, 'set' | 'exerciseSetCount' | 'row'>;
};

function WorkoutUnavailable() {
  const router = useRouter();
  return <Card>
    <Copy>This active workout couldn’t be found.</Copy>
    <Button label="Open templates" onPress={() => router.dismissTo('/templates')} />
  </Card>;
}

export function ActiveWorkoutScreen() {
  const { sessionId = '', exerciseId } = useLocalSearchParams<{ sessionId?: string; exerciseId?: string }>();
  const resource = useActiveWorkout(sessionId);
  return <Screen>
    <Resource {...resource}>{session => session && (!exerciseId || session.exercises.some(exercise => exercise.id === exerciseId))
      ? <ActiveWorkout key={session.id} session={session} initialExerciseId={exerciseId} />
      : <WorkoutUnavailable />}</Resource>
  </Screen>;
}

function ActiveWorkout({ session, initialExerciseId }: { session: ActiveWorkoutSession; initialExerciseId?: string }) {
  const router = useRouter();
  const focused = useIsFocused();
  const { logging } = useWorkouts();
  const model = useEndWorkout(session.id);
  const sets = session.exercises.flatMap(exercise => exercise.sets.map(set => ({ exercise, set })));
  const [{ position, slide }, setSelection] = useState<{ position: number; slide: SetSlide | null }>(() => {
    const matchesExercise = ({ exercise }: (typeof sets)[number]) => !initialExerciseId || exercise.id === initialExerciseId;
    const unrecorded = sets.findIndex(item => matchesExercise(item) && item.set.actualReps === null);
    return { position: unrecorded >= 0 ? unrecorded : Math.max(0, sets.findLastIndex(matchesExercise)), slide: null };
  });
  const reduceMotion = useReduceMotion();
  const [panelWidth, setPanelWidth] = useState(0);
  const [setOffset] = useState(() => new Animated.Value(0));
  useLayoutEffect(() => {
    if (!slide || reduceMotion) {
      setOffset.setValue(0);
      if (slide) setSelection(current => ({ ...current, slide: null }));
      return;
    }

    setOffset.setValue(slide.direction * panelWidth);
    const animation = Animated.timing(setOffset, {
      toValue: 0, duration: 430, easing: Easing.inOut(Easing.cubic), useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (finished) setSelection(current => current.slide === slide ? { ...current, slide: null } : current);
    });
    return () => animation.stop();
  }, [panelWidth, reduceMotion, setOffset, slide]);
  const current = sets[position];
  const row = current && logging.setRow(session.id, current.exercise.id, current.set);
  const retryingCompletion = model.retryAction === 'complete';
  const completionLabel = retryingCompletion ? 'Retry completion' : 'Complete workout';
  const endingOrFinished = model.ending || model.finished !== null;
  const setControlsDisabled = endingOrFinished || retryingCompletion;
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
    if (!setControlsDisabled) void row?.correct();
    Keyboard.dismiss();
    void model.complete(showEmptyWorkoutPrompt, choice);
  }

  function moveTo(next: number) {
    if (!current || !row || setControlsDisabled || next === position || next < 0 || next >= sets.length) return;
    void row.correct();
    Keyboard.dismiss();
    setSelection({ position: next, slide: !reduceMotion && panelWidth > 0 ? {
      direction: next > position ? 1 : -1,
      outgoing: { set: current.set, exerciseSetCount: current.exercise.sets.length, row },
    } : null });
  }

  return <>
    <Stack.Screen options={{
      title: session.title,
      gestureEnabled: !model.ending,
      headerBackVisible: !model.ending,
      headerRight: () => <WorkoutClock startedAt={session.startedAt} focused={focused} />,
    }} />
    {current && row ? <>
      <Copy kind="title">{current.exercise.name}</Copy>
      <View accessibilityLiveRegion="polite">
        <Copy kind="muted">Workout set {position + 1} of {sets.length}</Copy>
      </View>
      {current.exercise.images ? <CatalogExerciseImages key={current.exercise.id}
        images={current.exercise.images} name={current.exercise.name} maxImageSize={192} controls="carousel" /> : null}
      <View testID="workout-set-viewport" style={styles.setViewport}
        onLayout={({ nativeEvent }) => setPanelWidth(nativeEvent.layout.width)}>
        <Animated.View style={{ transform: [{ translateX: setOffset }] }}>
          <RuledList>
            <WorkoutSetRow key={position} set={current.set} exerciseSetCount={current.exercise.sets.length} row={row}
              disabled={setControlsDisabled}
              onRecorded={() => { if (focused) moveTo(position + 1); }} />
          </RuledList>
          {slide && !reduceMotion && <View pointerEvents="none" accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[styles.outgoingPanel, { transform: [{ translateX: -slide.direction * panelWidth }] }]}>
            <RuledList>
              <WorkoutSetRow {...slide.outgoing} disabled={setControlsDisabled} preview />
            </RuledList>
          </View>}
        </Animated.View>
      </View>
      <View style={styles.navigation}>
        <View style={styles.navigationButton}>
          <Button label="Previous set" icon="chevron-back" disabled={setControlsDisabled || position === 0}
            onPress={() => moveTo(position - 1)} />
        </View>
        <View style={styles.navigationButton}>
          <Button label="Next set" icon="chevron-forward" disabled={setControlsDisabled || position === sets.length - 1}
            onPress={() => moveTo(position + 1)} />
        </View>
      </View>
      <WorkoutInstructions key={`instructions:${current.exercise.id}`} instructions={current.exercise.instructions} />
    </> : <Copy>This workout has no sets.</Copy>}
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

const styles = StyleSheet.create({
  setViewport: { overflow: 'hidden' },
  outgoingPanel: { position: 'absolute', top: 0, left: 0, right: 0 },
  navigation: { flexDirection: 'row', gap: 8 },
  navigationButton: { flex: 1 },
});
