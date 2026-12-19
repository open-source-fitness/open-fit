# V2 M1 verification

Automated checks use Node 24.12.0. The integration combines [rest timing](https://github.com/open-source-fitness/open-fit/issues/213)
and [equipment filtering](https://github.com/open-source-fitness/open-fit/issues/214).
See [development builds](development-builds.md) for setup.

## Catalog

On December 16, 2026, an isolated Android API 37 arm64 emulator ran the
development client from #216 and the catalog bundle at e4e4437.

- Opened Templates and Exercise catalog. No equipment, Barbell and Dumbbells
  showed 217, 98 and 88 respectively.
- Expanded Barbell and selected Flat bench. The category showed a mixed
  state, and the matching card retained its Flat bench equipment label.
- Selected the mixed category and opened the muscle group menu. Equipment
  collapsed with Barbell selected. Choosing Chest returned Barbell Bench
  Press, Barbell Pullover and Bench Chest Stretch among the visible results.
- In a new template, searched for Bench Press and selected two barbell
  exercises. Filtering to Dumbbells hid both. Add 2 exercises retained them
  in the draft. Saved the template with three sets and two sets respectively.

## Rest timing

On the same emulator, the client compiled with the #221 native dependencies
loaded the #220 bundle at 3985621. Recording set 1 of 3 showed 00:45 and
the target of 10 reps at 95 lb for set 2. Four extensions added one minute.
The compact timer showed 01:37 at workout time 00:20. After force-stop and
relaunch, Resume showed 01:20 at workout time 00:37. Opening the compact
timer and skipping went to set 2.

The #221 build prompted on first rest. Tapping a background completion
notification opened the correct exercise at set 2. Without special alarm
access Android delivered it about 25 seconds after the scheduled deadline.

## System controls

The combined arm64 debug build at 6c18aad installed on the same emulator.
In Settings, Allow precise rest alerts opened the Android Alarms & reminders
screen. Granting access was optional.

- Extended and shortened a running rest from the notification shade.
  The app returned with 55 seconds remaining, consistent with the
  adjusted deadline. Skip rest removed the notification and advanced
  to set 3. The shade showed the exercise, target, clock and ring.
- For a separate 30-second rest Android scheduled an exact alarm for
  13:16:36.077 and stamped the completion notification 13:16:36.155.
  This single emulator observation does not guarantee timing on devices.
- Tapped the alert and recorded the final set. The list showed 3 of 3
  recorded for the first exercise, 1 of 2 for the second and no rest.

## Native acceptance

Record builds independently of runtime tests. On physical devices, verify the
notification and live countdown separately. Start with an active workout with
multiple sets per exercise.

1. Check default rest, expanded screen wake, target preview and compact mode.
2. Lock the phone. Extend, shorten and skip from supported system controls.
   Check that the reopened app reflects the adjustment and that the old
   deadline produces no alert.
3. Let rest expire with the app closed. Verify one completion alert and the
   next unchecked set on return. Repeat with notification permission denied.
4. Replace a rest by logging another exercise. Clear the triggering set, then
   finish a session during rest. Verify no stale live countdown or alert.
5. Check airplane mode with a locally bundled build. Repeat on an Android
   device without promoted notifications and an iPhone with Dynamic Island.

## Review follow-up

[The two reviews](v2-m1-review.md) cover the integration before 627d719.
That commit uses the saved rest as the source of truth, injects a clock,
shares next-set selection and updates live targets when another set clears.
It separates navigation and native display updates from notification
scheduling, retries cancellation and republishes after Android permission
is granted. Recovery now consumes buffered iOS launch actions. See the
[development guide](development-builds.md) for the remaining iOS limits.

The original merges retain their generated subjects. The final integration
exceeds the repository's review size limit. Publish as stacked reviews by
ticket, retaining the documented blocker order. Physical checks, CI and
independent approval remain open.

## Dependency checks

Expo Doctor passed 19 of 20 checks. The version check flagged expo,
expo-router, expo-sqlite, expo-status-bar, react-native,
react-native-screens and jest-expo. All seven resolved versions match
the lockfile at c416d66. No unrelated upgrades were applied.

## Final integration at 627d719

- TypeScript and all 227 tests in 22 suites passed with
  `npm run typecheck` and `npm test -- --watchman=false`.
  The diff from c416d66 passed `git diff --check`.
- The iOS production export and unsigned arm64 Debug build for a generic
  iOS simulator succeeded. Xcode compiled RestLaunchActions.swift and
  embedded ExpoWidgetsTarget.appex. No runnable iOS simulator or connected
  physical device was available.
- Android arm64 assembleRelease passed with the local test signing key.
  R8 exhausted the generated 512 MB metaspace limit on the first attempt.
  The successful retry used the following command from generated android/.

  ```sh
  NODE_ENV=production CI=1 ./gradlew :app:assembleRelease \
    -PreactNativeArchitectures=arm64-v8a --max-workers=3 \
    '-Dorg.gradle.jvmargs=-Xmx4096m -XX:MaxMetaspaceSize=1536m'
  ```

With Metro stopped and airplane mode enabled, the release APK reopened the
saved workout. Android reported the OpenFit window holding the screen awake
during expanded rest and no window holding it awake on the exercise list
or in another exercise with compact rest. Recording a set in Close-Grip
Bench Press replaced the Barbell Bench Press countdown. After extension
the timer showed 44 seconds at workout time 25:24. Force-stop, relaunch
and Resume showed 25 seconds for Close-Grip Bench Press at 25:42.
Completing the workout opened history and left no ongoing notification
or pending OpenFit wakeup alarm.

These emulator checks do not verify physical haptics, audible cues, locked
controls, Android promotion or iOS device delivery. Permission denial has
automated coverage and remains on the device checklist.
