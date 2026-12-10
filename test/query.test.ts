import { describe, expect, it } from "vitest";
import { parseReplay } from "../src/parse.js";
import {
  getAllFrames,
  getFrame,
  getPauseAfterFrame,
  getPauseFrames,
  getPortColor,
  getPortTimeline,
  getSeatedPorts,
} from "../src/query.js";
import { serializeReplay } from "../src/serialize.js";
import type { MatchSettings, Replay, SlotType } from "../src/types.js";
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
