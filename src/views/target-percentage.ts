import type { SessionSet } from '../models/workout';

export function targetPercentageLabel({ targetMode, targetPercentage }: {
  targetMode?: 'fixed' | 'percentage';
  targetPercentage?: number;
}): string {
  if (targetPercentage === undefined) return '';
  return targetMode === 'percentage' ? `${targetPercentage}% target` : `${targetPercentage}% of max`;
}

export function workoutTargetLabel(set: SessionSet): string {
  const target = `${set.targetReps} reps × ${set.targetWeight} lb`;
  const percentage = targetPercentageLabel(set);
  return percentage ? `${target} · ${percentage}` : target;
}
