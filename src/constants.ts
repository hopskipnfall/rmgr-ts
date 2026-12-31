import type { GameEndReason, HandicapMode, SlotType } from "./types.js";

/** ASCII magic bytes at offset 0x00 of every `.rmgr` file. */
export const MAGIC = "RMGR";

/**
 * The newest format version, which `serializeReplay` writes by default and
 * `parseReplay` reads. `docs/RMGR_SPEC.md` (in the RMG-K repository) is the
 * authoritative byte-layout reference.
 */
export const FORMAT_VERSION = 7;

/**
 * The previous format version (no `fileId`). `parseReplay` reads it, and
 * `serializeReplay` writes it when given `fileId: null`.
 */
export const V6_FORMAT_VERSION = 6;

/**
 * The oldest format version `parseReplay` still reads. Version 5 uses the
 * same compressed event stream as version 6 with a narrower 108-byte header
 * (`recorderSchemaVersion` instead of `familyVersion`/`clientName`), so
 * existing v5 recordings remain readable alongside v6 and v7. Versions 4 and earlier
 * are not supported.
 */
export const MIN_READABLE_FORMAT_VERSION = 5;

/** Fixed size of the v6 file header, in bytes. */
export const HEADER_SIZE = 136;

/** Fixed size of the v7 file header (the v6 header plus a 16-byte `fileId`), in bytes. */
export const V7_HEADER_SIZE = 152;

/** Fixed size of the legacy v5 file header, in bytes. */
export const V5_HEADER_SIZE = 108;

/** Fixed width of the header's `goodName` field, in bytes. */
export const GOOD_NAME_WIDTH = 64;

/** Fixed width of the header's `gameFamily` field, in bytes. */
export const GAME_FAMILY_WIDTH = 16;

/** Fixed width of the v6 header's `clientName` field, in bytes. */
export const CLIENT_NAME_WIDTH = 32;

/** Fixed width of each `MatchStart.playerNames` entry, in bytes. */
export const PLAYER_NAME_WIDTH = 32;

/** `ReplayHeader.gameFamily` value for Smash Remix / vanilla SSB64 recordings. */
export const SMASH_64_FAMILY = "smash64";

/**
 * Highest `ReplayHeader.familyVersion` this package reads and writes for
 * `SMASH_64_FAMILY` (`docs/RMGR_SPEC.md` §5).
 */
export const SMASH_64_FAMILY_VERSION = 7;

export const EventCode = {
  EventPayloads: 0x01,
  /** Core - always present. */
  MatchStart: 0x02,
  /** Core - always present. */
  InputFrame: 0x03,
  /** `smash64` family extension only. */
  StateFrame: 0x04,
  /** Core - always present. */
  MatchEnd: 0x05,
  /** `smash64` family extension only. */
  ItemUpdate: 0x06,
  /** `smash64` family extension only. */
  StageHazardUpdate: 0x07,
  /** `smash64` family extension only. */
  MatchSettings: 0x08,
  /** `smash64` family extension only. */
  MatchResult: 0x09,
  /** Core - emulator session settings (`docs/RMGR_SPEC.md` §4.4). */
  SessionSettings: 0x0a,
  /** Core - applied GameShark cheat codes (`docs/RMGR_SPEC.md` §4.5). */
  CheatCode: 0x0b,
  /** `smash64` family extension only (added in `familyVersion` 3). */
  RngSeed: 0x0c,
  /** `smash64` family extension only (added in `familyVersion` 4). */
  PauseFrame: 0x0d,
  /** Core - cartridge/Controller Pak save memory chunks (`docs/RMGR_SPEC.md` §4.6). */
  SaveData: 0x0e,
  /** `smash64` family extension only (added in `familyVersion` 5; `docs/RMGR_SPEC.md` §5.8). */
  RemixSettings: 0x0f,
  /** Core - in-memory ROM patch applied before boot (`docs/RMGR_SPEC.md` §4.7). */
  RomPatch: 0x10,
} as const;

export type EventCode = (typeof EventCode)[keyof typeof EventCode];

/**
 * The payload size (bytes, excluding the 1-byte command code) this package
 * writes for each event type in format v6 (`smash64` family version 5), and
 * what it expects a current v6 file's `EventPayloads` event to declare.
 * Declared here once so the reader, writer, and their tests can't drift out
 * of sync with each other.
 */
export const EVENT_PAYLOAD_SIZES: Readonly<Record<EventCode, number>> = {
  [EventCode.EventPayloads]: NaN, // self-describing; never looked up
  [EventCode.MatchStart]: 132,
  [EventCode.InputFrame]: 9,
  [EventCode.StateFrame]: 71,
  [EventCode.MatchEnd]: 5,
  [EventCode.ItemUpdate]: 33,
  [EventCode.StageHazardUpdate]: 5,
  [EventCode.MatchSettings]: 99,
  [EventCode.MatchResult]: 4,
  [EventCode.SessionSettings]: 16,
  [EventCode.CheatCode]: 14,
  [EventCode.RngSeed]: 8,
  [EventCode.PauseFrame]: 14,
  [EventCode.SaveData]: 272,
  [EventCode.RemixSettings]: 268,
  [EventCode.RomPatch]: 300,
};

/** Payload size of `RomPatch` (`0x10`), in bytes (`docs/RMGR_SPEC.md` §4.7). */
export const ROM_PATCH_SIZE = 300;
/** Fixed width of `RomPatch.id`, in bytes. */
export const ROM_PATCH_ID_WIDTH = 32;
/** Fixed width of `RomPatch.param`, in bytes. */
export const ROM_PATCH_PARAM_WIDTH = 256;

/**
 * `ItemUpdate`'s legacy payload size (v5 recorder schema 1), ending after
 * `positionZ`. Legacy v5 files declaring this size have no `scaleX`/`scaleY`;
 * v6 `smash64` files (family v1+) always write the full 33-byte layout.
 */
export const ITEM_UPDATE_SIZE_WITHOUT_SCALE = 25;

/**
 * `ItemUpdate`'s payload size from `smash64` `familyVersion` 7: the 33-byte
 * layout plus a trailing `holderPort` byte at offset `0x21`. Earlier files
 * declare 33 and have no `holderPort`.
 */
export const ITEM_UPDATE_SIZE_FAMILY_V7 = 34;

/**
 * `SessionSettings`' payload size from `smash64` `familyVersion` 7: the
 * 16-byte layout plus `gfxPlugin` (`0x10`), `rspPlugin` (`0x30`) and
 * `frameBufferEmulation` (`0x50`). Files declaring 16 have none of them.
 */
export const SESSION_SETTINGS_SIZE_FAMILY_V7 = 81;

/** Width of `SessionSettings.gfxPlugin` and `rspPlugin`, in bytes. */
export const PLUGIN_ID_WIDTH = 32;

/** `SessionSettings.frameBufferEmulation` value: unknown or not applicable. */
export const FRAME_BUFFER_EMULATION_UNKNOWN = 0xff;

/**
 * `ItemUpdate.holderPort` value meaning "not held by a fighter". Always
 * written for Weapons and for Items that are not in a fighter's hand.
 */
export const ITEM_NOT_HELD = 0xff;

/**
 * `StateFrame`'s legacy payload size (v5 recorder schema 1), ending after
 * `comboDamage`. Legacy v5 files declaring this size have no `scaleX`/
 * `scaleY`/`characterSpecific`/`shieldHealth`/`specialHitStatus`/
 * `knockbackResist`; v6 `smash64` files (family v1+) always write the full
 * 71-byte layout.
 */
export const STATE_FRAME_SIZE_SCHEMA_1 = 50;

/**
 * `MatchSettings`'s legacy payload size (v5 recorder schema 1/2), ending
 * after `portCpuLevel`. Legacy v5 files declaring this size have no `rngSeed`
 * or Remix `Toggles.asm` settings; v6 `smash64` files always write at least
 * the 75-byte family v1 layout.
 */
export const MATCH_SETTINGS_SIZE_WITHOUT_REMIX_SETTINGS = 32;

/**
 * `MatchSettings`'s payload size in `smash64` family v1, ending after
 * `yoshiIslandCloudAnims`. Family v1 files have no `teamAttack` or `sceneSeed*`.
 */
export const MATCH_SETTINGS_SIZE_FAMILY_V1 = 75;

/**
 * `MatchSettings`'s payload size in `smash64` family v2, ending after
 * `teamAttack`. Family v2 files have no `sceneSeed*`.
 */
export const MATCH_SETTINGS_SIZE_FAMILY_V2 = 76;

/**
 * `MatchSettings`'s payload size in `smash64` family v3, ending after
 * `sceneSeedPrev`.
 */
export const MATCH_SETTINGS_SIZE_FAMILY_V3 = 87;

/**
 * `MatchSettings`'s payload size in `smash64` family v4, identical to v3
 * (ending after `sceneSeedPrev`).
 */
export const MATCH_SETTINGS_SIZE_FAMILY_V4 = 87;

/**
 * `MatchSettings`'s full payload size in `smash64` family v5, ending after
 * `itemToggles`.
 */
export const MATCH_SETTINGS_SIZE_FAMILY_V5 = 99;

/**
 * `MatchSettings`'s full payload size in `smash64` family v6, ending after
 * `backupErrorFlags`.
 */
export const MATCH_SETTINGS_SIZE_FAMILY_V6 = 100;

/** `MatchSettings.backupErrorFlags` bit: random knockback. */
export const BACKUP_ERROR_RANDOM_KNOCKBACK = 0x01;
/**
 * `MatchSettings.backupErrorFlags` bit: halved stick range
 * (`LBBACKUP_ERROR_HALFSTICKRANGE`), which `deriveProcessedInput` applies.
 */
export const BACKUP_ERROR_HALF_STICK_RANGE = 0x02;
/** `MatchSettings.backupErrorFlags` bit: forces Mario in 1P. */
export const BACKUP_ERROR_FORCE_MARIO_1P = 0x04;
/** `MatchSettings.backupErrorFlags` bit: forces Peach's Castle in VS. */
export const BACKUP_ERROR_FORCE_PEACHS_CASTLE = 0x08;

/** `CheatCode.cheatIndex` sentinel meaning "no cheats from this frame on" (§4.5). */
export const CHEAT_INDEX_NONE = 0xffff;

/** Byte capacity of one `SaveData` chunk's `data` array (`docs/RMGR_SPEC.md` §4.6). */
export const SAVE_DATA_CHUNK_BYTES = 256;

/** Number of `u32` elements in one `RemixSettings` chunk (`docs/RMGR_SPEC.md` §5.8). */
export const REMIX_SETTINGS_CHUNK_ELEMENTS = 64;

/** `SessionSettings.saveSource` provenance values (`docs/RMGR_SPEC.md` §4.4). */
export const SaveSource = {
  /** This player's own save files. */
  Own: 0,
  /** A blank save (or a ROM with no save, `saveType === 5`). */
  Blank: 1,
  /** A save supplied by the session (e.g. rollback host save). */
  SessionSupplied: 2,
  /** An emulator state that replaced save memory (late join / savestate). */
  EmulatorState: 3,
} as const;

export type SaveSource = (typeof SaveSource)[keyof typeof SaveSource];

/** `SaveData` memory kind identifiers (`docs/RMGR_SPEC.md` §4.6). */
export const SaveDataKind = {
  Eeprom: 0,
  Sram: 1,
  FlashRam: 2,
  ControllerPak1: 3,
  ControllerPak2: 4,
  ControllerPak3: 5,
  ControllerPak4: 6,
} as const;

export type SaveDataKind = (typeof SaveDataKind)[keyof typeof SaveDataKind];

/** `RomPatch.kind` values (`docs/RMGR_SPEC.md` §4.7). */
export const RomPatchKind = {
  /** Small emulator game fix. */
  GameFix: 1,
  /** Host-selected game option pack. */
  GameOption: 2,
} as const;

export type RomPatchKind = (typeof RomPatchKind)[keyof typeof RomPatchKind];

/** Known `RomPatch.fixNumber` values for `kind === RomPatchKind.GameFix` (`docs/RMGR_SPEC.md` §4.7). */
export const GameFixNumber = {
  /** Smash 64 VS CSS controller-search bounds fix (no effect during a match). */
  CssControllerSearch: 0,
  /** Smash Remix 2.0.1 DK/Marina cargo pick-up damage stale-value fix. */
  RemixCargoPickupDamage: 1,
  /** Smash Remix 2.0.1 Japanese character and Shield Stun: Japanese parity fix. */
  RemixJapaneseParity: 2,
} as const;

export type GameFixNumber = (typeof GameFixNumber)[keyof typeof GameFixNumber];

/** Spec §4.7 64-bit FNV-1a hash of game fix `0` on all recognized builds except vanilla JP. */
export const GAME_FIX_0_HASH_DEFAULT = 0x9e715e6be0cba88cn;
/** Spec §4.7 64-bit FNV-1a hash of game fix `0` on vanilla JP (`Nintendo All-Star! Dairantou Smash Brothers (J) [!]`). */
export const GAME_FIX_0_HASH_VANILLA_JP = 0xfeac955eed3527f7n;
/** Spec §4.7 64-bit FNV-1a hash of game fix `1` on `SmashRemix2.0.1`. */
export const GAME_FIX_1_HASH_REMIX_2_0_1 = 0xb88d4079c74378cbn;
/** Spec §4.7 64-bit FNV-1a hash of game fix `2` on `SmashRemix2.0.1`. */
export const GAME_FIX_2_HASH_REMIX_2_0_1 = 0x5033ac26e99b921cn;

/** `RemixSettings` table kind identifiers (`docs/RMGR_SPEC.md` §5.8). */
export const RemixSettingsKind = {
  /** Five saved `Toggles.asm` lists (`block_head_table[0..4]`). */
  Toggles: 0,
  /** VS character-select debug menu per-port `u32[4]` override arrays. */
  CssDebugMenu: 1,
  /** Scalar Remix mode and match globals (index 0 = `sramRevision`). */
  ModeGlobals: 2,
} as const;

export type RemixSettingsKind =
  (typeof RemixSettingsKind)[keyof typeof RemixSettingsKind];

/** `RemixSettings.captureSource` values (`docs/RMGR_SPEC.md` §5.8). */
export const RemixSettingsCaptureSource = {
  /** Captured at the exact `0x16` VS battle screen switch. */
  SceneSwitch: 0,
  /** Fallback read from live memory at file open (no `0x16` switch seen). */
  FileOpenFallback: 1,
} as const;

export type RemixSettingsCaptureSource =
  (typeof RemixSettingsCaptureSource)[keyof typeof RemixSettingsCaptureSource];

/**
 * Fixed append-only item indices for `RemixSettings` `kind 1` (VS
 * character-select debug menu per-port overrides, item-major `item * 4 + port`,
 * `docs/RMGR_SPEC.md` §5.8).
 */
export const RemixCssDebugMenuItem = {
  Shield: 0,
  PlayerTag: 1,
  Visibility: 2,
  Skeleton: 3,
  ModelDisplay: 4,
  InputDisplay: 5,
  Size: 6,
  StockMode: 7,
  Knockback: 8,
  InputDelay: 9,
  Handicap: 10,
  StartWith: 11,
  TauntItem: 12,
  TauntButton: 13,
  KirbyHat: 14,
  DpadFunctions: 15,
  DpadControl: 16,
  Damage: 17,
  PoisonDmg: 18,
} as const;

export type RemixCssDebugMenuItem =
  (typeof RemixCssDebugMenuItem)[keyof typeof RemixCssDebugMenuItem];

/**
 * Fixed append-only indices for `RemixSettings` `kind 2` (scalar Remix mode
 * and match globals, `docs/RMGR_SPEC.md` §5.8).
 */
export const RemixModeGlobalIndex = {
  SramRevision: 0,
  VsModeFlag: 1,
  TwelveCbFlag: 2,
  KothTime: 3,
  KothTeams: 4,
  StaminaTotalHp: 5,
  StockModeStockCountP1: 6,
  StockModeStockCountP2: 7,
  StockModeStockCountP3: 8,
  StockModeStockCountP4: 9,
  StockModePreviousStockCountP1: 10,
  StockModePreviousStockCountP2: 11,
  StockModePreviousStockCountP3: 12,
  StockModePreviousStockCountP4: 13,
  TagTeamStocks: 14,
  SmashketballType: 15,
  SmashketballSpawnGolden: 16,
  SmashketballWinningScore: 17,
  TugOfWarStocks: 18,
  TugOfWarTeams: 19,
  TugOfWarIs1v1: 20,
  IsSaltyRunback: 21,
} as const;

export type RemixModeGlobalIndex =
  (typeof RemixModeGlobalIndex)[keyof typeof RemixModeGlobalIndex];
/** Controller button bits for `InputFrame.buttons`. */
export const ButtonBit = {
  A: 0x8000,
  B: 0x4000,
  Z: 0x2000,
  Start: 0x1000,
  DUp: 0x0800,
  DDown: 0x0400,
  DLeft: 0x0200,
  DRight: 0x0100,
  L: 0x0020,
  R: 0x0010,
  CUp: 0x0008,
  CDown: 0x0004,
  CLeft: 0x0002,
  CRight: 0x0001,
} as const;

export type ButtonBit = (typeof ButtonBit)[keyof typeof ButtonBit];

/** `true` if every bit in `bits` is set in `buttons`. */
export function hasButton(buttons: number, bits: number): boolean {
  return (buttons & bits) === bits;
}

/** `StageHazardUpdate.hazardFlags` bits. */
export const HazardFlag = {
  WhispyBlowing: 0x01,
  /**
   * Wind direction: unset = blowing left, set = blowing right. Only
   * meaningful (and only ever set by the recorder) when `WhispyBlowing`
   * is also set.
   */
  WhispyBlowingRight: 0x02,
} as const;

export type HazardFlag = (typeof HazardFlag)[keyof typeof HazardFlag];

/** `true` if every bit in `bits` is set in `hazardFlags`. */
export function hasHazardFlag(hazardFlags: number, bits: number): boolean {
  return (hazardFlags & bits) === bits;
}

const SLOT_TYPE_BY_WIRE: readonly SlotType[] = ["human", "cpu", "empty"];

export function slotTypeFromWire(wire: number): SlotType {
  const value = SLOT_TYPE_BY_WIRE[wire];
  if (value === undefined) {
    throw new RangeError(`unknown slotType wire value: ${wire}`);
  }
  return value;
}

export function slotTypeToWire(slotType: SlotType): number {
  const wire = SLOT_TYPE_BY_WIRE.indexOf(slotType);
  if (wire === -1) {
    throw new RangeError(`unknown slotType: ${String(slotType)}`);
  }
  return wire;
}

export function gameEndReasonFromWire(wire: number): GameEndReason {
  return wire === 1 ? "normal" : "aborted";
}

export function gameEndReasonToWire(reason: GameEndReason): number {
  return reason === "normal" ? 1 : 0;
}

const HANDICAP_MODE_BY_WIRE: readonly HandicapMode[] = ["off", "on", "auto"];

export function handicapModeFromWire(wire: number): HandicapMode {
  return HANDICAP_MODE_BY_WIRE[wire] ?? "off";
}

export function handicapModeToWire(mode: HandicapMode): number {
  const wire = HANDICAP_MODE_BY_WIRE.indexOf(mode);
  return wire === -1 ? 0 : wire;
}
