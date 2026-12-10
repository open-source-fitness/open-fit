# Session set mutations

`WorkoutService.saveSessionSet()` checks or corrects a set with an actual weight
and rep count. `clearSessionSet()` clears both actual values. Both identify the
set by session ID, session exercise placement ID, and set number. Generate a
unique operation ID for each intended change. Retry with that ID and the same
inputs.

A committed retry returns the original set result, even after a newer
correction or clear. Use `getActiveSession()` to read the current state.
Keep failed input available for retry while it is still the intended change.
A rolled-back attempt can apply when retried because its receipt rolls back
with it.

## Handoff for #164

Migration 6 adds `current_snapshot` and `session_set_receipts`. Read
`current_snapshot ?? start_snapshot` for finalized history and preserve
`start_snapshot` for start retries. Queue finalization through the same
`database.write` to settle earlier queued set writes before recording the
status and end time. Keep receipts available after finalization so committed
set retries can replay. New mutations on a finalized session return
`finalized-session-conflict`.
