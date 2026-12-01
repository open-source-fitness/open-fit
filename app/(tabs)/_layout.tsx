import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router/js-tabs';
import { PlatformPressable } from 'expo-router/react-navigation';
import { chrome } from '../../src/theme/palette';
import { useResumeWorkoutOnForeground } from '../../src/viewmodels/workout-foreground';
import { useWorkouts } from '../../src/viewmodels/workout-provider';

export default function TabsLayout() {
  useResumeWorkoutOnForeground();
  const { savingTemplate, logging } = useWorkouts();
  const tabsDisabled = savingTemplate || logging.endingWorkout;
  return (
    <Tabs
      backBehavior="history"
      screenListeners={{
        tabPress: (event) => {
          if (savingTemplate || logging.hasPendingEnd()) event.preventDefault();
        },
      }}
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: chrome.text,
        tabBarInactiveTintColor: chrome.secondary,
        tabBarStyle: { backgroundColor: chrome.background, borderTopColor: chrome.border },
        tabBarLabelStyle: { fontSize: 12, fontWeight: '600' },
        tabBarButton: (props) => (
          <PlatformPressable
            {...props}
            disabled={tabsDisabled}
            accessibilityState={{ ...props.accessibilityState, disabled: tabsDisabled }}
            style={[props.style, {
              opacity: tabsDisabled ? 0.5 : 1,
              borderTopWidth: 3,
              borderTopColor: props['aria-selected'] ? chrome.accent : chrome.background,
            }]}
          />
        ),
      }}
    >
      <Tabs.Screen
        name="templates"
        options={{
          title: 'Templates',
          tabBarIcon: ({ focused, size }) => (
            <Ionicons name="list-outline" color={focused ? chrome.text : chrome.secondary} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="workouts"
        options={{
          title: 'Workouts',
          tabBarIcon: ({ focused, size }) => (
            <Ionicons name="time-outline" color={focused ? chrome.text : chrome.secondary} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Settings',
          tabBarIcon: ({ focused, size }) => (
            <Ionicons name="settings-outline" color={focused ? chrome.text : chrome.secondary} size={size} />
          ),
        }}
      />
    </Tabs>
  );
}
