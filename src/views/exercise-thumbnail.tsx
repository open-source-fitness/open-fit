import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { ExerciseImages } from '../models/exercise';
import { exerciseImageSource } from '../services/exercise-image-source';
import { controlRadius } from '../theme/palette';
import { useTheme } from '../viewmodels/theme';

export function ExerciseThumbnail({ images, size = 40 }: { images?: ExerciseImages; size?: number }) {
  const { colors } = useTheme();
  const reference = images?.preferred === 'pair' ? images.pair.start : images?.main;
  const [failedReference, setFailedReference] = useState<string>();
  const source = reference && failedReference !== reference ? exerciseImageSource(reference) : undefined;

  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[styles.frame, { width: size, height: size, backgroundColor: colors.surfaceStrong }]}>
      {source ? <Image testID="exercise-thumbnail" source={source} recyclingKey={reference} contentFit="contain"
        style={StyleSheet.absoluteFill} onError={() => setFailedReference(reference)} />
        : <Ionicons name="image-outline" size={Math.round(size * 0.45)} color={colors.secondary} accessible={false} />}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { borderRadius: controlRadius, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
});
