# Filter catalog exercises by equipment

Design decisions for [#202](https://github.com/open-source-fitness/open-fit/issues/202).
V2 M1 design confirmed on December 16, 2026.

## Matching

Users select equipment they want to use. Selecting dumbbells alone excludes
push-ups. A match on any selected equipment type qualifies. The separate **No
equipment** option works alone or alongside named types. Selecting it with
Dumbbells includes both dumbbell and explicit no-equipment exercises. Clearing
equipment selections removes only the equipment restriction. Apply name search,
primary muscle group and equipment filters together in standalone browsing and
template selection.

V2 M1 uses existing RepDB classifications. The pinned 2026.11.1 dataset has 64
distinct named equipment values across 491 exercises. Another 217 exercises
explicitly require no equipment. Of the 64 values, 35 occur only once.
[#212](https://github.com/open-source-fitness/open-fit/issues/212) investigates
multiple equipment requirements separately.

## Filter lifetime

Keep selections while opening exercise details and switching tabs during the
same catalog visit. Reset on leaving and reopening the catalog. Saved gym
profiles and persistent equipment preferences are outside this task.

## Catalog dropdowns

Give both filters a [shadcn
Select](https://ui.shadcn.com/docs/components/radix/select) look using OpenFit
colors, a bordered trigger, a trailing chevron and a compact scrollable menu.
Keep muscle group single-select and equipment multi-select.

Opening either dropdown closes the other and preserves both filters.

Sort equipment categories and No equipment by total catalog exercise count,
highest first. Break ties alphabetically. Show each count in muted,
right-aligned text. Search and filter changes leave these counts and the order
unchanged. Keep the specific equipment label on exercise cards and detail
screens.

Keep exercises selected for a template even when filters hide them.

Put unfamiliar named equipment types in Other equipment. Missing equipment alone
never qualifies as No equipment.

Keep **No equipment** separate from the 11 categories. Categories start
collapsed. An arrow expands a category to show its individual equipment types.
Omit the arrow for categories with one type.

Each category checkbox selects or clears all its types. Show a mixed state for a
partial selection. For example, checking only Flat bench makes the Barbell
category partially selected. Tapping a partially selected category checkbox
selects every type in it. Tapping the fully selected checkbox clears the
category. Update results immediately and keep the dropdown open until dismissed.

The closed dropdown shows `Equipment: All`, a single selection such as
`Equipment: Dumbbells`, or a summary such as `Equipment: Dumbbells + 2 more`.
Show a clear button whenever an equipment filter is active.

## Category mapping

| Category | Exercises | RepDB values |
| --- | ---: | --- |
| No equipment | 217 | Explicit bodyweight designation with no equipment field |
| Barbell | 98 | `barbell`, `trap_bar`, `flat_bench`, `plates` |
| Dumbbells | 88 | `dumbbell` |
| Kettlebells | 68 | `kettlebell` |
| Other equipment | 68 | `ab_wheel`, `battle_rope`, `bosu_ball`, `climbing_rope`, `dip_station`, `medicine_ball`, `plyo_box`, `pull_up_bar`, `rings`, `sandbag`, `slam_ball`, `sled`, `stability_ball`, `wall_ball`, `wrist_roller` |
| Strength machines | 40 | `ab_crunch_machine`, `assisted_pullup_machine`, `back_extension_machine`, `bicep_curl_machine`, `chest_fly_machine`, `chest_press_machine`, `dip_machine`, `donkey_calf_raise_machine`, `glute_ham_developer`, `hack_squat`, `hip_abduction_machine`, `hip_adduction_machine`, `hip_thrust_machine`, `leg_curl`, `leg_extension`, `leg_press`, `pec_deck`, `plate_loaded_dip_machine`, `plate_loaded_lateral_raise_machine`, `preacher_curl_machine`, `reverse_fly_machine`, `seated_calf_raise_machine`, `seated_row_machine`, `shoulder_press_machine`, `shrug_machine`, `standing_calf_raise_machine`, `tricep_extension_machine` |
| Resistance bands | 34 | `loop_band`, `resistance_band` |
| Cable machines | 33 | `cable`, `lat_pulldown_machine` |
| EZ bar | 21 | `ez_bar` |
| Smith machine | 19 | `smith_machine` |
| TRX bands | 12 | `suspension_trainer` |
| Cardio equipment | 10 | `air_bike`, `bicycle`, `elliptical`, `jump_rope`, `rower`, `ski_erg`, `stair_climber`, `stationary_bike`, `treadmill` |
