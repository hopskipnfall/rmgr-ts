import {
  FORMAT_VERSION,
  GAME_FIX_0_HASH_DEFAULT,
  GAME_FIX_0_HASH_VANILLA_JP,
  GAME_FIX_1_HASH_REMIX_2_0_1,
  GAME_FIX_2_HASH_REMIX_2_0_1,
  GameFixNumber,
  RemixSettingsCaptureSource,
  RemixSettingsKind,
  RomPatchKind,
  SMASH_64_FAMILY,
  SMASH_64_FAMILY_VERSION,
  SaveDataKind,
  SaveSource,
} from "./constants.js";
import {
  CharacterId,
  GoodName,
  StageId,
  getRecognizedRomByGoodName,
} from "./lookups.js";
import {
  REMIX_1_5_2_SRAM_REVISION,
  REMIX_1_5_2_TOGGLE_COUNT,
  REMIX_2_0_0_SRAM_REVISION,
  REMIX_2_0_0_TOGGLE_COUNT,
  REMIX_2_0_1_SRAM_REVISION,
  REMIX_2_0_1_TOGGLE_COUNT,
  REMIX_2_0_1_TOGGLE_INDEX,
  getRemixCssDebugMenu,
  getRemixModeGlobals,
} from "./remixSettings.js";
import type { PortIndex, Replay, RomPatch, SaveDataGroup } from "./types.js";

/**
 * Three-tier classification of whether an `.rmgr` replay can be loaded back
 * into an emulator for exact playback:
 * - `"replayable"`: matches a configuration tested end-to-end on
 *   `familyVersion` 7 files written by RMG-K's recorder on vanilla J, vanilla
 *   NA, and Smash Remix 2.0.1 in the headless `rmgr-resim` (`libmupen64plus`)
 *   harness. Still extrapolated or untested: `familyVersion` 6, frame-0 cheats
 *   (the current recorder only logs match-start `frame === 0` cheats),
 *   standard stages outside the test runs, and vanilla recordings made on
 *   another platform. RMG-K itself does not yet implement `.rmgr` playback.
 * - `"unsupported"`: known not to replay accurately (missing required data or
 *   known unreplayable mode/configuration).
 * - `"unknown"`: not proven broken, but outside the verified envelope or
 *   carrying uncertain provenance (for example another emulator, `rmgr-resim`
 *   converter output, pre-raw-input `familyVersion`s, offline
 *   `randomizeInterrupt`, unverified modes/stages, or external save memory).
 */
export const ReplayabilityStatus = {
  Replayable: "replayable",
  Unsupported: "unsupported",
  Unknown: "unknown",
} as const;

export type ReplayabilityStatus =
  (typeof ReplayabilityStatus)[keyof typeof ReplayabilityStatus];

/** Whether an individual finding blocks replay or leaves it unverified. */
export const ReplayabilityReasonTier = {
  Unsupported: "unsupported",
  Unknown: "unknown",
} as const;

export type ReplayabilityReasonTier =
  (typeof ReplayabilityReasonTier)[keyof typeof ReplayabilityReasonTier];

/** Machine-readable reason codes emitted by `assessEmulatorReplayability`. */
export const ReplayabilityReasonCode = {
  // Unsupported (known not to replay accurately)
  NotSmash64Family: "not_smash64_family",
  MissingMatchSettings: "missing_match_settings",
  NoSeatedPorts: "no_seated_ports",
  NoFrames: "no_frames",
  MissingSceneSeed: "missing_scene_seed",
  InvalidSceneSeed: "invalid_scene_seed",
  SceneSeedLcgMismatch: "scene_seed_lcg_mismatch",
  MissingSessionSettings: "missing_session_settings",
  MalformedSaveData: "malformed_save_data",
  MissingItemToggles: "missing_item_toggles",
  MissingTeamAttack: "missing_team_attack",
  MissingCpuLevel: "missing_cpu_level",
  MissingRemixSettings: "missing_remix_settings",
  MalformedRemixSettings: "malformed_remix_settings",
  RemixSettingsFallbackCapture: "remix_settings_fallback_capture",
  MissingSceneFrameCounter: "missing_scene_frame_counter",
  UnsupportedRemixMode: "unsupported_remix_mode",
  MissingFrameData: "missing_frame_data",
  InvalidRomPatch: "invalid_rom_patch",

  // Unknown (not proven broken, but not verified end-to-end)
  NewerFormatVersion: "newer_format_version",
  UnrecognizedRom: "unrecognized_rom",
  UnverifiedRomBuild: "unverified_rom_build",
  RequiresRomPatches: "requires_rom_patches",
  UnverifiedEmulatorClient: "unverified_emulator_client",
  NonMupenRspPlugin: "non_mupen_rsp_plugin",
  NonRawInputs: "non_raw_inputs",
  MissingPauseData: "missing_pause_data",
  MissingCountdownFrames: "missing_countdown_frames",
  UnverifiedPausePort: "unverified_pause_port",
  RandomizedInterrupts: "randomized_interrupts",
  UncertainSceneSeed: "uncertain_scene_seed",
  UnknownCheatState: "unknown_cheat_state",
  MidMatchCheatChange: "mid_match_cheat_change",
  ExternalSaveDependency: "external_save_dependency",
  EmulatorStateSaveSource: "emulator_state_save_source",
  MidMatchSaveData: "mid_match_save_data",
  NonZeroBackupErrorFlags: "non_zero_backup_error_flags",
  UnverifiedGameType: "unverified_game_type",
  UnverifiedDamageRatio: "unverified_damage_ratio",
  UnverifiedRemixMode: "unverified_remix_mode",
  UnverifiedItemsEnabled: "unverified_items_enabled",
  UnverifiedTeamsEnabled: "unverified_teams_enabled",
  UnverifiedCpuPort: "unverified_cpu_port",
  UnverifiedPlayerCount: "unverified_player_count",
  UnverifiedHandicapMode: "unverified_handicap_mode",
  UnverifiedStage: "unverified_stage",
  UnverifiedRemixCssOverride: "unverified_remix_css_override",
  UnverifiedRemixInputRewrite: "unverified_remix_input_rewrite",
  UnverifiedRemixCharacterVariant: "unverified_remix_character_variant",
} as const;

export type ReplayabilityReasonCode =
  (typeof ReplayabilityReasonCode)[keyof typeof ReplayabilityReasonCode];

/** One structured finding contributing to a `ReplayabilityReport`. */
export interface ReplayabilityReason {
  readonly code: ReplayabilityReasonCode;
  readonly tier: ReplayabilityReasonTier;
  readonly message: string;
}

/**
 * Result of `assessEmulatorReplayability`.
 *
 * `complete` is `true` when the full frame, countdown, and pause stream was
 * inspected (always `true` for `assessEmulatorReplayability`).
 * `reasons` is empty when `status === "replayable"`. Otherwise it lists every
 * triggered finding, ordered with `"unsupported"` reasons before `"unknown"`
 * reasons.
 */
export interface ReplayabilityReport {
  readonly status: ReplayabilityStatus;
  readonly complete: boolean;
  readonly reasons: readonly ReplayabilityReason[];
  /** All `RomPatch` (`0x10`) events recorded in the replay, in stream order (empty if none). */
  readonly requiredRomPatches: readonly RomPatch[];
}

function getRemixBuildSpec(
  goodName: string,
): { readonly toggleCount: number; readonly sramRevision: number } | null {
  switch (goodName) {
    case GoodName.SmashRemix2_0_1:
      return {
        toggleCount: REMIX_2_0_1_TOGGLE_COUNT,
        sramRevision: REMIX_2_0_1_SRAM_REVISION,
      };
    case GoodName.SmashRemix2_0_0:
      return {
        toggleCount: REMIX_2_0_0_TOGGLE_COUNT,
        sramRevision: REMIX_2_0_0_SRAM_REVISION,
      };
    case GoodName.SmashRemix1_5_2:
      return {
        toggleCount: REMIX_1_5_2_TOGGLE_COUNT,
        sramRevision: REMIX_1_5_2_SRAM_REVISION,
      };
    default:
      return null;
  }
}

const MAX_U64 = 0xffff_ffff_ffff_ffffn;

function isValidU8(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 0xff
  );
}

function isValidU64(value: unknown): value is bigint {
  return typeof value === "bigint" && value >= 0n && value <= MAX_U64;
}

function formatPatchHash(hash: bigint): string {
  return `0x${hash.toString(16).padStart(16, "0")}`;
}

const VERIFIED_STANDARD_STAGES = new Set<number>([
  StageId.PeachsCastle,
  StageId.SectorZ,
  StageId.CongoJungle,
  StageId.PlanetZebes,
  StageId.HyruleCastle,
  StageId.YoshisIsland,
  StageId.DreamLand,
  StageId.SaffronCity,
  StageId.MushroomKingdom,
]);

const GAME_TYPE_STOCK = 2;
const GAME_TYPE_TIMED_STOCK = 3;
const DEFAULT_DAMAGE_RATIO = 100;
const CSS_DEBUG_MENU_MIN_ELEMENTS = 76;
const MODE_GLOBALS_MIN_ELEMENTS = 22;
const MAX_SCENE_SEED_DRAWS = 0xffff;

const MUPEN_RSP_PREFIX = "mupen64plus-rsp-";
const RMGK_RECORDER_CLIENT_RE = /^RMG-K (?:v(?:\d|dev(?:-|$))|\d)/;

const ALL_PORTS: readonly PortIndex[] = [0, 1, 2, 3];

/** Steps Smash 64's 32-bit LCG (`s' = s * 214013 + 2531011 mod 2^32`) `draws` times. */
function stepLcg(seed: number, draws: number): number {
  let s = seed >>> 0;
  for (let i = 0; i < draws; i++) {
    s = (Math.imul(s, 214013) + 2531011) >>> 0;
  }
  return s;
}

/**
 * Matches real RMG-K C++ recorder `clientName` strings (`"RMG-K " + CoreGetVersion()`),
 * such as `"RMG-K v0.9.16"`, `"RMG-K vdev-2503-661f2eaa"`, or `"RMG-K 0.9.16"`,
 * while rejecting synthetic/converter strings such as `"RMG-K rmgr-resim"`,
 * `"RMG-K test-fixture"`, `"RMG-K vtest"`, or `"PJ64KVE converter 2"`.
 */
function isRmgKRecorderClient(clientName: string): boolean {
  return RMGK_RECORDER_CLIENT_RE.test(clientName);
}

/** Trims ASCII whitespace only, matching Rust so U+FEFF (BOM) is not stripped. */
function trimAscii(value: string): string {
  return value.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, "");
}

/**
 * Checks whether embedded frame-0 `SaveData` supplies non-empty save contents
 * for the cartridge save type declared in `SessionSettings.saveType`.
 */
function hasEmbeddedFrame0SaveForType(
  saveData: readonly SaveDataGroup[],
  saveType: number,
): boolean {
  switch (saveType) {
    case 0: // EEPROM 4Kbit
    case 1: // EEPROM 16Kbit
      return saveData.some(
        (g) =>
          g.frame === 0 && g.kind === SaveDataKind.Eeprom && g.data.length > 0,
      );
    case 2: // SRAM
      return saveData.some(
        (g) =>
          g.frame === 0 && g.kind === SaveDataKind.Sram && g.data.length > 0,
      );
    case 3: // FlashRAM
      return saveData.some(
        (g) =>
          g.frame === 0 &&
          g.kind === SaveDataKind.FlashRam &&
          g.data.length > 0,
      );
    case 4: // Controller Pak
      return saveData.some(
        (g) =>
          g.frame === 0 &&
          g.kind >= SaveDataKind.ControllerPak1 &&
          g.kind <= SaveDataKind.ControllerPak4 &&
          g.data.length > 0,
      );
    case 5: // None (ROM has no save)
      return true;
    default:
      return false;
  }
}

/**
 * Assesses whether `replay` can be loaded back into an emulator for exact
 * playback, returning a three-tier verdict (`"replayable"`, `"unsupported"`,
 * or `"unknown"`) and every reason that contributed to it.
 */
export function assessEmulatorReplayability(
  replay: Replay,
): ReplayabilityReport {
  const unsupported: ReplayabilityReason[] = [];
  const unknown: ReplayabilityReason[] = [];
  const seen = new Set<ReplayabilityReasonCode>();

  const add = (
    tier: ReplayabilityReasonTier,
    code: ReplayabilityReasonCode,
    message: string,
  ): void => {
    if (seen.has(code)) return;
    seen.add(code);
    const reason: ReplayabilityReason = { code, tier, message };
    if (tier === ReplayabilityReasonTier.Unsupported) {
      unsupported.push(reason);
    } else {
      unknown.push(reason);
    }
  };

  const { header, matchStart, matchSettings } = replay;
  const sessionSettings = replay.sessionSettings ?? null;
  const versionValid = Number.isInteger(header.version);
  const familyVersionValid = Number.isInteger(header.familyVersion);

  // --- Forward-compat version check ---
  if (
    !versionValid ||
    !familyVersionValid ||
    header.version > FORMAT_VERSION ||
    header.familyVersion > SMASH_64_FAMILY_VERSION
  ) {
    add(
      ReplayabilityReasonTier.Unknown,
      ReplayabilityReasonCode.NewerFormatVersion,
      `Format v${header.version} / familyVersion ${header.familyVersion} is outside this library's verified support (v${FORMAT_VERSION} / fv${SMASH_64_FAMILY_VERSION}).`,
    );
  }

  // --- Container & ROM identity ---
  if (header.gameFamily !== SMASH_64_FAMILY) {
    add(
      ReplayabilityReasonTier.Unsupported,
      ReplayabilityReasonCode.NotSmash64Family,
      `Game family "${header.gameFamily}" is not "${SMASH_64_FAMILY}".`,
    );
  }

  const recognizedRom = getRecognizedRomByGoodName(header.goodName);
  if (!recognizedRom) {
    add(
      ReplayabilityReasonTier.Unknown,
      ReplayabilityReasonCode.UnrecognizedRom,
      `ROM "${header.goodName}" is not a recognized Smash 64 build.`,
    );
  } else if (header.goodName === GoodName.Te19XX_1_6) {
    add(
      ReplayabilityReasonTier.Unknown,
      ReplayabilityReasonCode.UnverifiedRomBuild,
      "19XXTE 1.6 replayability is unverified (and Stages.frozen_mode is not recorded in .rmgr).",
    );
  } else if (
    header.goodName === GoodName.SmashRemix2_0_0 ||
    header.goodName === GoodName.SmashRemix1_5_2
  ) {
    add(
      ReplayabilityReasonTier.Unknown,
      ReplayabilityReasonCode.UnverifiedRomBuild,
      `${header.goodName} replayability has not been verified in the re-simulation harness.`,
    );
  }

  // --- ROM patches (0x10) ---
  const requiredRomPatches: readonly RomPatch[] = (replay.romPatches ?? []).map(
    (patch) => ({ ...patch }),
  );
  const invalidRomPatchDetails: string[] = [];
  const requiredPatchDetails: string[] = [];
  for (const patch of requiredRomPatches) {
    if (
      !isValidU8(patch.kind) ||
      !isValidU8(patch.fixNumber) ||
      !isValidU64(patch.hash) ||
      typeof patch.id !== "string" ||
      typeof patch.param !== "string"
    ) {
      invalidRomPatchDetails.push(
        `malformed RomPatch entry (kind=${String(patch.kind)}, fixNumber=${String(patch.fixNumber)}, hash=${String(patch.hash)})`,
      );
      continue;
    }
    if (patch.kind === RomPatchKind.GameFix) {
      if (patch.fixNumber === GameFixNumber.CssControllerSearch) {
        if (recognizedRom) {
          const expectedHash =
            header.goodName === GoodName.SuperSmashBros_J
              ? GAME_FIX_0_HASH_VANILLA_JP
              : GAME_FIX_0_HASH_DEFAULT;
          if (patch.hash !== expectedHash) {
            invalidRomPatchDetails.push(
              `fix 0 hash ${formatPatchHash(patch.hash)} != expected ${formatPatchHash(expectedHash)}`,
            );
          }
        } else {
          requiredPatchDetails.push(
            `fix 0 (hash ${formatPatchHash(patch.hash)}) on unrecognized build`,
          );
        }
      } else if (
        header.goodName === GoodName.SmashRemix2_0_1 &&
        (patch.fixNumber === GameFixNumber.RemixCargoPickupDamage ||
          patch.fixNumber === GameFixNumber.RemixJapaneseParity)
      ) {
        const expectedHash =
          patch.fixNumber === GameFixNumber.RemixCargoPickupDamage
            ? GAME_FIX_1_HASH_REMIX_2_0_1
            : GAME_FIX_2_HASH_REMIX_2_0_1;
        if (patch.hash === expectedHash) {
          requiredPatchDetails.push(
            `fix ${patch.fixNumber} (hash ${formatPatchHash(patch.hash)})`,
          );
        } else {
          invalidRomPatchDetails.push(
            `fix ${patch.fixNumber} hash ${formatPatchHash(patch.hash)} != expected ${formatPatchHash(expectedHash)}`,
          );
        }
      } else {
        requiredPatchDetails.push(
          `fix ${patch.fixNumber} (hash ${formatPatchHash(patch.hash)})`,
        );
      }
    } else if (patch.kind === RomPatchKind.GameOption) {
      if (patch.param.length === 0) {
        requiredPatchDetails.push(
          `option ${JSON.stringify(patch.id)} (hash ${formatPatchHash(patch.hash)})`,
        );
      } else {
        requiredPatchDetails.push(
          `option ${JSON.stringify(patch.id)} param ${JSON.stringify(patch.param)} (hash ${formatPatchHash(patch.hash)})`,
        );
      }
    } else {
      requiredPatchDetails.push(
        `unknown patch kind ${patch.kind} (hash ${formatPatchHash(patch.hash)})`,
      );
    }
  }
  if (invalidRomPatchDetails.length > 0) {
    add(
      ReplayabilityReasonTier.Unsupported,
      ReplayabilityReasonCode.InvalidRomPatch,
      `ROM patch hash does not match RMGR spec §4.7: ${invalidRomPatchDetails.join("; ")}.`,
    );
  }
  if (requiredPatchDetails.length > 0) {
    add(
      ReplayabilityReasonTier.Unknown,
      ReplayabilityReasonCode.RequiresRomPatches,
      `Replay requires ROM patches that must be applied by the emulator: ${requiredPatchDetails.join("; ")}.`,
    );
  }

  // --- Emulator & plugin provenance ---
  if (!isRmgKRecorderClient(header.clientName)) {
    add(
      ReplayabilityReasonTier.Unknown,
      ReplayabilityReasonCode.UnverifiedEmulatorClient,
      `Client "${header.clientName}" is not a verified RMG-K recorder version string.`,
    );
  }

  const rspPlugin =
    sessionSettings?.rspPlugin !== undefined
      ? trimAscii(sessionSettings.rspPlugin)
      : "";
  if (rspPlugin.length > 0) {
    const lower = rspPlugin.toLowerCase();
    if (
      !lower.startsWith(MUPEN_RSP_PREFIX) ||
      lower.length === MUPEN_RSP_PREFIX.length
    ) {
      add(
        ReplayabilityReasonTier.Unknown,
        ReplayabilityReasonCode.NonMupenRspPlugin,
        `RSP plugin "${rspPlugin}" is not a verified mupen64plus RSP plugin.`,
      );
    }
  }

  // --- Seated ports ---
  const seatedPorts: PortIndex[] = [];
  const seatedHumanPorts: PortIndex[] = [];
  const seatedCpuPorts: PortIndex[] = [];
  for (const p of ALL_PORTS) {
    const slot = matchStart.slotType[p];
    if (slot !== "empty") {
      seatedPorts.push(p);
      if (slot === "human") seatedHumanPorts.push(p);
      if (slot === "cpu") seatedCpuPorts.push(p);
    }
  }

  if (seatedPorts.length === 0) {
    add(
      ReplayabilityReasonTier.Unsupported,
      ReplayabilityReasonCode.NoSeatedPorts,
      "MatchStart declares zero seated ports.",
    );
  } else {
    if (seatedCpuPorts.length > 0) {
      add(
        ReplayabilityReasonTier.Unknown,
        ReplayabilityReasonCode.UnverifiedCpuPort,
        "Matches with CPU ports have not been verified in the re-simulation harness.",
      );
    }
    if (seatedPorts.length !== 2) {
      add(
        ReplayabilityReasonTier.Unknown,
        ReplayabilityReasonCode.UnverifiedPlayerCount,
        `Only 2-player matches are verified (found ${seatedPorts.length} seated ports).`,
      );
    }
  }

  // --- Input representation & pause/countdown coverage ---
  if (!familyVersionValid || header.familyVersion < 6) {
    add(
      ReplayabilityReasonTier.Unknown,
      ReplayabilityReasonCode.NonRawInputs,
      `smash64 familyVersion ${header.familyVersion} records processed fighter input instead of raw controller input.`,
    );
  }

  if (replay.hasPauseData !== true) {
    add(
      ReplayabilityReasonTier.Unknown,
      ReplayabilityReasonCode.MissingPauseData,
      "Replay does not declare PauseFrame (0x0D) / countdown input coverage.",
    );
  }

  // --- SessionSettings & SaveData ---
  if (sessionSettings == null) {
    add(
      ReplayabilityReasonTier.Unsupported,
      ReplayabilityReasonCode.MissingSessionSettings,
      "SessionSettings (0x0A) event is absent.",
    );
  } else if (sessionSettings.randomizeInterrupt) {
    add(
      ReplayabilityReasonTier.Unknown,
      ReplayabilityReasonCode.RandomizedInterrupts,
      "SessionSettings.randomizeInterrupt was enabled (RMG-K offline default); matches often reproduce when replayed with 0, but deterministic timing is not guaranteed.",
    );
  }

  if ((replay.malformedSaveDataKinds?.length ?? 0) > 0) {
    add(
      ReplayabilityReasonTier.Unsupported,
      ReplayabilityReasonCode.MalformedSaveData,
      `SaveData contains malformed save kinds: [${replay.malformedSaveDataKinds!.join(", ")}].`,
    );
  }

  const saveData = replay.saveData ?? [];
  if (saveData.some((group) => group.frame !== 0)) {
    add(
      ReplayabilityReasonTier.Unknown,
      ReplayabilityReasonCode.MidMatchSaveData,
      "Non-frame-0 SaveData changes have not been verified in the re-simulation harness.",
    );
  }

  if (sessionSettings != null) {
    if (sessionSettings.saveSource === SaveSource.EmulatorState) {
      add(
        ReplayabilityReasonTier.Unknown,
        ReplayabilityReasonCode.EmulatorStateSaveSource,
        "Save memory came from an emulator state (savestate or late join) and has not been verified.",
      );
    } else {
      // Only SaveSource.Blank (or saveType 5 = no save) is guaranteed blank.
      // Legacy saveLoadingDisabled === true means "blank OR session-supplied"
      // without embedded SaveData, so it cannot be treated as guaranteed blank.
      const isSelfContainedSave =
        sessionSettings.saveSource === SaveSource.Blank ||
        sessionSettings.saveType === 5 ||
        hasEmbeddedFrame0SaveForType(saveData, sessionSettings.saveType);
      if (!isSelfContainedSave) {
        add(
          ReplayabilityReasonTier.Unknown,
          ReplayabilityReasonCode.ExternalSaveDependency,
          "Match ran with non-blank or uncertain save memory and embeds no matching non-empty frame-0 SaveData.",
        );
      }
    }
  }

  // --- Cheats ---
  if (replay.hasCheatCodeData !== true) {
    add(
      ReplayabilityReasonTier.Unknown,
      ReplayabilityReasonCode.UnknownCheatState,
      "CheatCode (0x0B) was not declared, so active cheats are unknown.",
    );
  } else if ((replay.cheatCodes ?? []).some((code) => code.frame !== 0)) {
    add(
      ReplayabilityReasonTier.Unknown,
      ReplayabilityReasonCode.MidMatchCheatChange,
      "Non-frame-0 cheat changes have not been verified in the re-simulation harness.",
    );
  }

  // --- MatchSettings, sceneSeed, stage, rules ---
  if (matchSettings == null) {
    add(
      ReplayabilityReasonTier.Unsupported,
      ReplayabilityReasonCode.MissingMatchSettings,
      "MatchSettings (0x08) event is absent.",
    );
  } else {
    // Scene-entry RNG seed checks
    if (
      !familyVersionValid ||
      header.familyVersion < 3 ||
      matchSettings.sceneSeed === undefined
    ) {
      add(
        ReplayabilityReasonTier.Unsupported,
        ReplayabilityReasonCode.MissingSceneSeed,
        "Pre-init sceneSeed is absent (requires smash64 familyVersion >= 3).",
      );
    } else if (
      matchSettings.sceneSeedValid !== true ||
      matchSettings.rngSeed === undefined ||
      matchSettings.sceneSeedDraws === undefined ||
      !Number.isInteger(matchSettings.sceneSeed) ||
      !Number.isInteger(matchSettings.rngSeed)
    ) {
      add(
        ReplayabilityReasonTier.Unsupported,
        ReplayabilityReasonCode.InvalidSceneSeed,
        "MatchSettings.sceneSeedValid is false or seed verification fields are incomplete.",
      );
    } else {
      const draws = matchSettings.sceneSeedDraws;
      if (
        !Number.isInteger(draws) ||
        draws < 0 ||
        draws > MAX_SCENE_SEED_DRAWS
      ) {
        add(
          ReplayabilityReasonTier.Unsupported,
          ReplayabilityReasonCode.SceneSeedLcgMismatch,
          `sceneSeedDraws (${draws}) is not a valid u16 draw count.`,
        );
      } else {
        const expectedRng = stepLcg(matchSettings.sceneSeed, draws);
        if (expectedRng !== matchSettings.rngSeed >>> 0) {
          add(
            ReplayabilityReasonTier.Unsupported,
            ReplayabilityReasonCode.SceneSeedLcgMismatch,
            `Stepping sceneSeed by ${draws} LCG draws does not match rngSeed.`,
          );
        }
      }

      if (
        matchSettings.sceneSeedPrev !== undefined &&
        (!Number.isInteger(matchSettings.sceneSeedPrev) ||
          matchSettings.sceneSeed >>> 0 !== matchSettings.sceneSeedPrev >>> 0)
      ) {
        add(
          ReplayabilityReasonTier.Unknown,
          ReplayabilityReasonCode.UncertainSceneSeed,
          "sceneSeed differs from sceneSeedPrev; an RNG draw occurred during the screen transition.",
        );
      }
    }

    // Conditional MatchSettings completeness & rules envelope
    if (
      !Number.isInteger(matchSettings.itemFrequency) ||
      matchSettings.itemFrequency !== 0
    ) {
      if (matchSettings.itemToggles === undefined) {
        add(
          ReplayabilityReasonTier.Unsupported,
          ReplayabilityReasonCode.MissingItemToggles,
          "Items are enabled but itemToggles bitmask is absent.",
        );
      }
      add(
        ReplayabilityReasonTier.Unknown,
        ReplayabilityReasonCode.UnverifiedItemsEnabled,
        "Matches with items enabled have not been broadly verified in the re-simulation harness.",
      );
    }

    if (matchSettings.teamsEnabled) {
      if (matchSettings.teamAttack === undefined) {
        add(
          ReplayabilityReasonTier.Unsupported,
          ReplayabilityReasonCode.MissingTeamAttack,
          "Teams are enabled but teamAttack setting is absent.",
        );
      }
      add(
        ReplayabilityReasonTier.Unknown,
        ReplayabilityReasonCode.UnverifiedTeamsEnabled,
        "Team battles have not been verified in the re-simulation harness.",
      );
    }

    for (const p of seatedCpuPorts) {
      if (matchSettings.portCpuLevel[p] === 0) {
        add(
          ReplayabilityReasonTier.Unsupported,
          ReplayabilityReasonCode.MissingCpuLevel,
          `CPU port ${p} has portCpuLevel === 0 (unrecorded CPU difficulty).`,
        );
        break;
      }
    }

    if (matchSettings.handicapMode !== "off") {
      add(
        ReplayabilityReasonTier.Unknown,
        ReplayabilityReasonCode.UnverifiedHandicapMode,
        `Handicap mode "${matchSettings.handicapMode}" has not been verified in the re-simulation harness.`,
      );
    }

    // Verified gameType is per ROM: Timed Stock (3) on Smash Remix 2.0.1
    // (and expected on 2.0.0 / 1.5.2), Stock (2) on vanilla NTSC-J / NTSC-NA.
    if (getRemixBuildSpec(header.goodName) !== null) {
      if (matchSettings.gameType !== GAME_TYPE_TIMED_STOCK) {
        const msg =
          header.goodName === GoodName.SmashRemix2_0_1
            ? `Only Timed Stock (gameType 3) is verified on Smash Remix 2.0.1 (found gameType ${matchSettings.gameType}).`
            : `${header.goodName} expects Timed Stock (gameType 3), found gameType ${matchSettings.gameType}.`;
        add(
          ReplayabilityReasonTier.Unknown,
          ReplayabilityReasonCode.UnverifiedGameType,
          msg,
        );
      }
    } else if (
      header.goodName === GoodName.SuperSmashBros_J ||
      header.goodName === GoodName.SuperSmashBros_U
    ) {
      if (matchSettings.gameType !== GAME_TYPE_STOCK) {
        add(
          ReplayabilityReasonTier.Unknown,
          ReplayabilityReasonCode.UnverifiedGameType,
          `Only Stock (gameType 2) is verified on vanilla Smash 64 (found gameType ${matchSettings.gameType}).`,
        );
      }
    } else if (
      matchSettings.gameType !== GAME_TYPE_STOCK &&
      matchSettings.gameType !== GAME_TYPE_TIMED_STOCK
    ) {
      add(
        ReplayabilityReasonTier.Unknown,
        ReplayabilityReasonCode.UnverifiedGameType,
        `Game type ${matchSettings.gameType} has not been verified in the re-simulation harness.`,
      );
    }

    if (matchSettings.damageRatio !== DEFAULT_DAMAGE_RATIO) {
      add(
        ReplayabilityReasonTier.Unknown,
        ReplayabilityReasonCode.UnverifiedDamageRatio,
        `Only default 100% damageRatio is verified (found ${matchSettings.damageRatio}%).`,
      );
    }

    if (!VERIFIED_STANDARD_STAGES.has(matchSettings.stageId)) {
      add(
        ReplayabilityReasonTier.Unknown,
        ReplayabilityReasonCode.UnverifiedStage,
        `Stage 0x${matchSettings.stageId.toString(16).padStart(2, "0")} is outside the verified standard VS stage set.`,
      );
    }

    if (
      matchSettings.backupErrorFlags !== undefined &&
      matchSettings.backupErrorFlags !== 0
    ) {
      add(
        ReplayabilityReasonTier.Unknown,
        ReplayabilityReasonCode.NonZeroBackupErrorFlags,
        `Non-zero backupErrorFlags (0x${matchSettings.backupErrorFlags.toString(16).padStart(2, "0")}) has not been verified in the re-simulation harness.`,
      );
    }

    // Smash Remix specific checks (2.0.1, 2.0.0, 1.5.2)
    const remixSpec = getRemixBuildSpec(header.goodName);
    if (remixSpec !== null) {
      if (matchSettings.sceneFrameCounter === undefined) {
        add(
          ReplayabilityReasonTier.Unsupported,
          ReplayabilityReasonCode.MissingSceneFrameCounter,
          "Smash Remix requires sceneFrameCounter (Global.frame_counter at 0x16 switch).",
        );
      }

      const rs = replay.remixSettings ?? null;
      if (!replay.hasRemixSettings || rs == null) {
        add(
          ReplayabilityReasonTier.Unsupported,
          ReplayabilityReasonCode.MissingRemixSettings,
          "Smash Remix replay is missing RemixSettings (0x0F).",
        );
      } else {
        const malformedSet = new Set(rs.malformedKinds);
        if (malformedSet.size > 0) {
          add(
            ReplayabilityReasonTier.Unsupported,
            ReplayabilityReasonCode.MalformedRemixSettings,
            `RemixSettings has malformed kinds: [${rs.malformedKinds.join(", ")}].`,
          );
        }

        // Validate each kind independently so one bad table does not mask
        // findings on the other tables.
        if (rs.toggles == null) {
          if (!malformedSet.has(RemixSettingsKind.Toggles)) {
            add(
              ReplayabilityReasonTier.Unsupported,
              ReplayabilityReasonCode.MissingRemixSettings,
              "RemixSettings is missing the toggles table (kind 0).",
            );
          }
        } else if (rs.toggles.length !== remixSpec.toggleCount) {
          add(
            ReplayabilityReasonTier.Unsupported,
            ReplayabilityReasonCode.MalformedRemixSettings,
            `RemixSettings toggles table has ${rs.toggles.length} elements (expected ${remixSpec.toggleCount}).`,
          );
        }

        if (rs.cssDebugMenu == null) {
          if (!malformedSet.has(RemixSettingsKind.CssDebugMenu)) {
            add(
              ReplayabilityReasonTier.Unsupported,
              ReplayabilityReasonCode.MissingRemixSettings,
              "RemixSettings is missing the CSS debug menu table (kind 1).",
            );
          }
        } else if (rs.cssDebugMenu.length < CSS_DEBUG_MENU_MIN_ELEMENTS) {
          add(
            ReplayabilityReasonTier.Unsupported,
            ReplayabilityReasonCode.MalformedRemixSettings,
            `RemixSettings cssDebugMenu has ${rs.cssDebugMenu.length} elements (expected at least ${CSS_DEBUG_MENU_MIN_ELEMENTS}).`,
          );
        }

        if (rs.modeGlobals == null) {
          if (!malformedSet.has(RemixSettingsKind.ModeGlobals)) {
            add(
              ReplayabilityReasonTier.Unsupported,
              ReplayabilityReasonCode.MissingRemixSettings,
              "RemixSettings is missing the mode globals table (kind 2).",
            );
          }
        } else if (
          rs.modeGlobals.length < MODE_GLOBALS_MIN_ELEMENTS ||
          rs.modeGlobals[0] !== remixSpec.sramRevision
        ) {
          add(
            ReplayabilityReasonTier.Unsupported,
            ReplayabilityReasonCode.MalformedRemixSettings,
            `RemixSettings modeGlobals size or SRAM revision does not match ${header.goodName}.`,
          );
        }

        const captureSources = [
          rs.togglesCaptureSource,
          rs.cssDebugMenuCaptureSource,
          rs.modeGlobalsCaptureSource,
        ];
        if (
          captureSources.some(
            (src) =>
              src !== null && src !== RemixSettingsCaptureSource.SceneSwitch,
          )
        ) {
          add(
            ReplayabilityReasonTier.Unsupported,
            ReplayabilityReasonCode.RemixSettingsFallbackCapture,
            "RemixSettings was captured via file-open fallback rather than at the 0x16 screen switch.",
          );
        }

        const globals = getRemixModeGlobals(rs);
        if (globals) {
          if (
            globals.vsModeFlag === 1 ||
            globals.twelveCbFlag !== 0 ||
            globals.vsModeFlag === 2 ||
            globals.vsModeFlag === 3 ||
            globals.isSaltyRunback !== 0
          ) {
            add(
              ReplayabilityReasonTier.Unsupported,
              ReplayabilityReasonCode.UnsupportedRemixMode,
              `Smash Remix mode (vsModeFlag=${globals.vsModeFlag}, twelveCbFlag=${globals.twelveCbFlag}, isSaltyRunback=${globals.isSaltyRunback}) is known not to replay accurately.`,
            );
          } else if (globals.vsModeFlag !== 0) {
            add(
              ReplayabilityReasonTier.Unknown,
              ReplayabilityReasonCode.UnverifiedRemixMode,
              `Smash Remix mode vsModeFlag=${globals.vsModeFlag} has not been verified in the re-simulation harness.`,
            );
          }
        }

        const cssDebug = getRemixCssDebugMenu(rs);
        if (cssDebug) {
          const gameplayOverrideFields = [
            cssDebug.shield,
            cssDebug.size,
            cssDebug.stockMode,
            cssDebug.knockback,
            cssDebug.inputDelay,
            cssDebug.handicap,
            cssDebug.startWith,
            cssDebug.tauntItem,
            cssDebug.tauntButton,
            cssDebug.kirbyHat,
            cssDebug.dpadFunctions,
            cssDebug.dpadControl,
            cssDebug.damage,
            cssDebug.poisonDmg,
          ] as const;
          const hasOverride = seatedPorts.some((p) =>
            gameplayOverrideFields.some((vals) => vals[p] !== 0),
          );
          if (hasOverride) {
            add(
              ReplayabilityReasonTier.Unknown,
              ReplayabilityReasonCode.UnverifiedRemixCssOverride,
              "Non-default Remix CSS debug menu overrides have not been verified in the re-simulation harness.",
            );
          }
        }
      }

      const singleButtonToggleIdx =
        header.goodName === GoodName.SmashRemix2_0_1
          ? REMIX_2_0_1_TOGGLE_INDEX.singleButtonMode
          : header.goodName === GoodName.SmashRemix2_0_0
            ? 57 // SmashRemix2.0.0 omits BlastZone GFX (31) and Japanese Stun/Sleep (36) (spec §8.8).
            : null;
      const singleButtonMode =
        (matchSettings.gameplaySettings?.singleButtonMode ?? 0) !== 0 ||
        (singleButtonToggleIdx !== null &&
          (rs?.toggles?.[singleButtonToggleIdx] ?? 0) !== 0);
      if (singleButtonMode) {
        add(
          ReplayabilityReasonTier.Unknown,
          ReplayabilityReasonCode.UnverifiedRemixInputRewrite,
          "Smash Remix Single Button Mode rewrites raw inputs and has not been verified in the re-simulation harness.",
        );
      }

      if (
        seatedPorts.some(
          (p) => matchSettings.characterId[p] === CharacterId.Sonic,
        )
      ) {
        add(
          ReplayabilityReasonTier.Unknown,
          ReplayabilityReasonCode.UnverifiedRemixCharacterVariant,
          "Classic vs Modern Sonic is not distinguished in .rmgr.",
        );
      }
    }
  }

  // --- Full-stream frame, countdown, and pause completeness ---
  const frames = replay.frames;
  const countdownFrames = replay.countdownFrames ?? [];
  const pauses = replay.pauses ?? [];
  const finalFrame = replay.matchEnd.finalFrame;

  const validateCountdown = (): boolean => {
    if (countdownFrames.length === 0) return true;
    const last = countdownFrames[countdownFrames.length - 1]!;
    if (last.frame !== -1) return false;
    for (let i = 0; i < countdownFrames.length; i++) {
      const frame = countdownFrames[i]!;
      if (!Number.isInteger(frame.frame) || frame.frame >= 0) return false;
      if (i > 0 && frame.frame !== countdownFrames[i - 1]!.frame + 1) {
        return false;
      }
      for (const p of seatedHumanPorts) {
        if (frame.ports[p]?.input === undefined) return false;
      }
    }
    return true;
  };

  let hasUnverifiedPausePort = false;
  const validatePauses = (): boolean => {
    if (pauses.length === 0) return true;
    if (!Number.isInteger(finalFrame) || finalFrame < 0) return false;
    let prevAfter = -1;
    for (const span of pauses) {
      if (
        !Number.isInteger(span.afterFrame) ||
        span.afterFrame < 0 ||
        span.afterFrame > finalFrame ||
        span.afterFrame <= prevAfter
      ) {
        return false;
      }
      if (
        !Number.isInteger(span.pausingPort) ||
        span.pausingPort < 0 ||
        span.pausingPort > 3
      ) {
        return false;
      }
      if (matchStart.slotType[span.pausingPort] !== "human") {
        hasUnverifiedPausePort = true;
      }
      prevAfter = span.afterFrame;
      if (span.frames.length === 0) return false;
      for (let i = 0; i < span.frames.length; i++) {
        const pf = span.frames[i]!;
        if (
          pf.frame !== span.afterFrame ||
          pf.pauseIndex !== i ||
          pf.pausingPort !== span.pausingPort
        ) {
          return false;
        }
        for (const p of ALL_PORTS) {
          if (pf.ports[p] === undefined) return false;
        }
      }
    }
    return true;
  };

  if (frames.length === 0 && countdownFrames.length === 0) {
    add(
      ReplayabilityReasonTier.Unsupported,
      ReplayabilityReasonCode.NoFrames,
      "Replay contains no recorded frames.",
    );
  } else if (!Number.isInteger(finalFrame)) {
    add(
      ReplayabilityReasonTier.Unsupported,
      ReplayabilityReasonCode.MissingFrameData,
      `MatchEnd.finalFrame (${finalFrame}) is not a valid integer.`,
    );
  } else if (finalFrame >= 0) {
    if (countdownFrames.length === 0) {
      add(
        ReplayabilityReasonTier.Unknown,
        ReplayabilityReasonCode.MissingCountdownFrames,
        "Replay has no pre-match countdown frames (may have started mid-match or from a converter that omits countdown).",
      );
    }
    const countdownValid = validateCountdown();
    const pausesValid = validatePauses();
    let validStream =
      frames.length === finalFrame + 1 && countdownValid && pausesValid;
    if (validStream) {
      for (let i = 0; i < frames.length; i++) {
        const frame = frames[i]!;
        if (frame.frame !== i) {
          validStream = false;
          break;
        }
        for (const p of seatedHumanPorts) {
          if (frame.ports[p]?.input === undefined) {
            validStream = false;
            break;
          }
        }
        if (!validStream) break;
      }
    }
    if (!validStream) {
      add(
        ReplayabilityReasonTier.Unsupported,
        ReplayabilityReasonCode.MissingFrameData,
        "Recorded ongoing, countdown, or pause frames are non-contiguous or missing required inputs.",
      );
    }
    if (hasUnverifiedPausePort) {
      add(
        ReplayabilityReasonTier.Unknown,
        ReplayabilityReasonCode.UnverifiedPausePort,
        "A pause was initiated by an unseated or CPU port, which can diverge on replay.",
      );
    }
  } else {
    // Match ended before GO (during countdown): spec §4.2/§4.3 requires finalFrame === -1
    const validCountdownAbort =
      finalFrame === -1 &&
      frames.length === 0 &&
      countdownFrames.length > 0 &&
      pauses.length === 0 &&
      validateCountdown();
    if (!validCountdownAbort) {
      add(
        ReplayabilityReasonTier.Unsupported,
        ReplayabilityReasonCode.MissingFrameData,
        "Countdown-aborted replay has non-contiguous frames, invalid finalFrame, unexpected pauses, or missing inputs.",
      );
    }
  }

  if (unsupported.length > 0) {
    return {
      status: ReplayabilityStatus.Unsupported,
      complete: true,
      reasons: [...unsupported, ...unknown],
      requiredRomPatches,
    };
  }
  if (unknown.length > 0) {
    return {
      status: ReplayabilityStatus.Unknown,
      complete: true,
      reasons: unknown,
      requiredRomPatches,
    };
  }
  return {
    status: ReplayabilityStatus.Replayable,
    complete: true,
    reasons: [],
    requiredRomPatches,
  };
}
