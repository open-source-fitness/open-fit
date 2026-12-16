import { createContext, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { defaultRestPreferences, type RestPreferences, type RestPreferenceStore } from '../services/rest-preference-store';

function useRestSettings(store: RestPreferenceStore) {
  const [preferences, setPreferences] = useState(defaultRestPreferences);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const ready = status === 'ready';
  const [notificationDenied, setNotificationDenied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<RestPreferences | null>(null);
  const writing = useRef(false);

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
    retryLoad: status === 'error' ? () => setStatus('loading') : undefined,
    retrySave: failed ? () => save(failed) : undefined,
  };
}

const RestContext = createContext<ReturnType<typeof useRestSettings> | null>(null);

export function RestPreferenceProvider({ store, children }: PropsWithChildren<{ store: RestPreferenceStore }>) {
  const value = useRestSettings(store);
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
