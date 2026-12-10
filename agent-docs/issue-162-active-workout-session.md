# Active workout session handoff

[`WorkoutService`](../src/services/workout-service.ts) starts a workout with
`startSession({ templateId, operationId })`. Generate a unique, nonblank operation
ID per intended start and use the same template and operation ID on retry,
including after a storage failure. A committed retry returns the original start
snapshot and timestamp even if the template was deleted. Reusing that ID with a
different template is invalid. A competing start returns
`active-session-conflict` with the session to resume.
`getActiveSession()` returns the current saved session or a successful
`null` when none exists. A failed read returns `storage-failure`.

Migration 5 stores the immutable start snapshot and operation ID in the session
row. The template ID is provenance and is independent of the template's
lifecycle. A partial unique index enforces one active session. Session exercises
keep separate placement IDs and copied catalog details. Numbered sets start with
both actual values set to `null`; recorded values use a pair of numbers, including
zero.

For #163, keep the original snapshot available for start replay. Use the current
saved performance when reading an active session or returning a resume conflict.
For #164, add finalization timestamps and the saved history reads. A delayed
start retry should still replay its original response. Use `getActiveSession()`
to determine whether that session is still active. Production history continues
to use the sample data until #164.
