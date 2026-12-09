# Catalog exercise detail

The maintainer confirmed this follow-up to the temporary #53 catalog after
reviewing its first iteration. This extends the initial catalog's deferred
image/instruction presentation; it does not add template exercise selection.

## Agreed behavior

- Tapping an exercise card opens a detail screen. Show the exercise name first,
  then a large image area that preserves image proportions without cropping.
- A preferred start/peak pair appears as full-width swipeable pages labeled
  Start and Peak with visible position information. Previous/Next controls
  provide an accessible alternative to swiping. A main-only image uses the same
  large presentation without pair controls.
- Below the images, show primary muscle groups, secondary muscle groups,
  equipment, and numbered English instructions, in that order. Retain the
  existing missing-muscle/equipment rules. Omit missing instructions.
- Each image has its own loading indicator and unavailable placeholder. Missing
  imagery also shows a placeholder. One failed pose does not prevent viewing
  the other or reading the exercise information.
- Detail uses the record already loaded by the catalog, without another JSON
  request. Back restores the same list position, search text, and group filter.
  Leaving the catalog entirely and reopening still starts a fresh visit.
- Without the selected record from an open catalog visit, show “Open the catalog
  to view this exercise” and an Open catalog action. That action starts a normal
  catalog visit rather than independently loading the detail record.
- Fullscreen viewing, pinch-to-zoom, individual muscle display, localization UI,
  standalone detail loading, and deep-link support remain deferred.

## Access from templates (#198)

Saved template exercise detail and the draft exercise editor open catalog detail
from the selected placement. Catalog detail looks up the placement’s catalog
exercise ID and uses the placement’s saved details if the catalog record is
unavailable. Both paths use that ID for personal exercise maximums. Saving a
maximum from the draft exercise editor commits it separately and returns to the
same editor with its unsaved changes. Route tests cover opening from a saved
template, retired placements sharing a maximum, and draft preservation.

## Adding catalog exercises to a draft

When opened from a template draft, the catalog shows a checkbox beside each row
and a bottom action with the selected count. Checked items stay selected through
searches, filters, and visits to exercise details. The bottom action appends the
checked exercises in selection order and returns to the draft. Each gets its own
placement and blank set. To add one exercise, check it and tap **Add 1 exercise**
in the list. Exercise detail returns to the same selection when users go back.
Leaving the catalog without adding clears the pending selection. The template
draft is saved through its existing **Save** action.

## Implementation boundary

Exercise list rows in the catalog, saved templates, active workouts, and
History show a small thumbnail. Paired illustrations use the
Start image. Template and workout rows resolve the image from their snapshot,
and rows use a placeholder when an illustration is missing or fails to load.

The original HTTP implementation is described below. See [#138 offline catalog
verification](issue-138-offline-catalog.md) for the bundled source and image
resolution used by current builds.

The existing catalog service and mapper retain their injected HTTP boundary.
The list remains mounted beneath the detail route, keeping its native scroll
position and ViewModel state. The provider shares only the selected catalog
summary with detail and clears it when the list unmounts; it does not retain a
catalog cache across visits. Native image components load the already validated
HTTP(S) URLs and report load/error state independently of catalog loading.

Tests use the existing approved route boundary: controlled HTTP responses pass
through the actual catalog service, mapper, ViewModel, and screens. Native image
load/error and swipe events exercise the gallery through its rendered controls.
The maintainer subsequently reviewed the output on an Android tablet and iPhone
and reported both satisfactory on November 13, 2026.

## Verification

All 62 tests across 11 suites pass, including seven new detail route tests.
TypeScript checking and iOS/Android bundle exports pass. The Standards review's
duplicated summary-rule finding was resolved with a shared presentation component;
there are no remaining Standards or Spec findings.

At implementation time, Expo Doctor reported Expo dependency patch-version
mismatches (19 of 20 checks passed). The automated checks used the committed
dependencies. The maintainer's subsequent Android tablet and iPhone review was
satisfactory; this records their device review without implying that each failure
scenario or the post-merge production audit was separately exercised.
