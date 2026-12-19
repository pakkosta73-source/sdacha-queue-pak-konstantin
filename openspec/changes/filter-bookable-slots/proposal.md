# Filter for bookable slots

## Why

Students currently browse available, taken, and closed slots together. [Issue #5](https://github.com/EgorkaKulikov/sdacha-queue/issues/5) adds an optional
filter so students can find slots they can book. REG-QUEUE-2 §3.3–3.5 governs availability, and
§6.1 governs what students can see.

## What Changes

- Add a “Bookable only” switch to the student screen, off by default.
- Add the optional boolean `onlyBookable` to `listWindows`, with a default of `false`.
- When a student enables the filter, the server uses its existing `bookable` flag to select slots
  and returns every matching window. The student screen explains when a window has no bookable slots.
- The API keeps the existing `Window` and `Slot` shapes. Teacher and assistant screens continue to
  receive the full slot lists.

## Impact

- Extend the existing `Slot booking availability` requirement in the `windows` specification.
- Update the student mockup, state map, API contract, generated types, backend, and student screen.
- Cover the filter in API and browser tests and document it in the student help.
