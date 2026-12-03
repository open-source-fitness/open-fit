import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCatalogExerciseDetailViewModel } from '../viewmodels/exercise-catalog';
import { useTemplateCatalogSelection } from '../viewmodels/template-editor';
import { CatalogExerciseImages } from './catalog-exercise-images';
import { CatalogExerciseFacts } from './catalog-exercise-facts';
import { ExerciseMaximum } from './exercise-maximum';
import { Button, Copy, Screen } from './ui';

export function CatalogExerciseDetailScreen() {
  const { catalogId, draftId } = useLocalSearchParams<{ catalogId: string; draftId?: string }>();
  const selection = useTemplateCatalogSelection(draftId);
  const router = useRouter();
  const item = useCatalogExerciseDetailViewModel(catalogId);
  if (!item) return (
    <Screen>
      <Copy>Open the catalog to view this exercise</Copy>
      <Button label="Open catalog" onPress={() => router.replace('/templates/catalog')} />
    </Screen>
  );
  const { exercise } = item;
  const images = exercise.images;
  return (
    <Screen>
      <Copy kind="title">{exercise.name}</Copy>
      {selection.available ? <Button label="Add to template" variant="primary" onPress={() => {
        if (selection.add(exercise)) router.dismissTo(draftId === 'new' ? '/templates/new' : { pathname: '/templates/[id]', params: { id: draftId! } });
      }} /> : null}
      <CatalogExerciseImages key={exercise.catalogId} images={images} name={exercise.name} />
      <CatalogExerciseFacts item={item} />
      <ExerciseMaximum key={`maximum:${exercise.catalogId}`} catalogId={exercise.catalogId} />
      {exercise.instructions?.length ? <>
        <Copy kind="heading">Instructions</Copy>
        {exercise.instructions.map((step, index) => <Copy key={index}>{index + 1}. {step}</Copy>)}
      </> : null}
    </Screen>
  );
}
