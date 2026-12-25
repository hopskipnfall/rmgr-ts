import { describe, expect, it } from "vitest";
import {
  BACKUP_ERROR_HALF_STICK_RANGE,
  FORMAT_VERSION,
  RemixModeGlobalIndex,
  RemixSettingsCaptureSource,
  RemixSettingsKind,
  SMASH_64_FAMILY,
  SMASH_64_FAMILY_VERSION,
  SaveDataKind,
  SaveSource,
} from "../src/constants.js";
import { CharacterId, GoodName, StageId } from "../src/lookups.js";
import {
  REMIX_2_0_1_SRAM_REVISION,
  REMIX_2_0_1_TOGGLE_COUNT,
  REMIX_2_0_1_TOGGLE_INDEX,
} from "../src/remixSettings.js";
import {
  ReplayabilityReasonCode,
  ReplayabilityReasonTier,
  ReplayabilityStatus,
  assessEmulatorReplayability,
} from "../src/replayability.js";
import type {
  Frame,
  MatchSettings,
  PauseSpan,
  PortIndex,
  RemixSettingsData,
  Replay,
  SessionSettings,
} from "../src/types.js";
import { makeMatchSettings } from "./fixtures.js";

function stepLcg(seed: number, draws: number): number {
  let s = seed >>> 0;
  for (let i = 0; i < draws; i++) {
    s = (Math.imul(s, 214013) + 2531011) >>> 0;
  }
  return s | 0;
}

function makeRemixSettings(
  overrides: Partial<RemixSettingsData> = {},
): RemixSettingsData {
  const toggles = new Array<number>(REMIX_2_0_1_TOGGLE_COUNT).fill(0);
  const cssDebugMenu = new Array<number>(76).fill(0);
  const modeGlobals = new Array<number>(22).fill(0);
  modeGlobals[RemixModeGlobalIndex.SramRevision] = REMIX_2_0_1_SRAM_REVISION;
  modeGlobals[RemixModeGlobalIndex.KothTime] = 30;
  modeGlobals[RemixModeGlobalIndex.StaminaTotalHp] = 199;
  modeGlobals[RemixModeGlobalIndex.StockModeStockCountP1] = 0xff;
  modeGlobals[RemixModeGlobalIndex.StockModeStockCountP2] = 0xff;
  modeGlobals[RemixModeGlobalIndex.StockModeStockCountP3] = 0xff;
  modeGlobals[RemixModeGlobalIndex.StockModeStockCountP4] = 0xff;
  modeGlobals[RemixModeGlobalIndex.StockModePreviousStockCountP1] = 0xff;
  modeGlobals[RemixModeGlobalIndex.StockModePreviousStockCountP2] = 0xff;
  modeGlobals[RemixModeGlobalIndex.StockModePreviousStockCountP3] = 0xff;
  modeGlobals[RemixModeGlobalIndex.StockModePreviousStockCountP4] = 0xff;
  modeGlobals[RemixModeGlobalIndex.TagTeamStocks] = 3;
  modeGlobals[RemixModeGlobalIndex.SmashketballWinningScore] = 10;
  modeGlobals[RemixModeGlobalIndex.TugOfWarStocks] = 3;
  return {
    toggles,
    togglesCaptureSource: RemixSettingsCaptureSource.SceneSwitch,
    cssDebugMenu,
    cssDebugMenuCaptureSource: RemixSettingsCaptureSource.SceneSwitch,
    modeGlobals,
    modeGlobalsCaptureSource: RemixSettingsCaptureSource.SceneSwitch,
    malformedKinds: [],
    ...overrides,
  };
}

function makeFrame(frame: number): Frame {
  return {
    frame,
    ports: {
      0: { input: { frame, port: 0, buttons: 0, stickX: 0, stickY: 0 } },
      1: { input: { frame, port: 1, buttons: 0, stickX: 0, stickY: 0 } },
    },
  };
}

function makeFrames(count: number): Frame[] {
  return Array.from({ length: count }, (_, i) => makeFrame(i));
}

function makePauseSpan(
  afterFrame: number,
  length: number,
  pausingPort: PortIndex = 0,
): PauseSpan {
  return {
    afterFrame,
    pausingPort,
    frames: Array.from({ length }, (_, pauseIndex) => ({
      frame: afterFrame,
      pauseIndex,
      pausingPort,
      ports: {
        0: {
          frame: afterFrame,
          pauseIndex,
          port: 0,
          buttons: 0,
          stickX: 0,
          stickY: 0,
          pausingPort,
        },
        1: {
          frame: afterFrame,
          pauseIndex,
          port: 1,
          buttons: 0,
          stickX: 0,
          stickY: 0,
          pausingPort,
        },
        2: {
          frame: afterFrame,
          pauseIndex,
          port: 2,
          buttons: 0,
          stickX: 0,
          stickY: 0,
          pausingPort,
        },
        3: {
          frame: afterFrame,
          pauseIndex,
          port: 3,
          buttons: 0,
          stickX: 0,
          stickY: 0,
          pausingPort,
        },
      },
    })),
  };
}

function makeSessionSettings(
  overrides: Partial<SessionSettings> = {},
): SessionSettings {
  return {
    countPerOp: 2,
    countPerOpDenomPot: 0,
    siDmaDuration: 2304,
    expansionPak: true,
    saveType: 2,
    randomizeInterrupt: false,
    saveSource: SaveSource.Blank,
    gfxPlugin: "mupen64plus-video-GLideN64",
    rspPlugin: "mupen64plus-rsp-hle",
    frameBufferEmulation: 1,
    ...overrides,
  };
}

function makeReplayableVanilla(overrides: Partial<Replay> = {}): Replay {
  const sceneSeed = 123456789;
  const draws = 3;
  const rngSeed = stepLcg(sceneSeed, draws);
  const matchSettings: MatchSettings = {
    ...makeMatchSettings(),
    stageId: StageId.DreamLand,
    gameType: 2,
    itemFrequency: 0,
    teamsEnabled: false,
    handicapMode: "off",
    characterId: [CharacterId.Fox, CharacterId.Pikachu, 0x1c, 0x1c],
    portHandicap: [9, 9, 0, 0],
    portCpuLevel: [3, 3, 0, 0],
    rngSeed,
    teamAttack: false,
    sceneSeed,
    sceneSeedValid: true,
    sceneSeedDraws: draws,
    sceneSeedPrev: sceneSeed,
    sceneFrameCounter: 0,
    itemToggles: 0xffffffffn,
    backupErrorFlags: 0,
  };

  return {
    header: {
      version: FORMAT_VERSION,
      fileId: "11111111-2222-4333-8444-555555555555",
      familyVersion: SMASH_64_FAMILY_VERSION,
      gameFamily: SMASH_64_FAMILY,
      goodName: GoodName.SuperSmashBros_J,
      clientName: "RMG-K v0.9.16",
      recordedAtEpochMillis: 1_700_000_000_000,
      uncompressedLength: 1000,
      compressedLength: 500,
    },
    matchStart: {
      playerNames: ["Alice", "Bob", "", ""],
      slotType: ["human", "human", "empty", "empty"],
    },
    sessionSettings: makeSessionSettings(),
    cheatCodes: [],
    hasCheatCodeData: true,
    saveData: [],
    hasSaveData: true,
    malformedSaveDataKinds: [],
    matchSettings,
    remixSettings: null,
    hasRemixSettings: true,
    frames: makeFrames(5),
    countdownFrames: [],
    pauses: [],
    hasPauseData: true,
    hasItemHolderData: true,
    matchEnd: { finalFrame: 4, endReason: "normal" },
    matchResult: { placements: [2, 0, -1, -1] },
    ...overrides,
  };
}

function makeReplayableRemix(overrides: Partial<Replay> = {}): Replay {
  const base = makeReplayableVanilla();
  return {
    ...base,
    header: {
      ...base.header,
      goodName: GoodName.SmashRemix2_0_1,
    },
    matchSettings: {
      ...base.matchSettings!,
      gameType: 3, // Timed Stock (Smash Remix default)
      sceneFrameCounter: 1639,
    },
    remixSettings: makeRemixSettings(),
    hasRemixSettings: true,
    ...overrides,
  };
}

describe("assessEmulatorReplayability", () => {
  describe("REPLAYABLE verified configurations", () => {
    it("accepts a verified vanilla J 2P Stock Dream Land fv7 replay", () => {
      const report = assessEmulatorReplayability(makeReplayableVanilla());
      expect(report.status).toBe(ReplayabilityStatus.Replayable);
      expect(report.reasons).toEqual([]);
    });

    it("accepts a verified vanilla NA Timed Stock replay with frame-0 unlock cheats and exact RMG-K clientName", () => {
      const base = makeReplayableVanilla();
      const report = assessEmulatorReplayability({
        ...base,
        header: {
          ...base.header,
          goodName: GoodName.SuperSmashBros_U,
          clientName: "RMG-K",
        },
        matchSettings: {
          ...base.matchSettings!,
          gameType: 3,
        },
        cheatCodes: [
          { frame: 0, cheatIndex: 0, address: 0x800a4937, value: 0x00ff },
        ],
        hasCheatCodeData: true,
        countdownFrames: [makeFrame(-2), makeFrame(-1)],
        pauses: [makePauseSpan(2, 3)],
      });
      expect(report.status).toBe(ReplayabilityStatus.Replayable);
      expect(report.reasons).toEqual([]);
    });

    it("accepts a verified Smash Remix 2.0.1 Timed Stock replay with complete scene-switch RemixSettings", () => {
      const report = assessEmulatorReplayability(makeReplayableRemix());
      expect(report.status).toBe(ReplayabilityStatus.Replayable);
      expect(report.reasons).toEqual([]);
    });

    it("accepts a replay with Own saveSource when matching non-empty frame-0 SRAM SaveData is embedded", () => {
      const base = makeReplayableVanilla();
      const report = assessEmulatorReplayability({
        ...base,
        sessionSettings: makeSessionSettings({ saveSource: SaveSource.Own }),
        saveData: [
          {
            frame: 0,
            kind: SaveDataKind.Sram,
            data: new Uint8Array(32),
          },
        ],
      });
      expect(report.status).toBe(ReplayabilityStatus.Replayable);
      expect(report.reasons).toEqual([]);
    });

    it("accepts a countdown-aborted replay with contiguous countdown frames ending at -1", () => {
      const base = makeReplayableVanilla();
      const report = assessEmulatorReplayability({
        ...base,
        frames: [],
        countdownFrames: [makeFrame(-2), makeFrame(-1)],
        matchEnd: { finalFrame: -1, endReason: "aborted" },
      });
      expect(report.status).toBe(ReplayabilityStatus.Replayable);
    });
  });

  describe("UNSUPPORTED configurations", () => {
    it("flags non-smash64 gameFamily, unrecognized ROMs, missing MatchSettings, and zero seated ports", () => {
      const base = makeReplayableVanilla();
      const report = assessEmulatorReplayability({
        ...base,
        header: {
          ...base.header,
          gameFamily: "",
          goodName: "Mario Kart 64 (U) [!]",
        },
        matchStart: {
          playerNames: ["", "", "", ""],
          slotType: ["empty", "empty", "empty", "empty"],
        },
        matchSettings: null,
      });
      expect(report.status).toBe(ReplayabilityStatus.Unsupported);
      expect(report.reasons.map((r) => r.code)).toEqual(
        expect.arrayContaining([
          ReplayabilityReasonCode.NotSmash64Family,
          ReplayabilityReasonCode.UnrecognizedRom,
          ReplayabilityReasonCode.NoSeatedPorts,
          ReplayabilityReasonCode.MissingMatchSettings,
        ]),
      );
    });

    it("flags pre-raw-input familyVersions (< 6) and missing sceneSeed / pauseData", () => {
      const base = makeReplayableVanilla();
      const report = assessEmulatorReplayability({
        ...base,
        header: { ...base.header, familyVersion: 2 },
        hasPauseData: false,
        matchSettings: {
          ...base.matchSettings!,
          sceneSeed: undefined,
          sceneSeedValid: undefined,
          sceneSeedDraws: undefined,
          sceneSeedPrev: undefined,
        },
      });
      expect(report.status).toBe(ReplayabilityStatus.Unsupported);
      expect(report.reasons.map((r) => r.code)).toEqual(
        expect.arrayContaining([
          ReplayabilityReasonCode.NonRawInputs,
          ReplayabilityReasonCode.MissingPauseData,
          ReplayabilityReasonCode.MissingSceneSeed,
        ]),
      );
    });

    it("flags invalid sceneSeed, missing rngSeed/draws, LCG mismatch, and invalid draw counts while allowing 0 draws on Match 1", () => {
      const base = makeReplayableVanilla();
      const badValid = assessEmulatorReplayability({
        ...base,
        matchSettings: { ...base.matchSettings!, sceneSeedValid: false },
      });
      expect(badValid.status).toBe(ReplayabilityStatus.Unsupported);
      expect(badValid.reasons.map((r) => r.code)).toContain(
        ReplayabilityReasonCode.InvalidSceneSeed,
      );

      const missingDraws = assessEmulatorReplayability({
        ...base,
        matchSettings: { ...base.matchSettings!, sceneSeedDraws: undefined },
      });
      expect(missingDraws.reasons.map((r) => r.code)).toContain(
        ReplayabilityReasonCode.InvalidSceneSeed,
      );

      const badLcg = assessEmulatorReplayability({
        ...base,
        matchSettings: {
          ...base.matchSettings!,
          rngSeed: base.matchSettings!.rngSeed! ^ 1,
        },
      });
      expect(badLcg.status).toBe(ReplayabilityStatus.Unsupported);
      expect(badLcg.reasons.map((r) => r.code)).toContain(
        ReplayabilityReasonCode.SceneSeedLcgMismatch,
      );

      // Defensive checks on hand-constructed non-u16 draw counts (must not hang or pass)
      for (const badDraws of [-1, 1e12, Number.NaN, 1.5]) {
        const res = assessEmulatorReplayability({
          ...base,
          matchSettings: {
            ...base.matchSettings!,
            sceneSeedDraws: badDraws,
          },
        });
        expect(res.status).toBe(ReplayabilityStatus.Unsupported);
        expect(res.reasons.map((r) => r.code)).toContain(
          ReplayabilityReasonCode.SceneSeedLcgMismatch,
        );
      }

      // Match 1 opens on the 0x16 switch before stage init runs, so draws === 0 is valid.
      const match1 = assessEmulatorReplayability({
        ...base,
        matchSettings: {
          ...base.matchSettings!,
          stageId: StageId.DreamLand,
          sceneSeed: 1,
          sceneSeedPrev: 1,
          sceneSeedDraws: 0,
          rngSeed: 1,
        },
      });
      expect(match1.status).toBe(ReplayabilityStatus.Replayable);
    });

    it("guards against NaN header.familyVersion and header.version", () => {
      const base = makeReplayableVanilla();
      const report = assessEmulatorReplayability({
        ...base,
        header: {
          ...base.header,
          version: Number.NaN,
          familyVersion: Number.NaN,
        },
      });
      expect(report.status).toBe(ReplayabilityStatus.Unsupported);
      expect(report.reasons.map((r) => r.code)).toEqual(
        expect.arrayContaining([
          ReplayabilityReasonCode.NonRawInputs,
          ReplayabilityReasonCode.MissingSceneSeed,
          ReplayabilityReasonCode.NewerFormatVersion,
        ]),
      );
    });

    it("flags missing SessionSettings, randomized interrupts, malformed SaveData, missing itemToggles/teamAttack/cpuLevel", () => {
      const base = makeReplayableVanilla();
      const missingSs = assessEmulatorReplayability({
        ...base,
        sessionSettings: null,
      });
      expect(missingSs.status).toBe(ReplayabilityStatus.Unsupported);
      expect(missingSs.reasons.map((r) => r.code)).toContain(
        ReplayabilityReasonCode.MissingSessionSettings,
      );

      const multi = assessEmulatorReplayability({
        ...base,
        matchStart: {
          playerNames: ["A", "CPU", "", ""],
          slotType: ["human", "cpu", "empty", "empty"],
        },
        sessionSettings: makeSessionSettings({ randomizeInterrupt: true }),
        malformedSaveDataKinds: [SaveDataKind.Sram],
        matchSettings: {
          ...base.matchSettings!,
          itemFrequency: 2,
          itemToggles: undefined,
          teamsEnabled: true,
          teamAttack: undefined,
          portCpuLevel: [0, 0, 0, 0],
        },
      });
      expect(multi.status).toBe(ReplayabilityStatus.Unsupported);
      expect(multi.reasons.map((r) => r.code)).toEqual(
        expect.arrayContaining([
          ReplayabilityReasonCode.RandomizedInterrupts,
          ReplayabilityReasonCode.MalformedSaveData,
          ReplayabilityReasonCode.MissingItemToggles,
          ReplayabilityReasonCode.UnverifiedItemsEnabled,
          ReplayabilityReasonCode.MissingTeamAttack,
          ReplayabilityReasonCode.MissingCpuLevel,
        ]),
      );
    });

    it("flags Smash Remix King of the Hill, 12-Character Battle, Tag Team, and Salty Runback as UNSUPPORTED", () => {
      for (const [label, patch] of [
        [
          "KOTH",
          (g: number[]) => {
            g[RemixModeGlobalIndex.VsModeFlag] = 3;
          },
        ],
        [
          "12CB",
          (g: number[]) => {
            g[RemixModeGlobalIndex.VsModeFlag] = 1;
            g[RemixModeGlobalIndex.TwelveCbFlag] = 1;
          },
        ],
        [
          "Tag Team",
          (g: number[]) => {
            g[RemixModeGlobalIndex.VsModeFlag] = 2;
          },
        ],
        [
          "Salty Runback",
          (g: number[]) => {
            g[RemixModeGlobalIndex.IsSaltyRunback] = 1;
          },
        ],
      ] as const) {
        const rs = makeRemixSettings();
        const globals = [...rs.modeGlobals!];
        patch(globals);
        const report = assessEmulatorReplayability(
          makeReplayableRemix({
            remixSettings: { ...rs, modeGlobals: globals },
          }),
        );
        expect(report.status, label).toBe(ReplayabilityStatus.Unsupported);
        expect(
          report.reasons.map((r) => r.code),
          label,
        ).toContain(ReplayabilityReasonCode.UnsupportedRemixMode);
      }
    });

    it("validates each RemixSettings kind independently and flags fallback/malformed/missing tables", () => {
      const rs = makeRemixSettings({
        toggles: null,
        togglesCaptureSource: RemixSettingsCaptureSource.FileOpenFallback,
        cssDebugMenu: null,
        cssDebugMenuCaptureSource: null,
        malformedKinds: [RemixSettingsKind.CssDebugMenu],
      });
      const globals = [...rs.modeGlobals!];
      globals[RemixModeGlobalIndex.VsModeFlag] = 3; // KOTH
      const report = assessEmulatorReplayability(
        makeReplayableRemix({
          remixSettings: { ...rs, modeGlobals: globals },
        }),
      );
      expect(report.status).toBe(ReplayabilityStatus.Unsupported);
      expect(report.reasons.map((r) => r.code)).toEqual(
        expect.arrayContaining([
          ReplayabilityReasonCode.MalformedRemixSettings,
          ReplayabilityReasonCode.MissingRemixSettings,
          ReplayabilityReasonCode.RemixSettingsFallbackCapture,
          ReplayabilityReasonCode.UnsupportedRemixMode,
        ]),
      );

      const badSramRev = makeRemixSettings();
      const badGlobals = [...badSramRev.modeGlobals!];
      badGlobals[0] = 0xdead;
      const badRevReport = assessEmulatorReplayability(
        makeReplayableRemix({
          remixSettings: { ...badSramRev, modeGlobals: badGlobals },
        }),
      );
      expect(badRevReport.reasons.map((r) => r.code)).toContain(
        ReplayabilityReasonCode.MalformedRemixSettings,
      );
    });

    it("flags missing frames, ongoing gaps, invalid countdownFrames, and invalid pauses", () => {
      const base = makeReplayableVanilla();
      expect(
        assessEmulatorReplayability({
          ...base,
          frames: [],
          countdownFrames: [],
        }).reasons.map((r) => r.code),
      ).toContain(ReplayabilityReasonCode.NoFrames);

      expect(
        assessEmulatorReplayability(
          makeReplayableVanilla({
            frames: makeFrames(5).filter((f) => f.frame !== 2),
          }),
        ).reasons.map((r) => r.code),
      ).toContain(ReplayabilityReasonCode.MissingFrameData);

      // Countdown gap when finalFrame >= 0
      expect(
        assessEmulatorReplayability(
          makeReplayableVanilla({
            countdownFrames: [makeFrame(-3), makeFrame(-1)],
          }),
        ).reasons.map((r) => r.code),
      ).toContain(ReplayabilityReasonCode.MissingFrameData);

      // Countdown not ending at -1 when finalFrame >= 0
      expect(
        assessEmulatorReplayability(
          makeReplayableVanilla({
            countdownFrames: [makeFrame(-3), makeFrame(-2)],
          }),
        ).reasons.map((r) => r.code),
      ).toContain(ReplayabilityReasonCode.MissingFrameData);

      // Countdown abort with finalFrame < -1
      expect(
        assessEmulatorReplayability(
          makeReplayableVanilla({
            frames: [],
            countdownFrames: [makeFrame(-3), makeFrame(-2)],
            matchEnd: { finalFrame: -2, endReason: "aborted" },
          }),
        ).reasons.map((r) => r.code),
      ).toContain(ReplayabilityReasonCode.MissingFrameData);

      // Pause span with out-of-range afterFrame
      expect(
        assessEmulatorReplayability(
          makeReplayableVanilla({
            pauses: [makePauseSpan(99, 2)],
          }),
        ).reasons.map((r) => r.code),
      ).toContain(ReplayabilityReasonCode.MissingFrameData);

      // Pause span with pauseIndex gap
      const badPause = makePauseSpan(2, 2);
      const gappedPause: PauseSpan = {
        ...badPause,
        frames: [
          badPause.frames[0]!,
          { ...badPause.frames[1]!, pauseIndex: 2 },
        ],
      };
      expect(
        assessEmulatorReplayability(
          makeReplayableVanilla({ pauses: [gappedPause] }),
        ).reasons.map((r) => r.code),
      ).toContain(ReplayabilityReasonCode.MissingFrameData);

      // Pause span present during countdown abort
      expect(
        assessEmulatorReplayability(
          makeReplayableVanilla({
            frames: [],
            countdownFrames: [makeFrame(-1)],
            pauses: [makePauseSpan(0, 1)],
            matchEnd: { finalFrame: -1, endReason: "aborted" },
          }),
        ).reasons.map((r) => r.code),
      ).toContain(ReplayabilityReasonCode.MissingFrameData);
    });
  });

  describe("UNKNOWN configurations", () => {
    it("marks PJ64KVE-converted, RMG-K-fork, and bare RSP prefix recordings as UNKNOWN", () => {
      const base = makeReplayableVanilla();
      const pj64 = assessEmulatorReplayability({
        ...base,
        header: {
          ...base.header,
          clientName: "PJ64KVE converter 2",
        },
        sessionSettings: makeSessionSettings({
          gfxPlugin: "Jabo_Direct3D7",
          rspPlugin: "RSP",
          frameBufferEmulation: 0xff,
        }),
      });
      expect(pj64.status).toBe(ReplayabilityStatus.Unknown);
      expect(pj64.reasons.map((r) => r.code)).toEqual(
        expect.arrayContaining([
          ReplayabilityReasonCode.UnverifiedEmulatorClient,
          ReplayabilityReasonCode.NonMupenRspPlugin,
        ]),
      );

      const fork = assessEmulatorReplayability({
        ...base,
        header: { ...base.header, clientName: "RMG-K-fork v1" },
        sessionSettings: makeSessionSettings({
          rspPlugin: "mupen64plus-rsp-",
        }),
      });
      expect(fork.status).toBe(ReplayabilityStatus.Unknown);
      expect(fork.reasons.map((r) => r.code)).toEqual(
        expect.arrayContaining([
          ReplayabilityReasonCode.UnverifiedEmulatorClient,
          ReplayabilityReasonCode.NonMupenRspPlugin,
        ]),
      );
    });

    it("marks newer format versions, 19XXTE 1.6, unknown cheats, and non-frame-0 cheats/saves as UNKNOWN", () => {
      const base = makeReplayableVanilla();
      const newer = assessEmulatorReplayability({
        ...base,
        header: { ...base.header, version: FORMAT_VERSION + 1 },
      });
      expect(newer.status).toBe(ReplayabilityStatus.Unknown);
      expect(newer.reasons.map((r) => r.code)).toContain(
        ReplayabilityReasonCode.NewerFormatVersion,
      );

      const te = assessEmulatorReplayability({
        ...base,
        header: { ...base.header, goodName: GoodName.Te19XX_1_6 },
      });
      expect(te.status).toBe(ReplayabilityStatus.Unknown);
      expect(te.reasons.map((r) => r.code)).toContain(
        ReplayabilityReasonCode.UnverifiedRomBuild,
      );

      const unknownCheats = assessEmulatorReplayability({
        ...base,
        hasCheatCodeData: false,
      });
      expect(unknownCheats.reasons.map((r) => r.code)).toContain(
        ReplayabilityReasonCode.UnknownCheatState,
      );

      const negFrame = assessEmulatorReplayability({
        ...base,
        cheatCodes: [
          { frame: -10, cheatIndex: 0, address: 0x800a28f7, value: 0x00ff },
        ],
        saveData: [
          { frame: -5, kind: SaveDataKind.Sram, data: new Uint8Array(4) },
        ],
      });
      expect(negFrame.status).toBe(ReplayabilityStatus.Unknown);
      expect(negFrame.reasons.map((r) => r.code)).toEqual(
        expect.arrayContaining([
          ReplayabilityReasonCode.MidMatchCheatChange,
          ReplayabilityReasonCode.MidMatchSaveData,
        ]),
      );
    });

    it("rejects empty frame-0 SaveData markers, mismatched save kinds, and legacy saveLoadingDisabled as ExternalSaveDependency", () => {
      const base = makeReplayableVanilla();

      // Empty frame-0 SRAM marker (totalSize === 0)
      const emptyMarker = assessEmulatorReplayability({
        ...base,
        sessionSettings: makeSessionSettings({ saveSource: SaveSource.Own }),
        saveData: [
          { frame: 0, kind: SaveDataKind.Sram, data: new Uint8Array(0) },
        ],
      });
      expect(emptyMarker.status).toBe(ReplayabilityStatus.Unknown);
      expect(emptyMarker.reasons.map((r) => r.code)).toContain(
        ReplayabilityReasonCode.ExternalSaveDependency,
      );

      // Non-empty EEPROM at frame 0 when ROM uses SRAM (saveType === 2)
      const wrongKind = assessEmulatorReplayability({
        ...base,
        sessionSettings: makeSessionSettings({
          saveSource: SaveSource.SessionSupplied,
          saveType: 2,
        }),
        saveData: [
          { frame: 0, kind: SaveDataKind.Eeprom, data: new Uint8Array(16) },
        ],
      });
      expect(wrongKind.status).toBe(ReplayabilityStatus.Unknown);
      expect(wrongKind.reasons.map((r) => r.code)).toContain(
        ReplayabilityReasonCode.ExternalSaveDependency,
      );

      // Legacy 0x0A without 0x0E: saveLoadingDisabled === true can mean session-supplied
      const legacyFlag = assessEmulatorReplayability({
        ...base,
        sessionSettings: makeSessionSettings({
          saveSource: undefined,
          legacySaveLoadingDisabled: true,
        }),
        saveData: [],
      });
      expect(legacyFlag.status).toBe(ReplayabilityStatus.Unknown);
      expect(legacyFlag.reasons.map((r) => r.code)).toContain(
        ReplayabilityReasonCode.ExternalSaveDependency,
      );
    });

    it("marks uncertain sceneSeed, backupErrorFlags, and unverified match rules (including Stamina) as UNKNOWN", () => {
      const base = makeReplayableVanilla();
      const report = assessEmulatorReplayability({
        ...base,
        matchStart: {
          playerNames: ["A", "B", "CPU", ""],
          slotType: ["human", "human", "cpu", "empty"],
        },
        matchSettings: {
          ...base.matchSettings!,
          stageId: 0x31, // Battlefield
          gameType: 5, // Stamina
          itemFrequency: 3,
          itemToggles: 0xffffffffn,
          teamsEnabled: true,
          teamAttack: true,
          handicapMode: "on",
          portCpuLevel: [0, 0, 9, 0],
          sceneSeedPrev: base.matchSettings!.sceneSeed! + 1,
          backupErrorFlags: BACKUP_ERROR_HALF_STICK_RANGE,
        },
      });
      expect(report.status).toBe(ReplayabilityStatus.Unknown);
      expect(report.reasons.map((r) => r.code)).toEqual(
        expect.arrayContaining([
          ReplayabilityReasonCode.UncertainSceneSeed,
          ReplayabilityReasonCode.NonZeroBackupErrorFlags,
          ReplayabilityReasonCode.UnverifiedStage,
          ReplayabilityReasonCode.UnverifiedGameType,
          ReplayabilityReasonCode.UnverifiedItemsEnabled,
          ReplayabilityReasonCode.UnverifiedTeamsEnabled,
          ReplayabilityReasonCode.UnverifiedCpuPort,
          ReplayabilityReasonCode.UnverifiedPlayerCount,
          ReplayabilityReasonCode.UnverifiedHandicapMode,
        ]),
      );
    });

    it("marks Smash Remix Smashketball, CSS debug overrides, Single Button Mode, and Sonic as UNKNOWN", () => {
      const rs = makeRemixSettings();
      const globals = [...rs.modeGlobals!];
      globals[RemixModeGlobalIndex.VsModeFlag] = 4; // Smashketball
      const css = [...rs.cssDebugMenu!];
      css[9 * 4 + 0] = 2; // P1 InputDelay = 2
      const toggles = [...rs.toggles!];
      toggles[REMIX_2_0_1_TOGGLE_INDEX.singleButtonMode] = 1;

      const base = makeReplayableRemix();
      const report = assessEmulatorReplayability({
        ...base,
        matchSettings: {
          ...base.matchSettings!,
          characterId: [CharacterId.Sonic, CharacterId.Fox, 0x1c, 0x1c],
        },
        remixSettings: {
          ...rs,
          toggles,
          cssDebugMenu: css,
          modeGlobals: globals,
        },
      });
      expect(report.status).toBe(ReplayabilityStatus.Unknown);
      expect(report.reasons.map((r) => r.code)).toEqual(
        expect.arrayContaining([
          ReplayabilityReasonCode.UnverifiedRemixMode,
          ReplayabilityReasonCode.UnverifiedRemixCssOverride,
          ReplayabilityReasonCode.UnverifiedRemixInputRewrite,
          ReplayabilityReasonCode.UnverifiedRemixCharacterVariant,
        ]),
      );
    });

    it("orders UNSUPPORTED reasons before UNKNOWN reasons when both fire", () => {
      const base = makeReplayableVanilla();
      const report = assessEmulatorReplayability({
        ...base,
        header: {
          ...base.header,
          clientName: "PJ64KVE converter 1",
          familyVersion: 5,
        },
      });
      expect(report.status).toBe(ReplayabilityStatus.Unsupported);
      expect(report.reasons[0]!.tier).toBe(ReplayabilityReasonTier.Unsupported);
      expect(report.reasons.at(-1)!.tier).toBe(ReplayabilityReasonTier.Unknown);
    });
  });
});
