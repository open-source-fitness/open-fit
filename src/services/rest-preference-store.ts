import AsyncStorage from '@react-native-async-storage/async-storage';

export interface RestPreferences {
  readonly sound: boolean;
  readonly haptics: boolean;
  readonly notifications: boolean;
  readonly enabled: boolean;
  readonly durationSeconds: number;
}

export const defaultRestPreferences: RestPreferences = { enabled: true, durationSeconds: 45, sound: true, haptics: true, notifications: true };
export const maxRestSeconds = 600;
export const restStepSeconds = 15;
export const restDurations = Array.from({ length: maxRestSeconds / restStepSeconds }, (_, index) => (index + 1) * restStepSeconds);

export interface RestPreferenceStore {
  read(): Promise<RestPreferences>;
  write(value: RestPreferences): Promise<void>;
}

const key = 'librelift.rest.v1';

export const restPreferenceStore: RestPreferenceStore = {
  async read() {
    const raw = await AsyncStorage.getItem(key);
    if (raw === null) return defaultRestPreferences;
    const value = JSON.parse(raw);
    if (typeof value?.enabled !== 'boolean' || !restDurations.includes(value.durationSeconds)) {
      return defaultRestPreferences;
    }
    return { ...value, sound: value.sound !== false, haptics: value.haptics !== false, notifications: value.notifications !== false };
  },
  write(value) {
    return AsyncStorage.setItem(key, JSON.stringify(value));
  },
};
