import { useKeepAwake } from 'expo-keep-awake';
import { Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import type { SessionSet } from '../models/workout';
import { useRemainingSeconds, type RestTimer } from '../viewmodels/rest-timer';
import { useTheme } from '../viewmodels/theme';
import { workoutTargetLabel } from './target-percentage';
import { durationLabel } from './duration-label';
import { Button, Copy } from './ui';

const radius = 112;
const circumference = 2 * Math.PI * radius;

export function CollapsedRest({ rest, expand }: { rest: RestTimer; expand(): void }) {
  const seconds = useRemainingSeconds(rest.deadline);
  return <View>
    <Copy>{durationLabel(seconds)}</Copy>
    <Button label="Expand rest timer" onPress={expand} />
  </View>;
}

export function RestCountdown({ rest, upcoming, collapse }: { rest: RestTimer; upcoming: SessionSet; collapse(): void }) {
  useKeepAwake(undefined, { suppressDeactivateWarnings: true });
  const { colors } = useTheme();
  const seconds = useRemainingSeconds(rest.deadline);
  const time = durationLabel(seconds);
  return <View style={{ alignItems: 'center', gap: 16 }}>
    <Copy kind="heading">Rest</Copy>
    <View style={{ width: '100%', maxWidth: 340, aspectRatio: 1, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width="100%" height="100%" viewBox="0 0 240 240" style={{ position: 'absolute' }} accessible={false}>
        <Circle cx={120} cy={120} r={radius} fill="none" stroke={colors.surfaceStrong} strokeWidth={12} />
        <Circle cx={120} cy={120} r={radius} fill="none" stroke={colors.activityRing} strokeWidth={12}
          transform="rotate(-90 120 120)" strokeDasharray={[circumference, circumference]}
          strokeDashoffset={circumference * (1 - seconds / rest.durationSeconds)} />
      </Svg>
      <Text accessibilityRole="timer" accessibilityLabel={`Rest remaining, ${seconds} seconds`}
        adjustsFontSizeToFit numberOfLines={1} style={{ color: colors.text, fontSize: 64, fontVariant: ['tabular-nums'], maxWidth: '80%' }}>
        {time}
      </Text>
    </View>
    <Copy kind="label">Up next · Set {upcoming.setNumber}</Copy>
    <Copy kind="heading">{workoutTargetLabel(upcoming)}</Copy>
    <Button label="Collapse rest timer" onPress={collapse} />
  </View>;
}
