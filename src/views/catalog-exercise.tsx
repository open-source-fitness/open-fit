import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import type { CatalogExercise } from '../models/exercise';
import {
  summarizeCatalogExercise, useCatalogExerciseDetailViewModel, useTemplateCatalogExerciseViewModel,
  type CatalogExerciseSummary,
} from '../viewmodels/exercise-catalog';
import { useTemplateCatalogSelection, useTemplateExerciseEditorViewModel } from '../viewmodels/template-editor';
import { useTemplateExerciseViewModel } from '../viewmodels/workouts';
import { CatalogExerciseImages } from './catalog-exercise-images';
import { CatalogExerciseFacts } from './catalog-exercise-facts';
import { ExerciseMaximum } from './exercise-maximum';
import { Button, Copy, Resource, Screen } from './ui';

export function CatalogExerciseDetailScreen() {
  const { catalogId, draftId, templateId, exerciseId } = useLocalSearchParams<{
    catalogId?: string; draftId?: string; templateId?: string; exerciseId?: string;
  }>();
  if (templateId && exerciseId) return <SavedTemplateCatalogExercise templateId={templateId} exerciseId={exerciseId} />;
  if (draftId && exerciseId) return <DraftCatalogExercise draftId={draftId} exerciseId={exerciseId} />;
  return <CatalogVisitExercise catalogId={catalogId} draftId={draftId} />;
}

function CatalogVisitExercise({ catalogId, draftId }: { catalogId?: string; draftId?: string }) {
  const selection = useTemplateCatalogSelection(draftId);
  const router = useRouter();
  const item = useCatalogExerciseDetailViewModel(catalogId);
  if (!item) return (
    <Screen>
      <Copy>Open the catalog to view this exercise</Copy>
      <Button label="Open catalog" onPress={() => router.replace('/templates/catalog')} />
    </Screen>
  );
  const onAdd = draftId && selection.available ? () => {
    if (selection.add(item.exercise)) router.dismissTo(draftId === 'new' ? '/templates/new' : {
      pathname: '/templates/[id]', params: { id: draftId },
    });
  } : undefined;
  return <Screen><CatalogExerciseContent item={item} onAdd={onAdd} /></Screen>;
}

function SavedTemplateCatalogExercise({ templateId, exerciseId }: { templateId: string; exerciseId: string }) {
  const model = useTemplateExerciseViewModel(templateId, exerciseId);
  const router = useRouter();
  return <Screen>
    <Resource {...model}>{exercise => exercise ? <TemplateCatalogExercise snapshot={exercise} /> : <>
      <Copy>This template exercise couldn’t be found.</Copy>
      <Button label="Open templates" onPress={() => router.replace('/templates')} />
    </>}</Resource>
  </Screen>;
}

function DraftCatalogExercise({ draftId, exerciseId }: { draftId: string; exerciseId: string }) {
  const { exercise } = useTemplateExerciseEditorViewModel(draftId, exerciseId);
  const navigation = useNavigation();
  const router = useRouter();
  return <Screen>{exercise ? <TemplateCatalogExercise snapshot={exercise} onMaximumSaved={() => {
    if (navigation.isFocused() && router.canGoBack()) router.back();
  }} /> : <>
    <Copy>This exercise draft is no longer available.</Copy>
    <Button label="Open templates" onPress={() => router.replace('/templates')} />
  </>}</Screen>;
}

function TemplateCatalogExercise({ snapshot, onMaximumSaved }: { snapshot: CatalogExercise; onMaximumSaved?: () => void }) {
  const lookup = useTemplateCatalogExerciseViewModel(snapshot.catalogId);
  if (lookup.state.status === 'loading') return <Resource {...lookup}>{() => null}</Resource>;
  const exercise = lookup.state.status === 'ready' ? lookup.state.data ?? snapshot : snapshot;
  return <CatalogExerciseContent item={summarizeCatalogExercise(exercise)} onMaximumSaved={onMaximumSaved} />;
}

function CatalogExerciseContent({ item, onAdd, onMaximumSaved }: {
  item: CatalogExerciseSummary; onAdd?: () => void; onMaximumSaved?: () => void;
}) {
  const { exercise } = item;
  return (
    <>
      <Copy kind="title">{exercise.name}</Copy>
      {onAdd ? <Button label="Add to template" variant="primary" onPress={onAdd} /> : null}
      <CatalogExerciseImages key={exercise.catalogId} images={exercise.images} name={exercise.name} />
      <CatalogExerciseFacts item={item} />
      <ExerciseMaximum key={`maximum:${exercise.catalogId}`} catalogId={exercise.catalogId} onSaved={onMaximumSaved} />
      {exercise.instructions?.length ? <>
        <Copy kind="heading">Instructions</Copy>
        {exercise.instructions.map((step, index) => <Copy key={index}>{index + 1}. {step}</Copy>)}
      </> : null}
    </>
  );
}
