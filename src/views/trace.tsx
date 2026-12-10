import type { PropsWithChildren } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '../viewmodels/theme';

export type TraceConnections = { connectAbove: boolean; connectBelow: boolean };

export function TraceNode({ connectAbove, connectBelow, children }: PropsWithChildren<TraceConnections>) {
  const { colors } = useTheme();
  return (
    <View style={styles.rail}>
      <View pointerEvents="none" style={[styles.connector, connectAbove && { backgroundColor: colors.border }]} />
      {children}
      <View pointerEvents="none" style={[styles.connector, connectBelow && { backgroundColor: colors.border }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  rail: { alignSelf: 'stretch', alignItems: 'center' },
  connector: { flex: 1, width: 1 },
});
