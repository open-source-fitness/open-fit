jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

// Jest has no native tab controls. Render the view from Expo Router's real tab state,
// and emit the same selection event as the native view.
jest.mock('./node_modules/expo-router/build/native-tabs/NativeTabsView', () => {
  const React = require('react');
  const { Pressable, Text, View } = require('react-native');

  return {
    NativeTabsView({ tabs, focusedIndex, onTabChange, provenance }) {
      return React.createElement(View, null, ...tabs.map((tab, index) => {
        const selected = focusedIndex === index;
        const { title, disabled = false } = tab.options;
        return React.createElement(React.Fragment, { key: tab.routeKey },
          React.createElement(Pressable, {
            accessibilityRole: 'button',
            accessibilityLabel: `${title}, tab`,
            accessibilityState: { disabled, selected },
            disabled,
            onPress: () => onTabChange({
              selectedKey: tab.name,
              provenance: provenance + 1,
              isNativeAction: true,
            }),
          }, React.createElement(Text, null, title)),
          React.createElement(View, {
            style: selected ? undefined : { display: 'none' },
            accessibilityElementsHidden: !selected,
            importantForAccessibility: selected ? 'auto' : 'no-hide-descendants',
          }, tab.contentRenderer()),
        );
      }));
    },
  };
});

// Route tests inject a recording device for notification scenarios.
jest.mock('./src/services/rest-alerts', () => ({
  notificationId: id => "rest-" + id,
  nativeAlerts: {
    requestPermission: async () => true,
    schedule: async () => {},
    cancel: async () => {},
    feedback: () => {},
    onOpen: () => () => {},
  },
}));

jest.mock('expo-notifications', () => ({
  getExactAlarmPermissionsAsync: jest.fn().mockResolvedValue({ granted: true, canAskAgain: true }),
  requestExactAlarmPermissionsAsync: jest.fn(),
}));
