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

export type EquipmentType = string | null;

export function equipmentType(equipment: ExerciseEquipment): EquipmentType {
  return equipment.kind === 'none' ? null : equipment.name;
}

export function equipmentLabel(value: EquipmentType) {
  if (value === null) return 'No equipment';
  const words = value.replace(/[-_]/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export interface EquipmentCategory {
  label: string;
  count: number;
  types: EquipmentType[];
}

export function categoryTotals(exercises: readonly { equipment: ExerciseEquipment }[]) {
  const totals = new Map<string, EquipmentCategory>();
  for (const exercise of exercises) {
    const type = equipmentType(exercise.equipment);
    const label = type === null ? 'No equipment' : categoryByType.get(type) ?? 'Other equipment';
    const category: EquipmentCategory = totals.get(label) ?? { label, count: 0, types: [] };
    category.count++;
    if (!category.types.includes(type)) category.types.push(type);
    totals.set(label, category);
  }
  for (const category of totals.values()) category.types.sort();
  return [...totals.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'en'));
}

export function categorySelection(types: EquipmentType[], selected: ReadonlySet<EquipmentType>) {
  if (types.every(type => selected.has(type))) return true;
  return types.some(type => selected.has(type)) ? 'mixed' : false;
}
