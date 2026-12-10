import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef } from 'react';
import { Keyboard, Pressable, StyleSheet, TextInput, View } from 'react-native';
import type { SessionSet } from '../models/workout';
import { controlRadius } from '../theme/palette';
import { useTheme } from '../viewmodels/theme';
import type { useWorkoutLogging } from '../viewmodels/workout-logging';
import { workoutTargetLabel } from './target-percentage';
import { Button, Copy, FormError } from './ui';

const actualFields = [
  { name: 'reps', label: 'Actual reps', keyboard: 'number-pad' },
  { name: 'weight', label: 'Actual weight (lb)', keyboard: 'decimal-pad' },
] as const;

export function WorkoutSetRow({ set, exerciseSetCount, row, disabled, preview = false, onRecorded }: {
  set: SessionSet;
  exerciseSetCount: number;
  row: ReturnType<ReturnType<typeof useWorkoutLogging>['setRow']>;
  disabled: boolean;
  preview?: boolean;
  onRecorded?: () => void;
}) {
  const { colors } = useTheme();
  const advanceOnSave = useRef(false);
  useEffect(() => {
    if (advanceOnSave.current && row.checked && !row.pending && !row.error) {
      advanceOnSave.current = false;
      onRecorded?.();
    }
  }, [row.checked, row.pending, row.error, onRecorded]);
  const editable = !disabled && row.editable;
  const canToggle = !disabled && !preview && row.canToggle;
  const number = set.setNumber;
  const checkboxColors = {
    borderColor: row.checked ? colors.accent : colors.secondary,
    backgroundColor: row.checked ? colors.accent : colors.background,
  };
  const inputColors = {
    color: colors.text,
    borderColor: colors.secondary,
    backgroundColor: editable ? colors.background : colors.surface,
  };

  function toggleRecorded() {
    if (!row.checked) {
      advanceOnSave.current = true;
      void row.record();
      Keyboard.dismiss();
      return;
    }
    void row.clear();
    Keyboard.dismiss();
  }

  return <View style={[styles.row, { borderBottomColor: colors.border }]}>
    <View style={styles.header}>
      <Copy kind="heading">Set {number} of {exerciseSetCount}</Copy>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={`Record set ${number}`}
        accessibilityHint={row.checked ? 'Uncheck to clear actual weight and reps' : undefined}
        accessibilityState={{ checked: row.checked, disabled: !canToggle, busy: row.pending }}
        disabled={!canToggle}
        onPress={toggleRecorded}
        style={({ pressed }) => [styles.checkHitArea, { opacity: pressed ? 0.6 : 1 }]}>
        <View style={[styles.check, checkboxColors]}>
          {row.checked && <Ionicons name="checkmark" size={18} color={colors.onAccent} accessible={false} />}
        </View>
      </Pressable>
    </View>
    <View style={styles.values}>
      <View style={styles.target}>
        <Copy kind="label">Target</Copy>
        <Copy kind="value">{workoutTargetLabel(set)}</Copy>
      </View>
      <View style={styles.fields}>
        {actualFields.map(({ name, label, keyboard }) => (
          <View key={name} style={styles.field}>
            <Copy kind="label">{label}</Copy>
            <TextInput
              accessibilityLabel={`Set ${number} ${label.toLowerCase()}`}
              value={row.values[name]}
              onChangeText={value => row.change(name, value)}
              onBlur={() => void row.correct()}
              keyboardType={keyboard}
              returnKeyType="done"
              submitBehavior="blurAndSubmit"
              editable={editable && !preview}
              accessibilityState={{ disabled: !editable || preview }}
              style={[styles.input, inputColors]}
            />
          </View>
        ))}
      </View>
    </View>
    {row.attempted && <Copy kind="label">Attempted</Copy>}
    {row.pending && <Copy kind="muted">Saving set…</Copy>}
    <FormError message={row.error} />
    {row.retry && <Button label="Retry" accessibilityLabel={`Retry set ${number}`} disabled={disabled || preview} onPress={() => void row.retry?.()} />}
  </View>;
}

const styles = StyleSheet.create({
  row: { gap: 8, paddingBottom: 12, paddingTop: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  checkHitArea: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  check: { width: 26, height: 26, borderRadius: controlRadius, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  values: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: 12 },
  target: { flexGrow: 1, flexBasis: 105, gap: 4 },
  fields: { flexGrow: 2, flexBasis: 184, flexDirection: 'row', gap: 12 },
  field: { flex: 1, gap: 4 },
  input: {
    minHeight: 44, paddingHorizontal: 8, paddingVertical: 4, borderWidth: 1,
    borderRadius: controlRadius, fontSize: 16, fontVariant: ['tabular-nums'],
  },
});
