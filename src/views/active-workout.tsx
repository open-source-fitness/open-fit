import { nextUncheckedIndex } from '../models/rest-timer';
import { Stack, useIsFocused, useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentProps } from 'react';
import { Alert, Animated, Easing, Keyboard, StyleSheet, View } from 'react-native';
import type { ActiveWorkoutSession, SessionExercise } from '../models/workout';
import { useActiveWorkout, useEndWorkout } from '../viewmodels/active-workout';
import { useWorkouts } from '../viewmodels/workout-provider';
import { CatalogExerciseImages } from './catalog-exercise-images';
import { ExerciseTrace, ExerciseTraceLink } from './exercise-trace';
import { WorkoutInstructions } from './workout-instructions';
import { WorkoutSetRow } from './workout-set-rows';
import { Button, Card, Copy, FormError, Resource, RuledList, Screen } from './ui';
import { useReduceMotion } from './use-reduce-motion';
import { CompactRest, RestCountdown } from './rest-countdown';
import { WorkoutClock } from './workout-clock';

type SetSlide = {
  direction: 1 | -1;
  outgoing: Pick<ComponentProps<typeof WorkoutSetRow>, 'set' | 'exerciseSetCount' | 'row'>;
};

function RestRecoveryWarning() {
  const { logging } = useWorkouts();
  return logging.rest.recoveryError
    ? <FormError message="Rest timer changes may not survive a restart. You can keep logging." />
    : null;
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
  const { logging } = useWorkouts();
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

  function openExercise(exerciseId: string) {
    router.push({ pathname: '/templates/active-exercise', params: { sessionId: session.id, exerciseId } });
  }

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
    <Stack.Screen options={{
      gestureEnabled: !model.ending, headerBackVisible: !model.ending,
      headerRight: () => <WorkoutClock startedAt={session.startedAt} focused={focused} />,
    }} />
    <Copy kind="title">{session.title}</Copy>
    <RestRecoveryWarning />
    {focused && <CompactRest session={session} expand={openExercise} disabled={endingOrFinished || retryingCompletion} />}
    <ExerciseTrace>
      {session.exercises.map((exercise, index) => {
        const recorded = exercise.sets.filter(set => logging.setRow(session.id, exercise.id, set).checked).length;
        return <ExerciseTraceLink key={exercise.id} exercise={exercise}
          connectAbove={index > 0} connectBelow={index < session.exercises.length - 1}
          description={`${recorded} of ${exercise.sets.length} ${exercise.sets.length === 1 ? 'set' : 'sets'} recorded`}
          disabled={endingOrFinished || retryingCompletion}
          onPress={() => openExercise(exercise.id)} />;
      })}
    </ExerciseTrace>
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
  const resource = useActiveWorkout(sessionId);
  return <Screen>
    <Resource {...resource}>{session => {
      const exercise = session?.exercises.find(item => item.id === exerciseId);
      return session && exercise
        ? <ActiveExercise key={exercise.id} session={session} exercise={exercise} />
        : <WorkoutUnavailable />;
    }}</Resource>
  </Screen>;
}

function ActiveExercise({ session, exercise }: { session: ActiveWorkoutSession; exercise: SessionExercise }) {
  const router = useRouter();
  const focused = useIsFocused();
  const { logging } = useWorkouts();
  const { afterSet } = useLocalSearchParams<{ afterSet?: string }>();
  const { sets } = exercise;
  const rows = sets.map(set => logging.setRow(session.id, exercise.id, set));
  const [{ position, slide }, setSelection] = useState<{ position: number; slide: SetSlide | null }>(() => {
    const { expired } = logging.rest;
    const previousSet = expired?.sessionId === session.id && expired.sessionExerciseId === exercise.id
      ? expired.setNumber : Number(afterSet);
    const unrecorded = Number.isInteger(previousSet) ? nextUnchecked(previousSet) : rows.findIndex(row => !row.checked);
    return { position: unrecorded >= 0 ? unrecorded : Math.max(0, sets.length - 1), slide: null };
  });
  const active = logging.rest.active;
  const rest = active?.sessionId === session.id && active.sessionExerciseId === exercise.id ? active : null;
  const [banner, setBanner] = useState<{ id: string; reopening: boolean } | null>(null);
  // Only a tap on this exercise's banner should animate the next mount.
  useEffect(() => {
    if (!focused && banner?.reopening) setBanner(null);
  }, [focused, banner]);
  const previousRest = useRef(rest);
  function nextUnchecked(after: number) {
    return nextUncheckedIndex(sets, after, index => rows[index].checked);
  }
  useLayoutEffect(() => {
    const previous = previousRest.current;
    previousRest.current = rest;
    if (!focused || !previous || active) return;
    // Clearing the triggering set keeps that set open for correction.
    const origin = sets.findIndex(set => set.setNumber === previous.setNumber);
    if (!rows[origin]?.checked) return;
    const next = nextUnchecked(previous.setNumber);
    if (next >= 0) setSelection({ position: next, slide: null });
  }, [focused, rest, active, rows, sets]);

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
  const row = rows[position];
  const allChecked = rows.length > 0 && rows.every(item => item.checked);
  // Retain only the outgoing view. The session timer and its alerts end immediately.
  const expanded = focused && rest && !allChecked && (banner?.id !== rest.id || banner.reopening) ? rest : null;
  const [outgoing, setOutgoing] = useState<typeof rest>(null);
  const finishExit = useCallback(() => setOutgoing(null), []);
  useLayoutEffect(() => {
    if (reduceMotion || !focused || allChecked) setOutgoing(null);
    else if (active) setOutgoing(expanded);
  }, [active, expanded, focused, allChecked, reduceMotion]);
  const dial = expanded ?? (!active && focused && !allChecked && !reduceMotion ? outgoing : null);
  const allRecorded = allChecked && rows.every(item => !item.pending && !item.error);
  const hadUnrecordedSets = useRef(!allChecked);
  const setControlsDisabled = logging.endingWorkout;
  useEffect(() => {
    if (!allChecked) hadUnrecordedSets.current = true;
    if (!focused || !allRecorded || !hadUnrecordedSets.current) return;
    hadUnrecordedSets.current = false;
    router.dismissTo({ pathname: '/templates/active-workout', params: { sessionId: session.id } });
  }, [allChecked, allRecorded, focused, router, session.id]);

  function moveTo(next: number) {
    if (!current || !row || setControlsDisabled || next === position || next < 0 || next >= sets.length) return;
    void row.correct();
    Keyboard.dismiss();
    setSelection({ position: next, slide: !reduceMotion && panelWidth > 0 ? {
      direction: next > position ? 1 : -1,
      outgoing: { set: current, exerciseSetCount: sets.length, row },
    } : null });
  }

  return <>
    <Stack.Screen options={{
      title: exercise.name,
      headerRight: () => <WorkoutClock startedAt={session.startedAt} focused={focused} />,
    }} />
    <RestRecoveryWarning />
    {dial
      ? <RestCountdown key={dial.id} rest={dial} reduceMotion={reduceMotion}
          onExit={expanded ? undefined : finishExit}
          reopening={banner?.id === dial.id && banner.reopening}
          collapse={() => setBanner({ id: dial.id, reopening: false })} />
      : current && row ? <>
      {focused && <CompactRest session={session} disabled={setControlsDisabled} expand={exerciseId => {
        if (exerciseId === exercise.id && rest) setBanner({ id: rest.id, reopening: true });
        else router.replace({ pathname: '/templates/active-exercise', params: { sessionId: session.id, exerciseId } });
      }} />}
      <Copy kind="title">{exercise.name}</Copy>
      <View accessibilityLiveRegion="polite">
        <Copy kind="muted">Exercise set {position + 1} of {sets.length}</Copy>
      </View>
      {exercise.images ? <CatalogExerciseImages key={exercise.id}
        images={exercise.images} name={exercise.name} maxImageSize={192} controls="carousel" /> : null}
      <View testID="workout-set-viewport" style={styles.setViewport}
        onLayout={({ nativeEvent }) => setPanelWidth(nativeEvent.layout.width)}>
        <Animated.View style={{ transform: [{ translateX: setOffset }] }}>
          <RuledList>
            <WorkoutSetRow key={position} set={current} exerciseSetCount={sets.length} row={row}
              disabled={setControlsDisabled}
              onRecorded={() => {
                if (!focused || allRecorded) return;
                const nextUnrecorded = rows.findIndex((item, index) => index > position && !item.checked);
                if (nextUnrecorded >= 0) moveTo(nextUnrecorded);
              }} />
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
      <WorkoutInstructions instructions={exercise.instructions} />
    </> : <Copy>This exercise has no sets.</Copy>}
  </>;
}

const styles = StyleSheet.create({
  setViewport: { overflow: 'hidden' },
  outgoingPanel: { position: 'absolute', top: 0, left: 0, right: 0 },
  navigation: { flexDirection: 'row', gap: 8 },
  navigationButton: { flex: 1 },
});
