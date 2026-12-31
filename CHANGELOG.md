# Changelog

## Unreleased

### Added

- **`RomPatch` (`0x10`, `docs/RMGR_SPEC.md` §4.7) support**: parses and serializes the 300-byte core event for in-memory game fixes and game options in both core-only and `smash64` files, placed after `SaveData` (`0x0E`) and before `MatchSettings` (`0x08`). Adds `RomPatch`, `RomPatchKind`, `GameFixNumber`, `ROM_PATCH_SIZE`, `ROM_PATCH_ID_WIDTH`, `ROM_PATCH_PARAM_WIDTH`, the four spec §4.7 game-fix hash constants (`GAME_FIX_0_HASH_DEFAULT`, `GAME_FIX_0_HASH_VANILLA_JP`, `GAME_FIX_1_HASH_REMIX_2_0_1`, `GAME_FIX_2_HASH_REMIX_2_0_1`), and `Replay.romPatches` / `Replay.hasRomPatchData` (plus matching fields on `SerializableReplay`).
- **Replayability support for `RomPatch`**: `ReplayabilityReport` now exposes `requiredRomPatches` (all `RomPatch` events in stream order), and `ReplayabilityReasonCode` adds `RequiresRomPatches` (`"unknown"`) and `InvalidRomPatch` (`"unsupported"`). Valid game fix `0` alone remains `"replayable"` while still appearing in `requiredRomPatches`; gameplay-affecting fixes (`1`/`2`), unknown fix numbers, `GameOption` entries, and reserved kinds rate `"unknown"`; contradicting spec §4.7 hashes rate `"unsupported"`.
- **`SmashRemix2.0.0` and `SmashRemix1.5.2` builds**: added both builds to `GoodName` and `RECOGNIZED_ROMS`, added `REMIX_2_0_0_*` / `REMIX_1_5_2_*` toggle count and SRAM revision constants, added `SmashRemix1.5.2` shifted polygon character IDs (`0x48`–`0x59` mapped to `0x4D`–`0x5E`, `0x5A`–`0x60` unknown) in `getCharacterName` / `getGameDefinitions`, and added optional `goodName` scoping to `getRemixSettingValueName` for older Smash Remix option tables (§5.1.1).
- **Complete Smash Remix stage names (`0x11`–`0xD7`)**: populated `STAGE_NAMES` from Smash Remix `src/Stages.asm` (`~` rendered as `Ω`) and scoped `getStageName` / `getGameDefinitions(goodName).stageNames` across `SmashRemix2.0.1` (`0x00`–`0xD7`), `SmashRemix2.0.0` (`0xD7` absent), and `SmashRemix1.5.2` (`0xC8`–`0xD7` absent; `0x5D` `"Corneria City"`, `0x5F` `"Osohe Castle"`, `0x74` `"Zebes DL"`, `0x79` `"Zebes Ω"`). Japanese lookups fall back to the build-scoped English stage name before `"ステージ 0x..."` for unknown IDs.

### Compatibility Notes

- **Forward `romPatches` and `hasRomPatchData` when re-saving field-by-field:** both fields are optional on `SerializableReplay`, so existing code that rebuilds a replay field-by-field (rather than spreading `...parsed`) still compiles but will silently drop `RomPatch` events unless it forwards `romPatches: replay.romPatches` and `hasRomPatchData: replay.hasRomPatchData`.

## 2.2.0

### Added

- **`smash64` `familyVersion` 7 support** (see `docs/RMGR_SPEC.md` §4.4, §5.3 and §6 in the RMG-K repository). Bumped `SMASH_64_FAMILY_VERSION` to `7`. Files of `familyVersion` 3 to 6 still read and re-save byte-identically.
- `ItemUpdate.holderPort`: the trailing `u8` at offset `0x21` (34-byte `ItemUpdate`), the port `0`-`3` of the fighter holding the item or `0xFF` (`ITEM_NOT_HELD`) when not held. `undefined` for files before `familyVersion` 7. While held, `positionX/Y/Z` are the item model's constant hand-local translate, not world coordinates: place the item at its holder. Held items are recorded from version 7; older files dropped Items near the origin and so show Link's held bomb at a bogus constant position.
- `isItemHeld(item)`, `ITEM_NOT_HELD` and `ITEM_UPDATE_SIZE_FAMILY_V7` exports, and `Replay.hasItemHolderData` / `SerializableReplay.hasItemHolderData` (like `hasPauseData`, forward it when re-saving so a v7 file without items stays v7).
- `SessionSettings.gfxPlugin`, `rspPlugin` (NUL-padded UTF-8, 32 bytes at `0x10` and `0x30`) and `frameBufferEmulation` (`u8` at `0x50`: `0` off, `1` on, `0xFF` unknown), the 81-byte `SessionSettings` of `familyVersion` 7, recorded for diagnosis only. `undefined` for 16-byte events; strings are trimmed at the first NUL. Rule: a `smash64` file writes the 81-byte event exactly when it is `familyVersion` 7 (unset fields become `""` and `0xFF`), and setting any plugin field makes the file version 7; a core-only file writes 81 bytes only when a plugin field is set. Names longer than 32 UTF-8 bytes are cut at a character boundary (as the C++ writer does); a name containing NUL throws. Ids keep the file name's case: compare case-insensitively. The C++ recorder writes `0xFF` when it cannot determine frame buffer emulation. New `PLUGIN_ID_WIDTH`, `FRAME_BUFFER_EMULATION_UNKNOWN` and `SESSION_SETTINGS_SIZE_FAMILY_V7` exports.
- `serializeReplay` writes `familyVersion` 7 when any item sets `holderPort`, a `SessionSettings` plugin field is set, or `hasItemHolderData` is `true`. **Version 7 requires `inputKind: "raw"`** (forward `parsed.header.familyVersion >= 6 ? "raw" : undefined` when re-saving) and every item must set `holderPort`; otherwise it throws naming the field, so a pre-v7 replay (processed input, items of unknown holder) is never silently relabelled as v7. Version 7 carries everything 6 requires (`backupErrorFlags` is written as `0` when unset) and throws with `hasRemixSettings: false` or `hasPauseData: false`. `inputKind` and `deriveProcessedInput` treat version 7 as raw, as they already did for versions above 6.

## 2.1.1

### Added

- `SerializableReplay.inputKind` (`"raw" | "processed"`, optional). `"raw"` writes `smash64` `familyVersion` 6 and writes `matchSettings.backupErrorFlags ?? 0` (`0` when unknown); `"processed"` writes `familyVersion` 5 or lower and throws if `backupErrorFlags` is set; omitted keeps the 2.1.0 behavior. Forward `inputKind: parsed.header.familyVersion >= 6 ? "raw" : undefined` when re-saving so a v6 replay that loses `backupErrorFlags` is not downgraded to v5.
- `deriveProcessedInput` throws `RangeError` for a non-integer or out-of-range (`-128..127`) stick value or an invalid `backupErrorFlags`.

### Fixed

- Documentation: `deriveProcessedInput` is valid only when the port's Remix `DpadControl` and `DpadFunctions` are `0`, and tap/release masks accumulate during hitlag; `familyVersion` above 6 is assumed raw; corrected the `hasRemixSettings` and `backupErrorFlags` error and JSDoc text for `familyVersion` 6 / 100 bytes.
- Clarification of 2.1.0: files of `familyVersion` 3 to 5 re-save as the same `familyVersion` unless they gain `backupErrorFlags` (or `inputKind: "raw"`), which labels them version 6.
- `deriveProcessedInput` does not apply to CPU ports: `familyVersion` 6 records the port's pad, not the AI's output.
- Note: 2.0.x parses `familyVersion` 6 files but re-saves them as `familyVersion` 5, mislabelling raw input as processed. Upgrade to 2.1 or later.

## 2.1.0

### Added

- **`smash64` `familyVersion` 6 support** (see `docs/RMGR_SPEC.md` §4.2, §5.1 and §6 in the RMG-K repository). Bumped `SMASH_64_FAMILY_VERSION` to `6`. Files of `familyVersion` 3 to 5 still read and re-save unchanged.
- `MatchSettings.backupErrorFlags`: the trailing `u8` at offset `0x63` (100-byte `MatchSettings`), the raw `gSCManagerBackupData.error_flags`. `undefined` for files before `familyVersion` 6. `serializeReplay` writes `familyVersion` 6 when it is set, and a replay without it keeps its earlier version. New `MATCH_SETTINGS_SIZE_FAMILY_V6` and `BACKUP_ERROR_*` constants.
- `inputKind(replay, frame)` returns `"raw"` or `"processed"` for the `InputFrame`s at a frame. From `familyVersion` 6 every `InputFrame` holds raw controller state; in `familyVersion` 4 to 5 only `frame <= 0` is raw, and in `familyVersion` <= 3 every frame is processed. CPU AI input is no longer recorded from version 6.
- `deriveProcessedInput(raw, backupErrorFlags)` derives the game's processed human input from a raw one (`R` also sets `A|Z`, stick clamped to +-80, halved toward zero under `backupErrorFlags & 0x02`). It does not model control-locked frames, Remix `DpadFunctions`, or CPU ports.

## 2.0.0

### Added

- **`.rmgr` container format version 7** (see `docs/RMGR_SPEC.md` §3.1 and §6 in the RMG-K repository). The header grows from 136 to 152 bytes with a 16-byte `fileId` at offset `0x88`: a random RFC 4122 version-4 UUID. `parseReplay` reads version 5, 6 and 7 files, choosing the header size from `version`, and still rejects any other version.
- `ReplayHeader.fileId: string | null`: the id as a canonical lowercase hyphenated UUID string, `null` for version 5 and 6 files.
- `SerializableReplay.fileId: string | null`: a string is written to a version 7 file, and `null` writes a version 6 file without an id. Pass `header.fileId` back when editing a file, or `generateFileId()` for a new recording.
- `generateFileId()`, `formatFileId()`, `fileIdToBytes()`, `FILE_ID_WIDTH` and `V6_FORMAT_VERSION` exports.

### Breaking changes

- `SerializableReplay.fileId` is now required (`string | null`), so every caller of `serializeReplay` must choose: `parsed.header.fileId` to keep a file's identity, `generateFileId()` for a new recording, or `null` to write v6.
- `serializeReplay` writes version 7 by default; pass `fileId: null` for version 6.
- `FORMAT_VERSION` is now `7`. Code that compares `header.version === FORMAT_VERSION` to mean "current" will treat v6 files as older.
- `ReplayHeader` has a new required `fileId: string | null` field, which matters to code that constructs a header by hand.

## 1.1.0

### Added

- **Recognized ROM builds**: `RECOGNIZED_ROMS`, `getRecognizedRomByMd5` and `getRecognizedRomByGoodName` list the four builds the recorder recognizes (Smash Remix 2.0.1, vanilla NTSC-U and NTSC-J, 19XXTE 1.6), and `getStageName` labels stage `0x0E` "Battlefield" for 19XXTE. The README now lists supported builds and points to the spec's known limitations (§9).
- **Team fields and countdown/pause events** (`smash64` `familyVersion` 2 and 4): `MatchSettings.teamAttack`, the real `teamColor`/`portTeam` values with `getPortColor`, negative countdown frames in `countdownFrames`, and `PauseFrame` events in `pauses`.
- **`smash64` `familyVersion` 5 support** (see `docs/RMGR_SPEC.md` in the RMG-K repository):
  - Bumped `SMASH_64_FAMILY_VERSION` to `5`.
  - Parsed and serialized `MatchSettings` (`0x08`, 99 bytes) trailing fields `sceneFrameCounter` (`u32`) and `itemToggles` (`bigint` `u64`), with backward compatibility for 75/76/87-byte payloads.
  - Added `RemixSettings` (`0x0F`, 268 bytes) chunk reassembly and serialization for `kind 0` (five saved `Toggles.asm` lists; `totalCount === 0` represented as `toggles: null` with `togglesCaptureSource` preserved), `kind 1` (19 VS character-select debug menu per-port override arrays), and `kind 2` (22 scalar Remix mode/match globals). Non-Remix `familyVersion` 5 builds (vanilla NA/JP, 19XXTE) declare `0x0F` with zero events (`hasRemixSettings: true`, `remixSettings: null`). Serializing malformed `kind 1` or `kind 2` throws rather than silently dropping them; malformed `kind 0` writes the `totalCount = 0` invalid marker.
  - Added typed accessors `getRemixCssDebugMenuValue`, `getRemixCssDebugMenu`, `getRemixModeGlobals`, `REMIX_2_0_1_TOGGLE_INDEX`, and `getRemix201Toggle`.
  - Documented `StateFrame.hitstunCounter` `familyVersion` 5+ masking semantics and `StateFrame.characterSpecific` union aliasing.
- **Core events (`0x0A`, `0x0B`, `0x0E`)**:
  - Parsed and serialized `SessionSettings` (`0x0A`, 16 bytes), exposing byte `0x0F` as `saveSource` when `SaveData` (`0x0E`) is declared or `legacySaveLoadingDisabled` when `0x0A` is declared without `0x0E` (`docs/RMGR_SPEC.md` §4.4). Non-legacy serialization defaults omitted `saveSource` to `SaveSource.Own` (`0`) and always declares `0x0E`.
  - Parsed and serialized `CheatCode` (`0x0B`, 14 bytes) with `hasCheatCodeData` and `CHEAT_INDEX_NONE`.
  - Parsed and serialized `SaveData` (`0x0E`, 272 bytes) with per-`(frame, kind)` chunk validation/reassembly, `hasSaveData`, `malformedSaveDataKinds` (invalidating an entire kind if any of its groups is malformed), and `getSaveData(replay, kind, frame?)`.
- **Binary primitives**:
  - Added `BinaryReader.readBigU64()` and `BinaryWriter.writeBigU64(value: bigint)` for exact 64-bit unsigned values.
- **Constants**:
  - Added `SaveSource`, `SaveDataKind`, `RemixSettingsKind`, `RemixSettingsCaptureSource`, `RemixCssDebugMenuItem`, `RemixModeGlobalIndex`, and payload size constants for v4/v5 and core events.

### Fixed

- `GoodName` held ROM names that never appear in files. `SuperSmashBros_U` and `SuperSmashBros_J` now hold the canonical `mupen64plus.ini` names (`Super Smash Bros. (U) [!]` and `Nintendo All-Star! Dairantou Smash Brothers (J) [!]`), and `Te19XX_1_6` and `Te19XXJ_1_1` were added. `SuperSmashBros_E` is deprecated; no recorder recognizes a PAL build.
- `MatchStart.playerNames` was decoded as ASCII; names are UTF-8 per the spec and now round-trip (for example `ジェイ`, `Zoë`). Writing a string longer than its field now cuts at a character boundary instead of inside a multi-byte character.
- Source comments cited the spec's old section numbers for the reference tables.

### Compatibility Notes

- **`MatchSettings.itemToggles` is a `bigint`:** On `familyVersion` 5+ replays, `replay.matchSettings.itemToggles` is a `bigint` (exact 64-bit bitmask). Calling `JSON.stringify(replay)` without a custom replacer will throw `TypeError: Do not know how to serialize a BigInt`.
