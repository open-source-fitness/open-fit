import { useLocalSearchParams, useRouter } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Linking, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { CatalogExercise } from '../models/exercise';
import { controlRadius, screenGutter } from '../theme/palette';
import { useExerciseCatalogViewModel } from '../viewmodels/exercise-catalog';
import { useTemplateCatalogSelection } from '../viewmodels/template-editor';
import { useTheme } from '../viewmodels/theme';
import { Button, Card, Copy } from './ui';
import { CatalogExerciseFacts, catalogExerciseFacts } from './catalog-exercise-facts';
import { CatalogDropdown } from './catalog-dropdown';
import { ExerciseThumbnail } from './exercise-thumbnail';

export function ExerciseCatalogScreen() {
  const {
    state, query, setQuery, groups, selectedGroup, setSelectedGroup, selectExercise,
    equipment, toggleEquipment, clearEquipment,
  } = useExerciseCatalogViewModel();
  const [openFilter, setOpenFilter] = useState<'muscle' | 'equipment' | null>(null);
  const { colors } = useTheme();
  const router = useRouter();
  const { draftId } = useLocalSearchParams<{ draftId?: string }>();
  const headerHeight = useHeaderHeight();
  const selection = useTemplateCatalogSelection(draftId);
  const [checkedExercises, setCheckedExercises] = useState(() => new Map<string, CatalogExercise>());
  const count = checkedExercises.size;

  function toggleExercise(exercise: CatalogExercise) {
    setCheckedExercises((current) => {
      const next = new Map(current);
      if (next.has(exercise.catalogId)) next.delete(exercise.catalogId);
      else next.set(exercise.catalogId, exercise);
      return next;
    });
  }

  return (
    <KeyboardAvoidingView style={styles.catalog} keyboardVerticalOffset={headerHeight}
      behavior={draftId && Platform.OS === 'ios' ? 'padding' : undefined}>
      <SafeAreaView edges={['left', 'right', 'bottom']} style={[styles.catalog, { backgroundColor: colors.background }]}>
        <FlatList
          style={styles.catalog}
          keyboardShouldPersistTaps="handled"
          data={state.status === 'ready' ? state.exercises : []}
          keyExtractor={(item) => item.exercise.catalogId}
          renderItem={({ item }) => {
            const { exercise } = item;
            const checked = checkedExercises.has(exercise.catalogId);
            return (
              <View style={[styles.item, { borderColor: colors.border }]}>
                {draftId ? (
                  <Pressable accessibilityRole="checkbox" accessibilityLabel={`Select ${exercise.name}`}
                    accessibilityState={{ checked, disabled: !selection.available }} disabled={!selection.available}
                    onPress={() => toggleExercise(exercise)}
                    style={({ pressed }) => [styles.checkbox, { opacity: pressed || !selection.available ? 0.6 : 1 }]}>
                    <View style={[styles.checkboxIndicator, {
                      borderColor: checked ? colors.accent : colors.secondary,
                      backgroundColor: checked ? colors.accent : colors.background,
                    }]}>
                      {checked && <Ionicons name="checkmark" size={18} color={colors.onAccent} accessible={false} />}
                    </View>
                  </Pressable>
                ) : null}
                <Pressable accessibilityRole="button" accessibilityLabel={`View ${exercise.name}. ${catalogExerciseFacts(item).join('. ')}`}
                  style={({ pressed }) => [styles.itemLink, { backgroundColor: pressed ? colors.surfaceStrong : undefined }]}
                  onPress={() => {
                    selectExercise(item);
                    router.push({ pathname: '/templates/catalog-exercise', params: { catalogId: exercise.catalogId } });
                  }}>
                  <ExerciseThumbnail images={exercise.images} />
                  <View style={styles.itemContent}>
                    <Copy kind="heading">{exercise.name}</Copy>
                    <CatalogExerciseFacts item={item} />
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={colors.secondary} accessible={false} />
                </Pressable>
              </View>
            );
          }}
          contentContainerStyle={styles.list}
          ListEmptyComponent={state.status === 'ready' ? (
            <Card>
              <Copy>No matching exercises</Copy>
              <Button label="Clear search and filter" onPress={() => { setQuery(''); clearEquipment(); setSelectedGroup(null); setOpenFilter(null); }} />
            </Card>
          ) : undefined}
          ListHeaderComponent={
            <View style={styles.header}>
              <Copy kind="title">Exercise catalog</Copy>
              <Pressable accessibilityRole="link" onPress={() => void Linking.openURL('https://repdb.co')} style={styles.credit}>
                <Text style={{ color: colors.text, fontSize: 15, textDecorationLine: 'underline' }}>Exercise data by RepDB</Text>
              </Pressable>
              {state.status === 'loading' ? <ActivityIndicator accessibilityLabel="Loading exercise catalog" color={colors.text} /> : null}
              {state.status === 'failure' ? (
                <Card>
                  <Copy>We couldn’t load the exercise catalog.</Copy>
                  <Button label="Back" onPress={() => router.back()} />
                </Card>
              ) : null}
              {state.status === 'ready' && state.rejectedRecords > 0 ? <Copy kind="muted">Some exercises couldn’t be loaded</Copy> : null}
              {state.status === 'ready' ? (
                <>
                  <TextInput
                    accessibilityRole="search"
                    accessibilityLabel="Search exercises"
                    placeholder="Search exercises"
                    placeholderTextColor={colors.secondary}
                    value={query}
                    onChangeText={setQuery}
                    onFocus={() => setOpenFilter(null)}
                    autoCorrect={false}
                    style={[styles.search, { color: colors.text, backgroundColor: colors.background, borderColor: colors.secondary }]}
                  />
                  <CatalogDropdown label={`Muscle group: ${selectedGroup ?? 'All muscles'}`}
                    expanded={openFilter === 'muscle'} onToggle={() => setOpenFilter(openFilter === 'muscle' ? null : 'muscle')}>
                    {[null, ...groups].map((group) => (
                      <Pressable key={group ?? 'all'} accessibilityRole="button"
                        accessibilityLabel={group ?? 'All muscles'}
                        accessibilityState={{ selected: selectedGroup === group }}
                        onPress={() => { setSelectedGroup(group); setOpenFilter(null); }}
                        style={({ pressed }) => [styles.group, {
                          backgroundColor: pressed || selectedGroup === group ? colors.surfaceStrong : colors.surface,
                        }]}>
                        <Text style={{ color: colors.text, fontSize: 16, flex: 1 }}>{group ?? 'All muscles'}</Text>
                        {selectedGroup === group && <Ionicons name="checkmark" size={18} color={colors.text} accessible={false} />}
                      </Pressable>
                    ))}
                  </CatalogDropdown>
                  <CatalogDropdown label={`Equipment: ${equipment.join(', ') || 'All'}`}
                    onClear={equipment.length ? clearEquipment : undefined} expanded={openFilter === 'equipment'}
                    onToggle={() => setOpenFilter(openFilter === 'equipment' ? null : 'equipment')}>
                    {state.categories.map(({ label, count }) => (
                      <Pressable key={label} accessibilityRole="checkbox"
                        accessibilityLabel={`${label}, ${count} ${count === 1 ? 'exercise' : 'exercises'}`}
                        accessibilityState={{ checked: equipment.includes(label) }}
                        onPress={() => toggleEquipment(label)}
                        style={styles.group}>
                        <Ionicons name={equipment.includes(label) ? 'checkbox' : 'square-outline'}
                          size={21} color={colors.text} accessible={false} />
                        <Text style={{ color: colors.text, fontSize: 16, flex: 1 }}>{label}</Text>
                        <Copy kind="muted">{count}</Copy>
                      </Pressable>
                    ))}
                  </CatalogDropdown>
                </>
              ) : null}
            </View>
          }
        />
        {draftId && state.status === 'ready' ? (
          <View style={[styles.footer, { borderColor: colors.border, backgroundColor: colors.surface }]}>
            <View style={styles.footerContent} accessibilityLiveRegion="polite">
              <Button label={count ? `Add ${count} ${count === 1 ? 'exercise' : 'exercises'}` : 'Add exercises'}
                variant="primary" disabled={!selection.available || count === 0}
                onPress={() => selection.add([...checkedExercises.values()])} />
            </View>
          </View>
        ) : null}
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  catalog: { flex: 1 },
  list: { paddingHorizontal: screenGutter, paddingTop: 24, paddingBottom: 32, maxWidth: 700, width: '100%', alignSelf: 'center' },
  header: { gap: 12, paddingBottom: 16 },
  credit: { minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start' },
  item: { borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center' },
  itemLink: { flex: 1, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
  itemContent: { flex: 1, gap: 4 },
  checkbox: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  checkboxIndicator: { width: 24, height: 24, borderWidth: 1, borderRadius: controlRadius, alignItems: 'center', justifyContent: 'center' },
  footer: { paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth },
  footerContent: { paddingHorizontal: screenGutter, maxWidth: 700, width: '100%', alignSelf: 'center' },
  search: { borderWidth: 1, borderRadius: controlRadius, padding: 12, minHeight: 48, fontSize: 16 },
  group: { gap: 8, flexDirection: 'row', alignItems: 'center', borderRadius: controlRadius, padding: 12, minHeight: 48 },
});
