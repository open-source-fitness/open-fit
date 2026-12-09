import { useRouter } from 'expo-router';
import { Alert, TextInput, View } from 'react-native';
import type { useTemplateEditorViewModel } from '../viewmodels/template-editor';
import { controlRadius } from '../theme/palette';
import { useTheme } from '../viewmodels/theme';
import { AddRow, Button, Card, Copy, FormError, IconButton } from './ui';
import { ReorderableExercises } from './reorderable-exercises';

type Editor = ReturnType<typeof useTemplateEditorViewModel>;

function TemplateField({ label, value, onChange, disabled, multiline = false }: {
  label: string; value: string; onChange(value: string): void; disabled: boolean; multiline?: boolean;
}) {
  const { colors } = useTheme();
  return <>
    <Copy kind="label">{label}</Copy>
    <TextInput accessibilityLabel={label} value={value} onChangeText={onChange}
      editable={!disabled} accessibilityState={{ disabled }} multiline={multiline}
      style={{ borderWidth: 1, borderColor: colors.secondary, borderRadius: controlRadius,
        backgroundColor: colors.background, color: colors.text, padding: 12, fontSize: 16,
        minHeight: multiline ? 96 : 48, ...(multiline ? { textAlignVertical: 'top' } : {}) }} />
  </>;
}

export function TemplateForm({ model }: { model: Editor }) {
  const router = useRouter();
  const draft = model.draft;
  if (!draft) return null;
  return <>
    <Card>
      <TemplateField label="Template title" value={draft.title} onChange={(value) => model.change('title', value)} disabled={model.saving} />
      <TemplateField label="Template description" value={draft.description} onChange={(value) => model.change('description', value)} disabled={model.saving} multiline />
    </Card>
    <Copy kind="heading">{draft.exercises.length} {draft.exercises.length === 1 ? 'exercise' : 'exercises'}</Copy>
    <ReorderableExercises exercises={draft.exercises} disabled={model.saving} onMove={model.moveExercise}>{(exercise, index) => (
      <View style={{ flexDirection: 'row', alignItems: 'center', columnGap: 4 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Copy kind="heading">{exercise.name}</Copy>
          <Copy kind="muted">{exercise.sets.length} {exercise.sets.length === 1 ? 'set' : 'sets'}</Copy>
        </View>
        <Button label="Sets" accessibilityLabel={`Sets for exercise ${index + 1}`} disabled={model.saving} onPress={() => router.push({
          pathname: '/templates/edit-exercise', params: { draftId: model.id, exerciseId: exercise.id },
        })} />
        <IconButton label={`Remove exercise ${index + 1}`} icon="trash-outline" disabled={model.saving} onPress={() => model.removeExercise(exercise.id)} />
      </View>
    )}</ReorderableExercises>
    <AddRow label="Add exercise" disabled={model.saving} onPress={() => router.push({ pathname: '/templates/catalog', params: { draftId: model.id } })} />
    <FormError message={model.error ?? ''} />
    {model.targetConflict && <Button label="Reload saved template" disabled={model.saving} onPress={() => {
      Alert.alert('Reload saved template?', 'Reloading discards the unsaved changes in this draft.', [
        { text: 'Keep editing', style: 'cancel' },
        { text: 'Discard and reload', style: 'destructive', onPress: model.reloadSavedTemplate },
      ]);
    }} />}
    <Button variant="primary" label={model.saving ? 'Saving…' : model.error ? 'Retry save' : 'Save'} disabled={model.saving} onPress={() => void model.save()} />
    <Button label="Cancel" disabled={model.saving} onPress={model.cancelEditing} />
  </>;
}
