import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { SessionExercise, SessionSet, WorkoutSession } from '../models/workout';
import { useTheme } from '../viewmodels/theme';
import { sessionSummary, useSessionsViewModel, useSessionViewModel } from '../viewmodels/workouts';
import { exerciseEquipmentText } from './exercise-summary';
import { ExerciseThumbnail } from './exercise-thumbnail';
import { SetTraceRow } from './set-trace';
import { workoutTargetLabel } from './target-percentage';
import { Card, Copy, LinkCard, Resource, RuledList, Screen } from './ui';

export function WorkoutsScreen() {
  const model = useSessionsViewModel();
  return (
    <Screen>
      <Copy kind="title">Workout history</Copy>
      <Resource {...model}>
        {(sessions) =>
          sessions.length ? (
            <WorkoutHistoryList sessions={sessions} />
          ) : (
            <Card>
              <Copy>No workouts yet.</Copy>
            </Card>
          )
        }
      </Resource>
    </Screen>
  );
}

export function WorkoutHistoryList({ sessions }: { sessions: readonly WorkoutSession[] }) {
  const router = useRouter();
  return (
    <RuledList>
      {sessions.map((session) => (
        <LinkCard
          key={session.id}
          title={session.title}
          subtitle={sessionSummary(session)}
          onPress={() => router.navigate(
            { pathname: '/workouts/[id]', params: { id: session.id } },
            { withAnchor: true },
          )}
        />
      ))}
    </RuledList>
  );
}

export function WorkoutDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const model = useSessionViewModel(id);
  return (
    <Screen>
      <Resource {...model}>
        {(session) =>
          session ? (
            <RecordedWorkout session={session} />
          ) : (
            <Card>
              <Copy>This workout couldn’t be found.</Copy>
            </Card>
          )
        }
      </Resource>
    </Screen>
  );
}

type RecordedSet = Extract<SessionSet, { actualReps: number }>;

function RecordedWorkout({ session }: { session: WorkoutSession }) {
  const exercises = session.exercises.flatMap((exercise) => {
    const sets = exercise.sets.filter(set => set.actualReps !== null);
    return sets.length ? [{ exercise, sets }] : [];
  });
  return <>
    <Copy kind="title">{session.title}</Copy>
    <Copy kind="muted">{sessionSummary(session)}</Copy>
    {exercises.length ? exercises.map(({ exercise, sets }) => (
      <SessionExerciseCard key={exercise.id} exercise={exercise} sets={sets} />
    )) : <Card><Copy>No sets were recorded.</Copy></Card>}
  </>;
}

function SessionExerciseCard({ exercise, sets }: { exercise: SessionExercise; sets: readonly RecordedSet[] }) {
  const [expanded, setExpanded] = useState(false);
  const { colors } = useTheme();
  const count = `${sets.length} ${sets.length === 1 ? 'set' : 'sets'}`;
  const equipment = exerciseEquipmentText(exercise);
  return (
    <Card>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${exercise.name}, ${count}, ${equipment}`}
        accessibilityState={{ expanded }}
        onPress={() => setExpanded((value) => !value)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 }}
      >
        <ExerciseThumbnail images={exercise.images} />
        <View style={{ flex: 1, gap: 6 }}>
          <Copy kind="heading">{exercise.name}</Copy>
          <Copy kind="muted">{count}</Copy>
          <Copy kind="muted">{equipment}</Copy>
        </View>
        <Ionicons
          name={expanded ? 'chevron-up' : 'chevron-down'}
          size={22}
          color={colors.text}
          accessible={false}
        />
      </Pressable>
      {expanded ? (
        <View>
          {sets.map((set, index) => <SessionSetRow key={set.setNumber} set={set}
            connectAbove={index > 0} connectBelow={index < sets.length - 1} />)}
        </View>
      ) : null}
    </Card>
  );
}

function SessionSetRow({ set, connectAbove, connectBelow }: { set: RecordedSet; connectAbove: boolean; connectBelow: boolean }) {
  const target = workoutTargetLabel(set);
  const recorded = `${set.actualReps} reps × ${set.actualWeight} lb`;
  const attempted = set.actualReps === 0;
  return (
    <SetTraceRow number={set.setNumber} connectAbove={connectAbove} connectBelow={connectBelow}
      accessibilityLabel={`Set ${set.setNumber}. Target: ${target}. Recorded: ${attempted ? 'Attempted, ' : ''}${recorded}.`}>
      <View style={styles.setValues}>
        <View style={styles.setValue}>
          <Copy kind="label">Target</Copy>
          <Copy kind="value">{target}</Copy>
        </View>
        <View style={styles.setValue}>
          <Copy kind="label">Recorded</Copy>
          <Copy kind="value">{recorded}</Copy>
          {attempted ? <Copy kind="label">Attempted</Copy> : null}
        </View>
      </View>
    </SetTraceRow>
  );
}

const styles = StyleSheet.create({
  setValues: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  setValue: { flexGrow: 1, flexShrink: 1, flexBasis: 112, gap: 4 },
});
