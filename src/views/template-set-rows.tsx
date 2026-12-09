import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import type { TemplateSet } from '../models/workout';
import { controlRadius } from '../theme/palette';
import type { DraftSet, TargetMode } from '../viewmodels/template-editor';
import { useTheme } from '../viewmodels/theme';
import { SetSheet, SetSheetRow } from './set-sheet';
import { targetPercentageLabel } from './target-percentage';
import { Copy, IconButton } from './ui';

interface SetEditor {
  readonly exerciseNumber: number;
  readonly disabled: boolean;
  addSet(): void;
  changeSet(index: number, field: 'reps' | 'weight' | 'percentage', value: string): void;
  removeSet(index: number): void;
}

const setFields = {
  reps: { label: 'reps', placeholder: 'Reps', keyboard: 'number-pad' },
  weight: { label: 'weight (lb)', placeholder: 'Weight (lb)', keyboard: 'decimal-pad' },
  percentage: { label: 'percentage', placeholder: '1–100%', keyboard: 'number-pad' },
} as const;

export function PlannedSetRows({ sets }: { sets: readonly TemplateSet[] }) {
  return <SetSheet columns={['Reps', 'Weight (lb)']}>
    {sets.map(set => {
      const percentage = targetPercentageLabel(set);
      const pounds = `${set.targetWeight} lb`;
      const target = percentage ? `${pounds} · ${percentage}` : pounds;
      const displayedWeight = percentage ? target : String(set.targetWeight);
      return <SetSheetRow key={set.setNumber} number={set.setNumber}
        accessibilityLabel={`Set ${set.setNumber}: ${set.targetReps} reps × ${target}`}
        values={[<Copy kind="value">{set.targetReps}</Copy>, <Copy kind="value">{displayedWeight}</Copy>]} />;
    })}
  </SetSheet>;
}

export function TemplateSetRows({ sets, targetMode, editor }: {
  sets: readonly (DraftSet & { calculatedPounds?: number })[];
  targetMode: TargetMode | 'mixed';
  editor: SetEditor;
}) {
  const { colors } = useTheme();

  function valueCell(set: DraftSet, index: number, field: keyof typeof setFields) {
    const { label, placeholder, keyboard } = setFields[field];
    return <TextInput
      accessibilityLabel={`Exercise ${editor.exerciseNumber} set ${index + 1} ${label}`}
      placeholder={placeholder}
      placeholderTextColor={colors.secondary}
      value={set[field] ?? ''} onChangeText={value => editor.changeSet(index, field, value)}
      keyboardType={keyboard}
      returnKeyType="done"
      submitBehavior="blurAndSubmit"
      editable={!editor.disabled} accessibilityState={{ disabled: editor.disabled }}
      style={[styles.input, { color: colors.text, borderColor: colors.secondary, backgroundColor: colors.background }]}
    />;
  }

  const weightColumn = targetMode === 'percentage' ? '% of max' : targetMode === 'fixed' ? 'Weight (lb)' : 'Mixed targets';
  const addDisabled = editor.disabled || targetMode === 'mixed';
  return <SetSheet columns={['Reps', weightColumn]} editable>
    {sets.map((set, index) => {
      return <SetSheetRow key={set.rowKey} number={index + 1}
        values={[valueCell(set, index, 'reps'), <View style={styles.target}>
          {targetMode === 'mixed'
            ? <Copy kind="value">{set.legacyMode === 'percentage' ? `${set.percentage}%` : `${set.weight} lb`}</Copy>
            : valueCell(set, index, targetMode === 'percentage' ? 'percentage' : 'weight')}
          {set.calculatedPounds !== undefined && <Copy kind="muted">{set.calculatedPounds} lb calculated</Copy>}
        </View>]}
        action={<IconButton label={`Remove exercise ${editor.exerciseNumber} set ${index + 1}`}
          icon="close-outline" disabled={editor.disabled} onPress={() => editor.removeSet(index)} />} />;
    })}
    <Pressable accessibilityRole="button" accessibilityLabel="Add set"
      accessibilityState={{ disabled: addDisabled }} disabled={addDisabled} onPress={editor.addSet}
      style={({ pressed }) => [styles.addRow, {
        backgroundColor: pressed ? colors.surfaceStrong : colors.surface,
        borderColor: colors.border,
        opacity: addDisabled ? 0.6 : 1,
      }]}>
      <View style={[styles.addIcon, { backgroundColor: colors.accent }]}>
        <Ionicons name="add" color={colors.onAccent} size={24} accessible={false} />
      </View>
      <Copy kind="heading">Add set</Copy>
    </Pressable>
  </SetSheet>;
}

const styles = StyleSheet.create({
  addRow: {
    minHeight: 48, paddingHorizontal: 8, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  addIcon: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  target: { gap: 6 },
  input: {
    minHeight: 44, paddingHorizontal: 8, paddingVertical: 4, borderWidth: 1,
    borderRadius: controlRadius, fontSize: 16, fontVariant: ['tabular-nums'],
  },
});
