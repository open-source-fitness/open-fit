import { StyleSheet, TextInput, View } from 'react-native';
import type { CatalogExerciseId } from '../models/exercise';
import { controlRadius } from '../theme/palette';
import { useExerciseMaximumViewModel } from '../viewmodels/exercise-maximum';
import { useTheme } from '../viewmodels/theme';
import { Button, Card, Copy, FormError, Resource } from './ui';

export function ExerciseMaximum({ catalogId, onSaved }: { catalogId: CatalogExerciseId; onSaved?: () => void }) {
  const model = useExerciseMaximumViewModel(catalogId);
  const { colors } = useTheme();
  const removal = model.removalStatus;

  function renderActions(pounds: number | null) {
    if (removal !== null) {
      return <>
        {removal === 'confirm' && <>
          <View accessibilityLiveRegion="polite">
            <Copy>Percentage-based targets in saved templates will become fixed-weight targets at their last calculated pounds.</Copy>
          </View>
          <Button label="Confirm removal" variant="danger" onPress={() => void model.remove({ confirmed: true })} />
        </>}
        {removal === 'failed' && <>
          <FormError message="Couldn’t remove the maximum. Please try again." />
          <Button label="Retry removal" variant="danger" onPress={() => void model.remove()} />
        </>}
        {removal === 'removing' && <Copy kind="muted">Removing maximum…</Copy>}
        <Button label="Cancel" disabled={removal === 'removing'} onPress={model.cancelRemoval} />
      </>;
    }

    if (model.draft === null) {
      return <>
        <Button label={pounds === null ? 'Record maximum' : 'Edit maximum'} onPress={model.edit} />
        {pounds !== null && <Button label="Remove maximum" variant="danger" onPress={() => void model.remove()} />}
      </>;
    }

    const weightLabel = 'Maximum weight (lb)';
    const idleSaveLabel = model.canRetrySave ? 'Retry save' : 'Save maximum';
    return <>
      <Copy kind="label">{weightLabel}</Copy>
      <TextInput
        accessibilityLabel={weightLabel}
        accessibilityState={{ disabled: model.saving }}
        value={model.draft}
        onChangeText={model.change}
        editable={!model.saving}
        keyboardType="decimal-pad"
        returnKeyType="done"
        submitBehavior="blurAndSubmit"
        style={[styles.input, { color: colors.text, borderColor: colors.secondary, backgroundColor: colors.background }]}
      />
      <FormError message={model.error} />
      <Button label={model.saving ? 'Saving maximum…' : idleSaveLabel} variant="primary"
        disabled={model.saving} onPress={async () => {
          if (await model.save()) onSaved?.();
        }} />
      <Button label="Cancel" disabled={model.saving} onPress={model.cancel} />
    </>;
  }

  return <>
    <Copy kind="heading">Personal exercise maximum</Copy>
    <Resource {...model.maximum}>{pounds => <Card>
      <Copy kind="value">{pounds === null ? 'No maximum recorded.' : `${pounds} lb`}</Copy>
      {renderActions(pounds)}
    </Card>}</Resource>
  </>;
}

const styles = StyleSheet.create({
  input: { minHeight: 48, padding: 12, borderWidth: 1, borderRadius: controlRadius, fontSize: 16 },
});
