import { Stack, useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Alert, LayoutAnimation, StyleSheet, View } from 'react-native';
import { useTemplateExerciseEditorViewModel } from '../viewmodels/template-editor';
import { TemplateSetRows } from './template-set-rows';
import { ExerciseSummary } from './exercise-summary';
import { Switch } from './switch';
import { Button, Card, Copy, IconButton, Screen } from './ui';

const percentageTargetsLabel = 'Percentage Based targets';

export function TemplateExerciseEditorScreen() {
  const { draftId = '', exerciseId = '' } = useLocalSearchParams<{ draftId?: string; exerciseId?: string }>();
  const model = useTemplateExerciseEditorViewModel(draftId, exerciseId);
  const router = useRouter();
  const [reduceMotion, setReduceMotion] = useState(true);
  useEffect(() => {
    let awaitingInitialPreference = true;
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) => {
      awaitingInitialPreference = false;
      setReduceMotion(enabled);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (awaitingInitialPreference) setReduceMotion(enabled);
    }, () => {});
    return () => {
      awaitingInitialPreference = false;
      subscription.remove();
    };
  }, []);
  usePreventRemove(model.saving, () => {});

  function changeSetCount(change: () => void, removing = false) {
    if (!reduceMotion) {
      LayoutAnimation.configureNext(removing ? {
        duration: 220,
        delete: { type: 'easeOut', property: 'opacity', duration: 130 },
        update: { type: 'easeInEaseOut', delay: 60, duration: 160 },
      } : {
        duration: 180,
        create: { type: 'easeInEaseOut', property: 'opacity' },
        update: { type: 'easeInEaseOut' },
      });
    }
    change();
  }

  const backToTemplate = () => router.dismissTo(draftId === 'new' ? '/templates/new' : {
    pathname: '/templates/[id]', params: { id: draftId },
  });
  if (!model.exercise) return <Screen>
    <Copy>This exercise draft is no longer available.</Copy>
    <Button label="Open templates" onPress={() => router.replace('/templates')} />
  </Screen>;
  const { catalogId } = model.exercise;
  return <>
    <Stack.Screen options={{ title: model.exercise.name, gestureEnabled: !model.saving, headerBackVisible: !model.saving }} />
    <Screen>
      <Copy kind="title">{model.exercise.name}</Copy>
      <ExerciseSummary exercise={model.exercise} />
      <View style={styles.targetControl}>
        <View style={styles.targetLabel}>
          <View style={styles.labelText}><Copy kind="heading">{percentageTargetsLabel}</Copy></View>
          <IconButton label="About percentage based targets" icon="help-circle-outline" onPress={() => Alert.alert(
            percentageTargetsLabel,
            'Set each target weight as a percentage of your personal maximum for this exercise. For example, 75% of a 200 lb maximum is 150 lb. Planned weights update when your maximum changes.',
          )} />
        </View>
        <Switch accessibilityLabel={percentageTargetsLabel} checked={model.targetMode === 'percentage'}
          disabled={model.saving} onCheckedChange={(enabled) => model.changeMode(enabled ? 'percentage' : 'fixed')} />
      </View>
      {model.targetMode === 'mixed' && <>
        <Copy>This exercise has mixed targets. Turn on percentage targets or switch all sets to fixed weights.</Copy>
        <Button label="Use fixed weights" disabled={model.saving} onPress={() => model.changeMode('fixed')} />
      </>}
      <View accessibilityLiveRegion="polite">
        <Copy kind="heading">{model.exercise.sets.length} {model.exercise.sets.length === 1 ? 'set' : 'sets'}</Copy>
      </View>
      <TemplateSetRows sets={model.sets} targetMode={model.targetMode} editor={{
        exerciseNumber: model.exerciseNumber, disabled: model.saving,
        changeSet: model.changeSet,
        removeSet: (index) => changeSetCount(() => model.removeSet(index), true),
      }} />
      {!model.exercise.sets.length ? <Card><Copy>Add a set before saving the template.</Copy></Card> : null}
      <Button label="Add set" disabled={model.saving || model.targetMode === 'mixed'} onPress={() => changeSetCount(model.addSet)} />
      {model.needsMaximum && <Copy>Record a maximum to calculate percentage-based targets.</Copy>}
      {model.maximum.state.status === 'error' &&
        <Button label="Retry maximum lookup" onPress={model.maximum.retry} />}
      <Button label={model.needsMaximum ? 'Record maximum' : 'Manage exercise maximum'} disabled={model.saving} onPress={() => router.push({
        pathname: '/templates/catalog-exercise', params: { catalogId, draftId, exerciseId },
      })} />
      <Button label="Done" variant="primary" disabled={model.saving} onPress={backToTemplate} />
    </Screen>
  </>;
}

const styles = StyleSheet.create({
  targetControl: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  targetLabel: { flexShrink: 1, flexDirection: 'row', alignItems: 'center' },
  labelText: { flexShrink: 1 },
});
