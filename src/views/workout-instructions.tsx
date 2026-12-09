import Ionicons from '@expo/vector-icons/Ionicons';
import * as Collapsible from '@rn-primitives/collapsible';
import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { useTheme } from '../viewmodels/theme';
import { Copy } from './ui';

export function WorkoutInstructions({ instructions }: { instructions?: readonly string[] }) {
  const [open, setOpen] = useState(false);
  const { colors } = useTheme();
  return (
    <Collapsible.Root open={open} onOpenChange={setOpen} style={[styles.panel, { borderColor: colors.border }]}>
      <Collapsible.Trigger accessibilityLabel="Instructions" style={styles.trigger}>
        <Copy kind="heading">Instructions</Copy>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.secondary} accessible={false} />
      </Collapsible.Trigger>
      <Collapsible.Content style={styles.content}>
        {instructions?.length ? instructions.map((instruction, index) => (
          <Copy key={index}>{index + 1}. {instruction}</Copy>
        )) : <Copy kind="muted">No instructions available for this exercise.</Copy>}
      </Collapsible.Content>
    </Collapsible.Root>
  );
}

const styles = StyleSheet.create({
  panel: { borderBottomWidth: StyleSheet.hairlineWidth, borderTopWidth: StyleSheet.hairlineWidth },
  trigger: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  content: { gap: 8, paddingBottom: 12 },
});
