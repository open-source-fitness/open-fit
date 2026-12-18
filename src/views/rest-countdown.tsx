import { useKeepAwake } from 'expo-keep-awake';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef, useState } from 'react';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Animated, AppState, Easing, Pressable, useWindowDimensions, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import type { ActiveWorkoutSession } from '../models/workout';
import type { RestTimer } from '../models/rest-timer';
import { useRemainingSeconds } from '../viewmodels/rest-timer';
import { useWorkouts } from '../viewmodels/workout-provider';
import { maxRestSeconds, restStepSeconds } from '../services/rest-preference-store';
import { useTheme } from '../viewmodels/theme';
import { durationLabel } from './duration-label';
import { Button, Copy } from './ui';

const bannerPadding = 12;
const bannerContentHeight = 48;
const bannerHeight = bannerContentHeight + 2 * bannerPadding;
const bubbleSize = 56;
const radius = 112;
const circumference = 2 * Math.PI * radius;

export function CompactRest({ session, expand, disabled = false }: {
  session: ActiveWorkoutSession;
  expand(exerciseId: string): void;
  disabled?: boolean;
}) {
  const { logging } = useWorkouts();
  const rest = logging.rest.active;
  if (!rest || rest.sessionId !== session.id) return null;
  const exercise = session.exercises.find(item => item.id === rest.sessionExerciseId);
  if (!exercise) return null;
  return <RestBanner rest={rest} name={exercise.name} disabled={disabled}
    expand={() => expand(exercise.id)} skip={() => logging.rest.control(rest.id, 'skip')} />;
}

function RestBanner({ rest, name, disabled, expand, skip }: {
  rest: RestTimer;
  name: string;
  disabled: boolean;
  expand(): void;
  skip(): void;
}) {
  const { logging } = useWorkouts();
  const time = durationLabel(useRemainingSeconds(rest.deadline, logging.rest.clock));
  const { colors } = useTheme();
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: bannerPadding, backgroundColor: colors.surfaceStrong }}>
    <Pressable style={{ flex: 1, minHeight: bannerContentHeight }} accessibilityRole="button"
      accessibilityLabel={`${name}, rest ${time}`} accessibilityHint="Open the expanded rest timer"
      disabled={disabled} onPress={expand}>
      <Copy kind="label">{name}</Copy>
      <Copy kind="heading">{time}</Copy>
    </Pressable>
    <Button label="Skip rest" disabled={disabled} onPress={skip} />
  </View>;
}

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

function ringOffset(remainingMs: number, durationSeconds: number) {
  return circumference * (1 - Math.min(1, Math.max(0, remainingMs) / (durationSeconds * 1000)));
}

function useRestAnimation({ deadline, durationSeconds }: RestTimer, clock: () => number, reduceMotion: boolean) {
  const [offset] = useState(() => new Animated.Value(ringOffset(deadline - clock(), durationSeconds)));
  const [scale] = useState(() => new Animated.Value(1));
  const previous = useRef(deadline);

  useEffect(() => {
    const adjusted = previous.current !== deadline;
    previous.current = deadline;
    if (reduceMotion) return;

    function start(ease: boolean) {
      const remaining = Math.max(0, deadline - clock());
      // Account for time spent easing so the ring still finishes at the saved deadline.
      const transition = ease ? Math.min(320, remaining) : 0;
      const target = ringOffset(remaining - transition, durationSeconds);
      if (!transition) offset.setValue(target);
      const drain = Animated.timing(offset, {
        toValue: circumference, duration: remaining - transition,
        easing: Easing.linear, useNativeDriver: false, isInteraction: false,
      });
      if (!transition) return drain.start();
      Animated.sequence([
        Animated.timing(offset, {
          toValue: target, duration: transition, easing: Easing.out(Easing.cubic),
          useNativeDriver: false, isInteraction: false,
        }),
        drain,
      ]).start();
      Animated.sequence([
        Animated.timing(scale, { toValue: 1.07, duration: 110, useNativeDriver: true }),
        Animated.timing(scale, { toValue: 1, duration: 210, useNativeDriver: true }),
      ]).start();
    }

    function stop() {
      offset.stopAnimation();
      scale.setValue(1);
    }
    start(adjusted);
    const subscription = AppState.addEventListener('change', state => {
      stop();
      if (state === 'active') start(false);
    });
    return () => {
      subscription.remove();
      stop();
    };
  }, [clock, deadline, durationSeconds, offset, reduceMotion, scale]);
  return { offset, scale };
}

function Adjustment({ add, disabled = false, onPress }: { add: boolean; disabled?: boolean; onPress(): void }) {
  const { colors } = useTheme();
  const color = add ? colors.success : colors.error;
  return <Pressable accessibilityRole="button" accessibilityLabel={`${add ? 'Add' : 'Subtract'} ${restStepSeconds} seconds`}
    disabled={disabled} onPress={onPress}
    style={({ pressed }) => ({
      width: 60, height: 60, borderRadius: 30, borderWidth: 2, borderColor: color,
      alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.35 : pressed ? 0.65 : 1,
      backgroundColor: pressed ? colors.surfaceStrong : colors.surface,
    })}>
    <Ionicons name={add ? 'add' : 'remove'} size={32} color={color} />
  </Pressable>;
}

function animateBanner(progress: Animated.Value, toValue: 0 | 1) {
  return Animated.timing(progress, {
    toValue, duration: 540, easing: Easing.linear, useNativeDriver: true,
  });
}

function useBannerMotion(reopening: boolean, reduceMotion: boolean, collapse: () => void) {
  const { height } = useWindowDimensions();
  const header = useHeaderHeight();
  const { bottom } = useSafeAreaInsets();
  const [ring, setRing] = useState({ center: 0, size: 0 });
  const [opening, setOpening] = useState(reopening && !reduceMotion);
  const [progress] = useState(() => new Animated.Value(opening ? 1 : 0));
  const [closing, setClosing] = useState(false);
  useEffect(() => () => progress.stopAnimation(), [progress]);

  // Start at the banner and wait for the dial's position before reversing its path.
  const measured = ring.size > 0;
  useEffect(() => {
    if (!opening) return;
    if (reduceMotion) {
      progress.setValue(0);
      setOpening(false);
      return;
    }
    if (!measured) return;
    const animation = animateBanner(progress, 0);
    animation.start(({ finished }) => {
      if (finished) setOpening(false);
    });
    return () => animation.stop();
  }, [measured, opening, progress, reduceMotion]);

  function begin() {
    if (opening || closing) return;
    if (reduceMotion || !measured) return collapse();
    setClosing(true);
    animateBanner(progress, 1).start(({ finished }) => {
      if (finished) collapse();
    });
  }

  // Leave space for the screen gutter, tab bar and bubble on shorter displays.
  const drop = Math.max(0, Math.min(height / 2, height - header - bottom - ring.center - 120));
  const destination = bannerHeight / 2 - ring.center;
  const interpolate = (inputRange: number[], outputRange: number[]) =>
    progress.interpolate({ inputRange, outputRange, extrapolate: 'clamp' });
  return {
    begin, transitioning: opening || closing, setRing,
    slide: interpolate([0, 0.12, 0.35, 0.46], [0, drop * 0.12, drop * 0.9, drop]),
    controls: interpolate([0.1, 0.35], [1, 0]),
    // The bubble takes over at the bottom of the slide, then lands in the banner.
    travel: interpolate([0.46, 0.54, 0.78, 0.9], [0, (destination - drop) * 0.1,
      (destination - drop) * 0.9, destination - drop]),
    shrink: interpolate([0.1, 0.36, 0.46], [1, 0.32, ring.size ? bubbleSize / ring.size : 1]),
    dial: interpolate([0.34, 0.46], [1, 0]),
    bubble: interpolate([0.34, 0.45, 0.84, 0.98], [0, 1, 1, 0]),
    banner: interpolate([0.81, 1], [0, 1]),
    widen: interpolate([0.81, 1], [0.2, 1]),
  };
}

export function RestCountdown({ rest, reopening, reduceMotion, collapse }: {
  reopening: boolean;
  rest: RestTimer;
  reduceMotion: boolean;
  collapse(): void;
}) {
  useKeepAwake(undefined, { suppressDeactivateWarnings: true });
  const { colors } = useTheme();
  const { logging } = useWorkouts();
  const seconds = useRemainingSeconds(rest.deadline, logging.rest.clock);
  const { offset, scale } = useRestAnimation(rest, logging.rest.clock, reduceMotion);
  const motion = useBannerMotion(reopening, reduceMotion, collapse);
  return <View pointerEvents={motion.transitioning ? 'none' : 'auto'}>
    {motion.transitioning && <Animated.View style={{
      position: 'absolute', top: 0, width: '100%', height: bannerHeight, backgroundColor: colors.surfaceStrong,
      opacity: motion.banner, transform: [{ scaleX: motion.widen }],
    }} />}
    <Animated.View style={{ alignItems: 'center', gap: 20, transform: [{ translateY: motion.slide }] }}>
      <Animated.View style={{ width: '100%', minHeight: 48, alignItems: 'center', justifyContent: 'center',
        paddingHorizontal: 48, opacity: motion.controls }}>
        <Copy kind="heading">Rest</Copy>
        <Pressable accessibilityRole="button" accessibilityLabel="Collapse rest timer" onPress={motion.begin}
          style={({ pressed }) => ({
            position: 'absolute', right: 0, width: 48, height: 48, alignItems: 'center',
            justifyContent: 'center', opacity: pressed ? 0.6 : 1,
          })}>
          <Ionicons name="chevron-down" size={26} color={colors.text} />
        </Pressable>
      </Animated.View>
      <View testID="rest-dial" onLayout={({ nativeEvent: { layout } }) => {
        if (layout.height > 0) motion.setRing({ center: layout.y + layout.height / 2, size: layout.height });
      }} style={{ width: '100%', maxWidth: 340, aspectRatio: 1, alignItems: 'center', justifyContent: 'center' }}>
        <Animated.View style={{ width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center',
          opacity: motion.dial, transform: [{ scale: motion.shrink }] }}>
          <Svg width="100%" height="100%" viewBox="0 0 240 240" style={{ position: 'absolute' }} accessible={false}>
            <Circle cx={120} cy={120} r={radius} fill="none" stroke={colors.surfaceStrong} strokeWidth={12} />
            <AnimatedCircle cx={120} cy={120} r={radius} fill="none" stroke={colors.activityRing} strokeWidth={12}
              transform="rotate(-90 120 120)" strokeDasharray={[circumference, circumference]}
              strokeDashoffset={reduceMotion ? ringOffset(seconds * 1000, rest.durationSeconds) : offset} />
          </Svg>
          <Animated.Text accessibilityRole="timer" accessibilityLabel={`Rest remaining, ${seconds} seconds`}
            adjustsFontSizeToFit numberOfLines={1} style={{
              color: colors.text, fontSize: 64, fontVariant: ['tabular-nums'], maxWidth: '80%', transform: [{ scale }],
            }}>
            {durationLabel(seconds)}
          </Animated.Text>
        </Animated.View>
        {motion.transitioning && <Animated.View accessible={false} style={{
          position: 'absolute', width: bubbleSize, height: bubbleSize, borderRadius: bubbleSize / 2, backgroundColor: colors.accent,
          alignItems: 'center', justifyContent: 'center', opacity: motion.bubble, transform: [{ translateY: motion.travel }],
        }}>
          <Ionicons name="timer-outline" size={30} color={colors.onAccent} accessible={false} />
        </Animated.View>}
      </View>
      <Animated.View style={{ alignItems: 'center', gap: 20, opacity: motion.controls }}>
        <View style={{ flexDirection: 'row', gap: 32, justifyContent: 'center' }}>
          <Adjustment add={false} onPress={() => logging.rest.control(rest.id, 'shorten')} />
          <Adjustment add disabled={seconds >= maxRestSeconds} onPress={() => logging.rest.control(rest.id, 'extend')} />
        </View>
        <Button label="Skip rest" variant="primary" onPress={() => logging.rest.control(rest.id, 'skip')} />
      </Animated.View>
    </Animated.View>
  </View>;
}
