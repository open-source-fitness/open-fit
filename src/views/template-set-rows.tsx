import { StyleSheet, TextInput, View } from 'react-native';
import type { TemplateSet } from '../models/workout';
import { controlRadius } from '../theme/palette';
import type { DraftSet } from '../viewmodels/template-editor';
import { useTheme } from '../viewmodels/theme';
import { SetSheet, SetSheetRow } from './set-sheet';
import { targetPercentageLabel } from './target-percentage';
import { Button, Copy, IconButton } from './ui';

interface SetEditor {
  readonly exerciseNumber: number;
  readonly disabled: boolean;
  changeSet(index: number, field: 'reps' | 'weight' | 'percentage', value: string): void;
  changeMode(index: number, mode: 'fixed' | 'percentage'): void;
  removeSet(index: number): void;
}

const targetModes = [
  { mode: 'fixed', label: 'Pounds' },
  { mode: 'percentage', label: '% of maximum' },
] as const;

export function PlannedSetRows({ sets }: { sets: readonly TemplateSet[] }) {
  return <SetSheet columns={['Reps', 'Weight (lb)']}>
    {sets.map(set => {
      const percentage = targetPercentageLabel(set);
      const weight = percentage ? `${set.targetWeight} lb · ${percentage}` : String(set.targetWeight);
      const target = percentage ? weight : `${weight} lb`;
      return <SetSheetRow key={set.setNumber} number={set.setNumber}
        accessibilityLabel={`Set ${set.setNumber}: ${set.targetReps} reps × ${target}`}
        values={[<Copy kind="value">{set.targetReps}</Copy>, <Copy kind="value">{weight}</Copy>]} />;
    })}
  </SetSheet>;
}

export function TemplateSetRows({ sets, editor }: {
  sets: readonly (DraftSet & { calculatedPounds?: number })[];
  editor: SetEditor;
}) {
  const { colors } = useTheme();

  function valueCell(set: DraftSet, index: number, field: 'reps' | 'weight' | 'percentage') {
    const label = field === 'weight' ? 'weight (lb)' : field;
    return <TextInput
      accessibilityLabel={`Exercise ${editor.exerciseNumber} set ${index + 1} ${label}`}
      placeholder={field === 'weight' ? 'Weight (lb)' : field === 'percentage' ? '1–100%' : 'Reps'}
      placeholderTextColor={colors.secondary}
      value={set[field] ?? ''} onChangeText={value => editor.changeSet(index, field, value)}
      keyboardType={field === 'weight' ? 'decimal-pad' : 'number-pad'}
      editable={!editor.disabled} accessibilityState={{ disabled: editor.disabled }}
      style={[styles.input, { color: colors.text, borderColor: colors.secondary, backgroundColor: colors.background }]}
    />;
  }

  return <SetSheet columns={['Reps', 'Target weight']} editable>
    {sets.map((set, index) => {
      const mode = set.targetMode ?? 'fixed';
      return <SetSheetRow key={index} number={index + 1}
        values={[valueCell(set, index, 'reps'), <View style={styles.target}>
          {targetModes.map(option => <Button key={option.mode} label={option.label}
            accessibilityLabel={`Exercise ${editor.exerciseNumber} set ${index + 1} ${option.label}`}
            selected={mode === option.mode} variant={mode === option.mode ? 'primary' : 'secondary'}
            disabled={editor.disabled} onPress={() => editor.changeMode(index, option.mode)} />)}
          {valueCell(set, index, mode === 'percentage' ? 'percentage' : 'weight')}
          {set.calculatedPounds !== undefined && <Copy kind="muted">{set.calculatedPounds} lb calculated</Copy>}
        </View>]}
        action={<IconButton label={`Remove exercise ${editor.exerciseNumber} set ${index + 1}`}
          icon="close-outline" disabled={editor.disabled} onPress={() => editor.removeSet(index)} />} />;
    })}
  </SetSheet>;
}

const styles = StyleSheet.create({
  target: { gap: 6 },
  input: {
    minHeight: 44, paddingHorizontal: 8, paddingVertical: 4, borderWidth: 1,
    borderRadius: controlRadius, fontSize: 16, fontVariant: ['tabular-nums'],
  },
});
