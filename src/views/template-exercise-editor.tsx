import { Stack, useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, LayoutAnimation, View } from 'react-native';
import { useTemplateExerciseEditorViewModel } from '../viewmodels/template-editor';
import { TemplateSetRows } from './template-set-rows';
import { ExerciseSummary } from './exercise-summary';
import { Button, Card, Copy, Screen } from './ui';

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
      <Copy kind="heading">Target weight</Copy>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Button label="Pounds" selected={model.targetMode === 'fixed'}
          variant={model.targetMode === 'fixed' ? 'primary' : 'secondary'} disabled={model.saving}
          onPress={() => model.changeMode('fixed')} />
        <Button label="% of maximum" selected={model.targetMode === 'percentage'}
          variant={model.targetMode === 'percentage' ? 'primary' : 'secondary'} disabled={model.saving}
          onPress={() => model.changeMode('percentage')} />
      </View>
      {model.targetMode === 'mixed' && <Copy>Choose one target type to edit weights or add sets.</Copy>}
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
