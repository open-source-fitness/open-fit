import { createContext, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { defaultRestPreferences, type RestPreferences, type RestPreferenceStore } from '../services/rest-preference-store';

type AlarmAccess = Pick<typeof import('expo-notifications'), 'getExactAlarmPermissionsAsync' | 'requestExactAlarmPermissionsAsync'>;

function useRestSettings(store: RestPreferenceStore, alarms?: AlarmAccess) {
  const [preferences, setPreferences] = useState(defaultRestPreferences);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const ready = status === 'ready';
  const [notificationDenied, setNotificationDenied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<RestPreferences | null>(null);
  const writing = useRef(false);
  const [precision, setPrecision] = useState<'unavailable' | 'optional' | 'requesting' | 'granted'>('unavailable');
  const checkPrecision = ready && preferences.enabled && preferences.notifications && !notificationDenied;

  useEffect(() => {
    if (!alarms || !checkPrecision) return;
    let current = true;
    alarms.getExactAlarmPermissionsAsync().then(access => {
      if (current) setPrecision(access.granted ? 'granted' : access.canAskAgain ? 'optional' : 'unavailable');
    }).catch(() => {
      if (current) setPrecision('unavailable');
    });
    return () => { current = false; };
  }, [alarms, checkPrecision]);

  async function requestPrecision() {
    if (!alarms || !checkPrecision || precision !== 'optional') return;
    setPrecision('requesting');
    try {
      const access = await alarms.requestExactAlarmPermissionsAsync();
      setPrecision(access.granted ? 'granted' : access.canAskAgain ? 'optional' : 'unavailable');
    } catch {
      // Standard notifications remain available if Android cannot open special access.
      setPrecision('unavailable');
    }
  }

  useEffect(() => {
    if (status !== 'loading') return;
    let active = true;
    store.read().then(value => {
      if (!active) return;
      setPreferences(value);
      setStatus('ready');
    }, () => {
      if (active) setStatus('error');
    });
    return () => { active = false; };
  }, [store, status]);

  async function save(value: RestPreferences) {
    if (!ready || writing.current) return;
    writing.current = true;
    setSaving(true);
    setFailed(null);
    try {
      await store.write(value);
      setPreferences(value);
    } catch {
      setFailed(value);
    } finally {
      writing.current = false;
      setSaving(false);
    }
  }

  return {
    preferences, ready, saving, save, notificationDenied, setNotificationDenied,
    preciseAlerts: precision === 'granted',
    requestPrecision: checkPrecision && precision === 'optional' ? requestPrecision : undefined,
    retryLoad: status === 'error' ? () => setStatus('loading') : undefined,
    retrySave: failed ? () => save(failed) : undefined,
  };
}

const RestContext = createContext<ReturnType<typeof useRestSettings> | null>(null);

export function RestPreferenceProvider({ store, alarms, children }: PropsWithChildren<{ store: RestPreferenceStore; alarms?: AlarmAccess }>) {
  const value = useRestSettings(store, alarms);
  return <RestContext.Provider value={value}>{children}</RestContext.Provider>;
}

export function useRestPreferences() {
  const model = useContext(RestContext);
  if (!model) throw new Error('RestPreferenceProvider is required.');
  return model;
}

// Standalone workout providers can operate without device settings.
export function useRestDuration() {
  const settings = useContext(RestContext);
  if (!settings?.ready) return undefined;
  return settings.preferences.enabled ? settings.preferences.durationSeconds : null;
}
