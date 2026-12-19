import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { categorySelection, equipmentLabel, type EquipmentCategory, type EquipmentType } from '../viewmodels/catalog-equipment';
import { useTheme } from '../viewmodels/theme';
import { CatalogDropdown } from './catalog-dropdown';
import { Copy } from './ui';

interface EquipmentDropdownProps {
  categories: EquipmentCategory[];
  selected: ReadonlySet<EquipmentType>;
  expanded: boolean;
  onToggle(): void;
  onClear(): void;
  onSelect(types: EquipmentType[]): void;
}

function EquipmentRow({ label, count, types, selected, onSelect }: EquipmentCategory &
  Pick<EquipmentDropdownProps, 'selected' | 'onSelect'>) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const checked = categorySelection(types, selected);
  return (
    <View>
      <View style={styles.row}>
        <Pressable accessibilityRole="checkbox" accessibilityState={{ checked }}
          accessibilityLabel={`${label}, ${count} ${count === 1 ? 'exercise' : 'exercises'}`}
          onPress={() => onSelect(types)} style={[styles.choice, styles.parent]}>
          <Ionicons name={checked === 'mixed' ? 'remove-circle-outline' : checked ? 'checkbox' : 'square-outline'}
            size={21} color={colors.text} accessible={false} />
          <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
          <Copy kind="muted">{count}</Copy>
        </Pressable>
        {types.length > 1 ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`${label} types`} accessibilityState={{ expanded: open }}
            onPress={() => setOpen(!open)} style={styles.arrow}>
            <Ionicons name={open ? 'chevron-down' : 'chevron-forward'} size={18} color={colors.secondary} accessible={false} />
          </Pressable>
        ) : <View style={styles.arrow} />}
      </View>
      {open && types.map(type => (
        <Pressable key={type} accessibilityRole="checkbox" accessibilityLabel={equipmentLabel(type)}
          accessibilityState={{ checked: selected.has(type) }} onPress={() => onSelect([type])}
          style={[styles.choice, styles.child]}>
          <Ionicons name={selected.has(type) ? 'checkbox' : 'square-outline'} size={20} color={colors.text} accessible={false} />
          <Text style={[styles.label, { color: colors.text }]}>{equipmentLabel(type)}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function EquipmentDropdown({ categories, selected, expanded, onToggle, onClear, onSelect }: EquipmentDropdownProps) {
  const labels = categories.flatMap(({ types, label }) => categorySelection(types, selected) === true
    ? [label] : types.filter(type => selected.has(type)).map(equipmentLabel));
  const summary = labels.length > 1 ? `${labels[0]} + ${labels.length - 1} more` : labels[0] ?? 'All';
  return (
    <CatalogDropdown label={`Equipment: ${summary}`} expanded={expanded}
      onToggle={onToggle} onClear={selected.size ? onClear : undefined}>
      {categories.map(category => (
        <EquipmentRow key={category.label} {...category} selected={selected} onSelect={onSelect} />
      ))}
    </CatalogDropdown>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  choice: { flexDirection: 'row', gap: 8, alignItems: 'center', minHeight: 48, paddingVertical: 8 },
  parent: { flex: 1, paddingLeft: 12 },
  arrow: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  child: { paddingLeft: 40, paddingRight: 12 },
  label: { fontSize: 16, flex: 1 },
});
