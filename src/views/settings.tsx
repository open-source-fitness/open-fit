import { durationLabel } from './duration-label';
import { useState } from 'react';
import { Linking, Pressable, StyleSheet, Switch, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { ThemePreference } from '../services/theme-preference-store';
import { useDisplayName } from '../viewmodels/display-name';
import { useRestPreferences } from '../viewmodels/rest-preferences';
import { restDurations } from '../services/rest-preference-store';
import { useTheme } from '../viewmodels/theme';
import { DisplayNameForm } from './display-name';
import { Button, Card, Copy, FormError, Screen } from './ui';

export function SettingsScreen() {
  const { displayName } = useDisplayName();
  const [editing, setEditing] = useState(false);
  return (
    <Screen>
      <Copy kind="title">Settings</Copy>
      <Card>
        {editing ? (
          <DisplayNameForm initialName={displayName ?? ''} onDone={() => setEditing(false)} />
        ) : <>
          <Copy kind="heading">Display name</Copy>
          <Copy>{displayName}</Copy>
          <Button label="Edit name" onPress={() => setEditing(true)} />
        </>}
      </Card>
      <RestSettings />
      <AppearanceSettings />
    </Screen>
  );
}

const options: readonly { value: ThemePreference; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
];

function AppearanceSettings() {
  const model = useTheme();
  const disabled = !model.ready || model.saving;
  let preferenceStatus = 'Your preference is saved on this device.';
  if (model.error) {
    preferenceStatus = 'Choose an appearance to try again.';
  } else if (!model.ready) {
    preferenceStatus = 'Loading preference…';
  } else if (model.saving) {
    preferenceStatus = 'Saving preference…';
  }

  return (
    <Card>
      <Copy kind="heading">Appearance</Copy>
      <Copy kind="muted">System follows your phone’s appearance.</Copy>
      <View accessibilityRole="radiogroup">
        {options.map(({ value, label }) => {
          const selected = model.preference === value;
          return (
            <Pressable
              key={value}
              accessibilityRole="radio"
              accessibilityLabel={label}
              accessibilityState={{ checked: selected, disabled }}
              disabled={disabled}
              onPress={() => void model.selectPreference(value)}
              style={({ pressed }) => ({
                minHeight: 48,
                paddingHorizontal: 12,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                borderBottomWidth: StyleSheet.hairlineWidth,
                borderColor: model.colors.border,
                backgroundColor: selected ? model.colors.surfaceStrong : model.colors.background,
                opacity: pressed || disabled ? 0.6 : 1,
              })}
            >
              <Copy>{label}</Copy>
              {selected ? <Ionicons name="checkmark" size={20} color={model.colors.text} accessible={false} /> : null}
            </Pressable>
          );
        })}
      </View>
      <FormError message={model.error ?? ''} />
      <Copy kind="muted">{preferenceStatus}</Copy>
    </Card>
  );
}

function RestSettings() {
  const { preferences, notificationDenied, requestPrecision, ready, saving, save, retryLoad, retrySave } = useRestPreferences();
  const [expanded, setExpanded] = useState(false);
  const { colors } = useTheme();
  const { enabled, durationSeconds } = preferences;
  const disabled = !ready || saving;

  return <Card>
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <Copy kind="heading">Rest timer</Copy>
      <Switch accessible accessibilityLabel="Rest timer" accessibilityRole="switch" accessibilityState={{ disabled, checked: enabled }}
        value={enabled} disabled={disabled}
        onValueChange={value => void save({ ...preferences, enabled: value })} />
    </View>
    <Copy kind="muted">Start a countdown between sets of the same exercise.</Copy>
    <Button label={`Rest duration: ${durationLabel(durationSeconds)}`} disabled={disabled}
      onPress={() => setExpanded(!expanded)} />
    {expanded && <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {restDurations.map(seconds => {
        const checked = seconds === durationSeconds;
        return <Pressable key={seconds} accessibilityRole="radio" accessibilityLabel={durationLabel(seconds)}
          accessibilityState={{ checked, disabled }} disabled={disabled}
          style={{ minHeight: 48, padding: 12, justifyContent: 'center',
            backgroundColor: checked ? colors.surfaceStrong : colors.background }}
          onPress={() => {
            setExpanded(false);
            void save({ ...preferences, durationSeconds: seconds });
          }}>
          <Copy>{durationLabel(seconds)}</Copy>
        </Pressable>;
      })}
    </View>}
    {([['sound', 'Rest sound'], ['haptics', 'Rest haptics'], ['notifications', 'Background notifications']] as const)
      .map(([key, label]) => <View key={key} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Copy>{label}</Copy>
        <Switch accessible accessibilityLabel={label} accessibilityRole="switch" accessibilityState={{ disabled, checked: preferences[key] }}
          value={preferences[key]} disabled={disabled}
          onValueChange={value => void save({ ...preferences, [key]: value })} />
      </View>)}
    {requestPrecision && <>
      <Copy kind="muted">Android may delay background alerts. Allow alarms and reminders to get a more precise alert when rest ends.</Copy>
      <Button label="Allow precise rest alerts" disabled={disabled} onPress={requestPrecision} />
    </>}
    {preferences.notifications && notificationDenied && <>
      <Copy kind="muted">Allow notifications in device settings to receive alerts while locked.</Copy>
      <Button label="Open notification settings" onPress={() => void Linking.openSettings()} />
    </>}
    {retryLoad && <>
      <FormError message="Your rest settings couldn’t be loaded." />
      <Button label="Retry loading rest settings" onPress={retryLoad} />
    </>}
    {retrySave && <>
      <FormError message="Your rest settings couldn’t be saved." />
      <Button label="Retry saving rest settings" onPress={retrySave} />
    </>}
  </Card>;
}
