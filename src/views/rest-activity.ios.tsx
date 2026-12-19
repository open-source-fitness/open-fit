import { Button, HStack, ProgressView, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  accessibilityLabel, activityBackgroundTint, buttonStyle, controlSize, font, foregroundStyle, frame,
  lineLimit, padding, progressViewStyle, scaleEffect, tint,
} from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity, type LiveActivityEnvironment } from 'expo-widgets';
import type { LiveRest } from '../services/rest-alerts';

function RestActivity(rest: LiveRest & { interactive: boolean; stepSeconds: number }, environment: LiveActivityEnvironment) {
  'widget';
  // The circular progress view includes its own countdown while the app is suspended.
  const interval = {
    lower: new Date(rest.deadline - rest.durationSeconds * 1000),
    upper: new Date(rest.deadline),
  };
  const stale = environment.isStale || Date.now() >= rest.deadline;
  // Enlarge the native control while keeping its digits at 15 pt after scaling.
  const zoom = 1.25;
  const ring = (size?: number) => stale ? <Text>✓</Text> : (
    <ProgressView timerInterval={interval} countsDown
      modifiers={[
        progressViewStyle('circular'), tint('#80B817'),
        ...(size ? [
          controlSize('large'), font({ size: 8 / zoom }),
          frame({ width: size / zoom, height: size / zoom }),
          scaleEffect(zoom), frame({ width: size, height: size }),
        ] : []),
      ]} />
  );
  const progress = (
    <HStack spacing={0}>
      <Text modifiers={[font({ weight: 'semibold' }), lineLimit(1)]}>
        {`${rest.completedSets} of ${rest.totalSets} complete`}
      </Text>
      <Spacer />
    </HStack>
  );
  const controls = stale || !rest.interactive ? null : (
    <HStack spacing={12} modifiers={[buttonStyle('bordered')]}>
      <Button label="−" target={`shorten:${rest.id}`}
        modifiers={[tint('#E53935'), accessibilityLabel(`Subtract ${rest.stepSeconds} seconds`)]} />
      <Button label="+" target={`extend:${rest.id}`}
        modifiers={[tint('#299C50'), accessibilityLabel(`Add ${rest.stepSeconds} seconds`)]} />
      <Spacer />
      <Button label="Skip rest" target={`skip:${rest.id}`} />
    </HStack>
  );
  // The Dynamic Island retains its system backdrop and foreground contrast.
  const bannerStyle = [
    activityBackgroundTint(rest.backgroundColor), foregroundStyle(rest.textColor), tint(rest.textColor),
  ];
  return {
    banner: (
      <VStack alignment="leading" spacing={6} modifiers={[padding({ horizontal: 14, vertical: 9 }), ...bannerStyle]}>
        <HStack spacing={12}>{ring()}{progress}</HStack>
        {controls}
      </VStack>
    ),
    bannerSmall: <HStack modifiers={bannerStyle}>{ring()}{progress}</HStack>,
    compactLeading: ring(),
    compactTrailing: <Text>{`${rest.completedSets}/${rest.totalSets}`}</Text>,
    minimal: ring(),
    expandedLeading: ring(),
    expandedCenter: progress,
    expandedBottom: controls,
  };
}

export const restActivity = createLiveActivity('OpenFitRest', RestActivity);
