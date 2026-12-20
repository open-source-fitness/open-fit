import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { createAudioPlayer } from 'expo-audio';
import { notificationAsync, NotificationFeedbackType } from 'expo-haptics';
import type { RestTimer } from '../models/rest-timer';
import type { RestPreferences } from './rest-preference-store';
import { liveRestDevice } from './live-rest';
import type { RestAction } from '../viewmodels/rest-timer';

export interface LiveRest extends RestTimer {
  exerciseName: string;
  backgroundColor: string;
  textColor: string;
  completedSets: number;
  totalSets: number;
  nextSetNumber: number;
  targetWeight: number;
  targetReps: number;
  notificationId: string;
}

export interface LiveRestDevice {
  /** Button taps received before the JavaScript listener was ready. */
  takeActions?(): Array<{ id: string; action: RestAction; timestamp: number }>;
  /** Absolute end time from lock screen controls, zero for Skip, null when unchanged. */
  pendingDeadline?(id: string): number | null;
  publish(rest: LiveRest | null): Promise<void>;
  onAction(listener: (id: string, action: RestAction) => void): () => void;
}

export type RestDestination = Pick<RestTimer, 'sessionId' | 'sessionExerciseId' | 'setNumber'>;

export interface RestAlerts {
  live?: LiveRestDevice;
  requestPermission(preferences: RestPreferences): Promise<boolean>;
  schedule(rest: RestTimer, preferences: RestPreferences): Promise<void>;
  cancel(id: string): Promise<void>;
  feedback(preferences: RestPreferences): void;
  onOpen(listener: (id: string, destination?: RestDestination) => void): () => void;
}

export const notificationId = (id: string) => 'rest-' + id;
const channel = ({ sound, haptics }: RestPreferences) => `rest-${Number(sound)}-${Number(haptics)}`;

const androidPromptKey = 'librelift.rest.androidNotificationPrompt.v1';

export const nativeAlerts: RestAlerts = {
  live: liveRestDevice,
  async requestPermission(preferences) {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(channel(preferences), {
        name: 'Rest complete', importance: Notifications.AndroidImportance.DEFAULT,
        // Expo treats every sound string as a bundled resource filename.
        ...(preferences.sound ? {} : { sound: null }),
        enableVibrate: preferences.haptics,
      });
    }
    const status = await Notifications.getPermissionsAsync();
    if (status.granted || !status.canAskAgain) return status.granted;
    if (Platform.OS !== 'android') {
      return status.status === 'undetermined' && (await Notifications.requestPermissionsAsync()).granted;
    }

    // On Android 13+ notifications can be disabled before the first runtime
    // request. A denial may still allow a second prompt, so remember asking.
    if (await AsyncStorage.getItem(androidPromptKey)) return false;
    const result = await Notifications.requestPermissionsAsync();
    await AsyncStorage.setItem(androidPromptKey, 'asked');
    return result.granted;
  },
  async schedule(rest, preferences) {
    await Notifications.scheduleNotificationAsync({
      identifier: notificationId(rest.id),
      content: {
        title: 'Rest complete', body: 'Your next set is ready.',
        data: {
          restId: rest.id, sessionId: rest.sessionId,
          sessionExerciseId: rest.sessionExerciseId, setNumber: rest.setNumber,
        },
        sound: preferences.sound, vibrate: preferences.haptics ? [0, 150] : [],
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: rest.deadline, channelId: channel(preferences) },
    });
  },
  cancel: id => Notifications.cancelScheduledNotificationAsync(notificationId(id)),
  feedback({ sound, haptics }) {
    if (haptics) void notificationAsync(NotificationFeedbackType.Success).catch(() => {});
    if (sound) {
      const player = createAudioPlayer(require('../../assets/rest.wav'));
      player.addListener('playbackStatusUpdate', status => {
        if (status.didJustFinish) player.remove();
      });
      player.play();
    }
  },
  onOpen(listener) {
    // The in-app cue owns foreground delivery.
    Notifications.setNotificationHandler({ handleNotification: async () => ({
      shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false,
    }) });
    function handle(response: Notifications.NotificationResponse | null) {
      const data = response?.notification.request.content.data;
      if (!data) return;
      const { restId: id, sessionId, sessionExerciseId, setNumber } = data;
      if (typeof id !== 'string') return;
      Notifications.clearLastNotificationResponse();
      const destination = typeof sessionId === 'string' && typeof sessionExerciseId === 'string'
        && typeof setNumber === 'number' && Number.isInteger(setNumber) && setNumber > 0
        ? { sessionId, sessionExerciseId, setNumber } : undefined;
      listener(id, destination);
    }
    const sub = Notifications.addNotificationResponseReceivedListener(handle);
    handle(Notifications.getLastNotificationResponse());
    return () => sub.remove();
  },
};
