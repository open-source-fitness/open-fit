# Integration review

Compared c416d66 to 6c18aad before fixes. The specifications are
[rest timing](https://github.com/open-source-fitness/open-fit/issues/213)
and [catalog equipment](https://github.com/open-source-fitness/open-fit/issues/214).

## Standards

The first three findings follow the dependency injection, deduplication
and view responsibilities in AGENTS.md and docs/design.md.

1. SQLite starts a rest in sqlite-workout-service.ts. The logging and timer
   view models independently compute eligibility and start time. A slow save
   can move the committed deadline.
2. Direct Date.now calls in the timer and alert view models tie both to the
   system clock. Inject a shared clock.
3. The active workout view and alert synchronizer duplicate the rule for
   selecting the next unchecked set with wraparound.
4. The combined diff adds 2,796 lines across two features. CONTRIBUTING.md
   and docs/git-standards.md call for isolated reviews under 1,000 lines.
   Keep the integration branch and split publication into smaller reviews.
5. Five merge subjects lack the conventional prefix in docs/git-standards.md.
   Use conventional subjects for future merges.

Two additional judgments concern readability and error handling.

6. The name hasRest hides that the flag means a rest has ever been observed.
7. RestAlertSync combines routing, permission requests, feedback and device
   updates. A single catch can suppress unrelated operations.

## Spec

1. “Keep the app, live countdown and scheduled alert in sync.” The iOS
   listener relies on an in-memory activity ID and may miss cold actions.
2. “During active rest only.” A suspended app may leave a stale Ready
   activity visible until JavaScript can dismiss it.
3. “Verify the native experience on iOS and Android devices.” Physical
   acceptance remains outstanding.
4. “Cancel any pending alert for that rest.” In-memory scheduling and
   shared error handling can leave old alerts or suppress live updates.
5. “Upcoming set's target weight and reps.” Clearing a different set can
   change the live target without changing the countdown.

No material scope creep or equipment discrepancies were found.

Seven standards findings, most serious the conflicting deadlines. Five spec findings, most serious lost iOS actions and failed alert cleanup.
