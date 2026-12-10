# Workout history handoff

For #48, call `WorkoutService.finalizeSession({ sessionId, outcome })` with
`completed` for Finish or `stopped` for Stop. Both accept any number of saved
sets. The service queues finalization behind submitted writes and saves the
outcome and end time in a single transaction. Retry with the same session ID
and outcome to recover the original end time. The other outcome returns
`finalized-session-conflict`.

`getSession(id)` and `listSessions()` return only finalized snapshots, including
the outcome and both timestamps. The list sorts by end time descending and
session ID ascending for ties. The Workouts list refreshes on focus.

History details show recorded sets with their original set numbers. Recorded
zero-rep attempts still appear. Exercises with no recorded sets are omitted,
and sessions with no recorded sets show an empty-state message. Exercise
sections show equipment and recorded set counts without muscle targets.

SQLite service tests cover queued commit and rollback, retries after lost
responses, and reopen. The Expo Router tests exercise the existing history
routes with a reopened on-disk database.
