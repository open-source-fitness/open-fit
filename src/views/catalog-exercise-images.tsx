import { useRef, useState, type ComponentRef } from 'react';
import { Image } from 'expo-image';
import { ActivityIndicator, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import type { ExerciseImages } from '../models/exercise';
import { exerciseImageSource } from '../services/exercise-image-source';
import { screenGutter } from '../theme/palette';
import { useTheme } from '../viewmodels/theme';
import { Button, Copy } from './ui';

export function CatalogExerciseImages({ images, name, maxImageSize, controls = 'buttons' }: {
  images?: ExerciseImages;
  name: string;
  maxImageSize?: number;
  controls?: 'buttons' | 'carousel';
}) {
  const window = useWindowDimensions();
  const [width, setWidth] = useState(Math.max(1, Math.min(window.width, 700) - screenGutter * 2));
  const [active, setActive] = useState(0);
  const { colors } = useTheme();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const pages = images?.preferred === 'pair'
    ? [{ label: 'Start', reference: images.pair.start }, { label: 'Peak', reference: images.pair.peak }]
    : [{ label: 'Illustration', reference: images?.main }];

  function showPage(index: number) {
    setActive(index);
    scroll.current?.scrollTo({ x: index * width, animated: true });
  }

  return (
    <View style={styles.gallery} onLayout={({ nativeEvent }) => {
      if (nativeEvent.layout.width > 0) setWidth(nativeEvent.layout.width);
    }}>
      <ScrollView
        ref={scroll}
        accessibilityLabel="Exercise images"
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        scrollEnabled={pages.length > 1}
        onContentSizeChange={() => scroll.current?.scrollTo({ x: active * width, animated: false })}
        onMomentumScrollEnd={({ nativeEvent }) => {
          const pageWidth = nativeEvent.layoutMeasurement.width;
          if (pageWidth > 0) setActive(Math.max(0, Math.min(pages.length - 1, Math.round(nativeEvent.contentOffset.x / pageWidth))));
        }}
      >
        {pages.map((page, index) => (
          <View key={page.label} style={{ width }} accessibilityElementsHidden={index !== active} importantForAccessibility={index === active ? 'auto' : 'no-hide-descendants'}>
            <CatalogImage key={page.reference} reference={page.reference} name={name} label={page.label}
              size={Math.min(width, maxImageSize ?? width)} />
          </View>
        ))}
      </ScrollView>
      {controls === 'carousel' && pages.length > 1 ? (
        <View accessible accessibilityRole="adjustable" accessibilityLabel="Exercise image position"
          accessibilityValue={{ text: `${pages[active].label}, ${active + 1} of ${pages.length}` }}
          accessibilityActions={[
            ...(active > 0 ? [{ name: 'decrement', label: 'Previous image' }] : []),
            ...(active < pages.length - 1 ? [{ name: 'increment', label: 'Next image' }] : []),
          ]}
          onAccessibilityAction={({ nativeEvent }) => {
            if (nativeEvent.actionName === 'increment' && active < pages.length - 1) showPage(active + 1);
            if (nativeEvent.actionName === 'decrement' && active > 0) showPage(active - 1);
          }}
          style={styles.pagination}>
          <Copy kind="muted">{pages[active].label} · {active + 1} of {pages.length}</Copy>
          <View style={styles.dots}>
            {pages.map((page, index) => <View key={page.label} style={[styles.dot, {
              borderColor: colors.secondary, backgroundColor: active === index ? colors.text : undefined,
            }]} />)}
          </View>
        </View>
      ) : controls === 'buttons' ? <Copy>{pages[active].label} · {active + 1} of {pages.length}</Copy> : null}
      {controls === 'buttons' && pages.length > 1 ? (
        <View style={styles.controls}>
          <View style={styles.control}><Button label="Previous image" disabled={active === 0} onPress={() => showPage(active - 1)} /></View>
          <View style={styles.control}><Button label="Next image" disabled={active === pages.length - 1} onPress={() => showPage(active + 1)} /></View>
        </View>
      ) : null}
    </View>
  );
}

function CatalogImage({ reference, name, label, size }: {
  reference: string | undefined;
  name: string;
  label: string;
  size: number;
}) {
  const [status, setStatus] = useState<'loading' | 'loaded' | 'failed'>(reference ? 'loading' : 'failed');
  const { colors } = useTheme();
  return (
    <View style={[styles.image, { backgroundColor: colors.surface, width: size, height: size }]}>
      {status === 'failed' ? <Copy>Image unavailable</Copy> : (
        <Image
          accessible
          accessibilityRole="image"
          accessibilityLabel={`${name} — ${label} image`}
          source={exerciseImageSource(reference)}
          contentFit="contain"
          style={StyleSheet.absoluteFill}
          onLoad={() => setStatus('loaded')}
          onError={() => setStatus('failed')}
        />
      )}
      {status === 'loading' ? <ActivityIndicator accessibilityLabel={`Loading ${label} image`} color={colors.text} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  gallery: { gap: 12 },
  controls: { flexDirection: 'row', gap: 12 },
  control: { flex: 1 },
  pagination: { alignItems: 'center', gap: 6 },
  dots: { flexDirection: 'row', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, borderWidth: 1 },
  image: { alignSelf: 'center', justifyContent: 'center', alignItems: 'center' },
});
