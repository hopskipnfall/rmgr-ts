import { describe, expect, it } from "vitest";
import {
  CLIENT_NAME_WIDTH,
  GAME_FAMILY_WIDTH,
  GOOD_NAME_WIDTH,
  HEADER_SIZE,
  SMASH_64_FAMILY,
  SMASH_64_FAMILY_VERSION,
} from "../src/constants.js";
import { inflate } from "../src/compression.js";
import { serializeReplay } from "../src/serialize.js";
import type { SerializableReplay } from "../src/types.js";
import {
  makeCoreOnlyReplay,
  makeFrame,
  makeGameplaySettings,
  makePauseSpan,
  makePausedFrame,
  makeReplay,
  makeStageSettings,
} from "./fixtures.js";

const FIXTURE_GOOD_NAME = "SmashRemix2.0.1";
const FIXTURE_CLIENT_NAME = "RMG-K v0.9.16";
const FIXTURE_FAMILY_VERSION = SMASH_64_FAMILY_VERSION;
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

const FIXTURE: SerializableReplay = {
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
  it("header and event stream match docs/RMGR_SPEC.md (v6) byte-for-byte for a fully-known fixture", async () => {
    const actual = await serializeReplay(FIXTURE);
    expect(actual.byteLength).toBeGreaterThan(HEADER_SIZE);

    const header = actual.subarray(0, HEADER_SIZE);
    const view = new DataView(actual.buffer, actual.byteOffset, HEADER_SIZE);

    expect(new TextDecoder("ascii").decode(header.subarray(0x00, 0x04))).toBe(
      "RMGR",
    );
    expect(view.getUint8(0x04)).toBe(6); // version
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
    expect(compressedLength).toBe(actual.byteLength - HEADER_SIZE);

    const expectedEventBytes = buildExpectedEventBytes();
    expect(uncompressedLength).toBe(expectedEventBytes.byteLength);

    const decompressed = await inflate(
      actual.subarray(HEADER_SIZE, HEADER_SIZE + compressedLength),
    );
    expect(decompressed).toEqual(expectedEventBytes);
  });

  it("header is exactly HEADER_SIZE (136) bytes", async () => {
    const bytes = await serializeReplay(FIXTURE);
    expect(HEADER_SIZE).toBe(136);
    expect(bytes.byteLength).toBeGreaterThan(HEADER_SIZE);
  });

  it("writes familyVersion 4 for smash64 with v4 data, 3 for smash64 without v4 data (without 0x0D), and 0 for core-only files", async () => {
    const smashV4Bytes = await serializeReplay(FIXTURE);
    const smashV4View = new DataView(
      smashV4Bytes.buffer,
      smashV4Bytes.byteOffset,
      HEADER_SIZE,
    );
    expect(smashV4View.getUint16(0x05, true)).toBe(SMASH_64_FAMILY_VERSION);

    const smashV3Bytes = await serializeReplay(makeReplay());
    const smashV3View = new DataView(
      smashV3Bytes.buffer,
      smashV3Bytes.byteOffset,
      HEADER_SIZE,
    );
    expect(smashV3View.getUint16(0x05, true)).toBe(3);
    const v3CompLen = smashV3View.getUint32(0x84, true);
    const v3Events = await inflate(
      smashV3Bytes.subarray(HEADER_SIZE, HEADER_SIZE + v3CompLen),
    );
    expect(v3Events[0]).toBe(0x01); // EventPayloads
    expect(v3Events[1]).toBe(9); // 3 core + 6 smash64 v3 (no 0x0D PauseFrame)

    const coreBytes = await serializeReplay(makeCoreOnlyReplay());
    const coreView = new DataView(
      coreBytes.buffer,
      coreBytes.byteOffset,
      HEADER_SIZE,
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

    const view = new DataView(bytes.buffer, bytes.byteOffset, HEADER_SIZE);
    const compressedLength = view.getUint32(0x84, true);
    const decompressed = await inflate(
      bytes.subarray(HEADER_SIZE, HEADER_SIZE + compressedLength),
    );
    expect(decompressed[0]).toBe(0x01); // EventPayloads
    expect(decompressed[1]).toBe(3); // MatchStart, InputFrame, MatchEnd only
  });
});
