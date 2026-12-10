import type { GameEndReason, HandicapMode, SlotType } from "./types.js";

/** ASCII magic bytes at offset 0x00 of every `.rmgr` file. */
export const MAGIC = "RMGR";

/**
 * The format version `serializeReplay` writes, and the newest version
 * `parseReplay` reads. `docs/RMGR_SPEC.md` (in the RMG-K repository) is the
 * authoritative byte-layout reference.
 */
export const FORMAT_VERSION = 6;

/**
 * The oldest format version `parseReplay` still reads. Version 5 uses the
 * same compressed event stream as version 6 with a narrower 108-byte header
 * (`recorderSchemaVersion` instead of `familyVersion`/`clientName`), so
 * existing v5 recordings remain readable alongside v6. Versions 4 and earlier
 * are not supported.
 */
export const MIN_READABLE_FORMAT_VERSION = 5;

/** Fixed size of the v6 file header, in bytes. */
export const HEADER_SIZE = 136;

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
export const SMASH_64_FAMILY_VERSION = 4;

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
  /** `smash64` family extension only (added in `familyVersion` 3). */
  RngSeed: 0x0c,
  /** `smash64` family extension only (added in `familyVersion` 4). */
  PauseFrame: 0x0d,
} as const;

export type EventCode = (typeof EventCode)[keyof typeof EventCode];

/**
 * The payload size (bytes, excluding the 1-byte command code) this package
 * writes for each event type in format v6 (`smash64` family version 4), and
 * what it expects a v6 file's `EventPayloads` event to declare. Declared here
 * once so the reader, writer, and their tests can't drift out of sync with
 * each other.
 */
export const EVENT_PAYLOAD_SIZES: Readonly<Record<EventCode, number>> = {
  [EventCode.EventPayloads]: NaN, // self-describing; never looked up
  [EventCode.MatchStart]: 132,
  [EventCode.InputFrame]: 9,
  [EventCode.StateFrame]: 71,
  [EventCode.MatchEnd]: 5,
  [EventCode.ItemUpdate]: 33,
  [EventCode.StageHazardUpdate]: 5,
  [EventCode.MatchSettings]: 87,
  [EventCode.MatchResult]: 4,
  [EventCode.RngSeed]: 8,
  [EventCode.PauseFrame]: 14,
};

/**
 * `ItemUpdate`'s legacy payload size (v5 recorder schema 1), ending after
 * `positionZ`. Legacy v5 files declaring this size have no `scaleX`/`scaleY`;
 * v6 `smash64` files (family v1+) always write the full 33-byte layout.
 */
export const ITEM_UPDATE_SIZE_WITHOUT_SCALE = 25;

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
 * `MatchSettings`'s payload size in `smash64` family v3 and v4, ending after
 * `sceneSeedPrev`.
 */
export const MATCH_SETTINGS_SIZE_FAMILY_V3 = 87;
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
