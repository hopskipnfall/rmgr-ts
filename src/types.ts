/**
 * Types for the RMG-K `.rmgr` replay file format, format version 7 (with
 * backwards-compatible reading of version 6 and 5 files).
 *
 * These mirror the on-disk layout described in `docs/RMGR_SPEC.md` (in the
 * RMG-K repository) field-for-field. If you're changing a shape here, check
 * whether the spec (and the C++ writer in `Source/RMG-Core/Replay.cpp`)
 * needs to change too.
 */

import type { InputKind } from "./input.js";

/** N64 controller port, 0-indexed. */
export type PortIndex = 0 | 1 | 2 | 3;

/** Wire values: 0 human, 1 CPU, 2 empty. */
export type SlotType = "human" | "cpu" | "empty";

/** Wire values: 0 aborted, 1 normal end. */
export type GameEndReason = "aborted" | "normal";

/** Wire values: 0 off, 1 on, 2 auto. */
export type HandicapMode = "off" | "on" | "auto";

/**
 * Core event, always present regardless of `ReplayHeader.gameFamily`.
 * Written exactly once, immediately after `EventPayloads`.
 *
 * Player display names are sourced from netplay room metadata, never from
 * any in-game name tag - an empty string for an offline match or an
 * unnamed port. Game-family-specific match settings (stage, character,
 * stock count, damage ratio, items, teams, handicap, CPU difficulty, ...)
 * are NOT part of this event - see `MatchSettings`.
 */
export interface MatchStart {
  readonly playerNames: readonly [string, string, string, string];
  /** Index = port number, 0-3. */
  readonly slotType: readonly [SlotType, SlotType, SlotType, SlotType];
}

/**
 * Core event (`0x0A`). The emulator settings resolved by the core for the
 * recorded session (`docs/RMGR_SPEC.md` §4.4). Written immediately after
 * `MatchStart` by current writers; absent (`null` on `Replay`) in older v6
 * files that predate this event.
 */
export interface SessionSettings {
  /** Effective CP0 `Count` cycles per emulated instruction (`CountPerOp`). */
  readonly countPerOp: number;
  /** Effective `CountPerOpDenomPot` overclock exponent (`0`–`31`). */
  readonly countPerOpDenomPot: number;
  /** Effective SI DMA duration (signed 32-bit). */
  readonly siDmaDuration: number;
  /** `true` if the 4MB Expansion Pak (8MB RDRAM) was installed. */
  readonly expansionPak: boolean;
  /**
   * ROM save type as numbered by mupen64plus-core: `0` EEPROM 4Kbit,
   * `1` EEPROM 16Kbit, `2` SRAM, `3` FlashRAM, `4` Controller Pak, `5` none.
   */
  readonly saveType: number;
  /** `true` if the core added random `0`–`63` cycle PI/SI interrupt jitter. */
  readonly randomizeInterrupt: boolean;
  /**
   * Provenance of the cartridge's save memory (`SaveSource` in `constants.ts`:
   * `0` own, `1` blank, `2` session-supplied, `3` emulator state;
   * `docs/RMGR_SPEC.md` §4.4). Present when `EventPayloads` declared
   * `SaveData` (`0x0E`); `undefined` on legacy files that declared `0x0A`
   * without `0x0E` (see `legacySaveLoadingDisabled`).
   *
   * When serializing a non-legacy `SessionSettings` (i.e. when
   * `legacySaveLoadingDisabled` is omitted), omitting `saveSource` defaults
   * byte `0x0F` to `SaveSource.Own` (`0`) and still declares `0x0E` in
   * `EventPayloads`.
   */
  readonly saveSource?: number;
  /**
   * Legacy byte `0x0F` meaning (`saveLoadingDisabled`) for older files that
   * declared `SessionSettings` (`0x0A`) without declaring `SaveData` (`0x0E`;
   * `docs/RMGR_SPEC.md` §4.4). `false` = this player's own save files;
   * `true` = blank or supplied by the session. `undefined` when `0x0E` is
   * declared. Mutually exclusive with `saveSource` and with `SaveData` when
   * serializing.
   */
  readonly legacySaveLoadingDisabled?: boolean;
  /**
   * The graphics plugin in use, for diagnosis only (not known to affect
   * Smash 64 gameplay): its file name without directory or `.dll`/`.so`/
   * `.dylib` extension, e.g. `"mupen64plus-video-GLideN64"`. `""` when the
   * recorder did not know it. `undefined` when `SessionSettings` is 16 bytes
   * (files before `smash64` `familyVersion` 7), where it is unknown.
   * UTF-8, at most `PLUGIN_ID_WIDTH` (32) bytes (a longer name is cut at a
   * character boundary on write); case is preserved from the file name, so
   * compare ids case-insensitively. Setting any of the three
   * plugin fields makes `serializeReplay` write the 81-byte event, and for a
   * `smash64` file `familyVersion` 7.
   */
  readonly gfxPlugin?: string;
  /** The RSP plugin in use, in the same form as `gfxPlugin`. */
  readonly rspPlugin?: string;
  /**
   * Whether the graphics plugin's frame buffer emulation was on: `0` off, `1`
   * on, `FRAME_BUFFER_EMULATION_UNKNOWN` (`0xFF`) when unknown or not
   * applicable. `undefined` when `SessionSettings` is 16 bytes. Written as
   * `0xFF` when the 81-byte event is written without a value.
   */
  readonly frameBufferEmulation?: number;
}

/**
 * Core event (`0x0B`). One GameShark cheat code in effect from `frame` onward
 * (`docs/RMGR_SPEC.md` §4.5).
 */
export interface CheatCode {
  /** First frame (same counter as `InputFrame.frame`) this code applies from; `0` at match start. */
  readonly frame: number;
  /**
   * Groups the codes belonging to one cheat (`0, 1, ...` in application order).
   * `0xFFFF` (`CHEAT_INDEX_NONE`) with zero `address`/`value` marks "no cheats
   * from this frame on".
   */
  readonly cheatIndex: number;
  /** Code address word as handed to the core (GameShark code type in top byte). */
  readonly address: number;
  /** Code value word as handed to the core (any cheat option already combined in). */
  readonly value: number;
}

/**
 * Reassembled `SaveData` (`0x0E`) group for a single `(frame, kind)` pair
 * (`docs/RMGR_SPEC.md` §4.6). Replaces that save kind's contents completely
 * from `frame` onward.
 */
export interface SaveDataGroup {
  /** First frame these save contents apply from; `0` for the save at match start. */
  readonly frame: number;
  /** Save memory kind (`SaveDataKind` in `constants.ts`: `0`–`6`). */
  readonly kind: number;
  /**
   * Reassembled save bytes in cartridge byte order (`data[i]` is the byte at
   * save address `i` as the N64 sees it). Empty (`byteLength === 0`) when the
   * group declared `totalSize === 0` ("no contents from `frame` on").
   */
  readonly data: Uint8Array;
}

/**
 * Core event (`0x10`). One ROM patch applied in memory before boot
 * (`docs/RMGR_SPEC.md` §4.7). Placed after `SaveData` and before any
 * game-family event, one event per change.
 */
export interface RomPatch {
  /** `1` (`RomPatchKind.GameFix`) or `2` (`RomPatchKind.GameOption`); other values are reserved. */
  readonly kind: number;
  /** Fix number for `kind === 1`; `0` for `kind === 2`. */
  readonly fixNumber: number;
  /** 64-bit FNV-1a hash (`u64`) of the applied patches. */
  readonly hash: bigint;
  /** Option id for `kind === 2` (up to 32 UTF-8 bytes), `""` for `kind === 1`. */
  readonly id: string;
  /** Option choice for `kind === 2` (up to 256 UTF-8 bytes), `""` if none or for `kind === 1`. */
  readonly param: string;
}

/**
 * `smash64` game-family extension event. Present only when
 * `ReplayHeader.gameFamily === "smash64"`. Written exactly once,
 * immediately after `MatchStart`.
 */
export interface MatchSettings {
  readonly stageId: number;
  /** 1 = time, 2 = stock, 3 = both. */
  readonly gameType: number;
  /** 0-based (e.g. `2` means "3 stocks"). */
  readonly stockCountSetting: number;
  /** 100 = infinite. */
  readonly timeLimitMinutes: number;
  /** 50 = 50%, 200 = 200%. */
  readonly damageRatio: number;
  /** 0 (none) .. 5 (high). */
  readonly itemFrequency: number;
  readonly teamsEnabled: boolean;
  readonly handicapMode: HandicapMode;
  /** Index = port number, 0-3. Meaningless for a port whose `MatchStart.slotType` is `"empty"`. */
  readonly characterId: readonly [number, number, number, number];
  readonly costumeId: readonly [number, number, number, number];
  /**
   * The color the game shows for each port: 0 red, 1 blue, 2 yellow,
   * 3 green, 4 grey (CPU). See `TEAM_COLOR_NAMES`. **Wrong in files
   * before `smash64` family v2** (the recorder read the wrong byte) - use
   * `getPortColor()`, which works it out for those.
   */
  readonly teamColor: readonly [number, number, number, number];
  /**
   * The team ID when `teamsEnabled` is true (0 red, 1 blue, 2 green,
   * 3 yellow - see `TEAM_NAMES`), the port index when it's false.
   * Meaningless for an empty port.
   */
  readonly portTeam: readonly [number, number, number, number];
  /** Only meaningful when `handicapMode !== "off"`. */
  readonly portHandicap: readonly [number, number, number, number];
  /** Meaningless for a `"human"` port. */
  readonly portCpuLevel: readonly [number, number, number, number];
  /**
   * Always present in format v6 (`smash64` family v1+); absent only for legacy
   * v5 recorder schema 1/2 files whose `MatchSettings` is 32 bytes and ends
   * after `portCpuLevel`. `sSYUtilsRandomSeed` (vanilla SSB64 code, unmodified
   * by Remix) captured once at match start. Paired with this match's recorded
   * `InputFrame` events, it's sufficient to reproduce this match's
   * RNG-dependent outcomes (item spawn rolls, move variance, Whispy Woods'
   * wind timing, ...) when replaying from inputs - see `docs/RMGR_SPEC.md`
   * §5.1.
   */
  readonly rngSeed?: number;
  /**
   * Remix's `Toggles.asm` menu-configured mutators - match properties
   * captured once alongside the rest of `MatchSettings`, not per-frame
   * data. Always present in format v6 (`smash64` family v1+, zero-filled for
   * non-Remix ROMs); absent only for legacy v5 schema 1/2 files. Every value
   * is a raw enum/flag number - see `getRemixSettingValueName()` in
   * `lookups.ts` for what each value means, and `docs/RMGR_SPEC.md`
   * §5.1.1/§5.1.2 for the source tables.
   */
  readonly gameplaySettings?: RemixGameplaySettings;
  /** See `gameplaySettings`. Always present in format v6 (`smash64` family v1+); absent only for legacy v5 schema 1/2 files. */
  readonly stageSettings?: RemixStageSettings;
  /**
   * Whether teammates can hurt each other (Team Attack). Only applies when
   * `teamsEnabled` is true. Present from `smash64` family v2; absent in
   * family v1 and legacy v5 files.
   */
  readonly teamAttack?: boolean;
  /**
   * `sSYUtilsRandomSeed` read at the switch to the VS battle screen (`0x16`),
   * before stage setup ran (`docs/RMGR_SPEC.md` §5.1). Written whenever a
   * screen switch was observed (`0` when no switch was seen; check
   * `sceneSeedValid` to know whether the self-check verified it). Present from
   * `smash64` family v3; absent in family v2 and earlier.
   */
  readonly sceneSeed?: number;
  /**
   * `true` if `sceneSeed` was captured at the screen switch and passed the
   * recorder's self-check; `false` if no switch was seen or the capture was
   * not verified. Present from `smash64` family v3.
   */
  readonly sceneSeedValid?: boolean;
  /**
   * Number of LCG draws from `sceneSeed` to `rngSeed`. Present from `smash64`
   * family v3.
   */
  readonly sceneSeedDraws?: number;
  /**
   * RNG seed on the last frame callback before the screen switch. Present from
   * `smash64` family v3.
   */
  readonly sceneSeedPrev?: number;
  /**
   * Smash Remix `Global.frame_counter` (`0x8003CB30`, `u32`), read at the
   * exact `0x16` VS battle screen switch alongside `sceneSeed`. `0` when no
   * switch was observed or on non-Remix builds (vanilla NA/JP, 19XXTE).
   * Present from `smash64` family v5 (`docs/RMGR_SPEC.md` §5.1).
   */
  readonly sceneFrameCounter?: number;
  /**
   * Per-item enabled bitmask (`u64`), read at file open. Low 32 bits
   * (`itemToggles & 0xffffffffn`) are `(*gSCManagerBattleState) + 0x0C` on all
   * `smash64` builds; high 32 bits (`itemToggles >> 32n`) are Smash Remix
   * `Item.EXTENDED_ENABLED_BITMASK` (`0x8044571C`, `0` on non-Remix builds).
   * Present from `smash64` family v5 (`docs/RMGR_SPEC.md` §5.1).
   */
  readonly itemToggles?: bigint;
  /**
   * Raw `gSCManagerBackupData.error_flags` byte (the game's anti-piracy flags),
   * read when the file opens: `0x01` random knockback, `0x02` halved stick
   * range, `0x04` forces Mario in 1P, `0x08` forces Peach's Castle in VS (see
   * the `BACKUP_ERROR_*` constants). `deriveProcessedInput` needs bit `0x02`.
   * `undefined` for files before `smash64` family v6, which did not record it
   * (unknown, not `0`). A failed read is recorded as `0`. Present from
   * `smash64` family v6 (`docs/RMGR_SPEC.md` §5.1, offset `0x63`).
   */
  readonly backupErrorFlags?: number;
}

/**
 * The 31 Gameplay Settings from Remix's `Toggles.asm` - `MatchSettings`
 * (`smash64` family v1+; legacy v5 recorder schema 3+). Field order matches the
 * wire layout (`docs/RMGR_SPEC.md` §5.1); every value is a raw enum/flag
 * number - see `getRemixSettingValueName()` in `lookups.ts` for what each
 * value means.
 */
export interface RemixGameplaySettings {
  readonly hitstun: number;
  readonly hitlag: number;
  readonly di: number;
  readonly japaneseSounds: number;
  readonly japaneseStunSleep: number;
  readonly momentumSlide: number;
  readonly shieldStun: number;
  readonly zCancel: number;
  readonly punishFailedZCancel: number;
  readonly improvedAI: number;
  readonly tripping: number;
  readonly rage: number;
  readonly footstoolJumping: number;
  readonly airDodging: number;
  readonly jabLocking: number;
  readonly edgeCJumping: number;
  readonly perfectShielding: number;
  readonly parrying: number;
  readonly spotDodging: number;
  readonly fastFallAerials: number;
  readonly ledgeTrumping: number;
  readonly wallTeching: number;
  readonly chargeSmashes: number;
  readonly itemContainers: number;
  readonly gameSpeed: number;
  readonly specialZoom: number;
  readonly blastzoneWarp: number;
  readonly singleButtonMode: number;
  readonly allItemsRDropAerial: number;
  readonly moveStaling: number;
  readonly stopwatchItem: number;
}

/**
 * The 8 (core) Stage Settings from Remix's `Toggles.asm` - `MatchSettings`
 * (`smash64` family v1+; legacy v5 recorder schema 3+). See
 * `RemixGameplaySettings`'s doc comment.
 */
export interface RemixStageSettings {
  readonly stageSelectLayout: number;
  readonly hazardMode: number;
  readonly whispyMode: number;
  readonly saffronPokemonRate: number;
  readonly pokemonAnnouncer: number;
  readonly dragonKingHUD: number;
  readonly cameraMode: number;
  readonly yoshiIslandCloudAnims: number;
}

/**
 * Core event. Input-side data for one port, one frame.
 *
 * From `smash64` `familyVersion` 6 (and for core-only files) every frame holds
 * raw controller state (`gSYControllerDevices`). In `familyVersion` 4-5,
 * frames `<= 0` (pre-match countdown `-N..-1` and "GO" frame `0`) are raw but
 * ongoing frames `>= 1` hold the game's processed fighter input
 * (`FTStruct->input.pl`; CPU ports carry AI output). In `familyVersion` <= 3,
 * frames start at `0` and all hold processed input (`docs/RMGR_SPEC.md`
 * §4.2). Use `inputKind` to tell which, and `deriveProcessedInput` to compute
 * the processed value from a raw one.
 */
export interface InputFrame {
  /**
   * Signed frame counter. `0` is the first frame the match enters the
   * "ongoing" state ("GO"). From `smash64` `familyVersion` 4, pre-match
   * countdown frames are numbered `-N..-1` counting back from `0`.
   */
  readonly frame: number;
  readonly port: PortIndex;
  /** Button bitmask — see `ButtonBit` in `constants.ts` and `docs/RMGR_SPEC.md` §4.2/§8.4. */
  readonly buttons: number;
  readonly stickX: number;
  readonly stickY: number;
}

/**
 * `smash64` game-family extension event. State-side data for one port, one
 * frame - captured after that frame's physics/collision resolution.
 */
export interface StateFrame {
  readonly frame: number;
  readonly port: PortIndex;
  readonly characterId: number;
  readonly actionStateId: number;
  readonly positionX: number;
  readonly positionY: number;
  /** 1 = facing right, -1 = facing left. */
  readonly facingDirection: 1 | -1;
  readonly velocityX: number;
  readonly velocityY: number;
  /** Whole-number percent, as the game itself stores it (not fractional). */
  readonly damagePercent: number;
  /** 0-based; negative once eliminated. */
  readonly stocksRemaining: number;
  /** `jumpsMax` (per-character) minus the fighter's used-jump counter. `0` through most of a grounded match is normal (jumps reset on landing). */
  readonly jumpsRemaining: number;
  readonly grounded: boolean;
  /**
   * The motion-script hit status (`GMHitStatus`): `0` hurtboxes off, `1`
   * normal, `2` invincible (can be hit, takes no damage/knockback), `3`
   * intangible (can't be hit) - dodges, rolls and ledge-grab intangibility.
   * Respawn invincibility is separate: `specialHitStatus`. Super Star item
   * invincibility isn't recorded.
   */
  readonly hurtboxState: number;
  /**
   * Remaining hitstun frames (`FTStruct+0xB1A`). From `smash64` `familyVersion`
   * 5, masked to `0` on all builds unless the fighter is in hitstun
   * (`(FTStruct+0x18C & 1) != 0` or raw 32-bit `FTStruct+0x7EC != 0`). In
   * `familyVersion` <= 4, `+0xB1A` was read unconditionally and can hold
   * aliased `status_vars` bits (including stale `GObj*` heap-pointer low
   * halfwords) outside hitstun (`docs/RMGR_SPEC.md` §5.2).
   */
  readonly hitstunCounter: number;
  /** Frame counter of the current action state, resets when it changes. */
  readonly actionFrameCounter: number;
  /**
   * Native engine combo counter (not mod-added, tracked with the in-game
   * combo meter display off too). Belongs to the *victim* (this port), not
   * the attacker: hits taken in the current unbroken chain. `0` = no active
   * chain, `1` = a single hit (not yet a "combo" by convention), `2+` = an
   * actual combo. Zeroes the instant the chain breaks.
   */
  readonly comboHitCount: number;
  /** Running damage dealt within the same chain as `comboHitCount`; zeroes at the same instant. */
  readonly comboDamage: number;
  /**
   * The fighter's render scale (root joint scale x/y) - always present in
   * format v6 (`smash64` family v1+); absent only for legacy v5 schema-1 files
   * whose `StateFrame` is 50 bytes. `1.0` x Remix's Giant/Tiny setting
   * normally, `0` if the recorder couldn't read it. Remix also derives the
   * ECB and ledge-grab reach from this size, and Kirby's aerial up-B can
   * leave it stuck above 1.0 until he respawns.
   */
  readonly scaleX?: number;
  readonly scaleY?: number;
  /**
   * Per-character hidden state (`FTStruct+0xADC`, first 32-bit word of
   * `fp->passive_vars`; `docs/RMGR_SPEC.md` §5.2) - always present in format
   * v6 (`smash64` family v1+); absent only for legacy v5 schema-1 files.
   * Samus: stored Charge Shot level 0-7. DK: stored Giant Punch charge 0-10.
   * Kirby: copied fighter's character ID, `8` (Kirby) = none. For some other
   * characters/items (notably Link/Young Link's active boomerang, King Dedede's
   * minion, and any fighter's Flashbang), this word aliases a `GObj*` heap
   * pointer whose RDRAM address can differ across identical runs; ignore for
   * characters other than Samus, Donkey Kong, and Kirby.
   */
  readonly characterSpecific?: number;
  /** Shield health - always present in format v6 (`smash64` family v1+); absent only for legacy v5 schema-1 files. */
  readonly shieldHealth?: number;
  /**
   * Hit status (values as `hurtboxState`) from the timed counters - always
   * present in format v6 (`smash64` family v1+); absent only for legacy v5
   * schema-1 files. `2` during respawn invincibility, `3` during wall-bounce
   * or while trapped in Yoshi's egg.
   */
  readonly specialHitStatus?: number;
  /**
   * Temporary knockback armor (knockback units subtracted from incoming
   * knockback) - always present in format v6 (`smash64` family v1+); absent
   * only for legacy v5 schema-1 files. Nonzero only during Yoshi's double
   * jump among the original 12; `0` = none.
   */
  readonly knockbackResist?: number;
}

/**
 * One seated port's frame data for a single frame. `state` is only present
 * when the file's `gameFamily` is a recognized family - a core-only
 * (unrecognized game) recording has `input` alone.
 */
export interface FramePortData {
  readonly input: InputFrame;
  readonly state?: StateFrame;
}

/**
 * `smash64` game-family extension event. One live Item or Weapon object on
 * the shared `GObj` list, for a single frame — see `docs/RMGR_SPEC.md`
 * §5.3. "Weapon" is a free-flying character special-move projectile
 * (boomerang, fireball, ...); "Item" covers thrown/spawned items and hazard
 * objects, including some fighter-held things like Link's pulled bomb.
 */
export interface ItemUpdate {
  readonly frame: number;
  /**
   * The object's own RDRAM address at recording time — not a semantic
   * spawn ID the engine assigns, just the closest available stable
   * per-object identity. Valid for as long as that object was alive; the
   * address can be reused once an object is freed, so don't assume two
   * `ItemUpdate`s with the same `objectAddress` across widely-separated
   * frames are the same object.
   */
  readonly objectAddress: number;
  /** `4` = Item, `5` = Weapon — which enum `kind` is a value from. See `ItemLinkId` in `lookups.ts`. */
  readonly linkId: number;
  /** `ITKind` (`linkId === 4`) or `WPKind` (`linkId === 5`) — the real, named per-instance type. See `getItemKindName()` in `lookups.ts`. */
  readonly kind: number;
  readonly positionX: number;
  readonly positionY: number;
  readonly positionZ: number;
  /**
   * The object's render scale (its DObj's scale x/y) - always present in
   * format v6 (`smash64` family v1+); absent only for legacy v5 schema-1 files
   * whose `ItemUpdate` is 25 bytes. Constant for most objects; Samus's Charge
   * Shot grows with charge, `gfx_size / 30` per charge level
   * (`docs/RMGR_SPEC.md` §5.3).
   */
  readonly scaleX?: number;
  readonly scaleY?: number;
  /**
   * Port `0`-`3` of the fighter holding this Item, or `ITEM_NOT_HELD` (`0xFF`)
   * when it is not held (always `0xFF` for Weapons). Present from `smash64`
   * `familyVersion` 7; `undefined` for older files, whose `ItemUpdate` has no
   * such byte (so "unknown" is distinct from "not held"). Use `isItemHeld`
   * rather than comparing against `0xFF` yourself.
   *
   * **While held, `positionX/Y/Z` are NOT world coordinates**: the item model
   * is re-parented onto the holder's hand joint, so they are a constant
   * hand-local translate per item kind (about `(-69.8, 341.6, 113.8)` for
   * Link's bomb). Draw a held item at the holder's own position instead.
   * `scaleX`/`scaleY` are the item's real scale (the child DObj's when
   * readable, otherwise the hand joint's). Files before version 7
   * dropped Items within 10 units of the origin as a "held" proxy, so held
   * Link bombs appear in them at that bogus position
   * (`docs/RMGR_SPEC.md` §5.3).
   *
   * `serializeReplay` writes `familyVersion` 7 when any item sets this, which
   * requires `inputKind: "raw"` and then requires every item to set it.
   */
  readonly holderPort?: number;
}

/**
 * One recorded frame (either an ongoing match frame with `frame >= 0` in
 * `Replay.frames`, or a pre-match countdown frame with `frame < 0` in
 * `Replay.countdownFrames`).
 *
 * `ports` only has entries for ports that were seated and live that frame —
 * never assume all four are present. `items` is every `ItemUpdate` recorded
 * for this frame (empty for a core-only file, or a frame with none live), in
 * the order they appeared in the file. `hazardFlags` is the raw
 * `StageHazardUpdate` bitmask for this frame (see `HazardFlag`/`hasHazardFlag`
 * in `constants.ts`) — `0`/absent means no tracked hazard is active.
 * `rngSeed` is the `RngSeed` event value (`0x0C`, `smash64` `familyVersion`
 * >= 3) when recorded on this frame, omitted on frames where no `RngSeed`
 * event was emitted. Optional fields are declared optional so code that
 * hand-constructs a `Frame` isn't forced to specify them.
 */
export interface Frame {
  readonly frame: number;
  readonly ports: Readonly<Partial<Record<PortIndex, FramePortData>>>;
  readonly items?: readonly ItemUpdate[];
  readonly hazardFlags?: number;
  readonly rngSeed?: number;
}

/**
 * `smash64` game-family extension event (added in `familyVersion` 4, code
 * `0x0D`). Raw controller input for one port on one paused emulated frame
 * (`game_status` 2 or 3) — see `docs/RMGR_SPEC.md` §5.7.
 */
export interface PauseFrame {
  /** The last ongoing `frame` (`>= 0`) before this pause began. */
  readonly frame: number;
  /** 0-based emulated frame counter within this pause (`0, 1, 2, ...`). */
  readonly pauseIndex: number;
  /** Controller port `0`-`3` (recorded for all 4 ports, seated or unseated, human or CPU). */
  readonly port: PortIndex;
  /** Raw device button bitmask (`gSYControllerDevices[port].button_hold`) — see `ButtonBit`. */
  readonly buttons: number;
  /** Raw device stick X (`gSYControllerDevices[port].stick_range.x`), signed. */
  readonly stickX: number;
  /** Raw device stick Y (`gSYControllerDevices[port].stick_range.y`), signed. */
  readonly stickY: number;
  /** Port (`0`-`3`) that initiated and controls this pause (`sIFCommonBattlePausePlayer`). */
  readonly pausingPort: PortIndex;
}

/**
 * One paused emulated frame within a `PauseSpan`, grouping all recorded ports'
 * `PauseFrame` events for a single `(frame, pauseIndex)` pair (mirroring how
 * `Frame` groups `InputFrame`/`StateFrame` events by `frame`).
 */
export interface PausedFrame {
  /** The last ongoing `frame` (`>= 0`) before this pause began. */
  readonly frame: number;
  /** 0-based emulated frame counter within this pause (`0, 1, 2, ...`). */
  readonly pauseIndex: number;
  /** Port (`0`-`3`) that initiated and controls this pause (`sIFCommonBattlePausePlayer`). */
  readonly pausingPort: PortIndex;
  /** Raw controller inputs per port (`0`-`3`) on this paused frame. */
  readonly ports: Readonly<Partial<Record<PortIndex, PauseFrame>>>;
}

/**
 * One contiguous pause span (`game_status` 2 and 3 frames) occurring
 * immediately after ongoing frame `afterFrame` (`docs/RMGR_SPEC.md` §5.7).
 */
export interface PauseSpan {
  /** The last ongoing `frame` (`>= 0`) before this pause began. */
  readonly afterFrame: number;
  /** Port (`0`-`3`) that initiated and controls this pause. */
  readonly pausingPort: PortIndex;
  /**
   * Paused emulated frames in this span, sorted ascending by `pauseIndex`
   * (`0, 1, 2, ...`). `frames.length` is the paused duration in emulated
   * frames (including unpause camera-restore frames).
   */
  readonly frames: readonly PausedFrame[];
}

/**
 * Reassembled `RemixSettings` (`0x0F`, added in `smash64` `familyVersion` 5;
 * `docs/RMGR_SPEC.md` §5.8). Captures Smash Remix's five saved `Toggles.asm`
 * lists (`kind 0`), the 19 VS character-select debug menu per-port overrides
 * (`kind 1`), and 22 scalar Remix mode/match globals (`kind 2`).
 */
export interface RemixSettingsData {
  /**
   * Five saved `Toggles.asm` lists (`kind 0`, 531 `u32` elements on
   * `SmashRemix2.0.1`). `null` when `kind 0` is missing, malformed, or was
   * written with `totalCount === 0` (meaning unknown, not an empty list).
   */
  readonly toggles: readonly number[] | null;
  /** `captureSource` of `kind 0` (`0` screen switch, `1` file-open fallback), or `null` when missing/malformed. */
  readonly togglesCaptureSource: number | null;
  /**
   * VS character-select debug menu per-port overrides (`kind 1`, 76 `u32`
   * elements in item-major order `item * 4 + port`). `null` when missing or
   * malformed.
   */
  readonly cssDebugMenu: readonly number[] | null;
  /** `captureSource` of `kind 1`, or `null` when missing/malformed. */
  readonly cssDebugMenuCaptureSource: number | null;
  /**
   * Scalar Remix mode and match globals (`kind 2`, 22 `u32` elements; index 0
   * is `sramRevision`). `null` when missing or malformed.
   */
  readonly modeGlobals: readonly number[] | null;
  /** `captureSource` of `kind 2`, or `null` when missing/malformed. */
  readonly modeGlobalsCaptureSource: number | null;
  /**
   * Known `RemixSettings` kinds (`0`, `1`, `2`) whose chunk groups failed
   * validation, sorted ascending. When re-serializing, `malformedKinds`
   * containing `0` emits `kind 0` as `totalCount = 0` (the spec's invalid
   * marker), whereas `malformedKinds` containing `1` or `2` causes
   * `serializeReplay` to throw rather than silently dropping them to "absent".
   */
  readonly malformedKinds: readonly number[];
}

/** Per-port `[P1, P2, P3, P4]` tuple used by `RemixCssDebugMenu` and `RemixModeGlobals`. */
export type PortValues = readonly [number, number, number, number];

/**
 * Typed view over `RemixSettings` `kind 1` (the 19 fixed, append-only VS
 * character-select debug menu per-port override arrays; `docs/RMGR_SPEC.md` §5.8).
 */
export interface RemixCssDebugMenu {
  readonly shield: PortValues;
  readonly playerTag: PortValues;
  readonly visibility: PortValues;
  readonly skeleton: PortValues;
  readonly modelDisplay: PortValues;
  readonly inputDisplay: PortValues;
  readonly size: PortValues;
  readonly stockMode: PortValues;
  readonly knockback: PortValues;
  readonly inputDelay: PortValues;
  readonly handicap: PortValues;
  readonly startWith: PortValues;
  readonly tauntItem: PortValues;
  readonly tauntButton: PortValues;
  readonly kirbyHat: PortValues;
  readonly dpadFunctions: PortValues;
  readonly dpadControl: PortValues;
  readonly damage: PortValues;
  readonly poisonDmg: PortValues;
}

/**
 * Typed view over `RemixSettings` `kind 2` (the 22 fixed, append-only scalar
 * Remix mode and match globals; `docs/RMGR_SPEC.md` §5.8).
 */
export interface RemixModeGlobals {
  /** `SRAM.REVISION` ROM constant (`0x00F7` on `SmashRemix2.0.1`). Verify only; never write back. */
  readonly sramRevision: number;
  /** `VsRemixMenu.vs_mode_flag` (`0` Default, `1` 12CB, `2` Tag Team, `3` KOTH, `4` Smashketball, `5` Tug of War). */
  readonly vsModeFlag: number;
  /** `TwelveCharBattle.twelve_cb_flag`. */
  readonly twelveCbFlag: number;
  /** `KingOfTheHill.time` (seconds, default `30`). */
  readonly kothTime: number;
  /** `KingOfTheHill.teams`. */
  readonly kothTeams: number;
  /** Raw `Stamina.TOTAL_HP` (`HP - 1`, 0-based; default `199` = `200` HP). */
  readonly staminaTotalHp: number;
  /** Human-readable Stamina HP (`staminaTotalHp + 1`). */
  readonly staminaHp: number;
  /** `StockMode.stock_count_table[0..3]` (`0xFF` = default). */
  readonly stockModeStockCount: PortValues;
  /** `StockMode.previous_stock_count_table[0..3]` (`0xFF` = default). */
  readonly stockModePreviousStockCount: PortValues;
  /** `TagTeam.stocks` (default `3`). */
  readonly tagTeamStocks: number;
  /** `Smashketball.type` (`0` Basketball, `1` Soccer). */
  readonly smashketballType: number;
  /** `Smashketball.spawn_golden`. */
  readonly smashketballSpawnGolden: number;
  /** `Smashketball.winning_score` (default `10`). */
  readonly smashketballWinningScore: number;
  /** `TugOfWar.stocks` (default `3`). */
  readonly tugOfWarStocks: number;
  /** `TugOfWar.teams`. */
  readonly tugOfWarTeams: number;
  /** `TugOfWar.is_1v1`. */
  readonly tugOfWarIs1v1: number;
  /** `GameEnd.is_salty_runback`. */
  readonly isSaltyRunback: number;
}

/** Core event. Written exactly once, as the last event in the stream. */
export interface MatchEnd {
  /**
   * The last ongoing `frame` value (`>= 0`) seen in any `InputFrame` event
   * this match, or `-1` in `smash64` `familyVersion` 4+ if the match ended or
   * aborted before reaching frame `0` ("GO").
   */
  readonly finalFrame: number;
  readonly endReason: GameEndReason;
}

/**
 * `smash64` game-family extension event. Written exactly once, immediately
 * after `MatchEnd`.
 */
export interface MatchResult {
  /** Final stocks remaining, per port 0-3. -1 for a port never seated. */
  readonly placements: readonly [number, number, number, number];
}

export interface ReplayHeader {
  /**
   * Container format version. `serializeReplay` writes `7` (or `6` when
   * given `fileId: null`); `parseReplay` reads versions `5`, `6` and `7`.
   */
  readonly version: number;
  /**
   * Random identifier of this file (`docs/RMGR_SPEC.md` §3.1, version 7+): a
   * canonical lowercase hyphenated RFC 4122 v4 UUID string
   * (`xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx`). `null` on version 5 and 6
   * files, which have none. It identifies the file, not the match - each
   * player's recording of one netplay match has a different id - and survives
   * metadata edits, so a tool that rewrites a file should pass it back to
   * `serializeReplay`.
   */
  readonly fileId: string | null;
  /**
   * Version of the `gameFamily` extension spec this file follows (`5` for the
   * `smash64` events in `docs/RMGR_SPEC.md` §5; `0` when `gameFamily` is `""`).
   * Always `0` when reading a legacy v5 file, whose header predates this field.
   */
  readonly familyVersion: number;
  /**
   * Which game-family extension event set applies - `""` if the ROM that
   * produced this file wasn't recognized by its recorder (a valid,
   * core-only file in that case). See `docs/RMGR_SPEC.md` §2.1/§3.2.
   */
  readonly gameFamily: string;
  /** The recorded ROM's `GoodName` (mupen64plus-core's ROM database identity string) - which specific ROM build produced this file. */
  readonly goodName: string;
  /**
   * Name and version of the program that wrote the file (UTF-8, e.g.
   * `"RMG-K v0.9.16"` or `"RMG-K vdev-2310-a1b2c3d4"`). Empty string `""` when
   * omitted by the writer or when reading a legacy v5 file.
   */
  readonly clientName: string;
  /**
   * Legacy v5 header field (per-`goodName` recorder revision). Present only
   * when `version === 5`; omitted on v6 files, which replaced it with
   * `familyVersion` and `clientName`.
   */
  readonly recorderSchemaVersion?: number;
  /** Wall-clock time the recording started, milliseconds since the Unix epoch (UTC). */
  readonly recordedAtEpochMillis: number;
  /** Byte length of the event stream after decompression, as recorded in the file. */
  readonly uncompressedLength: number;
  /** Byte length of the deflate-compressed block following the header, as recorded in the file. */
  readonly compressedLength: number;
}

/** A fully parsed `.rmgr` file. */
export interface Replay {
  readonly header: ReplayHeader;
  readonly matchStart: MatchStart;
  /**
   * Emulator session settings (`0x0A`, `docs/RMGR_SPEC.md` §4.4), or `null`
   * when absent (files predating `SessionSettings`). Always populated by
   * `parseReplay`.
   */
  readonly sessionSettings?: SessionSettings | null;
  /**
   * Applied GameShark cheat codes (`0x0B`, `docs/RMGR_SPEC.md` §4.5) in stream
   * order. Check `hasCheatCodeData` to distinguish "no cheats" from "cheats
   * unknown". Always populated by `parseReplay`.
   */
  readonly cheatCodes?: readonly CheatCode[];
  /**
   * `true` when `EventPayloads` declared `CheatCode` (`0x0B`), meaning
   * `cheatCodes` is authoritative (`[]` means no cheats were applied). Always
   * populated by `parseReplay`.
   */
  readonly hasCheatCodeData?: boolean;
  /**
   * Reassembled `SaveData` (`0x0E`, `docs/RMGR_SPEC.md` §4.6) groups for valid
   * known save kinds (`0`–`6`). If any group for a given `kind` fails
   * validation, that entire `kind` is invalidated (all of its groups are
   * omitted here and `kind` is recorded in `malformedSaveDataKinds`). Check
   * `hasSaveData` to distinguish "declared" from "predates SaveData". Always
   * populated by `parseReplay`.
   */
  readonly saveData?: readonly SaveDataGroup[];
  /**
   * `true` when `EventPayloads` declared `SaveData` (`0x0E`). Always populated
   * by `parseReplay`.
   */
  readonly hasSaveData?: boolean;
  /**
   * Known `SaveData` kinds (`0`–`6`) that had one or more malformed chunk
   * groups (invalidating the entire kind per `docs/RMGR_SPEC.md` §4.6), sorted
   * ascending. Distinguishes "invalid/malformed" from "not recorded". Always
   * populated by `parseReplay`.
   */
  readonly malformedSaveDataKinds?: readonly number[];
  /**
   * In-memory ROM patches (`0x10`, `docs/RMGR_SPEC.md` §4.7) applied before
   * boot, in stream order. Check `hasRomPatchData` to distinguish "not patched"
   * from "predates RomPatch". Always populated by `parseReplay`.
   */
  readonly romPatches?: readonly RomPatch[];
  /**
   * `true` when `EventPayloads` declared `RomPatch` (`0x10`), meaning
   * `romPatches` is authoritative (`[]` means not patched). Always populated
   * by `parseReplay`.
   */
  readonly hasRomPatchData?: boolean;
  /** `null` when `header.gameFamily` is `""` or not `"smash64"` (core-only / unrecognized game family). */
  readonly matchSettings: MatchSettings | null;
  /**
   * Reassembled Smash Remix settings (`0x0F`, `smash64` `familyVersion` >= 5;
   * `docs/RMGR_SPEC.md` §5.8), or `null` when no known `RemixSettings` events
   * appeared (e.g. non-Remix builds or `familyVersion` <= 4). Always populated
   * by `parseReplay`.
   */
  readonly remixSettings?: RemixSettingsData | null;
  /**
   * `true` when the file is a `smash64` recording whose `EventPayloads`
   * declared `RemixSettings` (`0x0F`, added in `familyVersion` 5). Always
   * populated by `parseReplay`.
   */
  readonly hasRemixSettings?: boolean;
  /**
   * Ongoing match frames (`frame >= 0`), sorted ascending by `frame`.
   * Excludes negative pre-match countdown frames (`countdownFrames`) and
   * paused frames (`pauses`) so `frames.length` and frame-indexed analysis
   * stay identical across `familyVersion` <= 3 and 4+.
   */
  readonly frames: readonly Frame[];
  /**
   * Pre-match countdown frames (`frame < 0`, numbered `-N..-1` counting back
   * from "GO" frame `0`), sorted ascending by `frame` (`smash64`
   * `familyVersion` >= 4). Empty for `familyVersion` <= 3, core-only files,
   * or matches where recording began after "GO". Declared optional only so
   * code that hand-constructs a `Replay` isn't forced to specify it;
   * `parseReplay` always populates it.
   */
  readonly countdownFrames?: readonly Frame[];
  /**
   * Contiguous pause spans recorded during the match (`smash64`
   * `familyVersion` >= 4), sorted ascending by `afterFrame`. Empty when no
   * pauses occurred or when the file predates `PauseFrame` (`0x0D`) — check
   * `hasPauseData` to distinguish "zero pauses recorded" from "pauses
   * unknown". Declared optional only so code that hand-constructs a `Replay`
   * isn't forced to specify it; `parseReplay` always populates it.
   */
  readonly pauses?: readonly PauseSpan[];
  /**
   * `true` when the file is a `smash64` recording whose `EventPayloads`
   * declared `PauseFrame` (`0x0D`, added in `familyVersion` 4), meaning
   * `pauses` is authoritative (`[]` means zero pauses occurred). `false` for
   * `familyVersion` <= 3, legacy v5, or core-only files, where whether pauses
   * occurred is unknown. Declared optional only so code that hand-constructs a
   * `Replay` isn't forced to specify it; `parseReplay` always populates it.
   */
  readonly hasPauseData?: boolean;
  /**
   * `true` when the file is a `smash64` recording whose `EventPayloads`
   * declared a 34-byte `ItemUpdate` (`familyVersion` >= 7), meaning every
   * `ItemUpdate.holderPort` is populated and a recording with no items is still
   * a v7 file. `false` otherwise. Declared optional only so code that
   * hand-constructs a `Replay` isn't forced to specify it; `parseReplay`
   * always populates it.
   */
  readonly hasItemHolderData?: boolean;
  readonly matchEnd: MatchEnd;
  /** `null` when `header.gameFamily` is `""` or not `"smash64"` (core-only / unrecognized game family). */
  readonly matchResult: MatchResult | null;
}

/**
 * The subset of `Replay` needed to serialize a v7 (or v6) file. `serializeReplay`
 * computes `header` (including `version` and `familyVersion`) for you — you
 * never fabricate it. Pass `gameFamily: SMASH_64_FAMILY` (with
 * `matchSettings`/`matchResult`) to write a `smash64`-family file:
 * - `familyVersion` 7 (raw input like 6, plus `ItemUpdate.holderPort`; needs
 *   `inputKind: "raw"`) when any item sets `holderPort`, `hasItemHolderData` is `true`, or
 *   `sessionSettings` sets `gfxPlugin`/`rspPlugin`/`frameBufferEmulation`;
 * - `familyVersion` 6 (raw controller input) when `inputKind` is `"raw"` or
 *   `matchSettings.backupErrorFlags !== undefined`;
 * - `familyVersion` 5 when no v6 data is present but v5 data (`hasRemixSettings: true`,
 *   `remixSettings` non-null, `matchSettings.sceneFrameCounter !== undefined`,
 *   or `matchSettings.itemToggles !== undefined`) is present;
 * - `familyVersion` 4 when no v5 data is present but v4 data
 *   (`hasPauseData: true`, `countdownFrames`, `pauses`, or `finalFrame < 0`)
 *   is present;
 * - `familyVersion` 3 otherwise so re-saving a v3 replay preserves v3
 *   semantics.
 * Omit `gameFamily`, `matchSettings`, and `matchResult` (or pass
 * `gameFamily: ""`) for a core-only file.
 */
export interface SerializableReplay {
  /** See `ReplayHeader.gameFamily`. Must be `""` (or omitted) for a core-only file, or `SMASH_64_FAMILY` (`"smash64"`). */
  readonly gameFamily?: string;
  /** See `ReplayHeader.goodName`. Truncated if longer than 64 bytes once UTF-8 encoded. */
  readonly goodName: string;
  /** See `ReplayHeader.clientName`. Truncated if longer than 32 bytes once UTF-8 encoded. Defaults to `""`. */
  readonly clientName?: string;
  /** See `ReplayHeader.recordedAtEpochMillis`. */
  readonly recordedAtEpochMillis: number;
  /**
   * See `ReplayHeader.fileId`. Required, so every caller chooses:
   * - `parsed.header.fileId` when editing an existing file, to keep its
   *   identity (a string writes v7; `null` from a v5/v6 file writes v6, so an
   *   unedited v6 file re-serializes byte-for-byte);
   * - `generateFileId()` for a brand-new recording (or to upgrade a v6 file to
   *   v7 with a new id, which the spec allows);
   * - `null` to write a version 6 file with no id.
   * A string must be a hyphenated UUID (any case; written as the 16 raw bytes,
   * so it reads back lowercase).
   */
  readonly fileId: string | null;
  readonly matchStart: MatchStart;
  /**
   * Optional core `SessionSettings` (`0x0A`) event: 16 bytes, or 81 with
   * `gfxPlugin`/`rspPlugin`/`frameBufferEmulation` (see
   * `serializeReplay` for when). Written
   * immediately after `MatchStart` when non-null. Non-legacy `SessionSettings`
   * (where `legacySaveLoadingDisabled` is omitted) always declares `SaveData`
   * (`0x0E`) in `EventPayloads` per `docs/RMGR_SPEC.md` §4.4, defaulting
   * omitted `saveSource` to `SaveSource.Own` (`0`).
   */
  readonly sessionSettings?: SessionSettings | null;
  /** Optional core `CheatCode` (`0x0B`) events. Written after `SessionSettings` in array order. */
  readonly cheatCodes?: readonly CheatCode[];
  /**
   * Forward `replay.hasCheatCodeData` when re-serializing. When `true` (or
   * when `cheatCodes` is non-empty), `EventPayloads` declares `0x0B`.
   */
  readonly hasCheatCodeData?: boolean;
  /** Optional core `SaveData` (`0x0E`) groups. Chunked and written after `CheatCode` events. */
  readonly saveData?: readonly SaveDataGroup[];
  /**
   * Forward `replay.hasSaveData` when re-serializing. When `true` (or when
   * `saveData` is non-empty, or when a non-legacy `sessionSettings` is
   * provided), `EventPayloads` declares `0x0E`.
   */
  readonly hasSaveData?: boolean;
  /** Optional core `RomPatch` (`0x10`) events. Written after `SaveData` and before `MatchSettings`. */
  readonly romPatches?: readonly RomPatch[];
  /**
   * Forward `replay.hasRomPatchData` when re-serializing. When `true` (or when
   * `romPatches` is non-empty), `EventPayloads` declares `0x10`.
   */
  readonly hasRomPatchData?: boolean;
  readonly matchSettings?: MatchSettings | null;
  /**
   * Which representation the `InputFrame`s you pass hold, for `smash64` files
   * (see `InputKind` and `docs/RMGR_SPEC.md` §4.2). Ignored for core-only files.
   * - `"raw"`: writes `familyVersion` 6 (raw controller input), or 7 when the
   *   replay carries v7 data (an item `holderPort`, `hasItemHolderData: true`
   *   or a `SessionSettings` plugin field), writing
   *   `matchSettings.backupErrorFlags ?? 0`. `0` is written when the flags are
   *   unknown, so only pass `"raw"` for input that really is raw. Use it for a
   *   replay built from scratch (a converter), or to keep a parsed
   *   `familyVersion` 6 replay at 6 even if `backupErrorFlags` was dropped.
   * - `"processed"`: writes `familyVersion` 5 or lower, as when omitted, and
   *   throws if `matchSettings.backupErrorFlags` is set, since that byte only
   *   exists in raw (`familyVersion` 6+) files, or if the replay carries v7
   *   data (an item `holderPort`, `hasItemHolderData: true`, or a
   *   `SessionSettings` `gfxPlugin`/`rspPlugin`/`frameBufferEmulation`).
   * - omitted: `familyVersion` 6 iff `matchSettings.backupErrorFlags` is set,
   *   otherwise the version implied by the other fields (the 2.1.0 behavior,
   *   so existing callers are unaffected). v7 data throws without `"raw"`,
   *   since a replay parsed from a pre-v7 file may hold processed input.
   *
   * When re-saving a parsed replay, forward
   * `inputKind: parsed.header.familyVersion >= 6 ? "raw" : undefined` so a
   * `familyVersion` 6 or 7 file cannot silently downgrade to 5. This is
   * required for `familyVersion` 7, which is raw like 6; a parsed v7 file is
   * kept at 7 by `hasItemHolderData`, which spreading the parsed replay
   * forwards. A pre-v7 replay cannot be upgraded by adding v7 data.
   */
  readonly inputKind?: InputKind;
  /**
   * Optional `smash64` `RemixSettings` (`0x0F`, `familyVersion` 5) tables.
   * Written directly after `MatchSettings` in kind order `0`, `1`, `2`.
   * Throws if `malformedKinds` contains `1` or `2`; if `malformedKinds`
   * contains `0`, emits `kind 0` as `totalCount = 0` (the spec's invalid
   * marker). Ignored for core-only files.
   */
  readonly remixSettings?: RemixSettingsData | null;
  /**
   * Forward `replay.hasRemixSettings` when re-serializing. When `true`
   * (or when `remixSettings` is non-null or `matchSettings` carries
   * `sceneFrameCounter`/`itemToggles`), `serializeReplay` writes
   * `familyVersion` 5 (6 when raw input is indicated, see `inputKind`),
   * declares `0x0F`, and writes the 99-byte (v6: 100-byte) `MatchSettings`.
   */
  readonly hasRemixSettings?: boolean;
  /** Ongoing frames (`frame >= 0`). Does not need to be pre-sorted. */
  readonly frames: readonly Frame[];
  /**
   * Optional pre-match countdown frames (`frame < 0`), written before ongoing
   * frames in ascending frame order (`smash64` `familyVersion` 4). Every entry
   * must have `frame < 0`. Ignored for core-only files.
   */
  readonly countdownFrames?: readonly Frame[];
  /**
   * Optional pause spans (`smash64` `familyVersion` 4), written immediately
   * after their corresponding `afterFrame`'s events in ascending `pauseIndex`
   * and port (`0`-`3`) order. Ignored for core-only files.
   */
  readonly pauses?: readonly PauseSpan[];
  /**
   * Forward `replay.hasPauseData` when re-serializing a parsed replay. When
   * `true` (or when `countdownFrames`, `pauses`, or `matchEnd.finalFrame < 0`
   * is present), `serializeReplay` writes `familyVersion` 4 and declares
   * `PauseFrame` (`0x0D`) in `EventPayloads`. When `false` or omitted with no
   * v4 data, `serializeReplay` writes `familyVersion` 3 without declaring
   * `0x0D`, avoiding falsely claiming "authoritatively zero pauses" or
   * relabeling v3 processed frame-0 inputs as raw v4 inputs.
   */
  readonly hasPauseData?: boolean;
  /**
   * Forward `replay.hasItemHolderData` when re-serializing a parsed replay.
   * When `true` (or when any item sets `holderPort`), `serializeReplay`
   * writes `familyVersion` 7 with a 34-byte `ItemUpdate`. This keeps a v7
   * file with no items at v7. Needs `inputKind: "raw"` (else throws), and every
   * item must then set `holderPort`. Incompatible with
   * `hasRemixSettings: false` and `hasPauseData: false`. `false` with a
   * `holderPort` or `SessionSettings` plugin field present throws.
   */
  readonly hasItemHolderData?: boolean;
  readonly matchEnd: MatchEnd;
  readonly matchResult?: MatchResult | null;
}
