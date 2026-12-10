import Ionicons from '@expo/vector-icons/Ionicons';
import { StyleSheet, Text, View } from 'react-native';
import { chrome } from '../theme/palette';
import { useWorkoutElapsedTime } from '../viewmodels/active-workout';

export function WorkoutClock({ startedAt, focused }: { startedAt: string; focused: boolean }) {
  const elapsed = useWorkoutElapsedTime(startedAt, focused);
  return (
    <View accessible accessibilityLabel={elapsed.label} style={styles.clock}>
      <Ionicons name="time-outline" size={16} color={chrome.text} accessible={false} />
      <Text style={styles.time}>{elapsed.clock}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  clock: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  time: { color: chrome.text, fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'] },
});
