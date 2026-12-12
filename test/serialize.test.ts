import { describe, expect, it } from "vitest";
import {
  CLIENT_NAME_WIDTH,
  GAME_FAMILY_WIDTH,
  GOOD_NAME_WIDTH,
  V7_HEADER_SIZE,
  SMASH_64_FAMILY,
} from "../src/constants.js";
import { inflate } from "../src/compression.js";
import { serializeReplay } from "../src/serialize.js";
import type { SerializableReplay } from "../src/types.js";
import {
  makeCoreOnlyReplay,
  makeFrame,
  makeGameplaySettings,
  makeMatchSettings,
  makePauseSpan,
  makePausedFrame,
  makeReplay,
  makeStageSettings,
} from "./fixtures.js";

const FIXTURE_GOOD_NAME = "SmashRemix2.0.1";
const FIXTURE_CLIENT_NAME = "RMG-K v0.9.16";
const FIXTURE_FAMILY_VERSION = 4;
const FIXTURE_RECORDED_AT_EPOCH_MILLIS = 1_766_000_000_000;

/**
 * Independently builds the exact *uncompressed event stream* bytes
 * `docs/RMGR_SPEC.md` (format v6, `smash64` family v1) specifies for a small,
 * fully-known fixture replay, using nothing from `src/binary.ts` or
 * `src/serialize.ts` — a plain `DataView` at hand-computed offsets. This is
 * the real cross-check: `roundtrip.test.ts` only proves `serializeReplay` and
 * `parseReplay` agree with *each other*, which can't catch both of them
 * sharing the same wrong offset. This test proves `serializeReplay` matches
 * the written spec (and therefore the C++ writer, which the spec also
 * describes) byte for byte - for the compressed block itself, only that
 * decompressing it reproduces these exact bytes, since deflate's compressed
 * *encoding* isn't part of the spec (only "zlib deflate" is), while the
 * decompressed content is.
 */
function buildExpectedEventBytes(): Uint8Array {
  const EVENT_STREAM_SIZE =
    32 /* EventPayloads: code(1) + count(1) + 10 entries * 3 bytes each (30) */ +
    (1 + 132) /* MatchStart */ +
    (1 + 87) /* MatchSettings (family v4) */ +
    (1 + 9) /* InputFrame (countdown frame -1) */ +
    (1 + 71) /* StateFrame (countdown frame -1) */ +
    (1 + 8) /* RngSeed (countdown frame -1) */ +
    (1 + 9) /* InputFrame (ongoing frame 0) */ +
    (1 + 71) /* StateFrame (ongoing frame 0) */ +
    (1 + 8) /* RngSeed (ongoing frame 0) */ +
    (1 + 33) /* ItemUpdate */ +
    (1 + 5) /* StageHazardUpdate */ +
    4 * (1 + 14) /* PauseFrame (after frame 0, pauseIndex 0, ports 0-3) */ +
    (1 + 5) /* MatchEnd */ +
    (1 + 4); /* MatchResult */

  const buf = new ArrayBuffer(EVENT_STREAM_SIZE);
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);
  let o = 0;

  const putAscii = (str: string, width: number) => {
    const encoded = new TextEncoder().encode(str);
    bytes.set(encoded.subarray(0, width), o);
    o += width;
  };
  const putU8 = (v: number) => {
    view.setUint8(o, v);
    o += 1;
  };
  const putI8 = (v: number) => {
    view.setInt8(o, v);
    o += 1;
  };
  const putU16 = (v: number) => {
    view.setUint16(o, v, true);
    o += 2;
  };
  const putI32 = (v: number) => {
    view.setInt32(o, v, true);
    o += 4;
  };
  const putU32 = (v: number) => {
    view.setUint32(o, v, true);
    o += 4;
  };
  const putF32 = (v: number) => {
    view.setFloat32(o, v, true);
    o += 4;
  };

  // --- EventPayloads (0x01) ---
  putU8(0x01);
  putU8(10); // 10 declared entries (3 core + 7 smash64)
  putU8(0x02);
  putU16(132); // MatchStart
  putU8(0x03);
  putU16(9); // InputFrame
  putU8(0x05);
  putU16(5); // MatchEnd
  putU8(0x04);
  putU16(71); // StateFrame
  putU8(0x06);
  putU16(33); // ItemUpdate
  putU8(0x07);
  putU16(5); // StageHazardUpdate
  putU8(0x08);
  putU16(87); // MatchSettings
  putU8(0x09);
  putU16(4); // MatchResult
  putU8(0x0c);
  putU16(8); // RngSeed
  putU8(0x0d);
  putU16(14); // PauseFrame

  // --- MatchStart (0x02) ---
  putU8(0x02);
  putAscii("Alice", 32);
  putAscii("Bob", 32);
  putAscii("", 32);
  putAscii("", 32);
  putU8(0); // human
  putU8(0); // human
  putU8(2); // empty
  putU8(2); // empty

  // --- MatchSettings (0x08) ---
  putU8(0x08);
  putU8(0x10); // stageId
  putU8(2); // gameType
  putU8(2); // stockCountSetting
  putU8(100); // timeLimitMinutes
  putU8(100); // damageRatio
  putU8(0); // itemFrequency
  putU8(1); // teamsEnabled
  putU8(1); // handicapMode: on
  putU8(0x0b); // characterId[0]
  putU8(0x01); // characterId[1]
  putU8(0); // characterId[2]
  putU8(0); // characterId[3]
  putU8(0); // costumeId x4
  putU8(0);
  putU8(0);
  putU8(0);
  putU8(0); // teamColor x4
  putU8(0);
  putU8(0);
  putU8(0);
  putU8(1); // portTeam[0]
  putU8(2); // portTeam[1]
  putU8(0);
  putU8(0);
  putU8(10); // portHandicap[0]
  putU8(20); // portHandicap[1]
  putU8(0);
  putU8(0);
  putU8(0); // portCpuLevel x4 (both human, meaningless)
  putU8(0);
  putU8(0);
  putU8(0);
  putI32(0x12345678); // rngSeed (0x20)
  // 31 Gameplay Settings (0x24..0x42)
  putU8(1); // hitstun = Melee
  putU8(2); // hitlag = Melee
  putU8(0); // di
  putU8(0); // japaneseSounds
  putU8(0); // japaneseStunSleep
  putU8(0); // momentumSlide
  putU8(0); // shieldStun
  putU8(3); // zCancel = Auto
  putU8(0); // punishFailedZCancel
  putU8(0); // improvedAI
  putU8(0); // tripping
  putU8(0); // rage
  putU8(0); // footstoolJumping
  putU8(0); // airDodging
  putU8(0); // jabLocking
  putU8(0); // edgeCJumping
  putU8(0); // perfectShielding
  putU8(0); // parrying
  putU8(0); // spotDodging
  putU8(0); // fastFallAerials
  putU8(0); // ledgeTrumping
  putU8(0); // wallTeching
  putU8(0); // chargeSmashes
  putU8(0); // itemContainers
  putU8(0); // gameSpeed
  putU8(0); // specialZoom
  putU8(0); // blastzoneWarp
  putU8(0); // singleButtonMode
  putU8(0); // allItemsRDropAerial
  putU8(0); // moveStaling
  putU8(4); // stopwatchItem = Backfire Never
  // 8 Stage Settings (0x43..0x4A)
  putU8(1); // stageSelectLayout = Tournament
  putU8(0); // hazardMode
  putU8(0); // whispyMode
  putU8(0); // saffronPokemonRate
  putU8(0); // pokemonAnnouncer
  putU8(0); // dragonKingHUD
  putU8(0); // cameraMode
  putU8(1); // yoshiIslandCloudAnims = On
  // family v2+ (0x4B)
  putU8(1); // teamAttack = on
  // family v3+ (0x4C..0x56)
  putI32(0x11223344); // sceneSeed
  putU8(1); // sceneSeedValid
  putU16(12); // sceneSeedDraws
  putI32(0x11223344); // sceneSeedPrev

  // --- Countdown InputFrame (0x03), frame -1, port 0 ---
  putU8(0x03);
  putI32(-1); // frame
  putU8(0); // port
  putU16(0x1000); // buttons: Start held during countdown (raw device state)
  putI8(95); // raw unclamped stickX
  putI8(-90); // raw unclamped stickY

  // --- Countdown StateFrame (0x04), frame -1, port 0 ---
  putU8(0x04);
  putI32(-1); // frame
  putU8(0); // port
  putU8(0x0b); // characterId
  putU16(0x0005); // actionStateId (Entry)
  putF32(0.0); // positionX
  putF32(0.0); // positionY
  putI32(1); // facingDirection
  putF32(0.0); // velocityX
  putF32(0.0); // velocityY
  putU32(0); // damagePercent
  putI8(2); // stocksRemaining
  putU8(0); // jumpsRemaining
  putU8(0); // groundedState (0 = grounded)
  putU8(1); // hurtboxState (normal)
  putU16(0); // hitstunCounter
  putU32(0); // actionFrameCounter
  putU32(0); // comboHitCount
  putU32(0); // comboDamage
  putF32(1.0); // scaleX
  putF32(1.0); // scaleY
  putI32(0); // characterSpecific
  putI32(55); // shieldHealth
  putU8(1); // specialHitStatus
  putF32(0.0); // knockbackResist

  // --- RngSeed (0x0C), frame -1 ---
  putU8(0x0c);
  putI32(-1); // frame
  putI32(0x12345678); // seed

  // --- InputFrame (0x03), frame 0, port 0 ---
  putU8(0x03);
  putI32(0); // frame
  putU8(0); // port
  putU16(0x8001); // buttons: A + C-Right
  putI8(10); // stickX
  putI8(-20); // stickY

  // --- StateFrame (0x04), frame 0, port 0 ---
  putU8(0x04);
  putI32(0); // frame
  putU8(0); // port
  putU8(0x0b); // characterId
  putU16(0x000a); // actionStateId (Idle)
  putF32(1.5); // positionX
  putF32(-2.25); // positionY
  putI32(1); // facingDirection
  putF32(0.5); // velocityX
  putF32(-0.5); // velocityY
  putU32(42); // damagePercent
  putI8(2); // stocksRemaining
  putU8(1); // jumpsRemaining
  putU8(0); // groundedState (0 = grounded)
  putU8(1); // hurtboxState (normal)
  putU16(0); // hitstunCounter
  putU32(5); // actionFrameCounter
  putU32(3); // comboHitCount
  putU32(27); // comboDamage
  putF32(1.0); // scaleX
  putF32(1.0); // scaleY
  putI32(0); // characterSpecific
  putI32(55); // shieldHealth
  putU8(2); // specialHitStatus (respawn invincibility)
  putF32(140.0); // knockbackResist

  // --- RngSeed (0x0C), frame 0 ---
  putU8(0x0c);
  putI32(0); // frame
  putI32(-0x12345678); // seed

  // --- ItemUpdate (0x06), frame 0 ---
  putU8(0x06);
  putI32(0); // frame
  putU32(0x80123456); // objectAddress
  putU8(5); // linkId: Weapon
  putI32(0x02); // kind: ChargeShot
  putF32(12.5); // positionX
  putF32(-3.25); // positionY
  putF32(0.0); // positionZ
  putF32(5.0); // scaleX
  putF32(5.0); // scaleY

  // --- StageHazardUpdate (0x07), frame 0 ---
  putU8(0x07);
  putI32(0); // frame
  putU8(0x03); // hazardFlags: Whispy blowing right

  // --- PauseFrame (0x0D), after frame 0, pauseIndex 0, ports 0..3 ---
  for (let port = 0; port < 4; port++) {
    putU8(0x0d);
    putI32(0); // frame (last ongoing frame before pause)
    putU32(0); // pauseIndex
    putU8(port); // port
    putU16(port === 1 ? 0x1000 : 0); // buttons (port 1 tapped Start)
    putI8(port === 1 ? 85 : 0); // raw stickX
    putI8(port === 1 ? -40 : 0); // raw stickY
    putU8(1); // pausingPort
  }

  // --- MatchEnd (0x05) ---
  putU8(0x05);
  putI32(0); // finalFrame
  putU8(1); // endReason: normal

  // --- MatchResult (0x09) ---
  putU8(0x09);
  putI8(1); // port 0 placement
  putI8(-1); // port 1 never seated
  putI8(-1); // port 2 never seated
  putI8(-1); // port 3 never seated

  if (o !== EVENT_STREAM_SIZE) {
    throw new Error(
      `test bug: wrote ${o} bytes, expected ${EVENT_STREAM_SIZE}`,
    );
  }
  return bytes;
}

const FIXTURE_FILE_ID = "123e4567-e89b-42d3-a456-426614174000";

const FIXTURE: SerializableReplay = {
  fileId: FIXTURE_FILE_ID,
  gameFamily: SMASH_64_FAMILY,
  goodName: FIXTURE_GOOD_NAME,
  clientName: FIXTURE_CLIENT_NAME,
  recordedAtEpochMillis: FIXTURE_RECORDED_AT_EPOCH_MILLIS,
  matchStart: {
    playerNames: ["Alice", "Bob", "", ""],
    slotType: ["human", "human", "empty", "empty"],
  },
  matchSettings: {
    stageId: 0x10,
    gameType: 2,
    stockCountSetting: 2,
    timeLimitMinutes: 100,
    damageRatio: 100,
    itemFrequency: 0,
    teamsEnabled: true,
    handicapMode: "on",
    characterId: [0x0b, 0x01, 0, 0],
    costumeId: [0, 0, 0, 0],
    teamColor: [0, 0, 0, 0],
    portTeam: [1, 2, 0, 0],
    portHandicap: [10, 20, 0, 0],
    portCpuLevel: [0, 0, 0, 0],
    rngSeed: 0x12345678,
    gameplaySettings: makeGameplaySettings({
      hitstun: 1,
      hitlag: 2,
      zCancel: 3,
      stopwatchItem: 4,
    }),
    stageSettings: makeStageSettings({
      stageSelectLayout: 1,
      yoshiIslandCloudAnims: 1,
    }),
    teamAttack: true,
    sceneSeed: 0x11223344,
    sceneSeedValid: true,
    sceneSeedDraws: 12,
    sceneSeedPrev: 0x11223344,
  },
  countdownFrames: [
    {
      frame: -1,
      ports: {
        0: {
          input: {
            frame: -1,
            port: 0,
            buttons: 0x1000,
            stickX: 95,
            stickY: -90,
          },
          state: {
            frame: -1,
            port: 0,
            characterId: 0x0b,
            actionStateId: 0x0005,
            positionX: 0.0,
            positionY: 0.0,
            facingDirection: 1,
            velocityX: 0.0,
            velocityY: 0.0,
            damagePercent: 0,
            stocksRemaining: 2,
            jumpsRemaining: 0,
            grounded: true,
            hurtboxState: 1,
            hitstunCounter: 0,
            actionFrameCounter: 0,
            comboHitCount: 0,
            comboDamage: 0,
            scaleX: 1.0,
            scaleY: 1.0,
            characterSpecific: 0,
            shieldHealth: 55,
            specialHitStatus: 1,
            knockbackResist: 0.0,
          },
        },
      },
      items: [],
      hazardFlags: 0,
      rngSeed: 0x12345678,
    },
  ],
  frames: [
    {
      frame: 0,
      ports: {
        0: {
          input: {
            frame: 0,
            port: 0,
            buttons: 0x8001,
            stickX: 10,
            stickY: -20,
          },
          state: {
            frame: 0,
            port: 0,
            characterId: 0x0b,
            actionStateId: 0x000a,
            positionX: 1.5,
            positionY: -2.25,
            facingDirection: 1,
            velocityX: 0.5,
            velocityY: -0.5,
            damagePercent: 42,
            stocksRemaining: 2,
            jumpsRemaining: 1,
            grounded: true,
            hurtboxState: 1,
            hitstunCounter: 0,
            actionFrameCounter: 5,
            comboHitCount: 3,
            comboDamage: 27,
            scaleX: 1.0,
            scaleY: 1.0,
            characterSpecific: 0,
            shieldHealth: 55,
            specialHitStatus: 2,
            knockbackResist: 140.0,
          },
        },
      },
      items: [
        {
          frame: 0,
          objectAddress: 0x80123456,
          linkId: 5,
          kind: 0x02,
          positionX: 12.5,
          positionY: -3.25,
          positionZ: 0.0,
          scaleX: 5.0,
          scaleY: 5.0,
        },
      ],
      hazardFlags: 0x03,
      rngSeed: -0x12345678,
    },
  ],
  pauses: [
    {
      afterFrame: 0,
      pausingPort: 1,
      frames: [
        {
          frame: 0,
          pauseIndex: 0,
          pausingPort: 1,
          ports: {
            0: {
              frame: 0,
              pauseIndex: 0,
              port: 0,
              buttons: 0,
              stickX: 0,
              stickY: 0,
              pausingPort: 1,
            },
            1: {
              frame: 0,
              pauseIndex: 0,
              port: 1,
              buttons: 0x1000,
              stickX: 85,
              stickY: -40,
              pausingPort: 1,
            },
            2: {
              frame: 0,
              pauseIndex: 0,
              port: 2,
              buttons: 0,
              stickX: 0,
              stickY: 0,
              pausingPort: 1,
            },
            3: {
              frame: 0,
              pauseIndex: 0,
              port: 3,
              buttons: 0,
              stickX: 0,
              stickY: 0,
              pausingPort: 1,
            },
          },
        },
      ],
    },
  ],
  matchEnd: { finalFrame: 0, endReason: "normal" },
  matchResult: { placements: [1, -1, -1, -1] },
};

describe("serializeReplay wire format", () => {
  it("header and event stream match docs/RMGR_SPEC.md (v7) byte-for-byte for a fully-known fixture", async () => {
    const actual = await serializeReplay(FIXTURE);
    expect(actual.byteLength).toBeGreaterThan(V7_HEADER_SIZE);

    const header = actual.subarray(0, V7_HEADER_SIZE);
    const view = new DataView(actual.buffer, actual.byteOffset, V7_HEADER_SIZE);

    expect(new TextDecoder("ascii").decode(header.subarray(0x00, 0x04))).toBe(
      "RMGR",
    );
    expect(view.getUint8(0x04)).toBe(7); // version
    expect(view.getUint16(0x05, true)).toBe(FIXTURE_FAMILY_VERSION); // familyVersion
    expect(view.getUint8(0x07)).toBe(0); // reserved
    expect(
      new TextDecoder("ascii")
        .decode(header.subarray(0x08, 0x08 + GAME_FAMILY_WIDTH))
        .replace(/\0+$/, ""),
    ).toBe(SMASH_64_FAMILY);
    expect(
      new TextDecoder("utf-8")
        .decode(header.subarray(0x18, 0x18 + GOOD_NAME_WIDTH))
        .replace(/\0+$/, ""),
    ).toBe(FIXTURE_GOOD_NAME);
    expect(
      new TextDecoder("utf-8")
        .decode(header.subarray(0x58, 0x58 + CLIENT_NAME_WIDTH))
        .replace(/\0+$/, ""),
    ).toBe(FIXTURE_CLIENT_NAME);
    expect(Number(view.getBigUint64(0x78, true))).toBe(
      FIXTURE_RECORDED_AT_EPOCH_MILLIS,
    );
    const uncompressedLength = view.getUint32(0x80, true);
    const compressedLength = view.getUint32(0x84, true);
    expect(compressedLength).toBe(actual.byteLength - V7_HEADER_SIZE);
    // fileId: the 16 raw bytes of the UUID string, in string order.
    expect(Array.from(header.subarray(0x88, 0x98))).toEqual([
      0x12, 0x3e, 0x45, 0x67, 0xe8, 0x9b, 0x42, 0xd3, 0xa4, 0x56, 0x42, 0x66,
      0x14, 0x17, 0x40, 0x00,
    ]);

    const expectedEventBytes = buildExpectedEventBytes();
    expect(uncompressedLength).toBe(expectedEventBytes.byteLength);

    const decompressed = await inflate(
      actual.subarray(V7_HEADER_SIZE, V7_HEADER_SIZE + compressedLength),
    );
    expect(decompressed).toEqual(expectedEventBytes);
  });

  it("header is exactly V7_HEADER_SIZE (152) bytes", async () => {
    const bytes = await serializeReplay(FIXTURE);
    expect(V7_HEADER_SIZE).toBe(152);
    expect(bytes.byteLength).toBeGreaterThan(V7_HEADER_SIZE);
  });

  it("writes familyVersion 5 for smash64 with v5 data, 4 for v4 data, 3 without v4/v5 data, and 0 for core-only files", async () => {
    const smashV5Bytes = await serializeReplay(
      makeReplay({
        hasRemixSettings: true,
        matchSettings: {
          ...FIXTURE.matchSettings!,
          sceneFrameCounter: 707,
          itemToggles: 0x0000_0001_000f_1234n,
        },
      }),
    );
    const smashV5View = new DataView(
      smashV5Bytes.buffer,
      smashV5Bytes.byteOffset,
      V7_HEADER_SIZE,
    );
    expect(smashV5View.getUint16(0x05, true)).toBe(5);

    const smashV4Bytes = await serializeReplay(FIXTURE);
    const smashV4View = new DataView(
      smashV4Bytes.buffer,
      smashV4Bytes.byteOffset,
      V7_HEADER_SIZE,
    );
    expect(smashV4View.getUint16(0x05, true)).toBe(4);

    const smashV3Bytes = await serializeReplay(makeReplay());
    const smashV3View = new DataView(
      smashV3Bytes.buffer,
      smashV3Bytes.byteOffset,
      V7_HEADER_SIZE,
    );
    expect(smashV3View.getUint16(0x05, true)).toBe(3);
    const v3CompLen = smashV3View.getUint32(0x84, true);
    const v3Events = await inflate(
      smashV3Bytes.subarray(V7_HEADER_SIZE, V7_HEADER_SIZE + v3CompLen),
    );
    expect(v3Events[0]).toBe(0x01); // EventPayloads
    expect(v3Events[1]).toBe(9); // 3 core + 6 smash64 v3 (no 0x0D PauseFrame)

    const coreBytes = await serializeReplay(makeCoreOnlyReplay());
    const coreView = new DataView(
      coreBytes.buffer,
      coreBytes.byteOffset,
      V7_HEADER_SIZE,
    );
    expect(coreView.getUint16(0x05, true)).toBe(0);
  });

  it("rejects countdownFrames entries with frame >= 0 and frames entries with frame < 0", async () => {
    await expect(
      serializeReplay(
        makeReplay({
          countdownFrames: [makeFrame(0)],
        }),
      ),
    ).rejects.toThrow(
      /countdownFrames must only contain negative frame numbers/,
    );

    await expect(
      serializeReplay(
        makeReplay({
          countdownFrames: [makeFrame(-1), makeFrame(5)],
        }),
      ),
    ).rejects.toThrow(/got frame 5/);

    await expect(
      serializeReplay(
        makeReplay({
          frames: [makeFrame(-1), makeFrame(0)],
        }),
      ),
    ).rejects.toThrow(
      /frames must only contain non-negative frame numbers.*countdownFrames/,
    );
  });

  it("rejects inconsistent PauseSpan / PausedFrame / PauseFrame fields and duplicate pause spans", async () => {
    // Mismatched PausedFrame.frame vs PauseSpan.afterFrame
    await expect(
      serializeReplay(
        makeReplay({
          pauses: [
            {
              afterFrame: 0,
              pausingPort: 0,
              frames: [makePausedFrame(1, 0, 0)],
            },
          ],
        }),
      ),
    ).rejects.toThrow(
      /PausedFrame\.frame \(1\) does not match PauseSpan\.afterFrame \(0\)/,
    );

    // Mismatched PausedFrame.pausingPort vs PauseSpan.pausingPort
    await expect(
      serializeReplay(
        makeReplay({
          pauses: [
            {
              afterFrame: 0,
              pausingPort: 0,
              frames: [makePausedFrame(0, 0, 1)],
            },
          ],
        }),
      ),
    ).rejects.toThrow(
      /PausedFrame\.pausingPort \(1\) does not match PauseSpan\.pausingPort \(0\)/,
    );

    // Mismatched inner PauseFrame.frame
    await expect(
      serializeReplay(
        makeReplay({
          pauses: [
            {
              afterFrame: 0,
              pausingPort: 0,
              frames: [makePausedFrame(0, 0, 0, { 1: { frame: 2 } })],
            },
          ],
        }),
      ),
    ).rejects.toThrow(
      /PauseFrame\.frame \(2\) does not match PauseSpan\.afterFrame \(0\)/,
    );

    // Mismatched inner PauseFrame.pauseIndex
    await expect(
      serializeReplay(
        makeReplay({
          pauses: [
            {
              afterFrame: 0,
              pausingPort: 0,
              frames: [makePausedFrame(0, 0, 0, { 0: { pauseIndex: 3 } })],
            },
          ],
        }),
      ),
    ).rejects.toThrow(
      /PauseFrame\.pauseIndex \(3\) does not match PausedFrame\.pauseIndex \(0\)/,
    );

    // Mismatched inner PauseFrame.port vs port key
    await expect(
      serializeReplay(
        makeReplay({
          pauses: [
            {
              afterFrame: 0,
              pausingPort: 0,
              frames: [makePausedFrame(0, 0, 0, { 0: { port: 2 } })],
            },
          ],
        }),
      ),
    ).rejects.toThrow(/PauseFrame\.port \(2\) does not match port key \(0\)/);

    // Mismatched inner PauseFrame.pausingPort
    await expect(
      serializeReplay(
        makeReplay({
          pauses: [
            {
              afterFrame: 0,
              pausingPort: 0,
              frames: [makePausedFrame(0, 0, 0, { 0: { pausingPort: 3 } })],
            },
          ],
        }),
      ),
    ).rejects.toThrow(
      /PauseFrame\.pausingPort \(3\) does not match PauseSpan\.pausingPort \(0\)/,
    );

    // Duplicate pauseIndex in one PauseSpan
    await expect(
      serializeReplay(
        makeReplay({
          pauses: [
            {
              afterFrame: 0,
              pausingPort: 0,
              frames: [makePausedFrame(0, 0, 0), makePausedFrame(0, 0, 0)],
            },
          ],
        }),
      ),
    ).rejects.toThrow(/duplicate PausedFrame pauseIndex 0/);

    // Duplicate PauseSpan for the same afterFrame
    await expect(
      serializeReplay(
        makeReplay({
          pauses: [makePauseSpan(0, 1, 0), makePauseSpan(0, 1, 1)],
        }),
      ),
    ).rejects.toThrow(/duplicate PauseSpan for afterFrame 0/);

    // Contradictory hasPauseData: false with pauses, countdownFrames, or finalFrame < 0
    await expect(
      serializeReplay(
        makeReplay({
          hasPauseData: false,
          pauses: [makePauseSpan(0, 1, 0)],
        }),
      ),
    ).rejects.toThrow(/hasPauseData to false/);

    await expect(
      serializeReplay(
        makeReplay({
          hasPauseData: false,
          countdownFrames: [makeFrame(-1)],
        }),
      ),
    ).rejects.toThrow(/hasPauseData to false/);

    await expect(
      serializeReplay(
        makeReplay({
          hasPauseData: false,
          frames: [],
          matchEnd: { finalFrame: -1, endReason: "aborted" },
        }),
      ),
    ).rejects.toThrow(/hasPauseData to false/);
  });

  it("range-checks PauseSpan.afterFrame, PausedFrame.pauseIndex, port, and pausingPort", async () => {
    // Negative or non-integer afterFrame
    await expect(
      serializeReplay(
        makeReplay({
          pauses: [makePauseSpan(-1, 1, 0)],
        }),
      ),
    ).rejects.toThrow(/invalid PauseSpan\.afterFrame \(-1\)/);

    await expect(
      serializeReplay(
        makeReplay({
          pauses: [makePauseSpan(1.5, 1, 0)],
        }),
      ),
    ).rejects.toThrow(/invalid PauseSpan\.afterFrame \(1\.5\)/);

    // Out-of-range pausingPort
    await expect(
      serializeReplay(
        makeReplay({
          pauses: [makePauseSpan(0, 1, 4 as never)],
        }),
      ),
    ).rejects.toThrow(/invalid PauseSpan\.pausingPort \(4\)/);

    await expect(
      serializeReplay(
        makeReplay({
          pauses: [makePauseSpan(0, 1, -1 as never)],
        }),
      ),
    ).rejects.toThrow(/invalid PauseSpan\.pausingPort \(-1\)/);

    // Out-of-range or non-integer pauseIndex
    await expect(
      serializeReplay(
        makeReplay({
          pauses: [
            {
              afterFrame: 0,
              pausingPort: 0,
              frames: [makePausedFrame(0, -1, 0)],
            },
          ],
        }),
      ),
    ).rejects.toThrow(/invalid PausedFrame\.pauseIndex \(-1\)/);

    await expect(
      serializeReplay(
        makeReplay({
          pauses: [
            {
              afterFrame: 0,
              pausingPort: 0,
              frames: [makePausedFrame(0, 0x1_0000_0000, 0)],
            },
          ],
        }),
      ),
    ).rejects.toThrow(/invalid PausedFrame\.pauseIndex/);

    await expect(
      serializeReplay(
        makeReplay({
          pauses: [
            {
              afterFrame: 0,
              pausingPort: 0,
              frames: [makePausedFrame(0, 0.5, 0)],
            },
          ],
        }),
      ),
    ).rejects.toThrow(/invalid PausedFrame\.pauseIndex \(0\.5\)/);

    // Invalid port key (e.g. port 7) must throw rather than being silently dropped
    await expect(
      serializeReplay(
        makeReplay({
          pauses: [
            {
              afterFrame: 0,
              pausingPort: 0,
              frames: [
                {
                  frame: 0,
                  pauseIndex: 0,
                  pausingPort: 0,
                  ports: {
                    7: {
                      frame: 0,
                      pauseIndex: 0,
                      port: 7,
                      buttons: 0,
                      stickX: 0,
                      stickY: 0,
                      pausingPort: 0,
                    },
                  } as never,
                },
              ],
            },
          ],
        }),
      ),
    ).rejects.toThrow(/invalid PausedFrame port key "7"/);
  });

  it("rejects an unsupported gameFamily rather than writing smash64 payloads under it", async () => {
    await expect(
      serializeReplay({ ...FIXTURE, gameFamily: "mk64" }),
    ).rejects.toThrow(/unsupported gameFamily "mk64"/);
  });

  it("rejects mismatched gameFamily and matchSettings/matchResult", async () => {
    await expect(
      serializeReplay({ ...FIXTURE, matchSettings: null }),
    ).rejects.toThrow(/matchSettings\/matchResult/);
    await expect(
      serializeReplay({ ...FIXTURE, matchResult: null }),
    ).rejects.toThrow(/matchSettings\/matchResult/);
    await expect(
      serializeReplay(
        makeCoreOnlyReplay({ matchSettings: FIXTURE.matchSettings! }),
      ),
    ).rejects.toThrow(/gameFamily is empty/);
  });

  it("zero-pads clientName when omitted and writes only the 3 core EventPayloads entries for core-only files", async () => {
    const core = makeCoreOnlyReplay();
    const { clientName: _omit, ...withoutClient } = core;
    void _omit;
    const bytes = await serializeReplay(withoutClient);
    const clientSlice = bytes.subarray(0x58, 0x58 + CLIENT_NAME_WIDTH);
    expect(clientSlice.every((b) => b === 0)).toBe(true);

    const view = new DataView(bytes.buffer, bytes.byteOffset, V7_HEADER_SIZE);
    const compressedLength = view.getUint32(0x84, true);
    const decompressed = await inflate(
      bytes.subarray(V7_HEADER_SIZE, V7_HEADER_SIZE + compressedLength),
    );
    expect(decompressed[0]).toBe(0x01); // EventPayloads
    expect(decompressed[1]).toBe(3); // MatchStart, InputFrame, MatchEnd only
  });

  it("writes backupErrorFlags as the 100th MatchSettings byte for familyVersion 6 and a 99-byte MatchSettings for familyVersion 5", async () => {
    async function matchSettingsBytes(
      backupErrorFlags: number | undefined,
    ): Promise<{ familyVersion: number; declared: number; bytes: Uint8Array }> {
      const file = await serializeReplay(
        makeReplay({
          matchSettings: makeMatchSettings({
            sceneFrameCounter: 0x01020304,
            itemToggles: 0n,
            ...(backupErrorFlags === undefined ? {} : { backupErrorFlags }),
          }),
        }),
      );
      const header = new DataView(file.buffer, file.byteOffset, V7_HEADER_SIZE);
      const compLen = header.getUint32(0x84, true);
      const events = await inflate(
        file.subarray(V7_HEADER_SIZE, V7_HEADER_SIZE + compLen),
      );
      const view = new DataView(
        events.buffer,
        events.byteOffset,
        events.byteLength,
      );
      const count = view.getUint8(1);
      const sizes = new Map<number, number>();
      for (let i = 0; i < count; i++) {
        sizes.set(view.getUint8(2 + i * 3), view.getUint16(3 + i * 3, true));
      }
      const declared = sizes.get(0x08)!;
      // Walk the stream: MatchSettings follows MatchStart (and the optional
      // core events, none of which are present in this fixture).
      let o = 2 + count * 3;
      while (events[o] !== 0x08) o += 1 + sizes.get(events[o]!)!;
      return {
        familyVersion: header.getUint16(0x05, true),
        declared,
        bytes: events.subarray(o + 1, o + 1 + declared),
      };
    }

    const v6 = await matchSettingsBytes(0x0a);
    expect(v6.familyVersion).toBe(6);
    expect(v6.declared).toBe(100);
    expect(v6.bytes).toHaveLength(100);
    expect(v6.bytes[0x63]).toBe(0x0a);

    const v5 = await matchSettingsBytes(undefined);
    expect(v5.familyVersion).toBe(5);
    expect(v5.declared).toBe(99);
    expect(v5.bytes).toHaveLength(99);
  });

  it("matches docs/RMGR_SPEC.md byte-for-byte for a familyVersion 5 fixture with SessionSettings, CheatCode, SaveData, MatchSettings (99 B), and RemixSettings (0x0F)", async () => {
    const saveBytes = new Uint8Array(260);
    saveBytes[0] = 0x53;
    saveBytes[1] = 0x52;
    saveBytes[256] = 0xaa;
    saveBytes[259] = 0xbb;

    const v5Fixture: SerializableReplay = {
      fileId: FIXTURE_FILE_ID,
      gameFamily: SMASH_64_FAMILY,
      goodName: FIXTURE_GOOD_NAME,
      clientName: FIXTURE_CLIENT_NAME,
      recordedAtEpochMillis: FIXTURE_RECORDED_AT_EPOCH_MILLIS,
      matchStart: {
        playerNames: ["Alice", "Bob", "", ""],
        slotType: ["human", "human", "empty", "empty"],
      },
      sessionSettings: {
        countPerOp: 1,
        countPerOpDenomPot: 0,
        siDmaDuration: -1,
        expansionPak: true,
        saveType: 2,
        randomizeInterrupt: false,
        saveSource: 1,
      },
      cheatCodes: [
        { frame: 0, cheatIndex: 0, address: 0x800a4ad0, value: 0x00000016 },
      ],
      saveData: [{ frame: 0, kind: 1, data: saveBytes }],
      matchSettings: {
        ...FIXTURE.matchSettings!,
        sceneFrameCounter: 707,
        itemToggles: 0x0000_0001_000f_1234n,
      },
      remixSettings: {
        toggles: [11, 22],
        togglesCaptureSource: 0,
        cssDebugMenu: [5, 0, 0, 0],
        cssDebugMenuCaptureSource: 0,
        modeGlobals: [0x00f7, 3],
        modeGlobalsCaptureSource: 0,
        malformedKinds: [],
      },
      frames: [makeFrame(0, [0])],
      matchEnd: { finalFrame: 0, endReason: "normal" },
      matchResult: { placements: [2, -1, -1, -1] },
    };

    const actual = await serializeReplay(v5Fixture);
    const headerView = new DataView(
      actual.buffer,
      actual.byteOffset,
      V7_HEADER_SIZE,
    );
    expect(headerView.getUint16(0x05, true)).toBe(5);
    const compLen = headerView.getUint32(0x84, true);
    const decompressed = await inflate(
      actual.subarray(V7_HEADER_SIZE, V7_HEADER_SIZE + compLen),
    );

    // Independently construct expected bytes using DataView from spec offsets
    const EXPECTED_SIZE =
      2 +
      14 * 3 /* EventPayloads: 6 core + 8 smash64 */ +
      (1 + 132) /* MatchStart */ +
      (1 + 16) /* SessionSettings */ +
      (1 + 14) /* CheatCode */ +
      2 * (1 + 272) /* SaveData: 260 bytes -> 2 chunks */ +
      (1 + 99) /* MatchSettings (fv5) */ +
      3 * (1 + 268) /* RemixSettings: kinds 0, 1, 2 (1 chunk each) */ +
      (1 + 9) /* InputFrame */ +
      (1 + 71) /* StateFrame */ +
      (1 + 5) /* MatchEnd */ +
      (1 + 4); /* MatchResult */

    expect(decompressed.byteLength).toBe(EXPECTED_SIZE);

    const view = new DataView(
      decompressed.buffer,
      decompressed.byteOffset,
      decompressed.byteLength,
    );
    let o = 0;

    // EventPayloads (0x01): 14 entries
    expect(view.getUint8(o++)).toBe(0x01);
    expect(view.getUint8(o++)).toBe(14);
    const declared = new Map<number, number>();
    for (let i = 0; i < 14; i++) {
      const code = view.getUint8(o++);
      const size = view.getUint16(o, true);
      o += 2;
      declared.set(code, size);
    }
    expect(declared.get(0x0a)).toBe(16);
    expect(declared.get(0x0b)).toBe(14);
    expect(declared.get(0x0e)).toBe(272);
    expect(declared.get(0x08)).toBe(99);
    expect(declared.get(0x0f)).toBe(268);

    // MatchStart (0x02)
    expect(view.getUint8(o)).toBe(0x02);
    o += 1 + 132;

    // SessionSettings (0x0A) immediately after MatchStart
    expect(view.getUint8(o++)).toBe(0x0a);
    expect(view.getUint32(o, true)).toBe(1); // countPerOp
    expect(view.getUint32(o + 4, true)).toBe(0); // countPerOpDenomPot
    expect(view.getInt32(o + 8, true)).toBe(-1); // siDmaDuration
    expect(view.getUint8(o + 12)).toBe(1); // expansionPak
    expect(view.getUint8(o + 13)).toBe(2); // saveType
    expect(view.getUint8(o + 14)).toBe(0); // randomizeInterrupt
    expect(view.getUint8(o + 15)).toBe(1); // saveSource
    o += 16;

    // CheatCode (0x0B)
    expect(view.getUint8(o++)).toBe(0x0b);
    expect(view.getInt32(o, true)).toBe(0);
    expect(view.getUint16(o + 4, true)).toBe(0);
    expect(view.getUint32(o + 6, true)).toBe(0x800a4ad0);
    expect(view.getUint32(o + 10, true)).toBe(0x00000016);
    o += 14;

    // SaveData (0x0E) chunk 0 (offset 0) and chunk 1 (offset 256)
    expect(view.getUint8(o++)).toBe(0x0e);
    expect(view.getInt32(o, true)).toBe(0); // frame
    expect(view.getUint8(o + 4)).toBe(1); // kind = SRAM
    expect(view.getUint32(o + 8, true)).toBe(260); // totalSize
    expect(view.getUint32(o + 12, true)).toBe(0); // offset
    expect(decompressed[o + 16]).toBe(0x53);
    expect(decompressed[o + 17]).toBe(0x52);
    o += 272;

    expect(view.getUint8(o++)).toBe(0x0e);
    expect(view.getUint32(o + 8, true)).toBe(260); // totalSize
    expect(view.getUint32(o + 12, true)).toBe(256); // offset
    expect(decompressed[o + 16]).toBe(0xaa);
    expect(decompressed[o + 19]).toBe(0xbb);
    // Remaining 252 bytes zero-padded
    expect(decompressed.subarray(o + 20, o + 272).every((b) => b === 0)).toBe(
      true,
    );
    o += 272;

    // MatchSettings (0x08), 99 bytes
    expect(view.getUint8(o++)).toBe(0x08);
    expect(view.getUint32(o + 0x57, true)).toBe(707); // sceneFrameCounter
    expect(view.getBigUint64(o + 0x5b, true)).toBe(0x0000_0001_000f_1234n); // itemToggles
    o += 99;

    // RemixSettings (0x0F) kinds 0, 1, 2 directly after MatchSettings
    const expectedKinds: Array<[number, number[]]> = [
      [0, [11, 22]],
      [1, [5, 0, 0, 0]],
      [2, [0x00f7, 3]],
    ];
    for (const [kind, vals] of expectedKinds) {
      expect(view.getUint8(o++)).toBe(0x0f);
      expect(view.getUint8(o)).toBe(kind);
      expect(view.getUint8(o + 1)).toBe(0); // captureSource
      expect(view.getUint8(o + 2)).toBe(0); // reserved[0]
      expect(view.getUint8(o + 3)).toBe(0); // reserved[1]
      expect(view.getUint32(o + 4, true)).toBe(vals.length); // totalCount
      expect(view.getUint32(o + 8, true)).toBe(0); // offset
      for (let i = 0; i < 64; i++) {
        expect(view.getUint32(o + 12 + i * 4, true)).toBe(vals[i] ?? 0);
      }
      o += 268;
    }

    // InputFrame immediately follows RemixSettings
    expect(view.getUint8(o)).toBe(0x03);
  });

  it("rejects contradictory v5/core flags, malformed RemixSettings kind 1/2, SessionSettings range errors, and invalid itemToggles types", async () => {
    await expect(
      serializeReplay(
        makeReplay({
          hasCheatCodeData: false,
          cheatCodes: [
            { frame: 0, cheatIndex: 0, address: 0x80000000, value: 1 },
          ],
        }),
      ),
    ).rejects.toThrow(/hasCheatCodeData to false/);

    await expect(
      serializeReplay(
        makeReplay({
          hasSaveData: false,
          saveData: [{ frame: 0, kind: 1, data: new Uint8Array([1]) }],
        }),
      ),
    ).rejects.toThrow(/hasSaveData to false/);

    await expect(
      serializeReplay(
        makeReplay({
          hasRemixSettings: false,
          matchSettings: {
            ...FIXTURE.matchSettings!,
            sceneFrameCounter: 10,
          },
        }),
      ),
    ).rejects.toThrow(/hasRemixSettings to false/);

    await expect(
      serializeReplay(
        makeReplay({
          hasPauseData: false,
          hasRemixSettings: true,
        }),
      ),
    ).rejects.toThrow(/hasPauseData to false/);

    // SessionSettings legacy vs modern conflicts
    await expect(
      serializeReplay(
        makeReplay({
          sessionSettings: {
            countPerOp: 1,
            countPerOpDenomPot: 0,
            siDmaDuration: -1,
            expansionPak: true,
            saveType: 2,
            randomizeInterrupt: false,
            saveSource: 1,
            legacySaveLoadingDisabled: true,
          },
        }),
      ),
    ).rejects.toThrow(/both saveSource and legacySaveLoadingDisabled/);

    await expect(
      serializeReplay(
        makeReplay({
          sessionSettings: {
            countPerOp: 1,
            countPerOpDenomPot: 0,
            siDmaDuration: -1,
            expansionPak: true,
            saveType: 2,
            randomizeInterrupt: false,
            legacySaveLoadingDisabled: true,
          },
          hasSaveData: true,
        }),
      ),
    ).rejects.toThrow(
      /legacySaveLoadingDisabled cannot be combined with SaveData/,
    );

    await expect(
      serializeReplay(
        makeReplay({
          sessionSettings: {
            countPerOp: 1,
            countPerOpDenomPot: 0,
            siDmaDuration: -1,
            expansionPak: true,
            saveType: 2,
            randomizeInterrupt: false,
            saveSource: 0,
          },
          hasSaveData: false,
        }),
      ),
    ).rejects.toThrow(
      /hasSaveData to false when writing non-legacy SessionSettings/,
    );

    // SessionSettings range checks
    const baseSession = {
      countPerOp: 1,
      countPerOpDenomPot: 0,
      siDmaDuration: -1,
      expansionPak: true,
      saveType: 2,
      randomizeInterrupt: false,
      saveSource: 0,
    };
    await expect(
      serializeReplay(
        makeReplay({ sessionSettings: { ...baseSession, countPerOp: -1 } }),
      ),
    ).rejects.toThrow(/invalid SessionSettings\.countPerOp/);
    await expect(
      serializeReplay(
        makeReplay({
          sessionSettings: {
            ...baseSession,
            countPerOpDenomPot: 0x1_0000_0000,
          },
        }),
      ),
    ).rejects.toThrow(/invalid SessionSettings\.countPerOpDenomPot/);
    await expect(
      serializeReplay(
        makeReplay({
          sessionSettings: { ...baseSession, siDmaDuration: 0x8000_0000 },
        }),
      ),
    ).rejects.toThrow(/invalid SessionSettings\.siDmaDuration/);
    await expect(
      serializeReplay(
        makeReplay({ sessionSettings: { ...baseSession, saveType: 256 } }),
      ),
    ).rejects.toThrow(/invalid SessionSettings\.saveType/);
    await expect(
      serializeReplay(
        makeReplay({ sessionSettings: { ...baseSession, saveSource: -1 } }),
      ),
    ).rejects.toThrow(/invalid SessionSettings\.saveSource/);

    // Malformed RemixSettings kind 1 or kind 2 refuses to serialize
    await expect(
      serializeReplay(
        makeReplay({
          remixSettings: {
            toggles: null,
            togglesCaptureSource: null,
            cssDebugMenu: null,
            cssDebugMenuCaptureSource: null,
            modeGlobals: [0x00f7],
            modeGlobalsCaptureSource: 0,
            malformedKinds: [1],
          },
        }),
      ),
    ).rejects.toThrow(
      /refusing to serialize RemixSettings with malformed kind\(s\) \[1\]/,
    );

    await expect(
      serializeReplay(
        makeReplay({
          remixSettings: {
            toggles: null,
            togglesCaptureSource: null,
            cssDebugMenu: null,
            cssDebugMenuCaptureSource: null,
            modeGlobals: null,
            modeGlobalsCaptureSource: null,
            malformedKinds: [1, 2],
          },
        }),
      ),
    ).rejects.toThrow(
      /refusing to serialize RemixSettings with malformed kind\(s\) \[1, 2\]/,
    );

    await expect(
      serializeReplay(
        makeReplay({
          saveData: [{ frame: 0, kind: 9, data: new Uint8Array([1]) }],
        }),
      ),
    ).rejects.toThrow(/invalid SaveDataGroup\.kind/);

    // itemToggles runtime type check (non-bigint) and range checks
    await expect(
      serializeReplay(
        makeReplay({
          matchSettings: {
            ...FIXTURE.matchSettings!,
            itemToggles: 123 as unknown as bigint,
          },
        }),
      ),
    ).rejects.toThrow(TypeError);

    await expect(
      serializeReplay(
        makeReplay({
          matchSettings: {
            ...FIXTURE.matchSettings!,
            itemToggles: -1n,
          },
        }),
      ),
    ).rejects.toThrow(RangeError);

    await expect(
      serializeReplay(
        makeReplay({
          matchSettings: {
            ...FIXTURE.matchSettings!,
            itemToggles: 0x1_0000_0000_0000_0000n,
          },
        }),
      ),
    ).rejects.toThrow(RangeError);
  });

  it("always declares SaveData (0x0E) for modern SessionSettings even with zero SaveData events, and omits 0x0E for legacy saveLoadingDisabled", async () => {
    const readDeclaredCodes = async (
      bytes: Uint8Array,
    ): Promise<Set<number>> => {
      const hv = new DataView(bytes.buffer, bytes.byteOffset, V7_HEADER_SIZE);
      const compLen = hv.getUint32(0x84, true);
      const ev = await inflate(
        bytes.subarray(V7_HEADER_SIZE, V7_HEADER_SIZE + compLen),
      );
      const count = ev[1]!;
      const codes = new Set<number>();
      for (let i = 0; i < count; i++) {
        codes.add(ev[2 + i * 3]!);
      }
      return codes;
    };

    const modernBytes = await serializeReplay(
      makeCoreOnlyReplay({
        sessionSettings: {
          countPerOp: 1,
          countPerOpDenomPot: 0,
          siDmaDuration: -1,
          expansionPak: true,
          saveType: 2,
          randomizeInterrupt: false,
          saveSource: 1,
        },
      }),
    );
    const modernCodes = await readDeclaredCodes(modernBytes);
    expect(modernCodes.has(0x0a)).toBe(true);
    expect(modernCodes.has(0x0e)).toBe(true);

    const legacyBytes = await serializeReplay(
      makeCoreOnlyReplay({
        sessionSettings: {
          countPerOp: 1,
          countPerOpDenomPot: 0,
          siDmaDuration: -1,
          expansionPak: true,
          saveType: 2,
          randomizeInterrupt: false,
          legacySaveLoadingDisabled: true,
        },
      }),
    );
    const legacyCodes = await readDeclaredCodes(legacyBytes);
    expect(legacyCodes.has(0x0a)).toBe(true);
    expect(legacyCodes.has(0x0e)).toBe(false);
  });
});
