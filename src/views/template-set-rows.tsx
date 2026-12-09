import { StyleSheet, TextInput, View } from 'react-native';
import type { TemplateSet } from '../models/workout';
import { controlRadius } from '../theme/palette';
import type { DraftSet, TargetMode } from '../viewmodels/template-editor';
import { useTheme } from '../viewmodels/theme';
import { SetTraceRow } from './set-trace';
import { targetPercentageLabel } from './target-percentage';
import { AddRow, Copy, IconButton } from './ui';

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
  return <View>
    {sets.map((set, index) => {
      const percentage = targetPercentageLabel(set);
      const pounds = `${set.targetWeight} lb`;
      const target = percentage ? `${pounds} · ${percentage}` : pounds;
      const summary = `${set.targetReps} reps × ${target}`;
      return <SetTraceRow key={set.setNumber} number={set.setNumber}
        connectAbove={index > 0} connectBelow={index < sets.length - 1}
        accessibilityLabel={`Set ${set.setNumber}: ${summary}`}>
        <Copy kind="value">{summary}</Copy>
      </SetTraceRow>;
    })}
  </View>;
}

export function TemplateSetRows({ sets, targetMode, editor }: {
  sets: readonly (DraftSet & { calculatedPounds?: number })[];
  targetMode: TargetMode | 'mixed';
  editor: SetEditor;
}) {
  const { colors } = useTheme();

  function setInput(set: DraftSet, index: number, field: keyof typeof setFields) {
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

  const weightLabel = targetMode === 'percentage' ? '% of max' : targetMode === 'fixed' ? 'Weight (lb)' : 'Mixed targets';
  const addDisabled = editor.disabled || targetMode === 'mixed';
  return <View>
    {sets.map((set, index) => (
      <SetTraceRow key={set.rowKey} number={index + 1}
        connectAbove={index > 0} connectBelow={index < sets.length - 1}
        action={<IconButton label={`Remove exercise ${editor.exerciseNumber} set ${index + 1}`}
          icon="close-outline" disabled={editor.disabled} onPress={() => editor.removeSet(index)} />}>
        <View style={styles.fields}>
          <View style={styles.field}>
            <Copy kind="label">Reps</Copy>
            {setInput(set, index, 'reps')}
          </View>
          <View style={styles.field}>
            <Copy kind="label">{weightLabel}</Copy>
            {targetMode === 'mixed'
              ? <Copy kind="value">{set.legacyMode === 'percentage' ? `${set.percentage}%` : `${set.weight} lb`}</Copy>
              : setInput(set, index, targetMode === 'percentage' ? 'percentage' : 'weight')}
            {set.calculatedPounds !== undefined && <Copy kind="muted">{set.calculatedPounds} lb calculated</Copy>}
          </View>
        </View>
      </SetTraceRow>
    ))}
    <AddRow label="Add set" disabled={addDisabled} onPress={editor.addSet} />
  </View>;
}

const styles = StyleSheet.create({
  fields: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  field: { flexGrow: 1, flexShrink: 1, flexBasis: 112, gap: 4 },
  input: {
    minHeight: 44, paddingHorizontal: 8, paddingVertical: 4, borderWidth: 1,
    borderRadius: controlRadius, fontSize: 16, fontVariant: ['tabular-nums'],
  },
});
