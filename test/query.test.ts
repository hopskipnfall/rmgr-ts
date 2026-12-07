import { describe, expect, it } from "vitest";
import { parseReplay } from "../src/parse.js";
import { getPortColor } from "../src/query.js";
import { serializeReplay } from "../src/serialize.js";
import type { MatchSettings, Replay, SlotType } from "../src/types.js";
import { makeMatchSettings, makeMatchStart, makeReplay } from "./fixtures.js";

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
  it("uses the recorded teamColor from smash64 family v2", async () => {
    const replay = await replayWith(2, ["human", "human", "human", "human"], {
      teamsEnabled: true,
      teamColor: [0, 0, 3, 3],
      portTeam: [0, 0, 2, 2],
    });
    expect([0, 1, 2, 3].map((p) => getPortColor(replay, p as 0))).toEqual([
      0, 0, 3, 3,
    ]);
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
