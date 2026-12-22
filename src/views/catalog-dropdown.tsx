import Ionicons from '@expo/vector-icons/Ionicons';
import type { PropsWithChildren } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { controlRadius } from '../theme/palette';
import { useTheme } from '../viewmodels/theme';

interface CatalogDropdownProps {
  label: string;
  expanded: boolean;
  onToggle(): void;
  onClear?: () => void;
}

export function CatalogDropdown({ label, expanded, onToggle, onClear, children }: PropsWithChildren<CatalogDropdownProps>) {
  const { colors } = useTheme();
  return (
    <View style={styles.container}>
      <View style={[styles.trigger, { borderColor: expanded ? colors.text : colors.secondary, backgroundColor: colors.surface }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded }}
          onPress={onToggle} style={({ pressed }) => [styles.toggle, pressed && { backgroundColor: colors.surfaceStrong }]}>
          <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
          <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={colors.secondary} accessible={false} />
        </Pressable>
        {onClear && (
          <Pressable accessibilityRole="button" accessibilityLabel="Clear equipment" onPress={onClear} style={styles.clear}>
            <Ionicons name="close-circle-outline" size={20} color={colors.secondary} accessible={false} />
          </Pressable>
        )}
      </View>
      {expanded && (
        <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled"
          style={[styles.menu, { backgroundColor: colors.surface, borderColor: colors.border }]}
          contentContainerStyle={styles.content}>
          {children}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 4 },
  trigger: { flexDirection: 'row', borderRadius: controlRadius, borderWidth: 1 },
  clear: { width: 48, alignItems: 'center', justifyContent: 'center' },
  toggle: {
    flex: 1,
    flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 12,
    paddingVertical: 8, borderRadius: controlRadius,
  },
  label: { flex: 1, fontSize: 16 },
  menu: { maxHeight: 252, borderWidth: 1, borderRadius: controlRadius },
  content: { padding: 4 },
});
