import { useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import type { WorkoutSession } from '../models/workout';
import { recentActivityDays, useActivityDate } from '../viewmodels/recent-activity';
import { useTheme } from '../viewmodels/theme';

export function RecentActivityCalendar({ sessions }: { sessions: readonly WorkoutSession[] }) {
  const today = useActivityDate();
  const router = useRouter();
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const markerSize = Math.ceil(32 * Math.max(1, fontScale));

  function openHistory(sessionIds: readonly string[]) {
    if (sessionIds.length === 1) {
      router.navigate({ pathname: '/workouts/[id]', params: { id: sessionIds[0] } }, { withAnchor: true });
    } else {
      router.navigate('/workouts');
    }
  }

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.calendar}>
      {recentActivityDays(sessions, today).map(({ date, key, isToday, sessionIds, minutes }) => {
        const dateLabel = date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
        const count = sessionIds.length;
        const label = `${isToday ? 'Today, ' : ''}${dateLabel}. ${minutes === null ? 'No completed workouts' :
          `${count} completed ${count === 1 ? 'workout' : 'workouts'}, ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`}.`;
        const content = <>
          <Text style={[styles.weekday, { color: colors.secondary }]}>{date.toLocaleDateString(undefined, { weekday: 'short' })}</Text>
          <View style={[styles.marker, {
            width: markerSize, height: markerSize, borderRadius: markerSize / 2,
            borderColor: count ? colors.activityRing : 'transparent',
            backgroundColor: isToday ? colors.secondary : 'transparent',
          }]}>
            <Text style={[styles.date, { color: isToday ? colors.background : colors.text }]}>{date.getDate()}</Text>
          </View>
          {minutes !== null && <Text style={[styles.minutes, { color: colors.secondary }]}>{minutes} min</Text>}
        </>;
        const cellStyle = [styles.day, { minWidth: markerSize + 4 }];
        return count ? (
          <Pressable key={key} accessibilityRole="button" accessibilityLabel={label} onPress={() => openHistory(sessionIds)}
            style={({ pressed }) => [cellStyle, pressed && { backgroundColor: colors.surfaceStrong }]}>{content}</Pressable>
        ) : (
          <View key={key} accessible accessibilityLabel={label} style={cellStyle}>{content}</View>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  calendar: { flexGrow: 1 },
  day: { flexGrow: 1, flexBasis: 0, alignItems: 'center', gap: 4, paddingVertical: 4 },
  weekday: { fontSize: 12, textAlign: 'center' },
  marker: { borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  date: { fontSize: 16, fontWeight: '600', fontVariant: ['tabular-nums'] },
  minutes: { fontSize: 12, textAlign: 'center', fontVariant: ['tabular-nums'] },
});
