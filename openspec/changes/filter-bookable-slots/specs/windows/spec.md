## MODIFIED Requirements

### Requirement: Slot booking availability
`listWindows` SHALL report `bookable` and `blockReason` for every returned slot using the
`createBooking` rules for the current user at `X-Server-Time` (REG-QUEUE-2 §1.2, §2.5, §3.3–3.5).
For students, optional boolean `onlyBookable` SHALL default to `false`. When `true`, the server
SHALL retain only slots with `bookable = true` in each window and retain windows with empty
`slots` (REG-QUEUE-2 §6.1). The student screen SHALL default the filter to off and display
the returned slots.

#### Scenario: A free slot exactly at the threshold
- **GIVEN** server time 12:00:00Z, a free slot at 14:00:00Z, and the student has no no-shows
- **WHEN** the student calls `listWindows`
- **THEN** the slot has `bookable = true`, `blockReason = null`, and the header is `X-Server-Time: 2026-12-03T12:00:00Z`

#### Scenario: A free slot one second past the threshold
- **GIVEN** server time 12:00:01Z and a free slot at 14:00:00Z
- **WHEN** the student calls `listWindows`
- **THEN** the slot has `bookable = false`, `blockReason = TOO_LATE`

#### Scenario: A taken slot
- **GIVEN** the slot is taken by another student
- **WHEN** the student calls `listWindows`
- **THEN** the slot has `bookable = false`, `blockReason = SLOT_TAKEN`

#### Scenario: Two no-shows
- **GIVEN** the student has `noShowCount = 2`
- **WHEN** they call `listWindows`
- **THEN** every slot has `bookable = false`, `blockReason = NO_SHOW_LIMIT`: `createBooking` makes this check first

#### Scenario: A cancelled window
- **GIVEN** the teacher has cancelled the window
- **WHEN** the student calls `listWindows`
- **THEN** the slots of that window have `bookable = false`, `blockReason = WINDOW_CANCELLED`

#### Scenario: A teacher past the threshold
- **GIVEN** server time 12:00:01Z and a free slot at 14:00:00Z
- **WHEN** the teacher calls `listWindows`
- **THEN** the slot has `bookable = true`: the §3.4 threshold applies to self-booking only

#### Scenario: The flag matches the booking outcome
- **GIVEN** any slot and any moment of server time
- **WHEN** a user calls `listWindows` and then, at the same moment, `createBooking` for that slot with an assignment that has no active booking
- **THEN** `bookable = true` if and only if the response is `201`; otherwise the error `code` equals `blockReason`

#### Scenario: Bookable slots in a partially occupied window
- **GIVEN** a student with no no-shows and a window with four slots starting more than two hours from now, two of which are taken
- **WHEN** the student calls `listWindows` with `onlyBookable=true`
- **THEN** the window contains exactly the two slots with `bookable = true`

#### Scenario: Full window contents by default
- **GIVEN** a student with no no-shows and a window with four slots starting more than two hours from now, two of which are taken
- **WHEN** the student calls `listWindows` once without `onlyBookable` and once with `onlyBookable=false`
- **THEN** both responses contain all four slots in the window with their original availability flags

#### Scenario: A free slot past the threshold is filtered out
- **GIVEN** a free slot with `blockReason = TOO_LATE`
- **WHEN** the student calls `listWindows` with `onlyBookable=true`
- **THEN** that slot is absent from the returned window

#### Scenario: A student with two no-shows still sees the window
- **GIVEN** a student with two no-shows and a window containing free slots with `blockReason = NO_SHOW_LIMIT`
- **WHEN** the student calls `listWindows` with `onlyBookable=true`
- **THEN** the response still includes the window with an empty `slots` list

#### Scenario: Invalid filter value
- **GIVEN** a student with a valid date range
- **WHEN** they call `listWindows` with an invalid boolean value for `onlyBookable`
- **THEN** the response is `422 VALIDATION_ERROR`

#### Scenario: Filter starts off on the student screen
- **GIVEN** a student opens the booking screen
- **WHEN** the initial window list loads
- **THEN** the “Bookable only” switch is off, the request omits `onlyBookable`, and the screen shows the returned list

#### Scenario: The student enables the filter
- **GIVEN** a student is viewing their window list
- **WHEN** they enable “Bookable only”
- **THEN** the screen requests `listWindows` with `onlyBookable=true` and displays the returned slots

#### Scenario: A filtered window has no bookable slots
- **GIVEN** the filter is on and the response contains an open window with an empty `slots` list
- **WHEN** the student screen displays the response
- **THEN** the window remains visible and the screen explains that it has no bookable slots
