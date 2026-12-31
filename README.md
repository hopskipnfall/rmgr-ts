# `@hopskipnfall/rmgr`

A TypeScript reader/writer for RMG-K's `.rmgr` replay file format — per-match
recordings of controller inputs, and (for a recognized game family) in-memory
game state for _Super Smash Bros. (N64)_: Smash Remix 2.0.1 / 2.0.0 / 1.5.2,
vanilla NTSC-NA and NTSC-J, and 19XXTE 1.6.

> This is an unofficial, fan-made project and is not affiliated with,
> endorsed by, or sponsored by Nintendo. "Super Smash Bros." and other
> referenced trademarks are the property of their respective owners.

> **Format version 7 (with version 5 and 6 read support).** `serializeReplay`
> writes format version 7 by default (version 6 on request, see
> [File identity](#file-identity-fileid)); `parseReplay` reads version 5, 6 and
> 7 files and rejects any other version. Earlier prototype
> versions (v4 and below) are not supported.

The canonical on-disk format specification (`docs/RMGR_SPEC.md`) lives in the
[`RMG-K`](https://github.com/Jay-Day/RMG-K) repository, where the C++ recorder that writes `.rmgr` files is
maintained. Section references to `docs/RMGR_SPEC.md` throughout this
repository refer to that specification.

> This package has no dependency on the C++ build, and lives in its own
> repository, separate from `RMG-K`.

## Supported builds and known limitations

The recorder recognizes six ROM builds by MD5 and writes the `smash64` game
family for them; this library also supports reading and writing core-only
(inputs-only, empty `gameFamily`) files. They all
share one `familyVersion` and event layout, and `header.goodName` tells them
apart:

| `goodName`                                            | Build                |
| ----------------------------------------------------- | -------------------- |
| `SmashRemix2.0.1`                                     | Smash Remix 2.0.1    |
| `SmashRemix2.0.0`                                     | Smash Remix 2.0.0    |
| `SmashRemix1.5.2`                                     | Smash Remix 1.5.2    |
| `Super Smash Bros. (U) [!]`                           | vanilla NTSC-NA v1.0 |
| `Nintendo All-Star! Dairantou Smash Brothers (J) [!]` | vanilla NTSC-J       |
| `19XX TE 1.6`                                         | 19XXTE 1.6 (NA)      |

`RECOGNIZED_ROMS`, `getRecognizedRomByMd5` and `getRecognizedRomByGoodName`
expose this list. Fields a build doesn't have are written as `0`: vanilla and
19XXTE files carry no Remix gameplay toggles, `sceneFrameCounter`, upper
`itemToggles` bits or `RemixSettings` events, so check `goodName` before
reading them. Early prototype files may use `19XXTEJ 1.1` for 19XXTE's JP build;
they parse but are untested.

Some things are not recorded or can't be re-simulated exactly (for example
Remix settings omissions, Classic vs Modern Sonic, 12-Character Battle, Salty
Runback rematches without a `sceneSeed`, and King of the Hill drift). The
specification's "Known limitations" section (§9) is the authoritative list.

## Install

```bash
npm install @hopskipnfall/rmgr
```

## Quick start

```ts
import { readFile } from "node:fs/promises";
import { parseReplay, getPortTimeline } from "@hopskipnfall/rmgr";

const bytes = await readFile("2026-08-24-Alice-Bob.rmgr");
const replay = await parseReplay(new Uint8Array(bytes)); // async - the event stream is zlib-compressed

console.log(replay.header.gameFamily, replay.matchStart.playerNames);
console.log(`${replay.frames.length} frames recorded`);

// Every frame port 0 was seated for, in order:
for (const { frame, state } of getPortTimeline(replay, 0)) {
  if (state) console.log(frame, state.actionStateId, state.damagePercent);
}
```

`state` is only present per-frame when `replay.header.gameFamily` is a
recognized family (e.g. `"smash64"`) — a core-only file (an unrecognized
game) only ever has `input`. Check `replay.matchSettings`/`replay.matchResult`
(both `null` for a core-only file) before reading anything family-specific.

For a fuller worked example — metadata, duration, per-player results, and
winner determination — see
[`examples/inspect-replay.ts`](examples/inspect-replay.ts):

```bash
npm run build
node examples/inspect-replay.ts path/to/your-match.rmgr
```

Writing a file back out:

```ts
import { writeFile } from "node:fs/promises";
import { serializeReplay, SMASH_64_FAMILY } from "@hopskipnfall/rmgr";

const bytes = await serializeReplay({
  fileId: replay.header.fileId, // keep the file's identity (see "File identity")
  gameFamily: SMASH_64_FAMILY,
  goodName: replay.header.goodName,
  clientName: replay.header.clientName,
  recordedAtEpochMillis: replay.header.recordedAtEpochMillis,
  matchStart: replay.matchStart,
  sessionSettings: replay.sessionSettings ?? null,
  cheatCodes: replay.cheatCodes ?? [],
  hasCheatCodeData: replay.hasCheatCodeData ?? false,
  saveData: replay.saveData ?? [],
  hasSaveData: replay.hasSaveData ?? false,
  romPatches: replay.romPatches ?? [],
  hasRomPatchData: replay.hasRomPatchData ?? false,
  matchSettings: replay.matchSettings,
  remixSettings: replay.remixSettings ?? null,
  hasRemixSettings: replay.hasRemixSettings ?? false,
  frames: replay.frames,
  countdownFrames: replay.countdownFrames ?? [],
  pauses: replay.pauses ?? [],
  hasPauseData: replay.hasPauseData ?? false,
  matchEnd: replay.matchEnd,
  matchResult: replay.matchResult,
});
await writeFile("copy.rmgr", bytes);
```

`parseReplay`/`serializeReplay` work on `Uint8Array`, not Node's `Buffer` —
this keeps the package usable in a browser or any other JS runtime with no
changes. A Node `Buffer` is already a `Uint8Array`, so `readFile()`'s result
can be passed to `parseReplay` directly (or wrapped, as above, if you want
to be explicit).

## API

### Parsing

```ts
function parseReplay(data: Uint8Array): Promise<Replay>;
```

Parses a complete `.rmgr` file (version 7, 6, or legacy 5). **Async** —
the event stream is zlib-compressed (see `docs/RMGR_SPEC.md` §3.4), and
decompression goes through the async Web Streams `DecompressionStream` API
(available in Node 18+ and every modern browser, no external dependency).
Throws `ReplayParseError` for structurally invalid data (bad magic bytes, an
unsupported version, a truncated header or event stream, corrupt deflate data,
a missing `MatchStart`/`MatchEnd`, a recognized `gameFamily` missing its
`MatchSettings`/`MatchResult`, an unrecognized event code with no declared
size to skip by, or a `StateFrame` with no matching `InputFrame`).

A valid v5/v6/v7 file is always the complete output of a match that reached
`MatchEnd` — the writer buffers the whole match in memory and only writes
anything once, at match end. There's no "truncated recording" case to
tolerate; a file that doesn't parse cleanly is corrupt, not a crash artifact.

`parseReplay` uses each file's `EventPayloads` table to decode known fields
and skip any trailing fields added by newer family versions. Consumers
interpreting extension fields should still check `replay.header.gameFamily`
and `replay.header.familyVersion` (plus `goodName` and `clientName` for
build- or writer-specific behavior) per `docs/RMGR_SPEC.md` §3.2.

### Serializing

```ts
function serializeReplay(replay: SerializableReplay): Promise<Uint8Array>;
```

Builds a complete version 7 `.rmgr` file in memory in one pass. **Async**
for the mirror-image reason `parseReplay` is — compression via
`CompressionStream`. `replay.frames` does not need to be pre-sorted.

Pass `gameFamily: SMASH_64_FAMILY` with `matchSettings`/`matchResult` to
write a `smash64` family file:

- `familyVersion` is written as `7` (`SMASH_64_FAMILY_VERSION`, the highest
  `familyVersion` this package reads and writes) with a 34-byte `ItemUpdate`
  (a trailing `holderPort` byte) and the 81-byte `SessionSettings` when any
  item sets `holderPort`, `hasItemHolderData` is `true`, or `sessionSettings`
  sets `gfxPlugin`/`rspPlugin`/`frameBufferEmulation`. **Version 7 requires
  `inputKind: "raw"`**: without it `serializeReplay` throws, naming the field
  that asked for version 7, because version 7 holds raw input and a replay
  parsed from an older file may hold processed input. Version 7 also
  requires every item to set `holderPort` (`0`-`3`, or `0xFF` for not held),
  so items from a pre-v7 file cannot be silently stamped as not held. It
  carries everything 6 does: the 100-byte `MatchSettings`
  (`backupErrorFlags` is written as `0` when unset) and the v4/v5 events.
  `hasItemHolderData: false`, `hasRemixSettings: false` and
  `hasPauseData: false` all throw when version 7 is required. To re-save a
  parsed file, forward `inputKind: parsed.header.familyVersion >= 6 ? "raw" :
undefined` as below; spreading the parsed replay then keeps a v7 file (even
  one with no items) at v7 via `hasItemHolderData`. A pre-v7 replay cannot be
  upgraded to v7 this way: adding a plugin field or `holderPort` to it throws.
- `familyVersion` is written as `6` (raw controller input) with the 100-byte
  `MatchSettings` layout (a trailing `backupErrorFlags` byte) when the replay
  needs no version 7 data and `inputKind` is `"raw"` or
  `matchSettings.backupErrorFlags` is set. The
  `SerializableReplay.inputKind` rules:
  - `"raw"` writes `familyVersion` 6 (or 7 when the replay carries v7 data),
    writing `matchSettings.backupErrorFlags ?? 0` (`0` is written when the flags are
    unknown). Use it for a replay built from scratch, such as a converter,
    whose input is raw.
  - `"processed"` writes `familyVersion` 5 or lower and throws if
    `matchSettings.backupErrorFlags` is set or the replay carries v7 data
    (an item `holderPort`, `hasItemHolderData: true`, or a `SessionSettings`
    plugin field).
  - Omitted keeps the old behavior: version 6 iff `backupErrorFlags` is set;
    v7 data throws without `"raw"`.
  - **When re-saving a parsed replay, always forward**
    `inputKind: parsed.header.familyVersion >= 6 ? "raw" : undefined`
    (required for version 7) together with `matchSettings`. Without it, a replay whose
    `backupErrorFlags` was dropped is re-saved as version 5, labelling raw
    input as processed.
- `familyVersion` is written as `5` with `PauseFrame` `0x0D` and
  `RemixSettings` `0x0F` declared and the 99-byte `MatchSettings` layout
  (`sceneFrameCounter` + `itemToggles`) when no `backupErrorFlags` is set but
  the replay carries v5 data — `hasRemixSettings: true`, non-null
  `remixSettings`, `matchSettings.sceneFrameCounter`, or
  `matchSettings.itemToggles`.
- `familyVersion` is written as `4` with `PauseFrame` `0x0D` declared and the
  87-byte `MatchSettings` layout when no v5 data is present but v4 data
  (`hasPauseData: true`, `countdownFrames`, `pauses`, or
  `matchEnd.finalFrame < 0`) is present.
- `familyVersion` is written as `3` without `0x0D` or `0x0F` otherwise, so
  re-serializing a v3 file preserves v3 semantics.

Optional core events (`sessionSettings` `0x0A`, `cheatCodes` /
`hasCheatCodeData` `0x0B`, `saveData` / `hasSaveData` `0x0E`, and `romPatches` /
`hasRomPatchData` `0x10`) are declared in `EventPayloads` and emitted
immediately after `MatchStart` when present, for both `smash64` and core-only
files. `SessionSettings` is 16 bytes, or 81 with
the diagnostic `gfxPlugin`, `rspPlugin` (UTF-8, at most 32 bytes, cut at a character boundary when longer, case preserved so compare case-insensitively; file
name without directory or `.dll`/`.so`/`.dylib`; parsed by trimming at the
first NUL) and `frameBufferEmulation` (`0` off, `1` on, `0xFF` unknown) at
`0x10`, `0x30` and `0x50`; they are not known to affect Smash 64 gameplay and
are `undefined` for 16-byte files. The event is 81 bytes in every `smash64`
`familyVersion` 7 file (unset fields are written as `""` and `0xFF`, like the
C++ writer), and setting any of the three fields on a `smash64` replay asks
for version 7, which needs `inputKind: "raw"` (see above). In a core-only file
it is 81 bytes only when a plugin field is set, and a parsed 81-byte event
re-saves as 81. Version 3 to 6 files re-save as 16 bytes, and adding a plugin
field to a spread pre-v7 replay throws instead of upgrading it.
For non-legacy `sessionSettings` (when `legacySaveLoadingDisabled` is omitted),
omitting `saveSource` defaults byte `0x0F` to `SaveSource.Own` (`0`), and
`serializeReplay` always declares `SaveData` (`0x0E`) in `EventPayloads` (even
when zero `SaveData` events are written) per `docs/RMGR_SPEC.md` §4.4. When
`legacySaveLoadingDisabled` is set instead (for older files that declared
`0x0A` without `0x0E`), `0x0E` is omitted and byte `0x0F` is written as `0` or
`1`. If `remixSettings.malformedKinds` includes `0`, `kind 0` is serialized as
`totalCount = 0` (the spec's invalid marker); if `malformedKinds` includes `1`
or `2`, `serializeReplay` throws rather than silently dropping them. Consumers
that rebuild a replay field-by-field before re-serializing must forward these
fields (along with `countdownFrames`, `pauses`, `hasPauseData`,
`remixSettings`, and `hasRemixSettings`) to preserve v4/v5 and core metadata.
Omit `gameFamily`, `matchSettings`, and `matchResult` (or pass
`gameFamily: ""`) to write a core-only (game-agnostic) file, in which case
`familyVersion` is written as `0` and every frame's `state`/`items`/
`hazardFlags` (plus `countdownFrames`/`pauses`/`remixSettings`) are ignored —
only `input` and core events are written. Passing any other `gameFamily` value,
or mismatching `gameFamily` and `matchSettings`/`matchResult`, throws.

Any omitted optional fields on `MatchSettings`, `StateFrame`, or `ItemUpdate`
are zero-filled per `docs/RMGR_SPEC.md` §3.2/§5.2 (`scale = 0` means
unreadable). Re-saving a legacy container-version-5 schema-1/2 file (written as container
version 7, or 6 with `fileId: null`; these are file container versions, not
`familyVersion`) therefore fills absent fields with `0` and permanently loses
the distinction between "absent" and "0".

> **Upgrade note.** `@hopskipnfall/rmgr` 2.0.x parses `familyVersion` 6 files
> but re-saves them as `familyVersion` 5, which mislabels raw controller input
> as processed. Use 2.1 or later to read or re-save them.

### File identity (`fileId`)

Format version 7 adds a 16-byte `fileId` to the header: a random RFC 4122
version-4 UUID, generated once when a file is created. `parseReplay` exposes it
as `replay.header.fileId`, a canonical lowercase hyphenated string such as
`"123e4567-e89b-42d3-a456-426614174000"`, or `null` for version 5 and 6 files,
which have none. It identifies a _file_, not a match: each player's recording of
the same netplay match has a different id. Its point is to recognise a file
after its metadata, bytes, hash and filename have changed.

`SerializableReplay.fileId` is required, so you always choose what
`serializeReplay` writes:

- `parsed.header.fileId` when editing an existing file (player names, for
  example), to keep its identity. A v7 file stays v7 with the same id. A v5 or
  v6 file has `null` here, so it is written as v6 and an unedited v6 file
  re-serializes byte-for-byte identical.
- `generateFileId()` for a brand-new recording, or to deliberately upgrade a v5
  or v6 file to v7 with a new id (the spec allows generating it then).
- `null` to write a version 6 file (136-byte header, no id).

Helpers: `generateFileId()` (uses `crypto.getRandomValues`; Node 22+ and
browsers), `formatFileId(bytes)` and `fileIdToBytes(uuid)`. A malformed
`fileId` string makes `serializeReplay` throw.

### Querying a parsed replay

```ts
function getFrame(replay: Replay, frameNumber: number): Frame | undefined;
function getAllFrames(replay: Replay): readonly Frame[];
function getPauseAfterFrame(
  replay: Replay,
  frameNumber: number,
): PauseSpan | undefined;
function getPauseFrames(replay: Replay): readonly PauseFrame[];
function getPortColor(replay: Replay, port: PortIndex): number | undefined;
function getPortTimeline(replay: Replay, port: PortIndex): readonly PortFrame[];
function getSaveData(
  replay: Replay,
  kind: number,
  frame?: number,
): Uint8Array | undefined;
function getSeatedPorts(replay: Replay): readonly PortIndex[];
function isItemHeld(item: ItemUpdate): boolean;
```

For `smash64` `familyVersion` 5 `RemixSettings` (`0x0F`), typed accessors are
also exported from the package root:

```ts
function getRemixCssDebugMenuValue(
  remixSettings: RemixSettingsData | null | undefined,
  item: RemixCssDebugMenuItem | number,
  port: PortIndex,
): number | undefined;
function getRemixCssDebugMenu(
  remixSettings: RemixSettingsData | null | undefined,
): RemixCssDebugMenu | null;
function getRemixModeGlobals(
  remixSettings: RemixSettingsData | null | undefined,
): RemixModeGlobals | null;
function getRemix201Toggle(
  source: Replay | RemixSettingsData | null | undefined,
  key: Remix201ToggleKey,
): number | undefined;
```

`replay.frames` holds only ongoing match frames (`frame >= 0`) in ascending
order so `frames.length` and frame-indexed analysis stay identical across
`familyVersion` <= 3 and 4+. Pre-match countdown frames (`frame < 0`,
`-N..-1`) live in `replay.countdownFrames`, and pauses (`familyVersion` >= 4)
live in `replay.pauses` (check `replay.hasPauseData` to distinguish "zero
pauses recorded in v4+" from "pauses unknown in v3 or earlier"). On
`SessionSettings` (`0x0A`), byte `0x0F` is exposed as `saveSource` when
`SaveData` (`0x0E`) is declared (`hasSaveData: true`), or as
`legacySaveLoadingDisabled` (with `saveSource` `undefined`) when `0x0A` is
declared without `0x0E` (`docs/RMGR_SPEC.md` §4.4). For `SaveData` (`0x0E`),
if any chunk group for a kind is malformed, that entire kind is invalidated
(removed from `saveData` and listed in `malformedSaveDataKinds`) so callers can
distinguish malformed saves from unrecorded ones. From `familyVersion` 5,
`StateFrame.hitstunCounter` is masked to `0` outside hitstun on all `smash64`
builds (`familyVersion` <= 4 files may hold aliased `status_vars` bits outside
hitstun; see `docs/RMGR_SPEC.md` §5.2). `MatchSettings` appends
`sceneFrameCounter` (`u32`) and `itemToggles` (`bigint` `u64`: low 32 bits =
`(*gSCManagerBattleState) + 0x0C`, high 32 bits = Smash Remix
`Item.EXTENDED_ENABLED_BITMASK` — note that because `itemToggles` is a
`bigint`, calling `JSON.stringify(replay)` directly on a `familyVersion` 5+
replay throws `TypeError` unless a custom replacer is provided), and
`RemixSettings` (`0x0F`) captures the five saved `Toggles.asm` lists (`kind 0`,
with `totalCount === 0` parsed as `toggles: null` = unknown), the 19 VS
character-select debug menu per-port override arrays (`kind 1`), and 22 scalar
Remix mode globals (`kind 2`, where `staminaTotalHp` is `HP - 1` and
`getRemixModeGlobals` also exposes `staminaHp`). Non-Remix `familyVersion` 5+
files (vanilla NA/JP, 19XXTE) declare `0x0F` (`hasRemixSettings: true`) with
zero events (`remixSettings: null`). `getFrame` is O(n); prefer iterating
`replay.frames` directly in a hot loop over the whole file.

#### Held items (`familyVersion` 7)

From `smash64` `familyVersion` 7, `ItemUpdate.holderPort` is the port `0`-`3`
of the fighter holding the item, or `0xFF` (`ITEM_NOT_HELD`) when it is not
held; Weapons are always `0xFF`. It is `undefined` for older files, so
"unknown" stays distinct from "not held". `isItemHeld(item)` is `true` only
for a port `0`-`3` (`false` for `0xFF`, `undefined`, or any other value). **While an item is held its `positionX/Y/Z` are not world
coordinates**: they are the item model's constant hand-local translate (about
`(-69.8, 341.6, 113.8)` for Link's bomb), so place a held item at its holder's
position instead. `scaleX`/`scaleY` are the item's real scale, read from the child `DObj` when
readable and otherwise the hand joint's scale. Held
items are only recorded from version 7: older files drop Items within 10
units of the origin as a held proxy, which missed Link's bomb, so a held bomb
shows up in them at that bogus position. `replay.hasItemHolderData` is `true`
for version 7 files.

```ts
for (const item of frame.items ?? []) {
  const at = isItemHeld(item)
    ? holderPosition(frame, item.holderPort!)
    : { x: item.positionX, y: item.positionY };
}
```

#### Raw vs processed input (`familyVersion` 6 and later)

From `smash64` `familyVersion` 6 (and 7, which is raw too), every `InputFrame` (countdown, GO and ongoing
frames, for every seated port) holds the **raw** controller state
(`gSYControllerDevices`). In `familyVersion` 4-5, frames `<= 0` are raw but
ongoing frames (`>= 1`) hold the game's **processed** fighter input (`R` also
sets `A|Z`, the stick is clamped to +-80 and halved under an anti-piracy flag,
and CPU ports carry AI output); in `familyVersion` <= 3 every frame is
processed. CPU AI input is no longer recorded from v6 (a CPU port records its
pad, normally neutral). `docs/RMGR_SPEC.md` §4.2 has the details.

- `inputKind(replay, frame): "raw" | "processed"` returns which
  representation the `InputFrame`s at `frame` (negative = countdown) hold.
  Non-`smash64` files are `"raw"`.
- `deriveProcessedInput(raw, backupErrorFlags = 0)` takes
  `{ buttons, stickX, stickY }` and returns the processed human input: `R`
  also sets `A|Z`, each axis is clamped to `[-80, 80]`, then, if
  `backupErrorFlags & 0x02` (`BACKUP_ERROR_HALF_STICK_RANGE`), halved toward
  zero. Pass `replay.matchSettings?.backupErrorFlags`. It throws `RangeError`
  for a non-integer or out-of-s8-range stick value. It is valid only when the
  port's Remix `DpadControl` and `DpadFunctions` are `0` (with
  `DpadControl != 0` Remix expands `R` to `A|L` instead of `A|Z`), and the
  game's tap/release masks accumulate during hitlag, so frame differences of
  derived holds are not exact there. It does **not** model
  control-locked frames (the game's processed input is zero or frozen then,
  including the whole countdown and frame `0`). It does not apply to CPU
  ports: familyVersion 6 records the port's pad (normally neutral), not the
  AI's output, and the fighter's input comes from `ftComputerProcessAll`. Remix `InputDelay` is already baked into the recorded
  raw value (a press is recorded `InputDelay` frames after the physical
  press), and `DpadControl` / Single Button Mode have already rewritten it.
- `MatchSettings.backupErrorFlags` (`number | undefined`) is the raw
  `gSCManagerBackupData.error_flags` byte: `0x01` random knockback, `0x02`
  half stick range, `0x04` forces Mario in 1P, `0x08` forces Peach's Castle
  (`BACKUP_ERROR_*` constants). `undefined` for `familyVersion` <= 5 files,
  where it was not recorded (unknown, not `0`).

### Types

All the shapes below live in `src/types.ts` and are exported from the
package root. They mirror `docs/RMGR_SPEC.md` field-for-field, including
its doc comments — read the spec for what each field actually means; the
type names and JSDoc here are meant to save you a context switch, not
replace it.

- `Replay` — a fully parsed file: `header`, `matchStart`, `sessionSettings`
  (`null` if absent), `cheatCodes`, `hasCheatCodeData`, `saveData`,
  `hasSaveData`, `malformedSaveDataKinds`, `romPatches`, `hasRomPatchData`,
  `matchSettings` (`null` if core-only), `remixSettings` (`null` if absent or
  non-Remix), `hasRemixSettings`, `frames` (`frame >= 0`), `countdownFrames`
  (`frame < 0`), `pauses`, `hasPauseData`, `hasItemHolderData`, `matchEnd`,
  `matchResult` (`null` if core-only).
- `SerializableReplay` — the subset `serializeReplay` needs; you never
  construct a `header` yourself.
- Core: `MatchStart`, `SessionSettings` (`0x0A`), `CheatCode` (`0x0B`),
  `SaveDataGroup` (`0x0E`), `RomPatch` (`0x10`), `InputFrame`, `MatchEnd`.
- `smash64`-family extension (present only when recognized): `MatchSettings`
  (with `RemixGameplaySettings`, `RemixStageSettings`, `sceneFrameCounter`,
  `itemToggles`, and `backupErrorFlags`), `RemixSettingsData` / `RemixCssDebugMenu` /
  `RemixModeGlobals` (`0x0F`), `StateFrame`, `ItemUpdate`, `PauseFrame`,
  `PausedFrame`, `PauseSpan`, `MatchResult`.
- `Frame`, `FramePortData` (`input` always, `state` only for a recognized
  family).
- `PortIndex` (`0 | 1 | 2 | 3`), `SlotType` (`"human" | "cpu" | "empty"`),
  `GameEndReason` (`"aborted" | "normal"`), `HandicapMode`
  (`"off" | "on" | "auto"`).

### Constants

```ts
import {
  ButtonBit,
  hasButton,
  EventCode,
  FORMAT_VERSION,
  MIN_READABLE_FORMAT_VERSION,
  MAGIC,
  SMASH_64_FAMILY,
  SMASH_64_FAMILY_VERSION,
  SaveSource,
  SaveDataKind,
  RemixSettingsKind,
  RemixSettingsCaptureSource,
  RemixCssDebugMenuItem,
  RemixModeGlobalIndex,
  REMIX_2_0_1_TOGGLE_INDEX,
} from "@hopskipnfall/rmgr";

hasButton(inputFrame.buttons, ButtonBit.A); // true if A is held
```

`ButtonBit` has one entry per bit in `InputFrame.buttons` (see
`docs/RMGR_SPEC.md` §8.4). `hasButton` checks all bits in its second
argument are set, so it also works for combinations, e.g.
`hasButton(buttons, ButtonBit.A | ButtonBit.L)`.

### Lookups & definitions

```ts
import {
  CharacterId,
  StageId,
  ActionStateId,
  getCharacterName,
  getStageName,
  getActionStateName,
  isShieldState,
  isShieldBreakState,
  isGrabState,
  isLedgeState,
  isFoxCharacter,
} from "@hopskipnfall/rmgr";

getCharacterName(CharacterId.Fox); // "Fox"
getCharacterName(CharacterId.Fox, "ja"); // "フォックス"
getStageName(StageId.DreamLand); // "Dream Land"
getActionStateName(ActionStateId.CliffCatch); // "CliffCatch"
isLedgeState(state.actionStateId); // true if in a ledge animation
```

Pass `{ goodName: replay.header.goodName }` to `getCharacterName` and
`getStageName` so build-specific labels resolve correctly (on `SmashRemix1.5.2`,
character IDs `0x48`–`0x59` are shifted five earlier than 2.0.x; on 19XXTE,
stage `0x0E` is "Battlefield", not "Duel Zone"):

```ts
getCharacterName(0x48, { goodName: replay.header.goodName });
getStageName(0x0e, { goodName: replay.header.goodName });
```

## In-emulator replayability heuristic

`assessEmulatorReplayability(replay)` classifies whether a parsed replay can be
loaded back into an emulator for exact playback, returning a three-tier
`status` (`"replayable"`, `"unsupported"`, or `"unknown"`), `complete: true`,
and a list of structured `reasons` (`"unsupported"` reasons first, then
`"unknown"`):

```ts
import {
  assessEmulatorReplayability,
  ReplayabilityStatus,
} from "@hopskipnfall/rmgr";

const report = assessEmulatorReplayability(replay);
if (report.status !== ReplayabilityStatus.Replayable) {
  for (const reason of report.reasons) {
    console.log(`[${reason.tier}] ${reason.code}: ${reason.message}`);
  }
}
```

- **`"replayable"`** — matches a configuration tested end-to-end on
  `familyVersion` 7 files written by RMG-K's recorder on vanilla J, vanilla NA,
  and Smash Remix 2.0.1 in the headless `rmgr-resim` (`libmupen64plus`)
  harness: a real RMG-K recorder version string on vanilla J/NA (2P Stock) or
  Smash Remix 2.0.1 (2P Timed Stock), `familyVersion` 6–7 raw inputs with
  pause/countdown support and non-empty countdown frames, verified pre-init
  `sceneSeed` matching `rngSeed` via the LCG, deterministic `SessionSettings`
  (`randomizeInterrupt: false`), self-contained save memory (not
  `EmulatorState`), default 100% `damageRatio`, standard VS stage, complete
  scene-switch `RemixSettings` on Remix, and contiguous frame/countdown/pause
  inputs (with pauses initiated only by seated human ports). Still extrapolated
  or untested: `familyVersion` 6, frame-0 cheats (the current RMG-K recorder
  only logs match-start `frame === 0` cheats), standard stages outside the test
  runs, and vanilla recordings made on another platform. RMG-K itself does not
  yet implement `.rmgr` playback.
- **`"unsupported"`** — known not to replay accurately (non-`smash64` family,
  missing `MatchSettings`/`SessionSettings`, missing or invalid `sceneSeed`,
  malformed `SaveData`, `RomPatch` entries whose hash contradicts spec §4.7,
  missing/malformed/fallback `RemixSettings`, known unreplayable Remix modes
  such as King of the Hill, 12-Character Battle, Tag Team, and Salty Runback,
  or missing/non-contiguous frame inputs).
- **`"unknown"`** — not proven broken, but outside the verified envelope or
  carrying uncertain provenance (unrecognized ROM builds, `SmashRemix2.0.0`,
  `SmashRemix1.5.2`, `19XX TE 1.6`, gameplay-affecting `RomPatch` entries such
  as fixes 1/2 or game options, non-RMG-K recorder clients such as
  `RMG-K rmgr-resim` or PJ64KVE converters, non-mupen64plus RSP plugins,
  `familyVersion < 6`, missing `PauseFrame` declaration or missing countdown
  frames, unseated/CPU pause ports, `randomizeInterrupt: true`,
  `SaveSource.EmulatorState` or external saves without matching frame-0
  `SaveData`, non-frame-0 cheat or save changes, non-100% `damageRatio`,
  unverified stages/modes/player counts/items/CPUs/teams, Remix CSS debug
  overrides, or Sonic).

Every `ReplayabilityReport` also carries `requiredRomPatches`, listing all
`RomPatch` (`0x10`) events from the replay in stream order (including valid fix
`0`, which does not itself downgrade `"replayable"`).

## Design notes

- **No classes, no hidden state.** `parseReplay`/`serializeReplay` are pure
  (async) functions over plain, `readonly`-everywhere data — there's no
  `ReplayFile` object wrapping a buffer with methods that secretly re-parse
  or mutate anything. This is a deliberate departure from
  [`slippi-js`](https://github.com/project-slippi/slippi-js)'s `SlippiGame`
  class API; it's not required to look like it, and plain data is easier to
  test, diff, and reason about.
- **`Uint8Array`/`DataView`, not `Buffer`; Web Streams, not a bundled zlib.**
  Both choices keep the package portable to non-Node runtimes with zero
  conditional code - `CompressionStream`/`DecompressionStream` are available
  in Node 18+ and every modern browser.
- **Strict TypeScript.** `strict`, `noUncheckedIndexedAccess`, and
  `exactOptionalPropertyTypes` are all on — see `tsconfig.json`.

## Testing

```bash
npm test          # run once
npm run test:watch
npm run typecheck  # tsc --noEmit
```

Three kinds of coverage, deliberately not overlapping:

- **`test/binary.test.ts`** — the low-level `BinaryReader`/`BinaryWriter`
  primitives in isolation (every integer type's extremes, float precision,
  fixed-width strings, bounds checking, endianness).
- **`test/serialize.test.ts`** — cross-checks `serializeReplay`'s output
  against an independently hand-built buffer (plain `DataView` calls at
  offsets copied from `docs/RMGR_SPEC.md`, not from this package's own
  code) for a fully-known fixture: the header exactly, and the compressed
  event stream after decompressing it (deflate's compressed _encoding_
  isn't part of the spec, only "zlib deflate" is - the decompressed content
  is what's checked byte-for-byte). This is the test that actually catches
  "the writer and the spec disagree" — round-trip tests alone can't, since
  a bug shared by both the writer and reader would round-trip cleanly
  while still being wrong.
- **`test/roundtrip.test.ts`** and **`test/parse.test.ts`** — round-trip
  fidelity across a range of shapes (multiple ports, missing/empty player
  names, negative values, out-of-order frames, zero frames, an
  offline/CPU match, a core-only/unrecognized-family file, exact-width
  strings) and parser error handling (bad magic, unsupported version,
  missing `MatchStart`/`MatchEnd`, a recognized family missing its
  `MatchSettings`/`MatchResult`, an unrecognized event code with and
  without a declared size to skip by, and an unpaired
  `InputFrame`/`StateFrame`).

## Acknowledgements

The `.rmgr` file format itself — a self-describing binary event stream, with
events named and shaped after Slippi's own — is explicitly modeled on
[Project Slippi](https://github.com/project-slippi)'s `.slp` replay format
for Super Smash Bros. Melee (see `docs/RMGR_SPEC.md` §1). It is not
byte-compatible with `.slp`, and departs from it in several deliberate ways,
but the overall design owes a real debt to Slippi's. This package's own API
shape is also a deliberate departure from
[`slippi-js`](https://github.com/project-slippi/slippi-js)'s `SlippiGame`
class (see Design notes above) — credit to that project regardless, for
having done this well first.
