import { describe, expect, it } from "vitest";
import {
  RemixCssDebugMenuItem,
  RemixModeGlobalIndex,
  SaveDataKind,
} from "../src/constants.js";
import { parseReplay } from "../src/parse.js";
import {
  getAllFrames,
  getFrame,
  getPauseAfterFrame,
  getPauseFrames,
  getPortColor,
  getPortTimeline,
  getSaveData,
  getSeatedPorts,
} from "../src/query.js";
import {
  REMIX_2_0_1_SRAM_REVISION,
  REMIX_2_0_1_TOGGLE_COUNT,
  REMIX_2_0_1_TOGGLE_INDEX,
  getRemix201Toggle,
  getRemixCssDebugMenu,
  getRemixCssDebugMenuValue,
  getRemixModeGlobals,
} from "../src/remixSettings.js";
import { serializeReplay } from "../src/serialize.js";
import type {
  MatchSettings,
  RemixSettingsData,
  Replay,
  SlotType,
} from "../src/types.js";
import {
  makeFrame,
  makeMatchEnd,
  makeMatchResult,
  makeMatchSettings,
  makeMatchStart,
  makePauseSpan,
  makeReplay,
} from "./fixtures.js";

describe("query helpers with familyVersion 4 countdown and pauses", () => {
  it("looks up both countdown (frame < 0) and ongoing (frame >= 0) frames via getFrame", async () => {
    const parsed = await parseReplay(
      await serializeReplay(
        makeReplay({
          countdownFrames: [makeFrame(-2, [0, 1]), makeFrame(-1, [0, 1])],
          frames: [makeFrame(0, [0, 1]), makeFrame(1, [0, 1])],
          matchEnd: makeMatchEnd({ finalFrame: 1 }),
        }),
      ),
    );

    expect(getFrame(parsed, -2)?.frame).toBe(-2);
    expect(getFrame(parsed, -1)?.frame).toBe(-1);
    expect(getFrame(parsed, 0)?.frame).toBe(0);
    expect(getFrame(parsed, 1)?.frame).toBe(1);
    expect(getFrame(parsed, -3)).toBeUndefined();
    expect(getFrame(parsed, 2)).toBeUndefined();
  });

  it("returns countdown + ongoing frames in chronological order via getAllFrames while keeping getPortTimeline strictly ongoing", async () => {
    const parsed = await parseReplay(
      await serializeReplay(
        makeReplay({
          countdownFrames: [makeFrame(-2, [0, 1]), makeFrame(-1, [0, 1])],
          frames: [makeFrame(0, [0, 1]), makeFrame(1, [0, 1])],
          matchEnd: makeMatchEnd({ finalFrame: 1 }),
        }),
      ),
    );

    expect(getAllFrames(parsed).map((f) => f.frame)).toEqual([-2, -1, 0, 1]);
    // getPortTimeline must remain ongoing-only (frame >= 0) for backward compat
    expect(getPortTimeline(parsed, 0).map((f) => f.frame)).toEqual([0, 1]);
  });

  it("returns seated ports even on a pre-GO abort with zero ongoing frames", async () => {
    const parsed = await parseReplay(
      await serializeReplay(
        makeReplay({
          countdownFrames: [makeFrame(-2, [0, 2]), makeFrame(-1, [0, 2])],
          frames: [],
          matchEnd: makeMatchEnd({ finalFrame: -1, endReason: "aborted" }),
        }),
      ),
    );

    expect(parsed.frames).toEqual([]);
    expect(getSeatedPorts(parsed)).toEqual([0, 2]);
  });

  it("queries pauses by afterFrame and flattens PauseFrame events in wire order", async () => {
    const parsed = await parseReplay(
      await serializeReplay(
        makeReplay({
          frames: [makeFrame(0), makeFrame(1), makeFrame(2)],
          pauses: [makePauseSpan(0, 2, 1), makePauseSpan(2, 1, 3)],
        }),
      ),
    );

    expect(getPauseAfterFrame(parsed, 0)?.pausingPort).toBe(1);
    expect(getPauseAfterFrame(parsed, 0)?.frames).toHaveLength(2);
    expect(getPauseAfterFrame(parsed, 1)).toBeUndefined();
    expect(getPauseAfterFrame(parsed, 2)?.pausingPort).toBe(3);

    const flat = getPauseFrames(parsed);
    // 2 frames * 4 ports + 1 frame * 4 ports = 12 PauseFrame events
    expect(flat).toHaveLength(12);
    expect(flat.map((e) => [e.frame, e.pauseIndex, e.port])).toEqual([
      [0, 0, 0],
      [0, 0, 1],
      [0, 0, 2],
      [0, 0, 3],
      [0, 1, 0],
      [0, 1, 1],
      [0, 1, 2],
      [0, 1, 3],
      [2, 0, 0],
      [2, 0, 1],
      [2, 0, 2],
      [2, 0, 3],
    ]);
  });

  it("handles hand-constructed Replay objects that omit optional v4 fields", () => {
    const mockReplay: Replay = {
      header: {
        version: 6,
        familyVersion: 3,
        gameFamily: "smash64",
        goodName: "Super Smash Bros. (U) [!]",
        clientName: "",
        recordedAtEpochMillis: 1_700_000_000_000,
        uncompressedLength: 0,
        compressedLength: 0,
      },
      matchStart: makeMatchStart(),
      matchSettings: makeMatchSettings(),
      frames: [makeFrame(0, [0, 1]), makeFrame(1, [0, 1])],
      matchEnd: makeMatchEnd({ finalFrame: 1 }),
      matchResult: makeMatchResult(),
    };

    expect(getFrame(mockReplay, -1)).toBeUndefined();
    expect(getFrame(mockReplay, 0)?.frame).toBe(0);
    expect(getAllFrames(mockReplay)).toBe(mockReplay.frames);
    expect(getPauseAfterFrame(mockReplay, 0)).toBeUndefined();
    expect(getPauseFrames(mockReplay)).toEqual([]);
    expect(getSeatedPorts(mockReplay)).toEqual([0, 1]);
  });
});

async function replayWith(
  familyVersion: number,
  slotType: readonly [SlotType, SlotType, SlotType, SlotType],
  settings: Partial<MatchSettings>,
): Promise<Replay> {
  const parsed = await parseReplay(
    await serializeReplay(
      makeReplay({
        matchStart: makeMatchStart({ slotType }),
        matchSettings: makeMatchSettings(settings),
      }),
    ),
  );
  return { ...parsed, header: { ...parsed.header, familyVersion } };
}

describe("getPortColor", () => {
  it("uses the recorded teamColor from smash64 family v2 through v4", async () => {
    for (const familyVersion of [2, 3, 4]) {
      const replay = await replayWith(
        familyVersion,
        ["human", "human", "human", "human"],
        {
          teamsEnabled: true,
          teamColor: [0, 0, 3, 3],
          portTeam: [0, 0, 2, 2],
        },
      );
      expect([0, 1, 2, 3].map((p) => getPortColor(replay, p as 0))).toEqual([
        0, 0, 3, 3,
      ]);
    }
  });

  it("works a family v1 team battle's colors out from the teams", async () => {
    const replay = await replayWith(1, ["human", "human", "human", "human"], {
      teamsEnabled: true,
      teamColor: [0, 0, 0, 2], // what the v1 recorder wrote
      portTeam: [1, 0, 2, 3],
    });
    expect([0, 1, 2, 3].map((p) => getPortColor(replay, p as 0))).toEqual([
      1, 0, 3, 2,
    ]);
  });

  it("gives a family v1 free-for-all's humans their port color and CPUs grey", async () => {
    const replay = await replayWith(1, ["human", "empty", "human", "cpu"], {
      teamsEnabled: false,
      portTeam: [0, 0, 2, 3],
    });
    expect([0, 1, 2, 3].map((p) => getPortColor(replay, p as 0))).toEqual([
      0,
      undefined,
      2,
      4,
    ]);
  });
});

describe("getSaveData", () => {
  it("selects the latest group with frame <= target (default 0) or earliest overall", async () => {
    const sramInit = new Uint8Array([1, 2, 3, 4]);
    const sramMid = new Uint8Array([9, 8, 7, 6]);
    const eepromLater = new Uint8Array([0xaa, 0xbb]);
    const flashEmpty = new Uint8Array(0);

    const replay = await parseReplay(
      await serializeReplay(
        makeReplay({
          saveData: [
            { frame: -10, kind: SaveDataKind.Sram, data: new Uint8Array([0]) },
            { frame: 0, kind: SaveDataKind.Sram, data: sramInit },
            { frame: 50, kind: SaveDataKind.Sram, data: sramMid },
            { frame: 20, kind: SaveDataKind.Eeprom, data: eepromLater },
            { frame: 0, kind: SaveDataKind.FlashRam, data: flashEmpty },
          ],
        }),
      ),
    );

    // Default frame=0 picks frame 0 over frame -10 and frame 50
    expect(getSaveData(replay, SaveDataKind.Sram)).toEqual(sramInit);
    // Mid-match frame 60 picks frame 50
    expect(getSaveData(replay, SaveDataKind.Sram, 60)).toEqual(sramMid);
    // Negative frame -10 picks frame -10
    expect(getSaveData(replay, SaveDataKind.Sram, -10)).toEqual(
      new Uint8Array([0]),
    );
    // When all groups have frame > 0, default frame=0 falls back to earliest overall
    expect(getSaveData(replay, SaveDataKind.Eeprom)).toEqual(eepromLater);
    // Empty save (totalSize == 0) returns empty Uint8Array (not undefined)
    expect(getSaveData(replay, SaveDataKind.FlashRam)).toEqual(flashEmpty);
    // Absent kind returns undefined
    expect(getSaveData(replay, SaveDataKind.ControllerPak1)).toBeUndefined();
  });
});

describe("RemixSettings typed accessors", () => {
  const makeFullRemixSettings = (): RemixSettingsData => {
    const toggles = new Array<number>(REMIX_2_0_1_TOGGLE_COUNT).fill(0);
    toggles[REMIX_2_0_1_TOGGLE_INDEX.holdToPause] = 1;
    toggles[REMIX_2_0_1_TOGGLE_INDEX.hitstun] = 1;
    toggles[REMIX_2_0_1_TOGGLE_INDEX.stopwatchItem] = 4;
    toggles[REMIX_2_0_1_TOGGLE_INDEX.playMusic] = 1;
    toggles[REMIX_2_0_1_TOGGLE_INDEX.stageSelectLayout] = 1;
    toggles[REMIX_2_0_1_TOGGLE_INDEX.mew] = 1;

    const cssDebugMenu = new Array<number>(19 * 4).fill(0);
    cssDebugMenu[RemixCssDebugMenuItem.Shield * 4 + 0] = 7;
    cssDebugMenu[RemixCssDebugMenuItem.Size * 4 + 1] = 2;
    cssDebugMenu[RemixCssDebugMenuItem.Damage * 4 + 2] = 999;
    cssDebugMenu[RemixCssDebugMenuItem.PoisonDmg * 4 + 3] = 4;

    const modeGlobals = new Array<number>(22).fill(0);
    modeGlobals[RemixModeGlobalIndex.SramRevision] = REMIX_2_0_1_SRAM_REVISION;
    modeGlobals[RemixModeGlobalIndex.VsModeFlag] = 3;
    modeGlobals[RemixModeGlobalIndex.KothTime] = 45;
    modeGlobals[RemixModeGlobalIndex.StaminaTotalHp] = 199;
    modeGlobals[RemixModeGlobalIndex.StockModeStockCountP1] = 0xff;
    modeGlobals[RemixModeGlobalIndex.StockModeStockCountP2] = 5;
    modeGlobals[RemixModeGlobalIndex.StockModeStockCountP3] = 3;
    modeGlobals[RemixModeGlobalIndex.StockModeStockCountP4] = 0xff;
    modeGlobals[RemixModeGlobalIndex.StockModePreviousStockCountP1] = 4;
    modeGlobals[RemixModeGlobalIndex.StockModePreviousStockCountP2] = 0xff;
    modeGlobals[RemixModeGlobalIndex.StockModePreviousStockCountP3] = 2;
    modeGlobals[RemixModeGlobalIndex.StockModePreviousStockCountP4] = 1;
    modeGlobals[RemixModeGlobalIndex.TagTeamStocks] = 4;
    modeGlobals[RemixModeGlobalIndex.SmashketballType] = 1;
    modeGlobals[RemixModeGlobalIndex.SmashketballWinningScore] = 15;
    modeGlobals[RemixModeGlobalIndex.TugOfWarStocks] = 3;
    modeGlobals[RemixModeGlobalIndex.IsSaltyRunback] = 1;

    return {
      toggles,
      togglesCaptureSource: 0,
      cssDebugMenu,
      cssDebugMenuCaptureSource: 0,
      modeGlobals,
      modeGlobalsCaptureSource: 0,
      malformedKinds: [],
    };
  };

  it("returns RemixCssDebugMenu and looks up individual item/port values", () => {
    const rs = makeFullRemixSettings();
    const menu = getRemixCssDebugMenu(rs);
    expect(menu).not.toBeNull();
    expect(menu?.shield).toEqual([7, 0, 0, 0]);
    expect(menu?.size).toEqual([0, 2, 0, 0]);
    expect(menu?.damage).toEqual([0, 0, 999, 0]);
    expect(menu?.poisonDmg).toEqual([0, 0, 0, 4]);

    expect(getRemixCssDebugMenuValue(rs, RemixCssDebugMenuItem.Damage, 2)).toBe(
      999,
    );
    expect(getRemixCssDebugMenuValue(rs, -1, 0)).toBeUndefined();
    expect(getRemixCssDebugMenuValue(rs, 19, 0)).toBeUndefined();
    expect(
      getRemixCssDebugMenuValue(rs, RemixCssDebugMenuItem.Shield, 4 as never),
    ).toBeUndefined();

    expect(getRemixCssDebugMenu(null)).toBeNull();
    expect(getRemixCssDebugMenu({ ...rs, cssDebugMenu: [1, 2, 3] })).toBeNull();
  });

  it("returns RemixModeGlobals including staminaTotalHp and computed staminaHp", () => {
    const rs = makeFullRemixSettings();
    const globals = getRemixModeGlobals(rs);
    expect(globals).toEqual({
      sramRevision: REMIX_2_0_1_SRAM_REVISION,
      vsModeFlag: 3,
      twelveCbFlag: 0,
      kothTime: 45,
      kothTeams: 0,
      staminaTotalHp: 199,
      staminaHp: 200,
      stockModeStockCount: [0xff, 5, 3, 0xff],
      stockModePreviousStockCount: [4, 0xff, 2, 1],
      tagTeamStocks: 4,
      smashketballType: 1,
      smashketballSpawnGolden: 0,
      smashketballWinningScore: 15,
      tugOfWarStocks: 3,
      tugOfWarTeams: 0,
      tugOfWarIs1v1: 0,
      isSaltyRunback: 1,
    });

    expect(getRemixModeGlobals(null)).toBeNull();
    expect(getRemixModeGlobals({ ...rs, modeGlobals: [0x00f7] })).toBeNull();
  });

  it("looks up SmashRemix2.0.1 toggles by name and strictly enforces length, modeGlobals, sramRevision, and goodName", async () => {
    const rs = makeFullRemixSettings();
    expect(getRemix201Toggle(rs, "holdToPause")).toBe(1);
    expect(getRemix201Toggle(rs, "hitstun")).toBe(1);
    expect(getRemix201Toggle(rs, "stopwatchItem")).toBe(4);
    expect(getRemix201Toggle(rs, "playMusic")).toBe(1);
    expect(getRemix201Toggle(rs, "stageSelectLayout")).toBe(1);
    expect(getRemix201Toggle(rs, "mew")).toBe(1);

    // toggles === null (unknown) returns undefined
    expect(
      getRemix201Toggle({ ...rs, toggles: null }, "holdToPause"),
    ).toBeUndefined();

    // Wrong toggle length (530 or 532 instead of 531) returns undefined
    expect(
      getRemix201Toggle(
        { ...rs, toggles: rs.toggles!.slice(0, 530) },
        "holdToPause",
      ),
    ).toBeUndefined();
    expect(
      getRemix201Toggle({ ...rs, toggles: [...rs.toggles!, 0] }, "holdToPause"),
    ).toBeUndefined();

    // Missing or empty modeGlobals returns undefined
    expect(
      getRemix201Toggle({ ...rs, modeGlobals: null }, "holdToPause"),
    ).toBeUndefined();
    expect(
      getRemix201Toggle({ ...rs, modeGlobals: [] }, "holdToPause"),
    ).toBeUndefined();

    // Wrong sramRevision returns undefined
    const badRevGlobals = [...rs.modeGlobals!];
    badRevGlobals[0] = 0x00f8;
    expect(
      getRemix201Toggle({ ...rs, modeGlobals: badRevGlobals }, "holdToPause"),
    ).toBeUndefined();

    // Replay with matching goodName works; non-2.0.1 goodName returns undefined
    const remixReplay = await parseReplay(
      await serializeReplay(
        makeReplay({ goodName: "SmashRemix2.0.1", remixSettings: rs }),
      ),
    );
    expect(getRemix201Toggle(remixReplay, "holdToPause")).toBe(1);

    const otherReplay = await parseReplay(
      await serializeReplay(
        makeReplay({ goodName: "SmashRemix2.0.2", remixSettings: rs }),
      ),
    );
    expect(getRemix201Toggle(otherReplay, "holdToPause")).toBeUndefined();
  });
});
