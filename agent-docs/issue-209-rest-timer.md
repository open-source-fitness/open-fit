# Integrated rest timer

Design decisions for [#209](https://github.com/open-source-fitness/open-fit/issues/209).
V2 M1 design confirmed on December 15, 2026.

## Default behavior

The rest timer is enabled by default with a 45-second duration. Users can
disable it or change their preferred duration in Settings. V2 M1 uses one
global duration picker from 15 seconds to 10 minutes in 15-second steps.
Changing the duration affects future rests. Disabling the timer immediately
cancels the current rest. Preferences persist across app restarts.

The plus and minus buttons adjust only the current rest in 15-second
increments. Cap remaining time at 10 minutes and disable plus at the cap.
Stop at zero.

[#210](https://github.com/open-source-fitness/open-fit/issues/210) investigates
finer control separately.

## When rest starts and ends

With timing enabled, successfully saving a previously unrecorded set starts
rest if the same session exercise still has an unrecorded set. A saved
zero-rep attempt counts. A failed save starts no timer. A successful retry
starts a fresh countdown once. Duplicate confirmations never restart it.

Correcting recorded performance leaves the countdown unchanged.
Clearing the set that started the current rest cancels it. Clearing any
other set leaves the countdown running.

Recording another set during rest restarts the countdown at the preferred
duration if the exercise still has sets left. Recording its last unrecorded
set ends any running countdown and returns the user directly to the exercise
list. There is no rest timer between exercises.

## Display and expiry

The countdown occupies most of the exercise detail screen. A continuous
ring surrounds the remaining time in `MM:SS` and eases to its new position
after adjustments. Respect Reduce Motion. Omit the upcoming set preview.
Show a red minus, a green plus and **Skip rest**. Screen readers announce
the 15-second step. Users can end rest early but cannot pause it. Keep the
screen awake while the expanded countdown is visible. Restore normal screen
timeout when rest ends or the timer is no longer expanded.

A minimize bar at the top right collapses the timer within exercise detail.
The dial shrinks directly into a round bubble at the center of the compact
banner while the controls fade in place. Tapping that banner in the same
exercise reverses the 540 ms animation. With Reduce Motion, both transitions
are immediate. Users can review, correct or record sets while rest continues.

Only one countdown can run at a time. It stays compact on the exercise list
and while viewing a different exercise. Recording a set in that exercise
replaces the previous rest. The workout's elapsed time continues independently.
The compact view shows the exercise name, remaining time and **Skip rest**.
Tapping the countdown opens the expanded timer for that exercise.

Skip rest and subtracting to zero end rest immediately and silently.
Cancel any pending alert for that rest. On expiry or skip, the expanded
dial shrinks in place and fades away over 540 ms without a bubble or
banner. Reduce Motion skips this effect. On both expiry and early dismissal,
advance only when viewing the resting exercise. Select the next unchecked
set, wrapping to the earliest unchecked set if necessary. On the exercise
list or another exercise, dismiss the compact timer and stay on that screen.

## Alerts

At expiry, give a short sound and haptic cue. Send a local notification
when the app is in the background or the phone is locked. Sound, haptics
and background notifications each have their own toggle, enabled by default.

Request permission when the first set triggers rest. If permission is denied,
keep timing and provide a link to device settings. Tapping a notification
opens the corresponding exercise at its next unchecked set while the
workout session is still active.

## Recovery

Time away counts toward rest, including across an app restart. If the user
leaves with 35 seconds remaining and returns 20 seconds later, show 15 seconds.
If rest expires while the app is closed, deliver the scheduled notification
when permitted. On return to the active workout, show the next unchecked set
without replaying the countdown, sound or haptics.

Keep only the countdown data needed to resume an active rest. Ending the
session clears its timer. V2 M1 omits rest durations from workout history.

## Live countdowns outside the app

During active rest only, show an iOS Live Activity on the Lock Screen and
Dynamic Island where available. On Android, use an ongoing countdown
notification with Live Updates where supported. Keep the completion alert
separate. [#211](https://github.com/open-source-fitness/open-fit/issues/211)
investigates extending this display to the whole workout.

Use the app's resolved Light, Dark or System background and text colors
for iOS Live Activity banners. Update them during rest without changing
the deadline. Leave the Dynamic Island background to iOS.

On iOS, show one circular countdown and the current exercise's recorded
set count, such as “2 of 3 complete”. Place a red minus, a green plus
and **Skip rest** below the counter. On Android, show the exercise name,
remaining time, circular progress and upcoming set's target weight and reps.
Offer **−15s**, **+15s** and **Skip rest** where supported. Apply the same
limits and silent dismissal rules as in the app.

Keep the app, live countdown and scheduled alert in sync after adjustments,
replacement, cancellation and expiry. Ending the session clears the live
countdown and any pending rest alert.

Use Expo development builds for V2 M1. Verify the native experience on
iOS and Android devices, including locked-screen controls, returning to the
app after an adjustment and expiry while the app is closed.
