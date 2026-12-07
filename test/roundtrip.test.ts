import { describe, expect, it } from "vitest";
import { SMASH_64_FAMILY_VERSION } from "../src/constants.js";
import { parseReplay } from "../src/parse.js";
import { serializeReplay } from "../src/serialize.js";
import {
  makeCoreOnlyReplay,
  makeFrame,
  makeGameplaySettings,
  makeItemUpdate,
  makeMatchEnd,
  makeMatchResult,
  makeMatchSettings,
  makeMatchStart,
  makeReplay,
  makeStageSettings,
} from "./fixtures.js";

describe("serializeReplay -> parseReplay round trip", () => {
  it("preserves matchStart, matchSettings, frames, matchEnd, matchResult and v6 header exactly for a typical match", async () => {
    const input = makeReplay();
    const bytes = await serializeReplay(input);
    const parsed = await parseReplay(bytes);

    expect(parsed.matchStart).toEqual(input.matchStart);
    expect(parsed.matchSettings).toEqual(input.matchSettings);
    expect(parsed.frames).toEqual(input.frames);
    expect(parsed.matchEnd).toEqual(input.matchEnd);
    expect(parsed.matchResult).toEqual(input.matchResult);
    expect(parsed.header.version).toBe(6);
    expect(parsed.header.familyVersion).toBe(SMASH_64_FAMILY_VERSION);
    expect(parsed.header.gameFamily).toBe(input.gameFamily);
    expect(parsed.header.goodName).toBe(input.goodName);
    expect(parsed.header.clientName).toBe(input.clientName);
    expect(parsed.header).not.toHaveProperty("recorderSchemaVersion");
    expect(parsed.header.recordedAtEpochMillis).toBe(
      input.recordedAtEpochMillis,
    );
    expect(parsed.header.uncompressedLength).toBeGreaterThan(0);
    expect(parsed.header.compressedLength).toBeGreaterThan(0);
  });

  it("round-trips UTF-8 and exact-32-byte clientName values", async () => {
    const client32 = "RMG-K vdev-2310-a1b2c3d4e5f67890";
    expect(client32).toHaveLength(32);
    const parsedExact = await parseReplay(
      await serializeReplay(makeReplay({ clientName: client32 })),
    );
    expect(parsedExact.header.clientName).toBe(client32);

    const parsedUtf8 = await parseReplay(
      await serializeReplay(makeReplay({ clientName: "RMG-K 日本版" })),
    );
    expect(parsedUtf8.header.clientName).toBe("RMG-K 日本版");
  });

  it("round-trips a core-only (unrecognized game) file with only InputFrame data", async () => {
    const input = makeCoreOnlyReplay();
    const parsed = await parseReplay(await serializeReplay(input));

    expect(parsed.header.version).toBe(6);
    expect(parsed.header.familyVersion).toBe(0);
    expect(parsed.header.gameFamily).toBe("");
    expect(parsed.header.clientName).toBe(input.clientName);
    expect(parsed.matchSettings).toBeNull();
    expect(parsed.matchResult).toBeNull();
    expect(parsed.matchStart).toEqual(input.matchStart);
    for (const frame of parsed.frames) {
      for (const portData of Object.values(frame.ports)) {
        expect(portData?.state).toBeUndefined();
      }
    }
  });

  it("round-trips teams/handicap match settings and per-port team/handicap/cpuLevel", async () => {
    const input = makeReplay({
      matchSettings: makeMatchSettings({
        teamsEnabled: true,
        handicapMode: "auto",
        characterId: [0x0b, 0x01, 0, 0],
        costumeId: [0, 2, 0, 0],
        teamColor: [0, 1, 0, 0],
        portTeam: [1, 2, 0, 0],
        portHandicap: [15, 30, 0, 0],
        portCpuLevel: [0, 9, 0, 0],
        teamAttack: true,
      }),
    });
    const parsed = await parseReplay(await serializeReplay(input));

    expect(parsed.matchSettings?.teamsEnabled).toBe(true);
    expect(parsed.matchSettings?.teamAttack).toBe(true);
    expect(parsed.matchSettings?.handicapMode).toBe("auto");
    expect(parsed.matchSettings?.portTeam).toEqual([1, 2, 0, 0]);
    expect(parsed.matchSettings?.portHandicap).toEqual([15, 30, 0, 0]);
    expect(parsed.matchSettings?.portCpuLevel).toEqual([0, 9, 0, 0]);
  });

  it("round-trips an offline match with no player names and an aborted end", async () => {
    const input = makeReplay({
      matchStart: makeMatchStart({
        playerNames: ["", "", "", ""],
        slotType: ["human", "cpu", "empty", "empty"],
      }),
      frames: [makeFrame(0, [0, 1])],
      matchEnd: makeMatchEnd({ endReason: "aborted" }),
      matchResult: makeMatchResult({ placements: [-1, -1, -1, -1] }),
    });
    const parsed = await parseReplay(await serializeReplay(input));

    expect(parsed.matchStart.playerNames).toEqual(["", "", "", ""]);
    expect(parsed.matchStart.slotType[1]).toBe("cpu");
    expect(parsed.matchEnd.endReason).toBe("aborted");
  });

  it("round-trips ItemUpdate events, including multiple items on the same frame", async () => {
    const items0 = [
      makeItemUpdate({
        frame: 0,
        objectAddress: 0x80123456,
        linkId: 5, // Weapon
        kind: 0x07, // WPKind.Boomerang
        positionX: 12.5,
        positionY: -3.25,
        positionZ: 0.75,
      }),
      makeItemUpdate({
        frame: 0,
        objectAddress: 0x80123500,
        linkId: 4, // Item
        kind: 0x15, // ITKind.Bomb
      }),
    ];
    const input = makeReplay({
      frames: [makeFrame(0, [0, 1], items0), makeFrame(1, [0, 1])],
    });
    const bytes = await serializeReplay(input);
    const parsed = await parseReplay(bytes);

    expect(parsed.frames[0]?.items).toEqual(items0);
    expect(parsed.frames[1]?.items).toEqual([]);
  });

  it("round-trips ItemUpdate render scale", async () => {
    const items0 = [
      makeItemUpdate({
        frame: 0,
        kind: 0x02, // WPKind.ChargeShot
        scaleX: 700 / 30,
        scaleY: 700 / 30,
      }),
    ];
    const input = makeReplay({
      frames: [makeFrame(0, [0, 1], items0), makeFrame(1, [0, 1])],
    });
    const parsed = await parseReplay(await serializeReplay(input));

    expect(parsed.frames[0]?.items?.[0]?.scaleX).toBeCloseTo(700 / 30, 4);
    expect(parsed.frames[0]?.items?.[0]?.scaleY).toBeCloseTo(700 / 30, 4);
  });

  it("round-trips StateFrame scale, characterSpecific, shieldHealth, specialHitStatus, and knockbackResist", async () => {
    const base = makeReplay();
    const input = {
      ...base,
      frames: base.frames.map((frame) => ({
        ...frame,
        ports: Object.fromEntries(
          Object.entries(frame.ports).map(([port, data]) => [
            port,
            data?.state
              ? {
                  ...data,
                  state: {
                    ...data.state,
                    scaleX: 1.05,
                    scaleY: 1.05,
                    characterSpecific: 9, // Kirby holding Pikachu's ability
                    shieldHealth: 42,
                    specialHitStatus: 2, // respawn invincibility
                    knockbackResist: 140,
                  },
                }
              : data,
          ]),
        ) as typeof frame.ports,
      })),
    };
    const parsed = await parseReplay(await serializeReplay(input));
    const state = parsed.frames[0]?.ports[0]?.state;

    expect(state?.scaleX).toBeCloseTo(1.05, 5);
    expect(state?.scaleY).toBeCloseTo(1.05, 5);
    expect(state?.characterSpecific).toBe(9);
    expect(state?.shieldHealth).toBe(42);
    expect(state?.specialHitStatus).toBe(2);
    expect(state?.knockbackResist).toBeCloseTo(140, 5);
  });

  it("round-trips MatchSettings rngSeed/gameplaySettings/stageSettings", async () => {
    const input = makeReplay({
      matchSettings: makeMatchSettings({
        rngSeed: -123456789,
        gameplaySettings: makeGameplaySettings({
          hitstun: 1, // Melee
          hitlag: 2, // Melee
          zCancel: 3, // Auto
          rage: 1, // Ultimate
        }),
        stageSettings: makeStageSettings({
          hazardMode: 1, // Hazards Off
          yoshiIslandCloudAnims: 1,
        }),
      }),
    });
    const parsed = await parseReplay(await serializeReplay(input));

    expect(parsed.matchSettings?.rngSeed).toBe(-123456789);
    expect(parsed.matchSettings?.gameplaySettings).toEqual(
      input.matchSettings?.gameplaySettings,
    );
    expect(parsed.matchSettings?.stageSettings).toEqual(
      input.matchSettings?.stageSettings,
    );
  });

  it("zero-fills omitted optional smash64 fields when writing v6", async () => {
    const minimalSettings = makeMatchSettings();
    const {
      rngSeed: _r,
      gameplaySettings: _g,
      stageSettings: _s,
      ...baseSettings
    } = minimalSettings;
    void _r;
    void _g;
    void _s;
    const baseFrame = makeFrame(0, [0]);
    const {
      scaleX: _sx,
      scaleY: _sy,
      characterSpecific: _cs,
      shieldHealth: _sh,
      specialHitStatus: _shs,
      knockbackResist: _kr,
      ...baseState
    } = baseFrame.ports[0]!.state!;
    void _sx;
    void _sy;
    void _cs;
    void _sh;
    void _shs;
    void _kr;
    const { scaleX: _isx, scaleY: _isy, ...baseItem } = makeItemUpdate();
    void _isx;
    void _isy;

    const parsed = await parseReplay(
      await serializeReplay(
        makeReplay({
          matchSettings: baseSettings,
          frames: [
            {
              frame: 0,
              ports: {
                0: { input: baseFrame.ports[0]!.input, state: baseState },
              },
              items: [baseItem],
            },
          ],
          matchEnd: makeMatchEnd({ finalFrame: 0 }),
        }),
      ),
    );

    expect(parsed.matchSettings?.rngSeed).toBe(0);
    expect(parsed.matchSettings?.gameplaySettings).toEqual(
      makeGameplaySettings(),
    );
    expect(parsed.matchSettings?.stageSettings).toEqual(makeStageSettings());
    expect(parsed.frames[0]?.ports[0]?.state?.scaleX).toBe(0);
    expect(parsed.frames[0]?.ports[0]?.state?.scaleY).toBe(0);
    expect(parsed.frames[0]?.ports[0]?.state?.characterSpecific).toBe(0);
    expect(parsed.frames[0]?.ports[0]?.state?.shieldHealth).toBe(0);
    expect(parsed.frames[0]?.ports[0]?.state?.specialHitStatus).toBe(0);
    expect(parsed.frames[0]?.ports[0]?.state?.knockbackResist).toBe(0);
    expect(parsed.frames[0]?.items?.[0]?.scaleX).toBe(0);
    expect(parsed.frames[0]?.items?.[0]?.scaleY).toBe(0);
  });

  it("round-trips StageHazardUpdate.hazardFlags, omitting the event on frames where it's 0", async () => {
    const input = makeReplay({
      frames: [
        { ...makeFrame(0, [0, 1]), hazardFlags: 0x01 },
        makeFrame(1, [0, 1]),
      ],
    });
    const bytes = await serializeReplay(input);
    const parsed = await parseReplay(bytes);

    expect(parsed.frames[0]?.hazardFlags).toBe(0x01);
    expect(parsed.frames[1]?.hazardFlags).toBe(0);
  });

  it("round-trips negative facing direction, negative velocity, and non-grounded state", async () => {
    const frame = makeFrame(5, [0]);
    const state = frame.ports[0]!.state!;
    const input = makeReplay({
      frames: [
        {
          frame: 5,
          ports: {
            0: {
              input: frame.ports[0]!.input,
              state: {
                ...state,
                facingDirection: -1,
                velocityX: -12.5,
                velocityY: 3.25,
                grounded: false,
              },
            },
          },
          items: [],
        },
      ],
    });
    const parsed = await parseReplay(await serializeReplay(input));
    const parsedState = parsed.frames[0]?.ports[0]?.state;

    expect(parsedState?.facingDirection).toBe(-1);
    expect(parsedState?.velocityX).toBeCloseTo(-12.5, 5);
    expect(parsedState?.velocityY).toBeCloseTo(3.25, 5);
    expect(parsedState?.grounded).toBe(false);
  });

  it("preserves frame order even if frames are passed out of order", async () => {
    const input = makeReplay({
      frames: [makeFrame(2), makeFrame(0), makeFrame(1)],
    });
    const parsed = await parseReplay(await serializeReplay(input));
    expect(parsed.frames.map((f) => f.frame)).toEqual([0, 1, 2]);
  });

  it("round-trips a frame where only some ports are seated", async () => {
    const input = makeReplay({
      frames: [makeFrame(0, [0]), makeFrame(1, [1, 3])],
    });
    const parsed = await parseReplay(await serializeReplay(input));

    expect(Object.keys(parsed.frames[0]!.ports)).toEqual(["0"]);
    expect(Object.keys(parsed.frames[1]!.ports).sort()).toEqual(["1", "3"]);
  });

  it("round-trips a match with zero recorded frames (e.g. aborted before the first frame)", async () => {
    const input = makeReplay({
      frames: [],
      matchEnd: makeMatchEnd({ endReason: "aborted", finalFrame: 0 }),
    });
    const parsed = await parseReplay(await serializeReplay(input));
    expect(parsed.frames).toEqual([]);
    expect(parsed.matchEnd.endReason).toBe("aborted");
  });

  it("preserves 32-character player names at exactly the field width", async () => {
    const name32 = "abcdefghijklmnopqrstuvwxyz012345".slice(0, 32);
    expect(name32).toHaveLength(32);
    const input = makeReplay({
      matchStart: makeMatchStart({ playerNames: [name32, "", "", ""] }),
    });
    const parsed = await parseReplay(await serializeReplay(input));
    expect(parsed.matchStart.playerNames[0]).toBe(name32);
  });
});
