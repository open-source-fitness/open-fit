import * as SwitchPrimitive from '@rn-primitives/switch';
import type { ComponentProps } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '../viewmodels/theme';

// React Native Reusables Switch, adapted to OpenFit's StyleSheet and theme.
type SwitchProps = Pick<ComponentProps<typeof SwitchPrimitive.Root>,
  'checked' | 'disabled' | 'onCheckedChange' | 'accessibilityLabel'>;

export function Switch({ checked, disabled, ...props }: SwitchProps) {
  const { colors } = useTheme();
  return (
    <SwitchPrimitive.Root {...props} checked={checked} disabled={disabled}
      style={[styles.control, disabled && styles.disabled]}>
      <View pointerEvents="none" style={[styles.track, {
        backgroundColor: checked ? colors.accent : colors.surfaceStrong,
        borderColor: checked ? colors.accent : colors.secondary,
      }]}>
        <SwitchPrimitive.Thumb style={[styles.thumb, {
          alignSelf: checked ? 'flex-end' : 'flex-start',
          backgroundColor: checked ? colors.onAccent : colors.secondary,
        }]} />
      </View>
    </SwitchPrimitive.Root>
  );
}

const styles = StyleSheet.create({
  control: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.5 },
  track: { width: 42, height: 24, borderWidth: 1, borderRadius: 12, paddingHorizontal: 2, justifyContent: 'center' },
  thumb: { width: 18, height: 18, borderRadius: 9 },
});
