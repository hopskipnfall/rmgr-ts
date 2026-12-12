import { SMASH_64_FAMILY } from "../src/constants.js";
import type {
  Frame,
  ItemUpdate,
  MatchEnd,
  MatchResult,
  MatchSettings,
  MatchStart,
  PauseFrame,
  PauseSpan,
  PausedFrame,
  PortIndex,
  RemixGameplaySettings,
  RemixStageSettings,
  SerializableReplay,
} from "../src/types.js";

export function makeGameplaySettings(
  overrides: Partial<RemixGameplaySettings> = {},
): RemixGameplaySettings {
  return {
    hitstun: 0,
    hitlag: 0,
    di: 0,
    japaneseSounds: 0,
    japaneseStunSleep: 0,
    momentumSlide: 0,
    shieldStun: 0,
    zCancel: 0,
    punishFailedZCancel: 0,
    improvedAI: 0,
    tripping: 0,
    rage: 0,
    footstoolJumping: 0,
    airDodging: 0,
    jabLocking: 0,
    edgeCJumping: 0,
    perfectShielding: 0,
    parrying: 0,
    spotDodging: 0,
    fastFallAerials: 0,
    ledgeTrumping: 0,
    wallTeching: 0,
    chargeSmashes: 0,
    itemContainers: 0,
    gameSpeed: 0,
    specialZoom: 0,
    blastzoneWarp: 0,
    singleButtonMode: 0,
    allItemsRDropAerial: 0,
    moveStaling: 0,
    stopwatchItem: 0,
    ...overrides,
  };
}

export function makeStageSettings(
  overrides: Partial<RemixStageSettings> = {},
): RemixStageSettings {
  return {
    stageSelectLayout: 0,
    hazardMode: 0,
    whispyMode: 0,
    saffronPokemonRate: 0,
    pokemonAnnouncer: 0,
    dragonKingHUD: 0,
    cameraMode: 0,
    yoshiIslandCloudAnims: 0,
    ...overrides,
  };
}

export function makeMatchStart(
  overrides: Partial<MatchStart> = {},
): MatchStart {
  return {
    playerNames: ["Alice", "Bob", "", ""],
    slotType: ["human", "human", "empty", "empty"],
    ...overrides,
  };
}

export function makeMatchSettings(
  overrides: Partial<MatchSettings> = {},
): MatchSettings {
  return {
    stageId: 0x10,
    gameType: 2,
    stockCountSetting: 2,
    timeLimitMinutes: 100,
    damageRatio: 100,
    itemFrequency: 0,
    teamsEnabled: false,
    handicapMode: "off",
    characterId: [0x0b, 0x01, 0, 0], // Ness, Fox
    costumeId: [0, 0, 0, 0],
    teamColor: [0, 0, 0, 0],
    portTeam: [0, 0, 0, 0],
    portHandicap: [0, 0, 0, 0],
    portCpuLevel: [0, 0, 0, 0],
    rngSeed: 0,
    gameplaySettings: makeGameplaySettings(),
    stageSettings: makeStageSettings(),
    teamAttack: false,
    sceneSeed: 0,
    sceneSeedValid: false,
    sceneSeedDraws: 0,
    sceneSeedPrev: 0,
    ...overrides,
  };
}

export function makeItemUpdate(
  overrides: Partial<ItemUpdate> = {},
): ItemUpdate {
  return {
    frame: 0,
    objectAddress: 0x80100000,
    linkId: 5, // Weapon
    kind: 0x00, // WPKind.Fireball
    positionX: 0,
    positionY: 0,
    positionZ: 0,
    scaleX: 1,
    scaleY: 1,
    ...overrides,
  };
}

export function makeFrame(
  frameNumber: number,
  ports: readonly PortIndex[] = [0, 1],
  items: readonly ItemUpdate[] = [],
  hazardFlags = 0,
  familyRecognized = true,
): Frame {
  const entry: { -readonly [K in PortIndex]?: Frame["ports"][K] } = {};
  for (const port of ports) {
    entry[port] = {
      input: { frame: frameNumber, port, buttons: 0, stickX: 0, stickY: 0 },
      ...(familyRecognized
        ? {
            state: {
              frame: frameNumber,
              port,
              characterId: port === 0 ? 0x0b : 0x01,
              actionStateId: 0x00a,
              positionX: 0,
              positionY: 0,
              facingDirection: 1 as const,
              velocityX: 0,
              velocityY: 0,
              damagePercent: 0,
              stocksRemaining: 2,
              jumpsRemaining: 0,
              grounded: true,
              hurtboxState: 1,
              hitstunCounter: 0,
              actionFrameCounter: Math.max(0, frameNumber),
              comboHitCount: 0,
              comboDamage: 0,
              scaleX: 1,
              scaleY: 1,
              characterSpecific: 0,
              shieldHealth: 0,
              specialHitStatus: 1,
              knockbackResist: 0,
            },
          }
        : {}),
    };
  }
  return {
    frame: frameNumber,
    ports: entry,
    items,
    hazardFlags,
  };
}

export function makePauseFrame(
  overrides: Partial<PauseFrame> = {},
): PauseFrame {
  return {
    frame: 0,
    pauseIndex: 0,
    port: 0,
    buttons: 0,
    stickX: 0,
    stickY: 0,
    pausingPort: 0,
    ...overrides,
  };
}

export function makePausedFrame(
  afterFrame: number,
  pauseIndex: number,
  pausingPort: PortIndex = 0,
  portOverrides: Partial<Record<PortIndex, Partial<PauseFrame>>> = {},
): PausedFrame {
  const ports: { -readonly [K in PortIndex]?: PauseFrame } = {};
  for (const port of [0, 1, 2, 3] as const) {
    ports[port] = makePauseFrame({
      frame: afterFrame,
      pauseIndex,
      port,
      pausingPort,
      ...portOverrides[port],
    });
  }
  return {
    frame: afterFrame,
    pauseIndex,
    pausingPort,
    ports,
  };
}

export function makePauseSpan(
  afterFrame: number,
  frameCount: number,
  pausingPort: PortIndex = 0,
): PauseSpan {
  const frames: PausedFrame[] = [];
  for (let i = 0; i < frameCount; i++) {
    frames.push(makePausedFrame(afterFrame, i, pausingPort));
  }
  return { afterFrame, pausingPort, frames };
}

export function makeMatchEnd(overrides: Partial<MatchEnd> = {}): MatchEnd {
  return {
    finalFrame: 2,
    endReason: "normal",
    ...overrides,
  };
}

export function makeMatchResult(
  overrides: Partial<MatchResult> = {},
): MatchResult {
  return {
    placements: [1, -1, -1, -1],
    ...overrides,
  };
}

export const TEST_FILE_ID = "123e4567-e89b-42d3-a456-426614174000";

export function makeReplay(
  overrides: Partial<SerializableReplay> = {},
): SerializableReplay {
  return {
    gameFamily: SMASH_64_FAMILY,
    goodName: "SmashRemix2.0.1",
    clientName: "RMG-K v0.9.16",
    recordedAtEpochMillis: 1_766_000_000_000,
    fileId: TEST_FILE_ID,
    matchStart: makeMatchStart(),
    matchSettings: makeMatchSettings(),
    frames: [makeFrame(0), makeFrame(1), makeFrame(2)],
    matchEnd: makeMatchEnd(),
    matchResult: makeMatchResult(),
    ...overrides,
  };
}

/** A core-only (unrecognized game) replay - no gameFamily/matchSettings/matchResult, and frames only ever carry `input`. */
export function makeCoreOnlyReplay(
  overrides: Partial<SerializableReplay> = {},
): SerializableReplay {
  return {
    goodName: "SomeOtherGame",
    clientName: "RMG-K v0.9.16",
    recordedAtEpochMillis: 1_766_000_000_000,
    fileId: TEST_FILE_ID,
    matchStart: makeMatchStart(),
    frames: [
      makeFrame(0, [0, 1], [], 0, false),
      makeFrame(1, [0, 1], [], 0, false),
      makeFrame(2, [0, 1], [], 0, false),
    ],
    matchEnd: makeMatchEnd(),
    ...overrides,
  };
}
