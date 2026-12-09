import Ionicons from '@expo/vector-icons/Ionicons';
import type { PropsWithChildren, ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { CatalogExercise } from '../models/exercise';
import { controlRadius } from '../theme/palette';
import { useTheme } from '../viewmodels/theme';
import { ExerciseThumbnail } from './exercise-thumbnail';
import { TraceNode, type TraceConnections } from './trace';

export function ExerciseTrace({ children }: PropsWithChildren) {
  return <View>{children}</View>;
}

export function ExerciseTraceLine({ title, description, leading, trailing }: {
  title: string;
  description?: string;
  leading?: ReactNode;
  trailing?: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.line}>
      {leading}
      <View style={styles.text}>
        <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
        {description ? <Text style={[styles.description, { color: colors.secondary }]}>{description}</Text> : null}
      </View>
      {trailing}
    </View>
  );
}

export function ExerciseTraceLink({ exercise, description, disabled = false, onPress, connectAbove, connectBelow }: {
  exercise: Pick<CatalogExercise, 'name' | 'images'>;
  description?: string;
  disabled?: boolean;
  onPress: () => void;
} & TraceConnections) {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="button"
      accessibilityLabel={description ? `${exercise.name}. ${description}` : exercise.name}
      accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [styles.link, {
        backgroundColor: pressed ? colors.surfaceStrong : undefined,
        opacity: disabled ? 0.5 : 1,
      }]}>
      <ExerciseTraceLine title={exercise.name} description={description}
        leading={<TraceNode connectAbove={connectAbove} connectBelow={connectBelow}>
          <ExerciseThumbnail images={exercise.images} size={56} />
        </TraceNode>}
        trailing={<Ionicons name="chevron-forward" size={16} color={colors.secondary} accessible={false} />} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  line: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 12 },
  text: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 8 },
  title: { fontSize: 20, flexShrink: 1 },
  description: { fontSize: 16, flexShrink: 1, fontVariant: ['tabular-nums'] },
  link: { paddingHorizontal: 4, borderRadius: controlRadius },
});
