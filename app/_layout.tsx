import {
  DarkTheme,
  DefaultTheme,
  ThemeProvider as NavigationThemeProvider,
} from 'expo-router/react-navigation';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as Notifications from 'expo-notifications';
import { ActivityIndicator, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useState } from 'react';
import type { DisplayNameStore } from '../src/services/display-name-store';
import { bundledExerciseCatalogService, type ExerciseCatalogService } from '../src/services/exercise-catalog-service';
import { createNativeServices } from '../src/services/native-services';
import { nativeAlerts, type RestAlerts } from '../src/services/rest-alerts';
import { RestAlertSync } from '../src/viewmodels/rest-alerts';
import { restPreferenceStore } from '../src/services/rest-preference-store';
import { RestPreferenceProvider } from '../src/viewmodels/rest-preferences';
import { themePreferenceStore } from '../src/services/theme-preference-store';
import type { WorkoutService } from '../src/services/workout-service';
import { DisplayNameProvider, useDisplayName } from '../src/viewmodels/display-name';
import { ExerciseCatalogProvider } from '../src/viewmodels/exercise-catalog';
import { ThemeProvider, useTheme } from '../src/viewmodels/theme';
import { WorkoutProvider } from '../src/viewmodels/workout-provider';
import { chrome } from '../src/theme/palette';
import { Button, FormError } from '../src/views/ui';

export default function RootLayout({
  catalogService = bundledExerciseCatalogService, displayNameStore, workoutServiceFactory, restAlerts = nativeAlerts, restClock,
}: {
  restAlerts?: RestAlerts;
  restClock?: () => number;
  catalogService?: ExerciseCatalogService;
  displayNameStore?: DisplayNameStore;
  workoutServiceFactory?: () => WorkoutService;
} = {}) {
  const [services] = useState(() => {
    const native = createNativeServices();
    return {
      displayNameStore: displayNameStore ?? native.displayNameStore,
      workoutService: workoutServiceFactory?.() ?? native.workoutService,
    };
  });

  return (
    <ThemeProvider store={themePreferenceStore}>
      <DisplayNameProvider store={services.displayNameStore}>
        <RestPreferenceProvider store={restPreferenceStore}
          alarms={Platform.OS === 'android' ? Notifications : undefined}>
          <WorkoutProvider service={services.workoutService} live={restAlerts.live} clock={restClock}>
            <ExerciseCatalogProvider service={catalogService}>
              <Navigation />
              <RestAlertSync alerts={restAlerts} />
            </ExerciseCatalogProvider>
          </WorkoutProvider>
        </RestPreferenceProvider>
      </DisplayNameProvider>
    </ThemeProvider>
  );
}

function Navigation() {
  const { scheme, colors, ready, displayFont } = useTheme();
  const { displayName, status, retry } = useDisplayName();
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  return (
    <NavigationThemeProvider
      value={{
        ...base,
        colors: {
          ...base.colors,
          primary: colors.text,
          background: colors.background,
          card: colors.surface,
          text: colors.text,
          border: colors.border,
          notification: colors.accent,
        },
      }}
    >
      <StatusBar style={(ready && status === 'ready') || scheme === 'dark' ? 'light' : 'dark'} />
      {ready && status === 'ready' ? (
        <Stack screenOptions={{
          headerShown: false,
          headerStyle: { backgroundColor: chrome.background },
          headerTintColor: chrome.text,
          headerShadowVisible: false,
          headerTitleStyle: displayFont ? { fontFamily: displayFont, fontSize: 24 } : undefined,
        }}>
          <Stack.Screen name="index" />
          <Stack.Protected guard={displayName === null}>
            <Stack.Screen name="onboarding" options={{ headerShown: true, title: 'Welcome' }} />
          </Stack.Protected>
          <Stack.Protected guard={displayName !== null}>
            <Stack.Screen name="(tabs)" />
          </Stack.Protected>
        </Stack>
      ) : (
        <SafeAreaView style={{ flex: 1, justifyContent: 'center', padding: 24, gap: 16, backgroundColor: colors.background }}>
          {status === 'error' ? <>
            <FormError message="Your local data couldn’t be opened. Please try again." />
            <Button label="Try again" onPress={retry} />
          </> : <ActivityIndicator accessibilityLabel="Loading your settings" color={colors.text} />}
        </SafeAreaView>
      )}
    </NavigationThemeProvider>
  );
}
