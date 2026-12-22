# OpenFit development builds

Use Node 24 and npm. For iOS, use macOS with Xcode, CocoaPods and an
installed simulator runtime. A physical iPhone needs signing and provisioning.
For Android, configure Android Studio, a JDK and the Android SDK with platform
and build tools 37. Start an emulator or connect a USB debugging device.

## Build and run

Install dependencies with `npm ci`. From the project root, choose a platform.

```sh
npm run build:ios
npm run build:android
```

Append `-- --device` to choose a target. These commands generate missing
native projects, compile a debug client, install it and start Metro.
For subsequent JavaScript edits, run `npm run start:dev` and open the
installed OpenFit client. The existing Expo Go commands only support
features built into Expo Go.

After native module or plugin changes, use a fresh checkout or regenerate
the ignored native projects with `npx expo prebuild --clean` before building
again. This deletes generated native directories, so preserve any manual
work first. Keep native customizations in modules or config plugins.

## Smoke checks

Open onboarding, save a display name, browse the catalog and reopen a
saved workout template on both platforms. Confirm app links use the
`librelift` scheme. For cold starts without Metro, use a device with no
important app data and install a locally bundled build while offline on
the device. Keep the build host online for dependencies.

```sh
npm run build:ios -- --configuration Release --device --no-bundler
npm run build:android -- --variant release --device --no-bundler
```

In airplane mode, start a workout, record a set, force-close and relaunch.
Verify saved performance survives. When timer integrations are present,
check the lock screen while resting, adjust or skip rest and reopen the
workout. Verify matching remaining time and no stale completion alert.
Record device, OS, build and observed behavior separately from simulator
and automated results.

## iOS Live Activities (#222)

Provision the app and its extension
`org.opensourcefitness.openfit.ExpoWidgetsTarget` with the same App Group
`group.org.opensourcefitness.openfit`. Build a development client. The
extension uses local ActivityKit updates and needs no push server.

On a device, start a rest in airplane mode. Compare exercise, upcoming
targets and countdown on the Lock Screen and Dynamic Island where available.
On iOS 17 or later, shorten, extend and skip while locked. Verify the same
deadline on return and only one alert at the adjusted expiry. Check that
skip, clearing the triggering set and ending the workout leave no pending
alert. Repeat with Live Activities disabled to verify in-app timing.

The activity becomes stale at the deadline, hides its controls and shows
Ready if the system suspends OpenFit. The app ends it on reconciliation.
Expo delivers button events to the running app. Check cold-launch behavior
on a device separately because events sent before startup can be missed.
