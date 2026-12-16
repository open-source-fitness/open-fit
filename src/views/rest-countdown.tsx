import { useKeepAwake } from 'expo-keep-awake';
import { Pressable, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import type { ActiveWorkoutSession, SessionSet } from '../models/workout';
import type { RestTimer } from '../models/rest-timer';
import { useRemainingSeconds } from '../viewmodels/rest-timer';
import { useWorkouts } from '../viewmodels/workout-provider';
import { maxRestSeconds } from '../services/rest-preference-store';
import { useTheme } from '../viewmodels/theme';
import { workoutTargetLabel } from './target-percentage';
import { durationLabel } from './duration-label';
import { Button, Copy } from './ui';

const radius = 112;
const circumference = 2 * Math.PI * radius;

export function CompactRest({ session, expand, disabled = false }: {
  session: ActiveWorkoutSession;
  expand(exerciseId: string): void;
  disabled?: boolean;
}) {
  const { logging } = useWorkouts();
  const rest = logging.rest.active;
  if (!rest || rest.sessionId !== session.id) return null;
  const exercise = session.exercises.find(item => item.id === rest.sessionExerciseId);
  if (!exercise) return null;
  return <RestBanner rest={rest} name={exercise.name} disabled={disabled}
    expand={() => expand(exercise.id)} skip={() => logging.rest.control(rest.id, 'skip')} />;
}

function RestBanner({ rest, name, disabled, expand, skip }: {
  rest: RestTimer;
  name: string;
  disabled: boolean;
  expand(): void;
  skip(): void;
}) {
  const { logging } = useWorkouts();
  const time = durationLabel(useRemainingSeconds(rest.deadline, logging.rest.clock));
  const { colors } = useTheme();
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, backgroundColor: colors.surfaceStrong }}>
    <Pressable style={{ flex: 1, minHeight: 48 }} accessibilityRole="button"
      accessibilityLabel={`${name}, rest ${time}`} accessibilityHint="Open the expanded rest timer"
      disabled={disabled} onPress={expand}>
      <Copy kind="label">{name}</Copy>
      <Copy kind="heading">{time}</Copy>
    </Pressable>
    <Button label="Skip rest" disabled={disabled} onPress={skip} />
  </View>;
}

export function RestCountdown({ rest, upcoming, collapse }: { rest: RestTimer; upcoming: SessionSet; collapse(): void }) {
  useKeepAwake(undefined, { suppressDeactivateWarnings: true });
  const { colors } = useTheme();
  const { logging } = useWorkouts();
  const seconds = useRemainingSeconds(rest.deadline, logging.rest.clock);
  const time = durationLabel(seconds);
  return <View style={{ alignItems: 'center', gap: 16 }}>
    <Copy kind="heading">Rest</Copy>
    <View style={{ width: '100%', maxWidth: 340, aspectRatio: 1, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width="100%" height="100%" viewBox="0 0 240 240" style={{ position: 'absolute' }} accessible={false}>
        <Circle cx={120} cy={120} r={radius} fill="none" stroke={colors.surfaceStrong} strokeWidth={12} />
        <Circle cx={120} cy={120} r={radius} fill="none" stroke={colors.activityRing} strokeWidth={12}
          transform="rotate(-90 120 120)" strokeDasharray={[circumference, circumference]}
          strokeDashoffset={circumference * (1 - Math.min(1, seconds / rest.durationSeconds))} />
      </Svg>
      <Text accessibilityRole="timer" accessibilityLabel={`Rest remaining, ${seconds} seconds`}
        adjustsFontSizeToFit numberOfLines={1} style={{ color: colors.text, fontSize: 64, fontVariant: ['tabular-nums'], maxWidth: '80%' }}>
        {time}
      </Text>
    </View>
    <Copy kind="label">Up next · Set {upcoming.setNumber}</Copy>
    <Copy kind="heading">{workoutTargetLabel(upcoming)}</Copy>
    <View style={{ flexDirection: 'row', gap: 12, flexWrap: 'wrap', justifyContent: 'center' }}>
      <Button label="−15s" onPress={() => logging.rest.control(rest.id, 'shorten')} />
      <Button label="+15s" disabled={seconds >= maxRestSeconds} onPress={() => logging.rest.control(rest.id, 'extend')} />
    </View>
    <Button label="Skip rest" variant="primary" onPress={() => logging.rest.control(rest.id, 'skip')} />
    <Button label="Collapse rest timer" onPress={collapse} />
  </View>;
}
