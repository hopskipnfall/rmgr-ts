import { RemixCssDebugMenuItem, RemixModeGlobalIndex } from "./constants.js";
import { GoodName } from "./lookups.js";
import type {
  PortIndex,
  PortValues,
  RemixCssDebugMenu,
  RemixModeGlobals,
  RemixSettingsData,
  Replay,
} from "./types.js";

/** `SRAM.REVISION` (`kind 2` index 0) for `SmashRemix2.0.1` (`docs/RMGR_SPEC.md` §5.8/§8.8). */
export const REMIX_2_0_1_SRAM_REVISION = 0x00f7;

/** Expected `kind 0` element count on `SmashRemix2.0.1` (`docs/RMGR_SPEC.md` §5.8/§8.8). */
export const REMIX_2_0_1_TOGGLE_COUNT = 531;

/** `SRAM.REVISION` (`kind 2` index 0) for `SmashRemix2.0.0` (`docs/RMGR_SPEC.md` §5.8/§8.8). */
export const REMIX_2_0_0_SRAM_REVISION = 0x00f5;

/** Expected `kind 0` element count on `SmashRemix2.0.0` (`docs/RMGR_SPEC.md` §5.8/§8.8). */
export const REMIX_2_0_0_TOGGLE_COUNT = 525;

/** `SRAM.REVISION` (`kind 2` index 0) for `SmashRemix1.5.2` (`docs/RMGR_SPEC.md` §5.8/§8.8). */
export const REMIX_1_5_2_SRAM_REVISION = 0x00c2;

/** Expected `kind 0` element count on `SmashRemix1.5.2` (`docs/RMGR_SPEC.md` §5.8/§8.8). */
export const REMIX_1_5_2_TOGGLE_COUNT = 464;

const CSS_DEBUG_MENU_ITEM_COUNT = 19;
const CSS_DEBUG_MENU_MIN_ELEMENTS = CSS_DEBUG_MENU_ITEM_COUNT * 4;
const MODE_GLOBALS_MIN_ELEMENTS = 22;

/**
 * Named 0-based `RemixSettings` `kind 0` toggle indices for `SmashRemix2.0.1`
 * (`totalCount === 531`, `sramRevision === 0x00F7`; `docs/RMGR_SPEC.md` §8.8).
 *
 * Covers Remix Settings (`0..31`), Gameplay Settings (`32..62`), Music header
 * (`63..70`), Stage header (`364..372`), and Pokémon Settings (`517..530`).
 */
export const REMIX_2_0_1_TOGGLE_INDEX = {
  // Remix Settings (0..31)
  skipResultsScreen: 0,
  holdToPause: 1,
  cssPanelMenu: 2,
  colorOverlays: 3,
  cinematicEntry: 4,
  flashOnZCancel: 5,
  fpsDisplay: 6,
  modelDisplay: 7,
  specialModelDisplay: 8,
  advancedHurtboxDisplay: 9,
  holdToExitTraining: 10,
  improvedComboMeter: 11,
  techChaseComboMeter: 12,
  comboMeter: 13,
  oneVsOneComboMeterSwap: 14,
  neutralSpawns: 15,
  saltyRunback: 16,
  widescreen: 17,
  stereoFixForHitSfx: 18,
  randomSelect: 19,
  disableHud: 20,
  disableAntiAliasing: 21,
  alwaysShowFullResults: 22,
  skipStartCheer: 23,
  defaultCpuLevelVs: 24,
  jigglypuffSingGfxAnims: 25,
  lSelectsRandomCharacter: 26,
  dpadCssCursorControl: 27,
  pkThunderReflectCrashFix: 28,
  flashGuard: 29,
  screenshake: 30,
  blastZoneGfx: 31,

  // Gameplay Settings (32..62) — same order as MatchSettings 0x24..0x42
  hitstun: 32,
  hitlag: 33,
  di: 34,
  japaneseSounds: 35,
  japaneseStunSleep: 36,
  momentumSlide: 37,
  shieldStun: 38,
  zCancel: 39,
  punishFailedZCancel: 40,
  improvedAI: 41,
  tripping: 42,
  rage: 43,
  footstoolJumping: 44,
  airDodging: 45,
  jabLocking: 46,
  edgeCJumping: 47,
  perfectShielding: 48,
  parrying: 49,
  spotDodging: 50,
  fastFallAerials: 51,
  ledgeTrumping: 52,
  wallTeching: 53,
  chargeSmashes: 54,
  itemContainers: 55,
  gameSpeed: 56,
  specialZoom: 57,
  blastzoneWarp: 58,
  singleButtonMode: 59,
  allItemsRDropAerial: 60,
  moveStaling: 61,
  stopwatchItem: 62,

  // Music Settings header (63..70)
  playMusic: 63,
  randomMusic: 64,
  saltyRunbackPreservesSong: 65,
  menuMusic: 66,
  musicTitleAtMatchStart: 67,
  bgmVolume: 68,
  sfxVolume: 69,
  loadMusicProfile: 70,

  // Stage Settings header (364..372) — 364..371 match MatchSettings 0x43..0x4A
  stageSelectLayout: 364,
  hazardMode: 365,
  whispyMode: 366,
  saffronPokemonRate: 367,
  pokemonAnnouncer: 368,
  dragonKingHUD: 369,
  cameraMode: 370,
  yoshiIslandCloudAnims: 371,
  loadStageProfile: 372,

  // Pokémon Settings (517..530)
  pokemonSfx: 517,
  onix: 518,
  snorlax: 519,
  goldeen: 520,
  meowth: 521,
  charizard: 522,
  beedrill: 523,
  blastoise: 524,
  chansey: 525,
  starmie: 526,
  hitmonlee: 527,
  koffing: 528,
  clefairy: 529,
  mew: 530,
} as const;

export type Remix201ToggleKey = keyof typeof REMIX_2_0_1_TOGGLE_INDEX;

/**
 * Looks up a single per-port value from `RemixSettings` `kind 1`
 * (VS character-select debug menu overrides, item-major `item * 4 + port`;
 * `docs/RMGR_SPEC.md` §5.8). Returns `undefined` if `cssDebugMenu` is absent
 * or `item`/`port` is out of range.
 */
export function getRemixCssDebugMenuValue(
  remixSettings: RemixSettingsData | null | undefined,
  item: RemixCssDebugMenuItem | number,
  port: PortIndex,
): number | undefined {
  const arr = remixSettings?.cssDebugMenu;
  if (!arr) return undefined;
  if (
    !Number.isInteger(item) ||
    item < 0 ||
    !Number.isInteger(port) ||
    port < 0 ||
    port > 3
  ) {
    return undefined;
  }
  return arr[item * 4 + port];
}

function readPortValues(arr: readonly number[], item: number): PortValues {
  const base = item * 4;
  return [arr[base]!, arr[base + 1]!, arr[base + 2]!, arr[base + 3]!];
}

/**
 * Returns `RemixSettings` `kind 1` as a typed `RemixCssDebugMenu` object with
 * all 19 named `[P1, P2, P3, P4]` per-port override tuples (`docs/RMGR_SPEC.md`
 * §5.8). Returns `null` if `cssDebugMenu` is missing or has fewer than 76
 * elements.
 */
export function getRemixCssDebugMenu(
  remixSettings: RemixSettingsData | null | undefined,
): RemixCssDebugMenu | null {
  const arr = remixSettings?.cssDebugMenu;
  if (!arr || arr.length < CSS_DEBUG_MENU_MIN_ELEMENTS) {
    return null;
  }
  return {
    shield: readPortValues(arr, RemixCssDebugMenuItem.Shield),
    playerTag: readPortValues(arr, RemixCssDebugMenuItem.PlayerTag),
    visibility: readPortValues(arr, RemixCssDebugMenuItem.Visibility),
    skeleton: readPortValues(arr, RemixCssDebugMenuItem.Skeleton),
    modelDisplay: readPortValues(arr, RemixCssDebugMenuItem.ModelDisplay),
    inputDisplay: readPortValues(arr, RemixCssDebugMenuItem.InputDisplay),
    size: readPortValues(arr, RemixCssDebugMenuItem.Size),
    stockMode: readPortValues(arr, RemixCssDebugMenuItem.StockMode),
    knockback: readPortValues(arr, RemixCssDebugMenuItem.Knockback),
    inputDelay: readPortValues(arr, RemixCssDebugMenuItem.InputDelay),
    handicap: readPortValues(arr, RemixCssDebugMenuItem.Handicap),
    startWith: readPortValues(arr, RemixCssDebugMenuItem.StartWith),
    tauntItem: readPortValues(arr, RemixCssDebugMenuItem.TauntItem),
    tauntButton: readPortValues(arr, RemixCssDebugMenuItem.TauntButton),
    kirbyHat: readPortValues(arr, RemixCssDebugMenuItem.KirbyHat),
    dpadFunctions: readPortValues(arr, RemixCssDebugMenuItem.DpadFunctions),
    dpadControl: readPortValues(arr, RemixCssDebugMenuItem.DpadControl),
    damage: readPortValues(arr, RemixCssDebugMenuItem.Damage),
    poisonDmg: readPortValues(arr, RemixCssDebugMenuItem.PoisonDmg),
  };
}

/**
 * Returns `RemixSettings` `kind 2` as a typed `RemixModeGlobals` object
 * (`docs/RMGR_SPEC.md` §5.8), including both raw `staminaTotalHp` (`HP - 1`)
 * and human-readable `staminaHp` (`staminaTotalHp + 1`). Returns `null` if
 * `modeGlobals` is missing or has fewer than 22 elements.
 */
export function getRemixModeGlobals(
  remixSettings: RemixSettingsData | null | undefined,
): RemixModeGlobals | null {
  const g = remixSettings?.modeGlobals;
  if (!g || g.length < MODE_GLOBALS_MIN_ELEMENTS) {
    return null;
  }
  const staminaTotalHp = g[RemixModeGlobalIndex.StaminaTotalHp]!;
  return {
    sramRevision: g[RemixModeGlobalIndex.SramRevision]!,
    vsModeFlag: g[RemixModeGlobalIndex.VsModeFlag]!,
    twelveCbFlag: g[RemixModeGlobalIndex.TwelveCbFlag]!,
    kothTime: g[RemixModeGlobalIndex.KothTime]!,
    kothTeams: g[RemixModeGlobalIndex.KothTeams]!,
    staminaTotalHp,
    staminaHp: staminaTotalHp + 1,
    stockModeStockCount: [
      g[RemixModeGlobalIndex.StockModeStockCountP1]!,
      g[RemixModeGlobalIndex.StockModeStockCountP2]!,
      g[RemixModeGlobalIndex.StockModeStockCountP3]!,
      g[RemixModeGlobalIndex.StockModeStockCountP4]!,
    ],
    stockModePreviousStockCount: [
      g[RemixModeGlobalIndex.StockModePreviousStockCountP1]!,
      g[RemixModeGlobalIndex.StockModePreviousStockCountP2]!,
      g[RemixModeGlobalIndex.StockModePreviousStockCountP3]!,
      g[RemixModeGlobalIndex.StockModePreviousStockCountP4]!,
    ],
    tagTeamStocks: g[RemixModeGlobalIndex.TagTeamStocks]!,
    smashketballType: g[RemixModeGlobalIndex.SmashketballType]!,
    smashketballSpawnGolden: g[RemixModeGlobalIndex.SmashketballSpawnGolden]!,
    smashketballWinningScore: g[RemixModeGlobalIndex.SmashketballWinningScore]!,
    tugOfWarStocks: g[RemixModeGlobalIndex.TugOfWarStocks]!,
    tugOfWarTeams: g[RemixModeGlobalIndex.TugOfWarTeams]!,
    tugOfWarIs1v1: g[RemixModeGlobalIndex.TugOfWarIs1v1]!,
    isSaltyRunback: g[RemixModeGlobalIndex.IsSaltyRunback]!,
  };
}

/**
 * Looks up a named `SmashRemix2.0.1` `kind 0` toggle value by key
 * (`REMIX_2_0_1_TOGGLE_INDEX`, `docs/RMGR_SPEC.md` §8.8).
 *
 * Accepts either a full `Replay` (also verifying `header.goodName ===
 * "SmashRemix2.0.1"`) or a `RemixSettingsData` directly. Strictly requires
 * `toggles` to be non-null with length `REMIX_2_0_1_TOGGLE_COUNT` (`531`) AND
 * `modeGlobals` to be present with `modeGlobals[0] ===
 * REMIX_2_0_1_SRAM_REVISION` (`0x00F7`); otherwise returns `undefined`.
 */
export function getRemix201Toggle(
  source: Replay | RemixSettingsData | null | undefined,
  key: Remix201ToggleKey,
): number | undefined {
  if (!source) return undefined;
  let rs: RemixSettingsData | null | undefined;
  if ("header" in source) {
    if (source.header.goodName !== GoodName.SmashRemix2_0_1) {
      return undefined;
    }
    rs = source.remixSettings;
  } else {
    rs = source;
  }
  if (!rs?.toggles || rs.toggles.length !== REMIX_2_0_1_TOGGLE_COUNT) {
    return undefined;
  }
  if (
    !rs.modeGlobals ||
    rs.modeGlobals.length === 0 ||
    rs.modeGlobals[RemixModeGlobalIndex.SramRevision] !==
      REMIX_2_0_1_SRAM_REVISION
  ) {
    return undefined;
  }
  return rs.toggles[REMIX_2_0_1_TOGGLE_INDEX[key]];
}
