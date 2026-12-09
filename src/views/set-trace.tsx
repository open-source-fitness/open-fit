import type { PropsWithChildren, ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../viewmodels/theme';
import { TraceNode, type TraceConnections } from './trace';

export function SetTraceRow({ number, connectAbove, connectBelow, action, accessibilityLabel, children }: PropsWithChildren<{
  number: number;
  action?: ReactNode;
  accessibilityLabel?: string;
} & TraceConnections>) {
  const { colors } = useTheme();
  return (
    <View collapsable={false} accessible={Boolean(accessibilityLabel)} accessibilityLabel={accessibilityLabel} style={styles.row}>
      <TraceNode connectAbove={connectAbove} connectBelow={connectBelow}>
        <View style={[styles.marker, { borderColor: colors.secondary }]} />
      </TraceNode>
      <View style={styles.content}>
        <View style={styles.heading}>
          <Text style={[styles.title, { color: colors.text }]}>Set {number}</Text>
          {action}
        </View>
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 4 },
  marker: { width: 12, height: 12, borderRadius: 6, borderWidth: 2 },
  content: { flex: 1, gap: 4, paddingVertical: 10 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { fontSize: 20, flexShrink: 1 },
});
