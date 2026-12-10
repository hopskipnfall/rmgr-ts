# Changelog

## Unreleased (next minor pre-release)

### Added

- **`smash64` `familyVersion` 5 support** (see `docs/RMGR_SPEC.md` in [Jay-Day/RMG-K#307](https://github.com/Jay-Day/RMG-K/pull/307)):
  - Bumped `SMASH_64_FAMILY_VERSION` to `5`.
  - Parsed and serialized `MatchSettings` (`0x08`, 99 bytes) trailing fields `sceneFrameCounter` (`u32`) and `itemToggles` (`bigint` `u64`), with backward compatibility for 75/76/87/91-byte payloads.
  - Added `RemixSettings` (`0x0F`, 268 bytes) chunk reassembly and serialization for `kind 0` (five saved `Toggles.asm` lists; `totalCount === 0` represented as `toggles: null` with `togglesCaptureSource` preserved), `kind 1` (19 VS character-select debug menu per-port override arrays), and `kind 2` (22 scalar Remix mode/match globals). Non-Remix `familyVersion` 5 builds (vanilla NA/JP, 19XXTE) declare `0x0F` with zero events (`hasRemixSettingsEvent: true`, `remixSettings: null`).
  - Added typed accessors `getRemixCssDebugMenuValue`, `parseRemixCssDebugMenu`, `parseRemixModeGlobals`, `REMIX_2_0_1_TOGGLE_INDEX`, and `getRemix201Toggle`.
  - Documented `StateFrame.hitstunCounter` `familyVersion` 5+ masking semantics and `StateFrame.characterSpecific` union aliasing.
- **Core events (`0x0A`, `0x0B`, `0x0E`)**:
  - Parsed and serialized `SessionSettings` (`0x0A`, supporting both 15-byte and 16-byte `saveSource` layouts).
  - Parsed and serialized `CheatCode` (`0x0B`, 14 bytes) with `hasCheatCodeData` and `CHEAT_INDEX_NONE`.
  - Parsed and serialized `SaveData` (`0x0E`, 272 bytes) with per-`(frame, kind)` chunk validation/reassembly and `getSaveData(replay, kind, frame?)`.
- **Binary primitives**:
  - Added `BinaryReader.readBigU64()` and `BinaryWriter.writeBigU64(value: bigint)` for exact 64-bit unsigned values.
- **Constants**:
  - Added `SaveSource`, `SaveDataKind`, `RemixSettingsKind`, `RemixSettingsCaptureSource`, `RemixCssDebugMenuItem`, `RemixModeGlobalIndex`, and payload size constants for v4/v5 and core events.
