# Issue 48 workout logging design

[Issue #48](https://github.com/open-source-fitness/open-fit/issues/48) covers
starting, resuming, logging, and ending an active workout session. The
[session service](./issue-47-workout-session-persistence.md) provides durable
storage and the existing workout history screens read its finalized sessions.

## Agreed behavior

- Make **Start workout** the primary action on saved template detail and
  **Edit template** a secondary action. In Templates, show a prominent
  **Resume workout** action above the list when a saved session is active.
- List session exercises in template order. Match the template exercise list
  pattern, with the exercise title, set count, and a right chevron. Tapping a
  row opens that session exercise's detail screen for set logging. Start and
  Resume both open the exercise list. Check a set in place so the user can
  continue logging from the same screen.
- If OpenFit stays running in the background while the user is logging, return
  to the exact session exercise screen when it comes to the foreground. A new
  app process opens Templates, where Resume workout restores the saved session.
  The user can also go back to Templates while the workout stays active. If
  OpenFit returns from the background while the user was outside the workout,
  open the active workout's exercise list.
- Show planned targets alongside editable actual weights and reps. Prefill
  actuals from the targets for an unrecorded set. Checking the set saves the
  displayed pair. An explicit zero reps records an attempt at the entered
  weight. Keep a failed entry visible and offer **Retry**.
- Tapping a checked set's weight or reps field allows a correction. Save it
  automatically when the user leaves that field. Tapping the checked indicator
  clears recorded performance.
  Keep transient inputs and failed writes available while the app process is
  alive. A cold launch restores saved values from SQLite and prefills unrecorded
  sets from their targets.
- When another workout is active, block a new start and tell the user to
  end the current workout from its exercise list first.
- Center the elapsed timer at the top of the active workout's exercise list.
  Place **Complete workout** at the bottom of that list. Exercise detail shows a
  compact, read-only clock and elapsed time pinned at the top right, with
  room for the timer so it stays visible while scrolling without covering
  inputs. Compute elapsed time from the saved session start, including time
  away from the app.
- Preserve the independent exercise disclosures in workout history from
  [#64](https://github.com/open-source-fitness/open-fit/issues/64).

## Completing or discarding a workout

- With at least one recorded set, **Complete workout** saves the end timestamp
  and committed set values, closes the active session, and opens its history
  detail with the **Completed** status. Unchecked sets appear as **Unrecorded**.
  A saved set with zero reps counts as recorded. Duration includes all elapsed
  time between start and completion.
- If zero sets are recorded when the user taps **Complete workout**, offer
  **Discard workout** and **Keep logging**. Discard closes the session and
  returns to Templates, leaving no history entry. Keep logging dismisses the
  prompt and leaves the session active.
- Let any submitted set writes settle before checking whether the session is
  empty. If a write failed, offer Retry or explicit confirmation to proceed
  with the last saved values.
- Enforce the recorded-set requirement when the SQLite session service completes
  an active session. Add a transactional discard operation that verifies the
  specific session is still active and has zero recorded sets, then removes that
  session and its set write receipts together. If discarding fails, allow a retry.

This decision supersedes the earlier separate Finish and Stop actions. Continue
to display existing Stopped sessions in history.
## One-set workout flow

Starting or resuming a workout opens its exercise list in template order, with
a recorded-set count for each exercise. Selecting a row opens that exercise at
its first unrecorded set, or its final set when reviewing completed sets. An
open exercise keeps its current set when the user switches tabs or backgrounds
the app.

Recording a set advances to the next unrecorded set in the same exercise after
the write succeeds. Previous set and Next set stay within that exercise and
disable at its boundaries. Recording all of its sets returns to the exercise
list. Use **Complete workout** from the list to finish the session.

Images and instructions come from the session exercise snapshot. Paired images
use a swipe carousel with a position indicator and screen-reader adjustment
actions. Instructions are collapsed by default for each exercise.
