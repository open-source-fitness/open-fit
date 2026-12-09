import Ionicons from '@expo/vector-icons/Ionicons';
import { NativeTabs } from 'expo-router/native-tabs';
import { Platform } from 'react-native';
import { chrome } from '../../src/theme/palette';
import { useResumeWorkoutOnForeground } from '../../src/viewmodels/workout-foreground';
import { useWorkouts } from '../../src/viewmodels/workout-provider';

const androidAppearance = {
  backgroundColor: chrome.background,
  iconColor: { default: chrome.secondary, selected: chrome.text },
  labelStyle: { default: { color: chrome.secondary }, selected: { color: chrome.text } },
  indicatorColor: chrome.border,
};

export default function TabsLayout() {
  useResumeWorkoutOnForeground();
  const { savingTemplate, logging } = useWorkouts();
  const tabsDisabled = savingTemplate || logging.endingWorkout;
  const { Trigger } = NativeTabs;
  return (
    <NativeTabs backBehavior="history" {...(Platform.OS === 'android' ? androidAppearance : {})}>
      <Trigger name="home" disabled={tabsDisabled} disablePopToTop>
        <Trigger.Label>Home</Trigger.Label>
        <Trigger.Icon sf={{ default: 'house', selected: 'house.fill' }} src={<Trigger.VectorIcon family={Ionicons} name="home-outline" />} />
      </Trigger>
      <Trigger name="templates" disabled={tabsDisabled} disablePopToTop>
        <Trigger.Label>Templates</Trigger.Label>
        <Trigger.Icon sf="list.bullet" src={<Trigger.VectorIcon family={Ionicons} name="list-outline" />} />
      </Trigger>
      <Trigger name="workouts" disabled={tabsDisabled} disablePopToTop>
        <Trigger.Label>History</Trigger.Label>
        <Trigger.Icon sf={{ default: 'clock', selected: 'clock.fill' }} src={<Trigger.VectorIcon family={Ionicons} name="time-outline" />} />
      </Trigger>
      <Trigger name="settings" disabled={tabsDisabled} disablePopToTop>
        <Trigger.Label>Settings</Trigger.Label>
        <Trigger.Icon sf={{ default: 'gearshape', selected: 'gearshape.fill' }} src={<Trigger.VectorIcon family={Ionicons} name="settings-outline" />} />
      </Trigger>
    </NativeTabs>
  );
}
