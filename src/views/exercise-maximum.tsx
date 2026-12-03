import { StyleSheet, TextInput } from 'react-native';
import type { CatalogExerciseId } from '../models/exercise';
import { controlRadius } from '../theme/palette';
import { useExerciseMaximumViewModel } from '../viewmodels/exercise-maximum';
import { useTheme } from '../viewmodels/theme';
import { Button, Card, Copy, FormError, Resource } from './ui';

export function ExerciseMaximum({ catalogId }: { catalogId: CatalogExerciseId }) {
  const model = useExerciseMaximumViewModel(catalogId);
  const { colors } = useTheme();
  const weightLabel = 'Maximum weight (lb)';
  const saveLabel = model.saving ? 'Saving maximum…' : model.canRetrySave ? 'Retry save' : 'Save maximum';

  return <>
    <Copy kind="heading">Personal exercise maximum</Copy>
    <Resource {...model.maximum}>{pounds => <Card>
      <Copy kind="value">{pounds === null ? 'No maximum recorded.' : `${pounds} lb`}</Copy>
      {model.draft === null ? (
        <Button label={pounds === null ? 'Record maximum' : 'Edit maximum'} onPress={model.edit} />
      ) : <>
        <Copy kind="label">{weightLabel}</Copy>
        <TextInput
          accessibilityLabel={weightLabel}
          accessibilityState={{ disabled: model.saving }}
          value={model.draft}
          onChangeText={model.change}
          editable={!model.saving}
          keyboardType="decimal-pad"
          style={[styles.input, { color: colors.text, borderColor: colors.secondary, backgroundColor: colors.background }]}
        />
        <FormError message={model.error} />
        <Button label={saveLabel} variant="primary"
          disabled={model.saving} onPress={() => void model.save()} />
        <Button label="Cancel" disabled={model.saving} onPress={model.cancel} />
      </>}
    </Card>}</Resource>
  </>;
}

const styles = StyleSheet.create({
  input: { minHeight: 48, padding: 12, borderWidth: 1, borderRadius: controlRadius, fontSize: 16 },
});
