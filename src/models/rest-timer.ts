export type RestAction = 'shorten' | 'extend' | 'skip';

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

// Continue forward in exercise order before returning to an earlier skipped set.
export function nextUncheckedIndex(sets: readonly { setNumber: number }[], after: number, checked: (index: number) => boolean) {
  const later = sets.findIndex((set, index) => set.setNumber > after && !checked(index));
  return later >= 0 ? later : sets.findIndex((_, index) => !checked(index));
}
