import { createContext, useCallback, useContext, useEffect, useState, type PropsWithChildren } from 'react';
import type { CatalogExercise } from '../models/exercise';
import type { CatalogLoadResult, ExerciseCatalogService } from '../services/exercise-catalog-service';
import { categoryTotals, equipmentType, equipmentLabel, type EquipmentType } from './catalog-equipment';
import { groupMuscles } from './catalog-muscle-groups';
import { useResource } from './workouts';

interface CatalogContextValue {
  readonly service: ExerciseCatalogService;
  readonly selectedExercise: CatalogExerciseSummary | null;
  selectExercise(exercise: CatalogExerciseSummary | null): void;
}

const CatalogContext = createContext<CatalogContextValue | null>(null);

export function ExerciseCatalogProvider({ service, children }: PropsWithChildren<{ service: ExerciseCatalogService }>) {
  const [selectedExercise, selectExercise] = useState<CatalogExerciseSummary | null>(null);
  return (
    <CatalogContext.Provider value={{ service, selectedExercise, selectExercise }}>
      {children}
    </CatalogContext.Provider>
  );
}

function useCatalogContext() {
  const context = useContext(CatalogContext);
  if (!context) throw new Error('ExerciseCatalogProvider is required.');
  return context;
}

export function useCatalogExerciseDetailViewModel(catalogId: string | undefined) {
  const { selectedExercise } = useCatalogContext();
  return selectedExercise?.exercise.catalogId === catalogId ? selectedExercise : null;
}

export function useTemplateCatalogExerciseViewModel(snapshot: CatalogExercise) {
  const { service } = useCatalogContext();
  return useResource(useCallback(async () => {
    const result = await service.loadCatalog().catch(() => null);
    const exercise = result && result.status !== 'failure'
      ? result.exercises.find(item => item.catalogId === snapshot.catalogId)
      : undefined;
    return summarizeCatalogExercise(exercise ?? snapshot);
  }, [service, snapshot]));
}

export interface CatalogExerciseSummary {
  readonly exercise: CatalogExercise;
  readonly primaryGroups: readonly string[];
  readonly secondaryGroups: readonly string[];
  readonly equipment: string;
}

function summarizeCatalogExercise(exercise: CatalogExercise): CatalogExerciseSummary {
  return {
    exercise,
    primaryGroups: groupMuscles(exercise.primaryMuscles, 'primary'),
    secondaryGroups: groupMuscles(exercise.secondaryMuscles, 'secondary'),
    equipment: equipmentLabel(equipmentType(exercise.equipment)),
  };
}

type CatalogState =
  | { readonly status: 'loading' }
  | { readonly status: 'failure'; readonly error: Extract<CatalogLoadResult, { status: 'failure' }>['error'] }
  | { readonly status: 'ready'; readonly exercises: readonly CatalogExerciseSummary[]; readonly categories: ReturnType<typeof categoryTotals>; readonly rejectedRecords: number };

export function useExerciseCatalogViewModel() {
  const { service, selectExercise } = useCatalogContext();
  const [state, setState] = useState<CatalogState>({ status: 'loading' });
  const [equipment, setEquipment] = useState(() => new Set<EquipmentType>());
  function toggleEquipment(types: EquipmentType[]) {
    setEquipment(current => {
      const clear = types.every(type => current.has(type));
      const next = new Set(current);
      for (const type of types) {
        if (clear) next.delete(type);
        else next.add(type);
      }
      return next;
    });
  }
  const [query, setQuery] = useState('');
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setState({ status: 'loading' });
    void service.loadCatalog().then((result) => {
      if (!active) return;
      if (result.status === 'failure') {
        setState({ status: 'failure', error: result.error });
        return;
      }
      // Reuse the collator across comparisons to avoid constructing one for every pair on Android.
      const { compare } = new Intl.Collator('en');
      const exercises = [...result.exercises]
        .sort((a, b) => compare(a.name, b.name))
        .map(summarizeCatalogExercise);
      setState({ status: 'ready', exercises, categories: categoryTotals(result.exercises), rejectedRecords: result.rejectedRecords });
    });
    return () => {
      active = false;
      // Detail shares only this visit's selected record. Leaving the catalog
      // releases it rather than keeping an app-wide catalog cache.
      selectExercise(null);
    };
  }, [service, selectExercise]);
  const search = query.trim().toLowerCase();
  const exercises = state.status === 'ready' ? state.exercises : [];
  const visibleExercises = exercises.filter((item) => {
    const matchesName = item.exercise.name.toLowerCase().includes(search);
    const matchesGroup = selectedGroup === null || item.primaryGroups.includes(selectedGroup);
    const matchesEquipment = !equipment.size || equipment.has(equipmentType(item.exercise.equipment));
    return matchesName && matchesGroup && matchesEquipment;
  });
  const groups = [...new Set(exercises.flatMap((item) => item.primaryGroups))].sort();
  return {
    state: state.status === 'ready' ? { ...state, exercises: visibleExercises } : state,
    groups,
    equipment,
    toggleEquipment,
    clearEquipment: () => setEquipment(new Set()),
    query,
    setQuery,
    selectedGroup,
    setSelectedGroup,
    selectExercise,
  };
}
