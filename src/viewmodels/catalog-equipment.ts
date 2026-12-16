import type { ExerciseEquipment } from '../models/exercise';

const categories: Record<string, string[]> = {
  'Barbell': ['barbell', 'trap_bar', 'flat_bench', 'plates'],
  'Dumbbells': ['dumbbell'],
  'Kettlebells': ['kettlebell'],
  'Strength machines': [
    'ab_crunch_machine', 'assisted_pullup_machine', 'back_extension_machine', 'bicep_curl_machine',
    'chest_fly_machine', 'chest_press_machine', 'dip_machine', 'donkey_calf_raise_machine',
    'glute_ham_developer', 'hack_squat', 'hip_abduction_machine', 'hip_adduction_machine',
    'hip_thrust_machine', 'leg_curl', 'leg_extension', 'leg_press', 'pec_deck',
    'plate_loaded_dip_machine', 'plate_loaded_lateral_raise_machine', 'preacher_curl_machine',
    'reverse_fly_machine', 'seated_calf_raise_machine', 'seated_row_machine', 'shoulder_press_machine',
    'shrug_machine', 'standing_calf_raise_machine', 'tricep_extension_machine',
  ],
  'Resistance bands': ['loop_band', 'resistance_band'],
  'Cable machines': ['cable', 'lat_pulldown_machine'],
  'EZ bar': ['ez_bar'],
  'Smith machine': ['smith_machine'],
  'TRX bands': ['suspension_trainer'],
  'Cardio equipment': [
    'air_bike', 'bicycle', 'elliptical', 'jump_rope', 'rower', 'ski_erg', 'stair_climber',
    'stationary_bike', 'treadmill',
  ],
};

const categoryByType = new Map(Object.entries(categories).flatMap(([label, types]) =>
  types.map(type => [type, label] as const)));

export function equipmentCategory(equipment: ExerciseEquipment) {
  if (equipment.kind === 'none') return 'No equipment';
  return categoryByType.get(equipment.name) ?? 'Other equipment';
}

export function categoryTotals(exercises: readonly { equipment: ExerciseEquipment }[]) {
  const counts = new Map<string, number>();
  for (const exercise of exercises) {
    const label = equipmentCategory(exercise.equipment);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return Array.from(counts, ([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'en'));
}
