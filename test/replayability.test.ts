import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  BACKUP_ERROR_HALF_STICK_RANGE,
  FORMAT_VERSION,
  GAME_FIX_0_HASH_DEFAULT,
  GAME_FIX_0_HASH_VANILLA_JP,
  GAME_FIX_1_HASH_REMIX_2_0_1,
  GAME_FIX_2_HASH_REMIX_2_0_1,
  GameFixNumber,
  RemixModeGlobalIndex,
  RemixSettingsCaptureSource,
  RemixSettingsKind,
  RomPatchKind,
  SMASH_64_FAMILY,
  SMASH_64_FAMILY_VERSION,
  SaveDataKind,
  SaveSource,
} from "../src/constants.js";
import { CharacterId, GoodName, StageId } from "../src/lookups.js";
import { parseReplay } from "../src/parse.js";
import { serializeReplay } from "../src/serialize.js";
import {
  REMIX_1_5_2_SRAM_REVISION,
  REMIX_1_5_2_TOGGLE_COUNT,
  REMIX_2_0_0_SRAM_REVISION,
  REMIX_2_0_0_TOGGLE_COUNT,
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
  RomPatch,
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

function readFixture(name: string): Uint8Array {
  return new Uint8Array(
    readFileSync(new URL(`./fixtures/${name}`, import.meta.url)),
  );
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
    damageRatio: 100,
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
    countdownFrames: [makeFrame(-2), makeFrame(-1)],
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
      gameType: 3, // Timed Stock (verified on Smash Remix 2.0.1)
      sceneFrameCounter: 1639,
    },
    remixSettings: makeRemixSettings(),
    hasRemixSettings: true,
    ...overrides,
  };
}

describe("assessEmulatorReplayability", () => {
  describe("REPLAYABLE verified configurations", () => {
    it("accepts a verified vanilla J 2P Stock Dream Land fv7 replay with countdown", () => {
      const report = assessEmulatorReplayability(makeReplayableVanilla());
      expect(report.status).toBe(ReplayabilityStatus.Replayable);
      expect(report.complete).toBe(true);
      expect(report.reasons).toEqual([]);
    });

    it("accepts real RMG-K recorder version strings, frame-0 cheats, and human pauses on vanilla NA", () => {
      const base = makeReplayableVanilla();
      for (const clientName of [
        "RMG-K v0.9.16",
        "RMG-K vdev-2503-661f2eaa",
        "RMG-K 0.9.16",
      ]) {
        const report = assessEmulatorReplayability({
          ...base,
          header: {
            ...base.header,
            goodName: GoodName.SuperSmashBros_U,
            clientName,
          },
          cheatCodes: [
            { frame: 0, cheatIndex: 0, address: 0x800a4937, value: 0x00ff },
          ],
          hasCheatCodeData: true,
          pauses: [makePauseSpan(2, 3, 0)],
        });
        expect(report.status, clientName).toBe(ReplayabilityStatus.Replayable);
        expect(report.reasons, clientName).toEqual([]);
      }
    });

    it("accepts a verified Smash Remix 2.0.1 Timed Stock replay with complete scene-switch RemixSettings", () => {
      const report = assessEmulatorReplayability(makeReplayableRemix());
      expect(report.status).toBe(ReplayabilityStatus.Replayable);
      expect(report.complete).toBe(true);
      expect(report.reasons).toEqual([]);
    });

    it("accepts Own saveSource when matching non-empty frame-0 SRAM SaveData is embedded", () => {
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
    it("flags non-smash64 gameFamily, missing MatchSettings, and zero seated ports as UNSUPPORTED (and unrecognized ROM as UNKNOWN)", () => {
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
          ReplayabilityReasonCode.NoSeatedPorts,
          ReplayabilityReasonCode.MissingMatchSettings,
          ReplayabilityReasonCode.UnrecognizedRom,
        ]),
      );
      expect(
        report.reasons.find(
          (r) => r.code === ReplayabilityReasonCode.UnrecognizedRom,
        )?.tier,
      ).toBe(ReplayabilityReasonTier.Unknown);
    });

    it("flags pre-fv3 missing sceneSeed as UNSUPPORTED while keeping non_raw_inputs and missing_pause_data as UNKNOWN", () => {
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
          ReplayabilityReasonCode.MissingSceneSeed,
          ReplayabilityReasonCode.NonRawInputs,
          ReplayabilityReasonCode.MissingPauseData,
        ]),
      );
      expect(
        report.reasons.find(
          (r) => r.code === ReplayabilityReasonCode.NonRawInputs,
        )?.tier,
      ).toBe(ReplayabilityReasonTier.Unknown);
      expect(
        report.reasons.find(
          (r) => r.code === ReplayabilityReasonCode.MissingPauseData,
        )?.tier,
      ).toBe(ReplayabilityReasonTier.Unknown);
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
          ReplayabilityReasonCode.MissingSceneSeed,
          ReplayabilityReasonCode.NonRawInputs,
          ReplayabilityReasonCode.NewerFormatVersion,
        ]),
      );
    });

    it("flags missing SessionSettings, malformed SaveData, and missing itemToggles/teamAttack/cpuLevel as UNSUPPORTED", () => {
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
    it("marks randomizeInterrupt: true as UNKNOWN (not UNSUPPORTED)", () => {
      const base = makeReplayableVanilla();
      const report = assessEmulatorReplayability({
        ...base,
        sessionSettings: makeSessionSettings({ randomizeInterrupt: true }),
      });
      expect(report.status).toBe(ReplayabilityStatus.Unknown);
      expect(report.reasons.map((r) => r.code)).toEqual([
        ReplayabilityReasonCode.RandomizedInterrupts,
      ]);
    });

    it("marks fv5 (processed inputs) and missing pauseData as UNKNOWN (not UNSUPPORTED)", () => {
      const base = makeReplayableVanilla();
      const report = assessEmulatorReplayability({
        ...base,
        header: { ...base.header, familyVersion: 5 },
        hasPauseData: false,
      });
      expect(report.status).toBe(ReplayabilityStatus.Unknown);
      expect(report.reasons.map((r) => r.code)).toEqual([
        ReplayabilityReasonCode.NonRawInputs,
        ReplayabilityReasonCode.MissingPauseData,
      ]);
    });

    it("marks missing countdown frames (finalFrame >= 0) as UNKNOWN", () => {
      const report = assessEmulatorReplayability(
        makeReplayableVanilla({ countdownFrames: [] }),
      );
      expect(report.status).toBe(ReplayabilityStatus.Unknown);
      expect(report.reasons.map((r) => r.code)).toEqual([
        ReplayabilityReasonCode.MissingCountdownFrames,
      ]);
    });

    it("marks SaveSource.EmulatorState (3) as UNKNOWN even with embedded frame-0 SRAM", () => {
      const base = makeReplayableVanilla();
      const report = assessEmulatorReplayability({
        ...base,
        sessionSettings: makeSessionSettings({
          saveSource: SaveSource.EmulatorState,
        }),
        saveData: [
          { frame: 0, kind: SaveDataKind.Sram, data: new Uint8Array(32) },
        ],
      });
      expect(report.status).toBe(ReplayabilityStatus.Unknown);
      expect(report.reasons.map((r) => r.code)).toEqual([
        ReplayabilityReasonCode.EmulatorStateSaveSource,
      ]);
    });

    it("marks pauses initiated by an unseated or CPU port as UNKNOWN", () => {
      const unseated = assessEmulatorReplayability(
        makeReplayableVanilla({ pauses: [makePauseSpan(2, 2, 2)] }),
      );
      expect(unseated.status).toBe(ReplayabilityStatus.Unknown);
      expect(unseated.reasons.map((r) => r.code)).toEqual([
        ReplayabilityReasonCode.UnverifiedPausePort,
      ]);

      const base = makeReplayableVanilla();
      const cpuPause = assessEmulatorReplayability({
        ...base,
        matchStart: {
          playerNames: ["Alice", "CPU", "", ""],
          slotType: ["human", "cpu", "empty", "empty"],
        },
        pauses: [makePauseSpan(2, 2, 1)],
      });
      expect(cpuPause.status).toBe(ReplayabilityStatus.Unknown);
      expect(cpuPause.reasons.map((r) => r.code)).toContain(
        ReplayabilityReasonCode.UnverifiedPausePort,
      );
    });

    it("enforces gameType per ROM and flags non-100% damageRatio as UNKNOWN", () => {
      // Vanilla with Timed Stock (3) -> Unknown
      const base = makeReplayableVanilla();
      const vanillaTimed = assessEmulatorReplayability({
        ...base,
        matchSettings: { ...base.matchSettings!, gameType: 3 },
      });
      expect(vanillaTimed.status).toBe(ReplayabilityStatus.Unknown);
      expect(vanillaTimed.reasons.map((r) => r.code)).toEqual([
        ReplayabilityReasonCode.UnverifiedGameType,
      ]);

      // Remix with untimed Stock (2) -> Unknown
      const remixBase = makeReplayableRemix();
      const remixStock = assessEmulatorReplayability({
        ...remixBase,
        matchSettings: { ...remixBase.matchSettings!, gameType: 2 },
      });
      expect(remixStock.status).toBe(ReplayabilityStatus.Unknown);
      expect(remixStock.reasons.map((r) => r.code)).toEqual([
        ReplayabilityReasonCode.UnverifiedGameType,
      ]);

      // Non-100% damageRatio -> Unknown
      const dmg200 = assessEmulatorReplayability({
        ...base,
        matchSettings: { ...base.matchSettings!, damageRatio: 200 },
      });
      expect(dmg200.status).toBe(ReplayabilityStatus.Unknown);
      expect(dmg200.reasons.map((r) => r.code)).toEqual([
        ReplayabilityReasonCode.UnverifiedDamageRatio,
      ]);
    });

    it("marks RMG-K rmgr-resim, PJ64KVE, RMG-K-fork, bare RSP prefix, and BOM-prefixed RSP as UNKNOWN", () => {
      const base = makeReplayableVanilla();
      for (const clientName of [
        "RMG-K",
        "RMG-K rmgr-resim",
        "RMG-K test-fixture",
        "RMG-K vtest",
        "RMG-K-fork v1",
        "PJ64KVE converter 2",
      ]) {
        const rep = assessEmulatorReplayability({
          ...base,
          header: { ...base.header, clientName },
        });
        expect(rep.status, clientName).toBe(ReplayabilityStatus.Unknown);
        expect(
          rep.reasons.map((r) => r.code),
          clientName,
        ).toEqual([ReplayabilityReasonCode.UnverifiedEmulatorClient]);
      }

      for (const rspPlugin of [
        "RSP",
        "mupen64plus-rsp-",
        "\uFEFFmupen64plus-rsp-hle",
      ]) {
        const rep = assessEmulatorReplayability({
          ...base,
          sessionSettings: makeSessionSettings({ rspPlugin }),
        });
        expect(rep.status, rspPlugin).toBe(ReplayabilityStatus.Unknown);
        expect(
          rep.reasons.map((r) => r.code),
          rspPlugin,
        ).toEqual([ReplayabilityReasonCode.NonMupenRspPlugin]);
      }
    });

    it("marks newer format versions, unrecognized ROMs, 19XXTE 1.6, unknown cheats, and non-frame-0 cheats/saves as UNKNOWN", () => {
      const base = makeReplayableVanilla();
      const newer = assessEmulatorReplayability({
        ...base,
        header: { ...base.header, version: FORMAT_VERSION + 1 },
      });
      expect(newer.status).toBe(ReplayabilityStatus.Unknown);
      expect(newer.reasons.map((r) => r.code)).toContain(
        ReplayabilityReasonCode.NewerFormatVersion,
      );

      const futureRom = assessEmulatorReplayability({
        ...base,
        header: { ...base.header, goodName: "SmashRemix2.1.0" },
      });
      expect(futureRom.status).toBe(ReplayabilityStatus.Unknown);
      expect(futureRom.reasons.map((r) => r.code)).toEqual([
        ReplayabilityReasonCode.UnrecognizedRom,
      ]);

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
        },
        matchSettings: {
          ...base.matchSettings!,
          sceneSeedValid: false,
        },
      });
      expect(report.status).toBe(ReplayabilityStatus.Unsupported);
      expect(report.reasons[0]!.tier).toBe(ReplayabilityReasonTier.Unsupported);
      expect(report.reasons.at(-1)!.tier).toBe(ReplayabilityReasonTier.Unknown);
    });
  });

  describe("shared recorder fixtures (parity with rmgr-rs)", () => {
    it("matches exact status and ordered reasons on real/C++-writer fixtures", async () => {
      const cases = [
        [
          "writer-v5-vanilla.rmgr",
          ReplayabilityStatus.Unknown,
          [
            ReplayabilityReasonCode.UnverifiedEmulatorClient,
            ReplayabilityReasonCode.NonRawInputs,
          ],
        ],
        [
          "writer-v5-remix.rmgr",
          ReplayabilityStatus.Unsupported,
          [
            ReplayabilityReasonCode.UnsupportedRemixMode,
            ReplayabilityReasonCode.UnverifiedEmulatorClient,
            ReplayabilityReasonCode.NonRawInputs,
            ReplayabilityReasonCode.UnverifiedGameType,
            ReplayabilityReasonCode.UnverifiedRemixCssOverride,
          ],
        ],
        [
          "writer-v7-cpp.rmgr",
          ReplayabilityStatus.Unsupported,
          [
            ReplayabilityReasonCode.InvalidSceneSeed,
            ReplayabilityReasonCode.MissingRemixSettings,
            ReplayabilityReasonCode.UnverifiedEmulatorClient,
            ReplayabilityReasonCode.NonMupenRspPlugin,
            ReplayabilityReasonCode.UnverifiedGameType,
            ReplayabilityReasonCode.MissingCountdownFrames,
          ],
        ],
        [
          "real-v4-trimmed.rmgr",
          ReplayabilityStatus.Unsupported,
          [
            ReplayabilityReasonCode.MissingFrameData,
            ReplayabilityReasonCode.NonRawInputs,
            ReplayabilityReasonCode.ExternalSaveDependency,
          ],
        ],
        ["synthetic-v7-replayable.rmgr", ReplayabilityStatus.Replayable, []],
      ] as const;

      for (const [name, expectedStatus, expectedCodes] of cases) {
        const parsed = await parseReplay(readFixture(name));
        const report = assessEmulatorReplayability(parsed);
        expect(report.status, name).toBe(expectedStatus);
        expect(report.complete, name).toBe(true);
        expect(
          report.reasons.map((r) => r.code),
          name,
        ).toEqual(expectedCodes);
      }
    });

    it("preserves a leading U+FEFF BOM in rspPlugin through parseReplay", async () => {
      const parsed = await parseReplay(
        readFixture("synthetic-v7-replayable.rmgr"),
      );
      const bomBytes = await serializeReplay({
        ...parsed,
        clientName: parsed.header.clientName,
        goodName: parsed.header.goodName,
        romMd5: parsed.header.romMd5,
        recordedAtEpochMillis: parsed.header.recordedAtEpochMillis,
        fileId: parsed.header.fileId,
        gameFamily: parsed.header.gameFamily,
        inputKind: "raw",
        sessionSettings: {
          ...parsed.sessionSettings!,
          rspPlugin: "\uFEFFmupen64plus-rsp-hle",
        },
      });
      const reparsed = await parseReplay(bomBytes);
      expect(reparsed.sessionSettings?.rspPlugin).toBe(
        "\uFEFFmupen64plus-rsp-hle",
      );
      const report = assessEmulatorReplayability(reparsed);
      expect(report.status).toBe(ReplayabilityStatus.Unknown);
      expect(report.reasons.map((r) => r.code)).toEqual([
        ReplayabilityReasonCode.NonMupenRspPlugin,
      ]);
    });
  });

  describe("RomPatch (0x10) and SmashRemix 2.0.0 / 1.5.2 rules", () => {
    const makeFix = (fixNumber: number, hash: bigint): RomPatch => ({
      kind: RomPatchKind.GameFix,
      fixNumber,
      hash,
      id: "",
      param: "",
    });

    it("keeps valid fix 0 alone Replayable and lists all patches in requiredRomPatches", () => {
      const fix0Jp = makeFix(
        GameFixNumber.CssControllerSearch,
        GAME_FIX_0_HASH_VANILLA_JP,
      );
      const jpReport = assessEmulatorReplayability({
        ...makeReplayableVanilla(),
        hasRomPatchData: true,
        romPatches: [fix0Jp],
      });
      expect(jpReport.status).toBe(ReplayabilityStatus.Replayable);
      expect(jpReport.reasons).toEqual([]);
      expect(jpReport.requiredRomPatches).toEqual([fix0Jp]);

      const fix0Default = makeFix(
        GameFixNumber.CssControllerSearch,
        GAME_FIX_0_HASH_DEFAULT,
      );
      const remixReport = assessEmulatorReplayability({
        ...makeReplayableRemix(),
        hasRomPatchData: true,
        romPatches: [fix0Default],
      });
      expect(remixReport.status).toBe(ReplayabilityStatus.Replayable);
      expect(remixReport.requiredRomPatches).toEqual([fix0Default]);

      const unpatchedReport = assessEmulatorReplayability({
        ...makeReplayableRemix(),
        hasRomPatchData: true,
        romPatches: [],
      });
      expect(unpatchedReport.status).toBe(ReplayabilityStatus.Replayable);
      expect(unpatchedReport.requiredRomPatches).toEqual([]);
    });

    it("marks valid fix 1/2, unknown fix numbers, game options, and reserved kinds as UNKNOWN (RequiresRomPatches)", () => {
      const fix0 = makeFix(
        GameFixNumber.CssControllerSearch,
        GAME_FIX_0_HASH_DEFAULT,
      );
      const fix1 = makeFix(
        GameFixNumber.RemixCargoPickupDamage,
        GAME_FIX_1_HASH_REMIX_2_0_1,
      );
      const fix2 = makeFix(
        GameFixNumber.RemixJapaneseParity,
        GAME_FIX_2_HASH_REMIX_2_0_1,
      );

      const remixFixes = assessEmulatorReplayability({
        ...makeReplayableRemix(),
        hasRomPatchData: true,
        romPatches: [fix0, fix1, fix2],
      });
      expect(remixFixes.status).toBe(ReplayabilityStatus.Unknown);
      expect(remixFixes.reasons.map((r) => r.code)).toEqual([
        ReplayabilityReasonCode.RequiresRomPatches,
      ]);
      expect(remixFixes.requiredRomPatches).toEqual([fix0, fix1, fix2]);

      const futureFix = makeFix(3, 0x1111222233334444n);
      const option: RomPatch = {
        kind: RomPatchKind.GameOption,
        fixNumber: 0,
        hash: 0xabcdef0123456789n,
        id: "j-gameplay",
        param: "custom",
      };
      const reserved: RomPatch = {
        kind: 99,
        fixNumber: 0,
        hash: 0x5555n,
        id: "",
        param: "",
      };

      for (const patch of [futureFix, option, reserved]) {
        const rep = assessEmulatorReplayability({
          ...makeReplayableRemix(),
          hasRomPatchData: true,
          romPatches: [patch],
        });
        expect(rep.status).toBe(ReplayabilityStatus.Unknown);
        expect(rep.reasons.map((r) => r.code)).toEqual([
          ReplayabilityReasonCode.RequiresRomPatches,
        ]);
        expect(rep.requiredRomPatches).toEqual([patch]);
      }

      // Fix 1 on non-Remix-2.0.1 is Unknown (RequiresRomPatches), not Unsupported
      const vanillaWithFix1 = assessEmulatorReplayability({
        ...makeReplayableVanilla(),
        hasRomPatchData: true,
        romPatches: [fix1],
      });
      expect(vanillaWithFix1.status).toBe(ReplayabilityStatus.Unknown);
      expect(vanillaWithFix1.reasons.map((r) => r.code)).toEqual([
        ReplayabilityReasonCode.RequiresRomPatches,
      ]);

      // Fix 0 on unrecognized build is Unknown (UnrecognizedRom + RequiresRomPatches)
      const unknownBuild = assessEmulatorReplayability({
        ...makeReplayableVanilla(),
        header: {
          ...makeReplayableVanilla().header,
          goodName: "CustomHack1.0",
        },
        hasRomPatchData: true,
        romPatches: [fix0],
      });
      expect(unknownBuild.status).toBe(ReplayabilityStatus.Unknown);
      expect(unknownBuild.reasons.map((r) => r.code)).toEqual(
        expect.arrayContaining([
          ReplayabilityReasonCode.UnrecognizedRom,
          ReplayabilityReasonCode.RequiresRomPatches,
        ]),
      );
      expect(unknownBuild.reasons.map((r) => r.code)).not.toContain(
        ReplayabilityReasonCode.InvalidRomPatch,
      );
    });

    it("marks contradicting fix 0/1/2 hashes as UNSUPPORTED (InvalidRomPatch)", () => {
      const fix0Default = makeFix(
        GameFixNumber.CssControllerSearch,
        GAME_FIX_0_HASH_DEFAULT,
      );
      // Vanilla JP expects GAME_FIX_0_HASH_VANILLA_JP
      const badJp = assessEmulatorReplayability({
        ...makeReplayableVanilla(),
        hasRomPatchData: true,
        romPatches: [fix0Default],
      });
      expect(badJp.status).toBe(ReplayabilityStatus.Unsupported);
      expect(badJp.reasons.map((r) => r.code)).toEqual([
        ReplayabilityReasonCode.InvalidRomPatch,
      ]);
      expect(badJp.requiredRomPatches).toEqual([fix0Default]);

      const badFix1 = makeFix(
        GameFixNumber.RemixCargoPickupDamage,
        0xdeadbeefn,
      );
      const validFix1 = makeFix(
        GameFixNumber.RemixCargoPickupDamage,
        GAME_FIX_1_HASH_REMIX_2_0_1,
      );
      const both = assessEmulatorReplayability({
        ...makeReplayableRemix(),
        hasRomPatchData: true,
        romPatches: [badFix1, validFix1],
      });
      expect(both.status).toBe(ReplayabilityStatus.Unsupported);
      expect(both.reasons.map((r) => r.code)).toEqual([
        ReplayabilityReasonCode.InvalidRomPatch,
        ReplayabilityReasonCode.RequiresRomPatches,
      ]);
      expect(both.requiredRomPatches).toEqual([badFix1, validFix1]);

      const badFix2 = makeFix(GameFixNumber.RemixJapaneseParity, 0x1234n);
      const bad2 = assessEmulatorReplayability({
        ...makeReplayableRemix(),
        hasRomPatchData: true,
        romPatches: [badFix2],
      });
      expect(bad2.status).toBe(ReplayabilityStatus.Unsupported);
      expect(bad2.reasons.map((r) => r.code)).toEqual([
        ReplayabilityReasonCode.InvalidRomPatch,
      ]);

      // Malformed hand-constructed RomPatch values return Unsupported (InvalidRomPatch) instead of throwing
      const malformedPatches: readonly RomPatch[] = [
        {
          kind: RomPatchKind.GameFix,
          fixNumber: 0,
          hash: undefined as unknown as bigint,
          id: "",
          param: "",
        },
        {
          kind: RomPatchKind.GameOption,
          fixNumber: 0,
          hash: -1n,
          id: "j-gameplay",
          param: undefined as unknown as string,
        },
        {
          kind: Number.NaN,
          fixNumber: 0,
          hash: 0n,
          id: "",
          param: "",
        },
      ];
      for (const badPatch of malformedPatches) {
        const rep = assessEmulatorReplayability({
          ...makeReplayableRemix(),
          hasRomPatchData: true,
          romPatches: [badPatch],
        });
        expect(rep.status).toBe(ReplayabilityStatus.Unsupported);
        expect(rep.reasons.map((r) => r.code)).toEqual([
          ReplayabilityReasonCode.InvalidRomPatch,
        ]);
      }
    });

    it("rates valid SmashRemix2.0.0 and SmashRemix1.5.2 as UNKNOWN (UnverifiedRomBuild)", () => {
      const baseRemix = makeReplayableRemix();
      const rs200 = makeRemixSettings({
        toggles: new Array<number>(REMIX_2_0_0_TOGGLE_COUNT).fill(0),
        modeGlobals: [
          REMIX_2_0_0_SRAM_REVISION,
          ...baseRemix.remixSettings!.modeGlobals!.slice(1),
        ],
      });
      const r200 = assessEmulatorReplayability({
        ...baseRemix,
        header: { ...baseRemix.header, goodName: GoodName.SmashRemix2_0_0 },
        remixSettings: rs200,
      });
      expect(r200.status).toBe(ReplayabilityStatus.Unknown);
      expect(r200.reasons.map((r) => r.code)).toEqual([
        ReplayabilityReasonCode.UnverifiedRomBuild,
      ]);

      const rs152 = makeRemixSettings({
        toggles: new Array<number>(REMIX_1_5_2_TOGGLE_COUNT).fill(0),
        modeGlobals: [
          REMIX_1_5_2_SRAM_REVISION,
          ...baseRemix.remixSettings!.modeGlobals!.slice(1),
        ],
      });
      const r152 = assessEmulatorReplayability({
        ...baseRemix,
        header: { ...baseRemix.header, goodName: GoodName.SmashRemix1_5_2 },
        remixSettings: rs152,
      });
      expect(r152.status).toBe(ReplayabilityStatus.Unknown);
      expect(r152.reasons.map((r) => r.code)).toEqual([
        ReplayabilityReasonCode.UnverifiedRomBuild,
      ]);

      // Wrong SRAM revision / toggle count for 2.0.0 -> Unsupported
      const bad200 = assessEmulatorReplayability({
        ...baseRemix,
        header: { ...baseRemix.header, goodName: GoodName.SmashRemix2_0_0 },
      });
      expect(bad200.status).toBe(ReplayabilityStatus.Unsupported);
      expect(bad200.reasons.map((r) => r.code)).toContain(
        ReplayabilityReasonCode.MalformedRemixSettings,
      );

      // SmashRemix2.0.0 Single Button Mode toggle lives at index 57 (not 59)
      const toggles200Sbm = [...rs200.toggles!];
      toggles200Sbm[57] = 1;
      const r200Sbm = assessEmulatorReplayability({
        ...baseRemix,
        header: { ...baseRemix.header, goodName: GoodName.SmashRemix2_0_0 },
        remixSettings: { ...rs200, toggles: toggles200Sbm },
      });
      expect(r200Sbm.status).toBe(ReplayabilityStatus.Unknown);
      expect(r200Sbm.reasons.map((r) => r.code)).toContain(
        ReplayabilityReasonCode.UnverifiedRemixInputRewrite,
      );

      const toggles200Idx59 = [...rs200.toggles!];
      toggles200Idx59[59] = 1; // Move Staling on 2.0.0, not Single Button Mode
      const r200Idx59 = assessEmulatorReplayability({
        ...baseRemix,
        header: { ...baseRemix.header, goodName: GoodName.SmashRemix2_0_0 },
        remixSettings: { ...rs200, toggles: toggles200Idx59 },
      });
      expect(r200Idx59.reasons.map((r) => r.code)).not.toContain(
        ReplayabilityReasonCode.UnverifiedRemixInputRewrite,
      );

      // Non-3 gameType on 1.5.2 flags UnverifiedGameType without claiming the build is verified
      const r152Gt2 = assessEmulatorReplayability({
        ...baseRemix,
        header: { ...baseRemix.header, goodName: GoodName.SmashRemix1_5_2 },
        matchSettings: { ...baseRemix.matchSettings!, gameType: 2 },
        remixSettings: rs152,
      });
      expect(r152Gt2.status).toBe(ReplayabilityStatus.Unknown);
      const gtReason = r152Gt2.reasons.find(
        (r) => r.code === ReplayabilityReasonCode.UnverifiedGameType,
      );
      expect(gtReason).toBeDefined();
      expect(gtReason!.message).not.toContain("is verified");
    });
  });
});
