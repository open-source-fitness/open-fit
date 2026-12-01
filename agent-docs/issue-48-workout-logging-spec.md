# Workout logging and history specification

**Tracking issue** [#48](https://github.com/open-source-fitness/open-fit/issues/48)

**Implementation** agent

## Problem Statement

A user can save a workout template, but the app has no way to start a session
from it or record what they did. They need to log sets quickly at the gym,
resume after interruptions, and review the workout even after changing the
template. An accidental start should leave no entry in workout history.

## Solution

Start an on-device workout session from a saved template. Show the elapsed time
and an ordered list of exercises with a dedicated logging screen for each.
Restore saved performance on resume. Completing a workout with recorded sets
opens its history detail. For an empty workout, offer to discard it or keep
logging.

## User Stories

1. As a user with a saved template, I want to start from its detail screen, so that I can train from the workout I planned.
2. As a user at an offline gym, I want to start, log, and complete a workout without a connection, so that I can use the app throughout my session.
3. As a user who arranged my exercises, I want them in template order with the number of sets on each row, so that I can scan the workout.
4. As a user who repeats an exercise in a template, I want each placement to have its own recorded sets, so that one placement cannot change the other.
5. As a user about to perform a set, I want to see the target and begin with those actual values prefilled, so that I can check off a set as performed with one tap.
6. As a user who changes the weight or reps, I want to enter what I performed, so that my history reflects the actual workout.
7. As a user logging a bodyweight or fractional-weight set, I want to enter zero or fractional added weight, so that I can record what I used.
8. As a user who attempted a lift without completing a rep, I want to log zero reps at the attempted weight, so that the attempt is visible in history.
9. As a user logging quickly, I want to continue with another set while a write is pending, so that storage does not interrupt my workout.
10. As a user who mistyped a checked set, I want to correct the weight or reps inline, so that the correction saves when I leave the field.
11. As a user who checked a set by mistake, I want to uncheck it, so that its recorded performance is cleared.
12. As a user whose write fails, I want my values and a Retry action to stay available, so that I can recover without retyping.
13. As a user who moves between exercises, I want my in-progress input to survive while the app is running, so that I can return to a set I was editing.
14. As a user who checks Templates during a workout, I want my session to stay active, so that I can resume it.
15. As a user who already has an active session, I want the app to tell me when a second start is blocked, so that I can return to the existing workout.
16. As a user who locks my phone, I want to return to the same exercise detail, so that I can continue where I was logging.
17. As a user who backgrounds the app from elsewhere during a workout, I want to return to the active exercise list, so that I can get straight back to training.
18. As a user who relaunches after a force-close or app update, I want a prominent Resume workout action on Templates, so that I can recover the session.
19. As a user resuming a session, I want my saved checked sets restored, so that I can see what I already recorded.
20. As a user who takes breaks from the app, I want elapsed time to include those breaks, so that it reflects the full session on both active screens and in history.
21. As a user who records only part of my plan, I want to complete the workout and see the remaining sets marked Unrecorded, so that history reflects what happened.
22. As a user who starts by mistake, I want to discard an empty workout, so that it leaves no history entry and I can start again.
23. As a user who taps Complete too early, I want to keep logging an empty workout, so that I can continue without losing my place.
24. As a user reviewing a session, I want to expand its exercises independently, so that I can compare targets and recorded performance.
25. As a user who edits or deletes a workout template, I want its completed history to remain as recorded, so that my past workouts stay accurate.
26. As a user with a previously stopped session, I want it to remain available, so that I can review my saved performance.

## Implementation Decisions

- Reuse the ViewModel and injected asynchronous workout service boundaries. Use
  the SQLite session snapshots as the source of saved targets and performance.
  Keep transient inputs and retries associated with the session exercise
  placement and set number while the app process lives.
- Place Start workout on saved template detail and Resume workout above the
  Templates list when a session is active. Each opens the active exercise
  list. Show exercise titles, set counts, and chevrons. Tapping a row opens
  its logging detail. The app may return to Templates with a session active.
  Block a second start and explain how to return to the active workout.
- Reuse the saved start timestamp to show elapsed time centered at the top of
  the exercise list and in a compact, read-only timer at the top right of
  exercise detail. Place Complete workout at the bottom of the exercise list.
- A running app restores the exact exercise detail on foreground return if the
  user was logging, or the active exercise list if they were outside the
  workout. A new app process starts on Templates and restores committed values
  when the user resumes.
- Show targets beside actual values. Prefill unrecorded sets from their targets.
  Save the displayed values when checked, correct a checked set on field blur,
  and clear its actual values when unchecked. A recorded pair allows a finite
  nonnegative weight and nonnegative whole reps. Zero reps is an attempt.
- Scope pending writes to each set so other sets stay usable. Reuse the service
  contract for operation IDs and saved versions. Retry the same request on
  storage failure. Preserve input on a stale-version result and reconcile it
  with the latest saved state before attempting another write. A replayed older
  response must not replace a newer value in the logging screen.
- Let submitted mutations settle before deciding whether the session is empty.
  If any write failed, give the user Retry or an explicit choice to proceed
  with the last saved values. The service decides from committed performance
  and enforces completion with at least one recorded set. Save the outcome and
  end timestamp together and open the existing history detail after success.
- An empty workout prompt offers only Discard workout and Keep logging. Keep
  logging leaves the session active. Discard transactionally verifies that the
  original session is active and empty, removes that session and its write
  receipts, returns to Templates, and creates no history entry. Allow safe
  retry if storage fails, including a lost success response. A delayed action
  for a discarded session must not affect a newly started session.
- Preserve the presentation of previous Stopped sessions, independent history
  disclosures, and stored snapshots after template edits or deletion.

## Testing Decisions

- Exercise user-visible behavior through the existing Expo Router test harness
  using the root layout's workout service injection. Use the existing on-disk
  SQLite test adapter for durable paths and controlled service results for slow
  writes and faults. Follow the template and history route tests. Assert
  visible actions, navigation, checked states, and history rather than ViewModel
  internals.
- Extend the public SQLite session service tests for atomic completion and
  discard. Use database reopen and controlled clock and transaction faults to
  verify the committed-set guard, queued writes, retry after rollbacks and lost
  responses, isolation from later sessions, and persistent history.
- Verify the combined flow on a supported physical device running the installed
  app in airplane mode. Cover rapid logging, lock and app switching,
  force-close and relaunch, update and relaunch, elapsed duration, completion,
  discard, and history. Record the native evidence under the parent issue.

## Out of Scope

- Creating new Stopped sessions, elapsed-time discard heuristics, a rest timer,
  and changes to finalized history.
- Percentage-based targets, personal exercise maximums, and backup or sync.

## Further Notes

#47 supplies session persistence, set mutation contracts, and real workout
history. #64 established the history disclosure behavior. #136 and #141
established the single-device and offline acceptance constraints. This spec
supersedes the earlier separate Finish and Stop flow in #48.
