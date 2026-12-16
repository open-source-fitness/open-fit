export interface RestTimer {
  id: string;
  sessionId: string;
  sessionExerciseId: string;
  setNumber: number;
  durationSeconds: number;
  deadline: number;
}

export function startRest(input: {
  operationId: string;
  sessionId: string;
  sessionExerciseId: string;
  setNumber: number;
}, durationSeconds: number, now: number): RestTimer {
  return {
    id: input.operationId, sessionId: input.sessionId, sessionExerciseId: input.sessionExerciseId,
    setNumber: input.setNumber, durationSeconds, deadline: now + durationSeconds * 1000,
  };
}
