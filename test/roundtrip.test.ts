import { describe, expect, it } from "vitest";
import {
  CHEAT_INDEX_NONE,
  RemixSettingsCaptureSource,
  SaveDataKind,
  SaveSource,
} from "../src/constants.js";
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
  makePauseSpan,
  makePausedFrame,
  makeReplay,
  makeStageSettings,
} from "./fixtures.js";

describe("serializeReplay -> parseReplay round trip", () => {
  it("preserves matchStart, matchSettings, frames, matchEnd, matchResult and v7 header exactly for a typical match", async () => {
    const input = makeReplay();
    const bytes = await serializeReplay(input);
    const parsed = await parseReplay(bytes);

    expect(parsed.matchStart).toEqual(input.matchStart);
    expect(parsed.matchSettings).toEqual(input.matchSettings);
    expect(parsed.frames).toEqual(input.frames);
    expect(parsed.matchEnd).toEqual(input.matchEnd);
    expect(parsed.matchResult).toEqual(input.matchResult);
    expect(parsed.header.version).toBe(7);
    expect(parsed.header.fileId).toMatch(/^[0-9a-f-]{36}$/);
    expect(parsed.header.familyVersion).toBe(3);
    expect(parsed.hasPauseData).toBe(false);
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

    expect(parsed.header.version).toBe(7);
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
      teamAttack: _ta,
      sceneSeed: _ss,
      sceneSeedValid: _ssv,
      sceneSeedDraws: _ssd,
      sceneSeedPrev: _ssp,
      ...baseSettings
    } = minimalSettings;
    void _r;
    void _g;
    void _s;
    void _ta;
    void _ss;
    void _ssv;
    void _ssd;
    void _ssp;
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
    expect(parsed.matchSettings?.teamAttack).toBe(false);
    expect(parsed.matchSettings?.sceneSeed).toBe(0);
    expect(parsed.matchSettings?.sceneSeedValid).toBe(false);
    expect(parsed.matchSettings?.sceneSeedDraws).toBe(0);
    expect(parsed.matchSettings?.sceneSeedPrev).toBe(0);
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

  it("round-trips non-ASCII player names as UTF-8", async () => {
    const long = "ジェイ".repeat(4); // 36 bytes: cut at a character boundary
    const input = makeReplay({
      matchStart: makeMatchStart({
        playerNames: ["ジェイ", "Zoë", long, ""],
      }),
    });
    const parsed = await parseReplay(await serializeReplay(input));
    expect(parsed.matchStart.playerNames[0]).toBe("ジェイ");
    expect(parsed.matchStart.playerNames[1]).toBe("Zoë");
    expect(parsed.matchStart.playerNames[2]).toBe("ジェイ".repeat(3) + "ジ");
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

  it("round-trips v4 countdown frames (-N..-1), RngSeed, and multiple pause spans", async () => {
    const countdownFrames = [
      { ...makeFrame(-3, [0, 1]), rngSeed: 0x01020304 },
      makeFrame(-2, [0, 1], [makeItemUpdate({ frame: -2 })]),
      { ...makeFrame(-1, [0, 1]), hazardFlags: 0x01 },
    ];
    const ongoingFrames = [
      { ...makeFrame(0, [0, 1]), rngSeed: -0x05060708 },
      makeFrame(1, [0, 1]),
      makeFrame(2, [0, 1]),
    ];
    const pauses = [
      {
        afterFrame: 0,
        pausingPort: 1 as const,
        frames: [
          makePausedFrame(0, 0, 1, {
            1: { buttons: 0x1000, stickX: 100, stickY: -100 },
          }),
          makePausedFrame(0, 1, 1, {
            1: { buttons: 0x1000 },
            2: { buttons: 0x8000 }, // unseated port input preserved
          }),
        ],
      },
      makePauseSpan(2, 21, 0), // 1 unpause START + 20 camera-restore frames
    ];
    const input = makeReplay({
      matchSettings: makeMatchSettings({
        teamAttack: true,
        sceneSeed: -987654321,
        sceneSeedValid: true,
        sceneSeedDraws: 42,
        sceneSeedPrev: -987654321,
      }),
      countdownFrames: [
        countdownFrames[2]!,
        countdownFrames[0]!,
        countdownFrames[1]!,
      ], // passed out of order
      frames: ongoingFrames,
      pauses: [pauses[1]!, pauses[0]!], // passed out of order
    });

    const parsed = await parseReplay(await serializeReplay(input));

    expect(parsed.header.familyVersion).toBe(4);
    expect(parsed.hasPauseData).toBe(true);
    expect(parsed.frames).toEqual(ongoingFrames);
    expect(parsed.frames).toHaveLength(3);
    expect(parsed.countdownFrames).toEqual(countdownFrames);
    expect(parsed.pauses).toEqual(pauses);
    expect(parsed.matchSettings?.teamAttack).toBe(true);
    expect(parsed.matchSettings?.sceneSeed).toBe(-987654321);
    expect(parsed.matchSettings?.sceneSeedValid).toBe(true);
    expect(parsed.matchSettings?.sceneSeedDraws).toBe(42);
    expect(parsed.matchSettings?.sceneSeedPrev).toBe(-987654321);
  });

  it("round-trips a v4 pre-GO abort (finalFrame: -1, frames: [], countdownFrames populated)", async () => {
    const countdownFrames = [makeFrame(-2, [0, 1]), makeFrame(-1, [0, 1])];
    const input = makeReplay({
      countdownFrames,
      frames: [],
      matchEnd: makeMatchEnd({ finalFrame: -1, endReason: "aborted" }),
    });
    const parsed = await parseReplay(await serializeReplay(input));

    expect(parsed.frames).toEqual([]);
    expect(parsed.countdownFrames).toEqual(countdownFrames);
    expect(parsed.matchEnd).toEqual({ finalFrame: -1, endReason: "aborted" });
    expect(parsed.hasPauseData).toBe(true);
    expect(parsed.pauses).toEqual([]);
  });

  it("ignores countdownFrames and pauses when serializing a core-only replay", async () => {
    const input = makeCoreOnlyReplay({
      countdownFrames: [makeFrame(-1, [0, 1], [], 0, false)],
      pauses: [makePauseSpan(0, 2, 0)],
    });
    const parsed = await parseReplay(await serializeReplay(input));

    expect(parsed.header.gameFamily).toBe("");
    expect(parsed.header.familyVersion).toBe(0);
    expect(parsed.hasPauseData).toBe(false);
    expect(parsed.countdownFrames).toEqual([]);
    expect(parsed.pauses).toEqual([]);
    expect(parsed.frames).toHaveLength(3);
  });

  it("preserves familyVersion 3 and hasPauseData: false when re-serializing a parsed v3 replay", async () => {
    const v3Bytes = await serializeReplay(makeReplay());
    const parsedV3 = await parseReplay(v3Bytes);
    expect(parsedV3.header.familyVersion).toBe(3);
    expect(parsedV3.hasPauseData).toBe(false);

    // Re-serializing with all v4 fields forwarded from the parsed v3 replay
    const resavedForward = await parseReplay(
      await serializeReplay({
        fileId: parsedV3.header.fileId,
        gameFamily: parsedV3.header.gameFamily,
        goodName: parsedV3.header.goodName,
        clientName: parsedV3.header.clientName,
        recordedAtEpochMillis: parsedV3.header.recordedAtEpochMillis,
        matchStart: parsedV3.matchStart,
        matchSettings: parsedV3.matchSettings,
        frames: parsedV3.frames,
        ...(parsedV3.countdownFrames !== undefined
          ? { countdownFrames: parsedV3.countdownFrames }
          : {}),
        ...(parsedV3.pauses !== undefined ? { pauses: parsedV3.pauses } : {}),
        ...(parsedV3.hasPauseData !== undefined
          ? { hasPauseData: parsedV3.hasPauseData }
          : {}),
        matchEnd: parsedV3.matchEnd,
        matchResult: parsedV3.matchResult,
      }),
    );
    expect(resavedForward.header.familyVersion).toBe(3);
    expect(resavedForward.hasPauseData).toBe(false);
    expect(resavedForward.frames).toEqual(parsedV3.frames);

    // Re-serializing with only v3 fields (e.g. a legacy field-by-field rebuilder)
    const resavedMinimal = await parseReplay(
      await serializeReplay({
        fileId: parsedV3.header.fileId,
        gameFamily: parsedV3.header.gameFamily,
        goodName: parsedV3.header.goodName,
        clientName: parsedV3.header.clientName,
        recordedAtEpochMillis: parsedV3.header.recordedAtEpochMillis,
        matchStart: parsedV3.matchStart,
        matchSettings: parsedV3.matchSettings,
        frames: parsedV3.frames,
        matchEnd: parsedV3.matchEnd,
        matchResult: parsedV3.matchResult,
      }),
    );
    expect(resavedMinimal.header.familyVersion).toBe(3);
    expect(resavedMinimal.hasPauseData).toBe(false);
  });

  it("preserves familyVersion 4 and hasPauseData: true when re-serializing a v4 replay with zero pauses and zero countdown frames", async () => {
    const v4Bytes = await serializeReplay(makeReplay({ hasPauseData: true }));
    const parsedV4 = await parseReplay(v4Bytes);
    expect(parsedV4.header.familyVersion).toBe(4);
    expect(parsedV4.hasPauseData).toBe(true);
    expect(parsedV4.countdownFrames).toEqual([]);
    expect(parsedV4.pauses).toEqual([]);

    const resaved = await parseReplay(
      await serializeReplay({
        fileId: parsedV4.header.fileId,
        gameFamily: parsedV4.header.gameFamily,
        goodName: parsedV4.header.goodName,
        clientName: parsedV4.header.clientName,
        recordedAtEpochMillis: parsedV4.header.recordedAtEpochMillis,
        matchStart: parsedV4.matchStart,
        matchSettings: parsedV4.matchSettings,
        frames: parsedV4.frames,
        ...(parsedV4.hasPauseData !== undefined
          ? { hasPauseData: parsedV4.hasPauseData }
          : {}),
        matchEnd: parsedV4.matchEnd,
        matchResult: parsedV4.matchResult,
      }),
    );
    expect(resaved.header.familyVersion).toBe(4);
    expect(resaved.hasPauseData).toBe(true);
  });

  it("round-trips a full familyVersion 5 Smash Remix replay with SessionSettings, CheatCode, SaveData, MatchSettings v5, and RemixSettings", async () => {
    const toggles = Array.from({ length: 531 }, (_, i) =>
      i % 17 === 0 ? i : 0,
    );
    const cssDebugMenu = Array.from({ length: 76 }, (_, i) =>
      i === 68 ? 999 : i % 5,
    );
    const modeGlobals = [
      0x00f7, 3, 0, 45, 1, 199, 0xff, 5, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 3,
      0, 0, 10, 3, 0, 0, 0,
    ];
    const sram = new Uint8Array(600);
    sram[0] = 0x53;
    sram[255] = 0xaa;
    sram[599] = 0x7f;

    const input = makeReplay({
      sessionSettings: {
        countPerOp: 1,
        countPerOpDenomPot: 0,
        siDmaDuration: -1,
        expansionPak: true,
        saveType: 2,
        randomizeInterrupt: false,
        saveSource: SaveSource.SessionSupplied,
      },
      cheatCodes: [
        { frame: 0, cheatIndex: 0, address: 0x800a4ad0, value: 0x00000016 },
        { frame: 0, cheatIndex: 0, address: 0x81001234, value: 0x0000abcd },
        { frame: 10, cheatIndex: CHEAT_INDEX_NONE, address: 0, value: 0 },
      ],
      saveData: [
        { frame: 0, kind: SaveDataKind.Sram, data: sram },
        { frame: 0, kind: SaveDataKind.Eeprom, data: new Uint8Array(0) },
      ],
      matchSettings: makeMatchSettings({
        sceneSeed: 0x12345678,
        sceneSeedValid: true,
        sceneSeedDraws: 970,
        sceneSeedPrev: 0x12345678,
        sceneFrameCounter: 707,
        itemToggles: 0x0000_0001_000f_1234n,
      }),
      remixSettings: {
        toggles,
        togglesCaptureSource: RemixSettingsCaptureSource.SceneSwitch,
        cssDebugMenu,
        cssDebugMenuCaptureSource: RemixSettingsCaptureSource.SceneSwitch,
        modeGlobals,
        modeGlobalsCaptureSource: RemixSettingsCaptureSource.SceneSwitch,
        malformedKinds: [],
      },
      countdownFrames: [makeFrame(-2, [0, 1]), makeFrame(-1, [0, 1])],
      pauses: [makePauseSpan(1, 2, 0)],
    });

    const parsed = await parseReplay(await serializeReplay(input));

    expect(parsed.header.familyVersion).toBe(5);
    expect(parsed.hasPauseData).toBe(true);
    expect(parsed.hasCheatCodeData).toBe(true);
    expect(parsed.hasSaveData).toBe(true);
    expect(parsed.malformedSaveDataKinds).toEqual([]);
    expect(parsed.hasRemixSettings).toBe(true);
    expect(parsed.sessionSettings).toEqual(input.sessionSettings);
    expect(parsed.cheatCodes).toEqual(input.cheatCodes);
    expect(parsed.saveData).toEqual(input.saveData);
    expect(parsed.matchSettings).toEqual(input.matchSettings);
    expect(parsed.remixSettings).toEqual(input.remixSettings);
    expect(parsed.countdownFrames).toEqual(input.countdownFrames);
    expect(parsed.pauses).toEqual(input.pauses);
  });

  it("round-trips RemixSettings kind 0 totalCount == 0 (toggles: null, captureSource preserved)", async () => {
    const input = makeReplay({
      remixSettings: {
        toggles: null,
        togglesCaptureSource: RemixSettingsCaptureSource.FileOpenFallback,
        cssDebugMenu: new Array<number>(76).fill(0),
        cssDebugMenuCaptureSource: RemixSettingsCaptureSource.FileOpenFallback,
        modeGlobals: [0x00f7, ...new Array<number>(21).fill(0)],
        modeGlobalsCaptureSource: RemixSettingsCaptureSource.FileOpenFallback,
        malformedKinds: [],
      },
    });
    const parsed = await parseReplay(await serializeReplay(input));

    expect(parsed.header.familyVersion).toBe(5);
    expect(parsed.remixSettings?.toggles).toBeNull();
    expect(parsed.remixSettings?.togglesCaptureSource).toBe(
      RemixSettingsCaptureSource.FileOpenFallback,
    );
    expect(parsed.remixSettings?.malformedKinds).toEqual([]);
    expect(parsed.remixSettings?.cssDebugMenu).toHaveLength(76);
    expect(parsed.remixSettings?.modeGlobals?.[0]).toBe(0x00f7);
  });

  it("round-trips a familyVersion 5 Vanilla replay (0x0F declared with zero RemixSettings events)", async () => {
    const input = makeReplay({
      goodName: "Super Smash Bros. (U) [!]",
      matchSettings: makeMatchSettings({
        sceneFrameCounter: 0,
        itemToggles: 0x0000_0000_000a_55aan,
      }),
      hasRemixSettings: true,
      remixSettings: null,
    });
    const parsed = await parseReplay(await serializeReplay(input));

    expect(parsed.header.familyVersion).toBe(5);
    expect(parsed.hasPauseData).toBe(true);
    expect(parsed.hasRemixSettings).toBe(true);
    expect(parsed.remixSettings).toBeNull();
    expect(parsed.matchSettings?.sceneFrameCounter).toBe(0);
    expect(parsed.matchSettings?.itemToggles).toBe(0x0000_0000_000a_55aan);
  });

  it("round-trips a familyVersion 6 replay with backupErrorFlags (100-byte MatchSettings)", async () => {
    for (const backupErrorFlags of [0, 0x02, 0x0f, 0xff]) {
      const input = makeReplay({
        matchSettings: makeMatchSettings({
          sceneFrameCounter: 12,
          itemToggles: 3n,
          backupErrorFlags,
        }),
      });
      const parsed = await parseReplay(await serializeReplay(input));
      expect(parsed.header.familyVersion).toBe(6);
      expect(parsed.hasPauseData).toBe(true);
      expect(parsed.hasRemixSettings).toBe(true);
      expect(parsed.matchSettings?.backupErrorFlags).toBe(backupErrorFlags);
      expect(parsed.matchSettings?.sceneFrameCounter).toBe(12);
      expect(parsed.matchSettings?.itemToggles).toBe(3n);
    }
  });

  it("writes familyVersion 6 whenever backupErrorFlags is present, even without other v5 fields", async () => {
    const parsed = await parseReplay(
      await serializeReplay(
        makeReplay({
          matchSettings: makeMatchSettings({ backupErrorFlags: 0x02 }),
        }),
      ),
    );
    expect(parsed.header.familyVersion).toBe(6);
    expect(parsed.matchSettings?.backupErrorFlags).toBe(0x02);
    expect(parsed.matchSettings?.sceneFrameCounter).toBe(0);
  });

  it("keeps a familyVersion 5 replay at version 5 with backupErrorFlags undefined when re-serialized", async () => {
    const v5 = await parseReplay(
      await serializeReplay(
        makeReplay({
          matchSettings: makeMatchSettings({
            sceneFrameCounter: 7,
            itemToggles: 1n,
          }),
        }),
      ),
    );
    expect(v5.header.familyVersion).toBe(5);
    expect(v5.matchSettings?.backupErrorFlags).toBeUndefined();
    const resaved = await parseReplay(
      await serializeReplay({
        fileId: v5.header.fileId,
        gameFamily: v5.header.gameFamily,
        goodName: v5.header.goodName,
        clientName: v5.header.clientName,
        recordedAtEpochMillis: v5.header.recordedAtEpochMillis,
        matchStart: v5.matchStart,
        matchSettings: v5.matchSettings,
        frames: v5.frames,
        hasRemixSettings: v5.hasRemixSettings,
        matchEnd: v5.matchEnd,
        matchResult: v5.matchResult,
      }),
    );
    expect(resaved.header.familyVersion).toBe(5);
    expect(resaved.matchSettings?.backupErrorFlags).toBeUndefined();
    expect(resaved.matchSettings?.sceneFrameCounter).toBe(7);
  });

  it("rejects an out-of-range backupErrorFlags", async () => {
    for (const backupErrorFlags of [-1, 256, 1.5]) {
      await expect(
        serializeReplay(
          makeReplay({
            matchSettings: makeMatchSettings({ backupErrorFlags }),
          }),
        ),
      ).rejects.toThrow(/backupErrorFlags/);
    }
  });

  it("round-trips core-only replays with modern SessionSettings (auto-declaring 0x0E) and legacy saveLoadingDisabled (without 0x0E)", async () => {
    // Legacy SessionSettings (0x0A without 0x0E)
    const legacyCore = makeCoreOnlyReplay({
      sessionSettings: {
        countPerOp: 2,
        countPerOpDenomPot: 1,
        siDmaDuration: 1280,
        expansionPak: false,
        saveType: 0,
        randomizeInterrupt: true,
        legacySaveLoadingDisabled: true,
      },
      hasCheatCodeData: true,
      cheatCodes: [],
    });
    const parsedLegacy = await parseReplay(await serializeReplay(legacyCore));
    expect(parsedLegacy.header.familyVersion).toBe(0);
    expect(parsedLegacy.sessionSettings).toEqual(legacyCore.sessionSettings);
    expect(parsedLegacy.sessionSettings?.saveSource).toBeUndefined();
    expect(parsedLegacy.sessionSettings?.legacySaveLoadingDisabled).toBe(true);
    expect(parsedLegacy.hasCheatCodeData).toBe(true);
    expect(parsedLegacy.cheatCodes).toEqual([]);
    expect(parsedLegacy.hasSaveData).toBe(false);

    // Non-legacy SessionSettings with omitted saveSource defaults to SaveSource.Own (0) and auto-declares 0x0E
    const defaultSourceCore = makeCoreOnlyReplay({
      sessionSettings: {
        countPerOp: 1,
        countPerOpDenomPot: 0,
        siDmaDuration: -1,
        expansionPak: true,
        saveType: 2,
        randomizeInterrupt: false,
      },
    });
    const parsedDefault = await parseReplay(
      await serializeReplay(defaultSourceCore),
    );
    expect(parsedDefault.hasSaveData).toBe(true);
    expect(parsedDefault.sessionSettings?.saveSource).toBe(SaveSource.Own);
    expect(
      parsedDefault.sessionSettings?.legacySaveLoadingDisabled,
    ).toBeUndefined();

    // Modern SessionSettings + CheatCode + SaveData
    const v2Core = makeCoreOnlyReplay({
      sessionSettings: {
        countPerOp: 1,
        countPerOpDenomPot: 0,
        siDmaDuration: -1,
        expansionPak: true,
        saveType: 2,
        randomizeInterrupt: false,
        saveSource: SaveSource.Own,
      },
      cheatCodes: [
        { frame: 0, cheatIndex: 0, address: 0x80100000, value: 0x00000001 },
      ],
      saveData: [
        {
          frame: 0,
          kind: SaveDataKind.ControllerPak1,
          data: new Uint8Array([0xde, 0xad, 0xbe, 0xef]),
        },
      ],
    });
    const parsedV2 = await parseReplay(await serializeReplay(v2Core));
    expect(parsedV2.header.familyVersion).toBe(0);
    expect(parsedV2.sessionSettings?.saveSource).toBe(SaveSource.Own);
    expect(parsedV2.sessionSettings?.legacySaveLoadingDisabled).toBeUndefined();
    expect(parsedV2.cheatCodes).toEqual(v2Core.cheatCodes);
    expect(parsedV2.saveData).toEqual(v2Core.saveData);
    expect(parsedV2.hasSaveData).toBe(true);
    expect(parsedV2.hasRemixSettings).toBe(false);
    expect(parsedV2.remixSettings).toBeNull();
  });

  it("round-trips malformed RemixSettings kind 0 as totalCount == 0 (unknown marker)", async () => {
    const input = makeReplay({
      remixSettings: {
        toggles: null,
        togglesCaptureSource: null,
        cssDebugMenu: new Array<number>(76).fill(0),
        cssDebugMenuCaptureSource: RemixSettingsCaptureSource.SceneSwitch,
        modeGlobals: [0x00f7, ...new Array<number>(21).fill(0)],
        modeGlobalsCaptureSource: RemixSettingsCaptureSource.SceneSwitch,
        malformedKinds: [0],
      },
    });
    const parsed = await parseReplay(await serializeReplay(input));
    expect(parsed.header.familyVersion).toBe(5);
    expect(parsed.remixSettings?.toggles).toBeNull();
    expect(parsed.remixSettings?.togglesCaptureSource).toBe(0);
    expect(parsed.remixSettings?.malformedKinds).toEqual([]);
    expect(parsed.remixSettings?.cssDebugMenu).toHaveLength(76);
    expect(parsed.remixSettings?.modeGlobals?.[0]).toBe(0x00f7);
  });
});
