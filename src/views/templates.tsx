import { Stack, useLocalSearchParams, useNavigation, usePreventRemove, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { Alert, View } from 'react-native';
import { useDisplayName } from '../viewmodels/display-name';
import { useActiveWorkout, useStartWorkout } from '../viewmodels/active-workout';
import { useTemplatesViewModel } from '../viewmodels/workouts';
import { useTemplateEditorViewModel } from '../viewmodels/template-editor';
import { TemplateForm } from './template-form';
import { Button, Card, Copy, FormError, LinkCard, Resource, RuledList, Screen } from './ui';

export function TemplatesScreen() {
  const router = useRouter();
  const model = useTemplatesViewModel();
  const active = useActiveWorkout();
  const { displayName } = useDisplayName();
  return (
    <Screen>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <Copy kind="title">Templates</Copy>
        <Button label="Create template" icon="add-outline" variant="primary" onPress={() => router.push('/templates/new')} />
      </View>
      <Copy kind="muted">Hi, {displayName}!</Copy>
      {active.state.status !== 'loading' && (
        <Resource {...active}>{session => {
          if (!session) return null;
          return <Button label="Resume workout" variant="primary" onPress={() => router.push({
            pathname: '/templates/active-workout',
            params: { sessionId: session.id },
          })} />;
        }}</Resource>
      )}
      <Resource {...model}>
        {(templates) =>
          templates.length ? (
            <RuledList>{templates.map((template) => (
              <LinkCard
                key={template.id}
                title={template.title}
                subtitle={template.description}
                detail={template.summary}
                onPress={() => router.push({ pathname: '/templates/[id]', params: { id: template.id } })}
              />
            ))}</RuledList>
          ) : (
            <Card>
              <Copy>No templates yet.</Copy>
            </Card>
          )
        }
      </Resource>
      <View style={{ alignSelf: 'flex-start' }}>
        <Button label="Exercise catalog" onPress={() => router.push('/templates/catalog')} />
      </View>
    </Screen>
  );
}

export function TemplateDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const model = useTemplateEditorViewModel(id);
  const workout = useStartWorkout(id);
  const navigation = useNavigation();
  const router = useRouter();
  const busy = model.saving || workout.starting;
  useEffect(() => { if (model.deleted) router.dismissTo('/templates'); }, [model.deleted, router]);
  useTemplateNavigationGuard(model, workout.starting);

  let startLabel = 'Start workout';
  if (workout.starting) startLabel = 'Starting…';
  else if (workout.canRetry) startLabel = 'Retry start';

  let deleteLabel = 'Delete template';
  if (model.saving) deleteLabel = 'Deleting…';
  else if (model.error) deleteLabel = 'Retry delete';

  async function startWorkout() {
    const sessionId = await workout.start();
    if (!sessionId || !navigation.isFocused()) return;
    router.push({ pathname: '/templates/active-workout', params: { sessionId } });
  }

  function confirmDelete(title: string) {
    Alert.alert('Delete template?', `Delete “${title}”?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void model.removeTemplate() },
    ]);
  }

  return (
    <>
      <Stack.Screen options={{ gestureEnabled: !busy, headerBackVisible: !busy }} />
      <Screen>
        <Resource {...model}>
          {template => {
            if (!template) {
              return <Card><Copy>This template couldn’t be found.</Copy></Card>;
            }

            if (model.draft) {
              return <>
                <Copy kind="title">Edit template</Copy>
                <TemplateForm model={model} />
              </>;
            }

            const exerciseCount = template.exercises.length;
            const exerciseLabel = exerciseCount === 1 ? 'exercise' : 'exercises';
            return <>
              <Copy kind="title">{template.title}</Copy>
              {template.description ? <Copy kind="muted">{template.description}</Copy> : null}
              <Button label={startLabel} variant="primary" disabled={busy} onPress={startWorkout} />
              <FormError message={workout.error} />
              <View style={{ alignSelf: 'flex-start' }}>
                <Button label="Edit Template" disabled={busy} onPress={model.startEditing} />
              </View>
              <Card>
                <Copy kind="heading">{exerciseCount} {exerciseLabel}</Copy>
                {template.exercises.map(exercise => (
                  <LinkCard key={exercise.id} title={exercise.name}
                    onPress={() => router.push({
                      pathname: '/templates/exercise',
                      params: { templateId: template.id, exerciseId: exercise.id },
                    })} />
                ))}
              </Card>
              <FormError message={model.error ?? ''} />
              <Button variant="danger" label={deleteLabel} disabled={busy} onPress={() => confirmDelete(template.title)} />
            </>;
          }}
        </Resource>
      </Screen>
    </>
  );
}

function useTemplateNavigationGuard(model: ReturnType<typeof useTemplateEditorViewModel>, startingWorkout = false) {
  const busy = model.saving || startingWorkout;
  usePreventRemove(model.dirty || busy, ({ repeat }) => {
    if (busy) return;
    Alert.alert('Discard changes?', 'Your template has unsaved changes.', [
      { text: 'Keep editing', style: 'cancel' },
      {
        text: 'Discard changes',
        style: 'destructive',
        onPress: () => {
          model.cancelEditing();
          repeat();
        },
      },
    ]);
  });
}

export function NewTemplateScreen() {
  const model = useTemplateEditorViewModel('new');
  const router = useRouter();
  useTemplateNavigationGuard(model);
  useEffect(() => {
    if (!model.draft && !model.createdId && model.state.status === 'ready') router.dismissTo('/templates');
  }, [model.draft, model.createdId, model.state.status, router]);
  useEffect(() => {
    if (model.createdId) router.replace({ pathname: '/templates/[id]', params: { id: model.createdId } });
  }, [model.createdId, router]);
  return <>
    <Stack.Screen options={{ title: 'Create template', gestureEnabled: !model.saving, headerBackVisible: !model.saving }} />
    <Screen><Copy kind="title">Create template</Copy><TemplateForm model={model} /></Screen>
  </>;
}
