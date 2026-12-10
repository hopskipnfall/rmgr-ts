/**
 * Types for the RMG-K `.rmgr` replay file format, format version 6 (with
 * backwards-compatible reading of version 5 files).
 *
 * These mirror the on-disk layout described in `docs/RMGR_SPEC.md` (in the
 * RMG-K repository) field-for-field. If you're changing a shape here, check
 * whether the spec (and the C++ writer in `Source/RMG-Core/Replay.cpp`)
 * needs to change too.
 */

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
 * In `smash64` `familyVersion` 4, frames `<= 0` (pre-match countdown `-N..-1`
 * and "GO" frame `0`) record raw controller device state (`gSYControllerDevices`)
 * while ongoing frames `>= 1` record processed fighter inputs (`FTStruct->input.pl`).
 * In `familyVersion` <= 3 and core-only files, frames start at `0` and record
 * processed inputs (`docs/RMGR_SPEC.md` §4.2).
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
  /** Non-zero while in hitstun. */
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
   * Per-character hidden state (`docs/RMGR_SPEC.md` §5.2) - always present in
   * format v6 (`smash64` family v1+); absent only for legacy v5 schema-1 files.
   * Samus: stored Charge Shot level 0-7. DK: stored Giant Punch charge 0-10.
   * Kirby: copied fighter's character ID, `8` (Kirby) = none. Not meaningful
   * for other characters.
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
   * Container format version. `serializeReplay` writes `6`; `parseReplay`
   * reads versions `5` and `6`.
   */
  readonly version: number;
  /**
   * Version of the `gameFamily` extension spec this file follows (`4` for the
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
  /** `null` when `header.gameFamily` is `""` or not `"smash64"` (core-only / unrecognized game family). */
  readonly matchSettings: MatchSettings | null;
  /**
   * Ongoing match frames (`frame >= 0`), sorted ascending by `frame`.
   * Excludes negative pre-match countdown frames (`countdownFrames`) and
   * paused frames (`pauses`) so `frames.length` and frame-indexed analysis
   * stay identical across `familyVersion` <= 3 and 4.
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
  readonly matchEnd: MatchEnd;
  /** `null` when `header.gameFamily` is `""` or not `"smash64"` (core-only / unrecognized game family). */
  readonly matchResult: MatchResult | null;
}

/**
 * The subset of `Replay` needed to serialize a v6 file. `serializeReplay`
 * computes `header` (including `version` and `familyVersion`) for you — you
 * never fabricate it. Pass `gameFamily: SMASH_64_FAMILY` (with
 * `matchSettings`/`matchResult`) to write a `smash64`-family file (`familyVersion`
 * 4 when v4 data such as `hasPauseData: true`, `countdownFrames`, `pauses`, or
 * a pre-GO abort `finalFrame < 0` is present; otherwise `familyVersion` 3 so
 * re-saving a v3 replay preserves v3 semantics); omit all three (or pass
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
  readonly matchStart: MatchStart;
  readonly matchSettings?: MatchSettings | null;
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
  readonly matchEnd: MatchEnd;
  readonly matchResult?: MatchResult | null;
}
