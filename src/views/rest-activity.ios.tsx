import { Button, HStack, ProgressView, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { buttonStyle, font, frame, lineLimit, monospacedDigit, padding, progressViewStyle, tint } from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity, type LiveActivityEnvironment } from 'expo-widgets';
import type { LiveRest } from '../services/rest-alerts';

function RestActivity(rest: LiveRest & { interactive: boolean }, environment: LiveActivityEnvironment) {
  'widget';
  // The system evaluates both timer views while JavaScript is suspended.
  const interval = {
    lower: new Date(rest.deadline - rest.durationSeconds * 1000),
    upper: new Date(rest.deadline),
  };
  const stale = environment.isStale || Date.now() >= rest.deadline;
  const ring = stale ? <Text>✓</Text> : (
    <ProgressView timerInterval={interval} countsDown
      modifiers={[progressViewStyle('circular'), tint('#80B817')]} />
  );
  const time = stale ? <Text>Ready</Text> : (
    <Text timerInterval={interval} countsDown modifiers={[monospacedDigit(), frame({ width: 58 })]} />
  );
  const targets = (
    <VStack alignment="leading" spacing={3}>
      <Text modifiers={[font({ weight: 'semibold' }), lineLimit(1)]}>{rest.exerciseName}</Text>
      <Text modifiers={[font({ textStyle: 'caption' })]}>
        {`Set ${rest.nextSetNumber} · ${rest.targetWeight} lb × ${rest.targetReps} reps`}
      </Text>
    </VStack>
  );
  const controls = stale || !rest.interactive ? null : (
    <HStack spacing={12} modifiers={[buttonStyle('bordered')]}>
      <Button label="−15s" target={`shorten:${rest.id}`} />
      <Button label="+15s" target={`extend:${rest.id}`} />
      <Spacer />
      <Button label="Skip rest" target={`skip:${rest.id}`} />
    </HStack>
  );
  return {
    banner: (
      <VStack spacing={8} modifiers={[padding({ all: 14 })]}>
        <HStack spacing={10}>{ring}{targets}<Spacer />{time}</HStack>
        {controls}
      </VStack>
    ),
    bannerSmall: <HStack>{ring}{time}</HStack>,
    compactLeading: ring,
    compactTrailing: time,
    minimal: ring,
    expandedLeading: ring,
    expandedCenter: targets,
    expandedTrailing: time,
    expandedBottom: controls,
  };
}

export const restActivity = createLiveActivity('OpenFitRest', RestActivity);
