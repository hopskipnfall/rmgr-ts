import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BinaryWriter } from "../src/binary.js";
import { deflate, inflate } from "../src/compression.js";
import {
  CLIENT_NAME_WIDTH,
  EventCode,
  V6_FORMAT_VERSION,
  GAME_FAMILY_WIDTH,
  GOOD_NAME_WIDTH,
  HEADER_SIZE,
  MAGIC,
  RemixCssDebugMenuItem,
  RemixSettingsCaptureSource,
  SMASH_64_FAMILY,
  SMASH_64_FAMILY_VERSION,
  SaveDataKind,
  SaveSource,
  V5_HEADER_SIZE,
  V7_HEADER_SIZE,
} from "../src/constants.js";
import { ReplayParseError, parseReplay } from "../src/parse.js";
import { getSaveData } from "../src/query.js";
import {
  REMIX_2_0_1_SRAM_REVISION,
  REMIX_2_0_1_TOGGLE_COUNT,
  getRemix201Toggle,
  getRemixCssDebugMenu,
  getRemixCssDebugMenuValue,
  getRemixModeGlobals,
} from "../src/remixSettings.js";
import { serializeReplay } from "../src/serialize.js";
import { makeReplay } from "./fixtures.js";

/** Builds a raw v6 file from hand-assembled (uncompressed) event bytes, compressing and framing them exactly like `serializeReplay` would. */
async function buildRawFile(
  eventBytes: Uint8Array,
  gameFamily: string = SMASH_64_FAMILY,
  options: {
    familyVersion?: number;
    clientName?: string;
    goodName?: string;
  } = {},
): Promise<Uint8Array> {
  const compressed = await deflate(eventBytes);
  const header = new BinaryWriter();
  header.writeBytes(new TextEncoder().encode(MAGIC));
  header.writeU8(V6_FORMAT_VERSION);
  header.writeU16(
    options.familyVersion ?? (gameFamily === "" ? 0 : SMASH_64_FAMILY_VERSION),
  );
  header.writeU8(0); // reserved
  header.writeFixedString(gameFamily, GAME_FAMILY_WIDTH);
  header.writeFixedString(
    options.goodName ?? "SmashRemix2.0.1",
    GOOD_NAME_WIDTH,
  );
  header.writeFixedString(
    options.clientName ?? "RMG-K v0.9.16",
    CLIENT_NAME_WIDTH,
  );
  header.writeU64(1_766_000_000_000);
  header.writeU32(eventBytes.byteLength);
  header.writeU32(compressed.byteLength);
  const headerBytes = header.toUint8Array();
  const result = new Uint8Array(headerBytes.byteLength + compressed.byteLength);
  result.set(headerBytes, 0);
  result.set(compressed, headerBytes.byteLength);
  return result;
}

/** Builds a raw legacy v5 (108-byte header) file from uncompressed event bytes. */
async function buildV5RawFile(
  eventBytes: Uint8Array,
  gameFamily: string = SMASH_64_FAMILY,
  recorderSchemaVersion = 3,
): Promise<Uint8Array> {
  const compressed = await deflate(eventBytes);
  const header = new BinaryWriter();
  header.writeBytes(new TextEncoder().encode(MAGIC));
  header.writeU8(5);
  header.writeBytes(new Uint8Array(3)); // reserved
  header.writeFixedString(gameFamily, GAME_FAMILY_WIDTH);
  header.writeFixedString("SmashRemix2.0.1", GOOD_NAME_WIDTH);
  header.writeU32(recorderSchemaVersion);
  header.writeU64(1_766_000_000_000);
  header.writeU32(eventBytes.byteLength);
  header.writeU32(compressed.byteLength);
  const headerBytes = header.toUint8Array();
  if (headerBytes.byteLength !== V5_HEADER_SIZE) {
    throw new Error(
      `test bug: v5 header was ${headerBytes.byteLength} bytes, expected ${V5_HEADER_SIZE}`,
    );
  }
  const result = new Uint8Array(headerBytes.byteLength + compressed.byteLength);
  result.set(headerBytes, 0);
  result.set(compressed, headerBytes.byteLength);
  return result;
}

/** Slices out the (uncompressed) MatchStart event bytes (1 + 132 bytes) from a real serialized v6 file. */
async function realMatchStartBytes(): Promise<Uint8Array> {
  const full = await serializeReplay(makeReplay({ frames: [] }));
  const compressedLength = new DataView(full.buffer, full.byteOffset).getUint32(
    0x84,
    true,
  );
  const eventBytes = await inflate(
    full.subarray(V7_HEADER_SIZE, V7_HEADER_SIZE + compressedLength),
  );
  const entryCount = eventBytes[1]!;
  const matchStartStart = 2 + entryCount * 3;
  return eventBytes.subarray(matchStartStart, matchStartStart + 1 + 132);
}

describe("parseReplay error handling", () => {
  it("rejects a file with the wrong magic bytes", async () => {
    const bytes = await serializeReplay(makeReplay());
    bytes.set(new TextEncoder().encode("XXXX"), 0);
    await expect(parseReplay(bytes)).rejects.toThrow(ReplayParseError);
    await expect(parseReplay(bytes)).rejects.toThrow(/magic/i);
  });

  it("rejects a file with an unsupported version (too old or too new)", async () => {
    const bytesOld = await serializeReplay(makeReplay());
    bytesOld[4] = 4; // version byte - unsupported older format
    await expect(parseReplay(bytesOld)).rejects.toThrow(ReplayParseError);
    await expect(parseReplay(bytesOld)).rejects.toThrow(
      /unsupported format version 4/,
    );

    const bytesNew = await serializeReplay(makeReplay());
    bytesNew[4] = 8; // version byte - unknown future format
    await expect(parseReplay(bytesNew)).rejects.toThrow(ReplayParseError);
    await expect(parseReplay(bytesNew)).rejects.toThrow(
      /unsupported format version 8/,
    );
  });

  it("rejects a file truncated before compressedLength bytes", async () => {
    const bytes = await serializeReplay(makeReplay());
    const truncated = bytes.subarray(0, bytes.byteLength - 4);
    await expect(parseReplay(truncated)).rejects.toThrow(ReplayParseError);
    await expect(parseReplay(truncated)).rejects.toThrow(/truncated/i);
  });

  it("rejects a file truncated inside the header with ReplayParseError", async () => {
    await expect(parseReplay(new Uint8Array([0x52, 0x4d]))).rejects.toThrow(
      ReplayParseError,
    );

    const v7 = await serializeReplay(makeReplay());
    await expect(
      parseReplay(v7.subarray(0, V7_HEADER_SIZE - 1)),
    ).rejects.toThrow(ReplayParseError);
    await expect(
      parseReplay(v7.subarray(0, V7_HEADER_SIZE - 1)),
    ).rejects.toThrow(/truncated/i);

    const v5Truncated = new Uint8Array(V5_HEADER_SIZE - 1);
    v5Truncated.set(new TextEncoder().encode(MAGIC), 0);
    v5Truncated[4] = 5;
    await expect(parseReplay(v5Truncated)).rejects.toThrow(ReplayParseError);
    await expect(parseReplay(v5Truncated)).rejects.toThrow(/truncated/i);
  });

  it("rejects a file whose first event isn't EventPayloads", async () => {
    const w = new BinaryWriter();
    w.writeU8(EventCode.MatchStart); // wrong: should be EventPayloads (0x01) first
    w.writeBytes(new Uint8Array(132));
    const bytes = await buildRawFile(w.toUint8Array());
    await expect(parseReplay(bytes)).rejects.toThrow(ReplayParseError);
    await expect(parseReplay(bytes)).rejects.toThrow(/EventPayloads/);
  });

  it("rejects an unrecognized event code with no declared size to skip by", async () => {
    const w = new BinaryWriter();
    w.writeU8(EventCode.EventPayloads);
    w.writeU8(0); // zero declared event types
    w.writeU8(0x99); // unrecognized code, not declared anywhere
    const bytes = await buildRawFile(w.toUint8Array());
    await expect(parseReplay(bytes)).rejects.toThrow(ReplayParseError);
    await expect(parseReplay(bytes)).rejects.toThrow(/0x99/);
  });

  it("skips a future/unrecognized event code using its declared size, and keeps parsing", async () => {
    const matchStartBytes = await realMatchStartBytes();

    const w = new BinaryWriter();
    w.writeU8(EventCode.EventPayloads);
    w.writeU8(3); // 3 declared entries now: the fake one, MatchStart, MatchEnd
    w.writeU8(0x42);
    w.writeU16(6);
    w.writeU8(EventCode.MatchStart);
    w.writeU16(132);
    w.writeU8(EventCode.MatchEnd);
    w.writeU16(5);

    w.writeU8(0x42);
    w.writeBytes(new Uint8Array([1, 2, 3, 4, 5, 6]));

    w.writeBytes(matchStartBytes);
    w.writeU8(EventCode.MatchEnd);
    w.writeI32(0);
    w.writeU8(1);

    const bytes = await buildRawFile(w.toUint8Array(), "");
    const parsed = await parseReplay(bytes);

    expect(parsed.matchStart.playerNames[0]).toBe("Alice");
    expect(parsed.frames).toEqual([]);
  });

  it("throws when a frame+port has a StateFrame with no matching InputFrame", async () => {
    const matchStartBytes = await realMatchStartBytes();

    const w = new BinaryWriter();
    w.writeU8(EventCode.EventPayloads);
    w.writeU8(5);
    w.writeU8(EventCode.MatchStart);
    w.writeU16(132);
    w.writeU8(EventCode.StateFrame);
    w.writeU16(50);
    w.writeU8(EventCode.MatchEnd);
    w.writeU16(5);
    w.writeU8(EventCode.MatchSettings);
    w.writeU16(32);
    w.writeU8(EventCode.MatchResult);
    w.writeU16(4);

    w.writeBytes(matchStartBytes);
    w.writeU8(EventCode.MatchSettings);
    w.writeBytes(new Uint8Array(32));

    // A StateFrame with no preceding InputFrame for frame 0, port 0.
    w.writeU8(EventCode.StateFrame);
    w.writeI32(0); // frame
    w.writeU8(0); // port
    w.writeU8(0); // characterId
    w.writeU16(0); // actionStateId
    w.writeF32(0); // positionX
    w.writeF32(0); // positionY
    w.writeI32(1); // facingDirection
    w.writeF32(0); // velocityX
    w.writeF32(0); // velocityY
    w.writeU32(0); // damagePercent
    w.writeI8(2); // stocksRemaining
    w.writeU8(0); // jumpsRemaining
    w.writeU8(0); // groundedState
    w.writeU8(0); // hurtboxState
    w.writeU16(0); // hitstunCounter
    w.writeU32(0); // actionFrameCounter
    w.writeU32(0); // comboHitCount
    w.writeU32(0); // comboDamage

    w.writeU8(EventCode.MatchEnd);
    w.writeI32(0);
    w.writeU8(1);
    w.writeU8(EventCode.MatchResult);
    w.writeBytes(new Uint8Array(4));

    const bytes = await buildRawFile(w.toUint8Array());
    await expect(parseReplay(bytes)).rejects.toThrow(ReplayParseError);
    await expect(parseReplay(bytes)).rejects.toThrow(/InputFrame/);
  });

  it("throws when the file has no MatchStart event at all", async () => {
    const w = new BinaryWriter();
    w.writeU8(EventCode.EventPayloads);
    w.writeU8(0);
    const bytes = await buildRawFile(w.toUint8Array());
    await expect(parseReplay(bytes)).rejects.toThrow(ReplayParseError);
    await expect(parseReplay(bytes)).rejects.toThrow(/MatchStart/);
  });

  it("throws when the file has no MatchEnd event at all", async () => {
    const w = new BinaryWriter();
    w.writeU8(EventCode.EventPayloads);
    w.writeU8(1);
    w.writeU8(EventCode.MatchStart);
    w.writeU16(132);
    w.writeU8(EventCode.MatchStart);
    w.writeBytes(new Uint8Array(132));
    const bytes = await buildRawFile(w.toUint8Array(), "");
    await expect(parseReplay(bytes)).rejects.toThrow(ReplayParseError);
    await expect(parseReplay(bytes)).rejects.toThrow(/MatchEnd/);
  });

  it("throws when gameFamily is recognized but MatchSettings/MatchResult are missing", async () => {
    const w = new BinaryWriter();
    w.writeU8(EventCode.EventPayloads);
    w.writeU8(2);
    w.writeU8(EventCode.MatchStart);
    w.writeU16(132);
    w.writeU8(EventCode.MatchEnd);
    w.writeU16(5);
    w.writeU8(EventCode.MatchStart);
    w.writeBytes(new Uint8Array(132));
    w.writeU8(EventCode.MatchEnd);
    w.writeI32(0);
    w.writeU8(1);
    const bytes = await buildRawFile(w.toUint8Array(), SMASH_64_FAMILY);
    await expect(parseReplay(bytes)).rejects.toThrow(ReplayParseError);
    await expect(parseReplay(bytes)).rejects.toThrow(/MatchSettings/);
  });

  it("parses a core-only (gameFamily empty) file with only InputFrame per port", async () => {
    const matchStartBytes = await realMatchStartBytes();

    const w = new BinaryWriter();
    w.writeU8(EventCode.EventPayloads);
    w.writeU8(3);
    w.writeU8(EventCode.MatchStart);
    w.writeU16(132);
    w.writeU8(EventCode.InputFrame);
    w.writeU16(9);
    w.writeU8(EventCode.MatchEnd);
    w.writeU16(5);

    w.writeBytes(matchStartBytes);
    w.writeU8(EventCode.InputFrame);
    w.writeI32(0);
    w.writeU8(0);
    w.writeU16(0x8000);
    w.writeI8(0);
    w.writeI8(0);
    w.writeU8(EventCode.MatchEnd);
    w.writeI32(0);
    w.writeU8(1);

    const bytes = await buildRawFile(w.toUint8Array(), "");
    const parsed = await parseReplay(bytes);

    expect(parsed.header.version).toBe(6);
    expect(parsed.header.familyVersion).toBe(0);
    expect(parsed.header.gameFamily).toBe("");
    expect(parsed.header.clientName).toBe("RMG-K v0.9.16");
    expect(parsed.header).not.toHaveProperty("recorderSchemaVersion");
    expect(parsed.matchSettings).toBeNull();
    expect(parsed.matchResult).toBeNull();
    expect(parsed.frames[0]?.ports[0]?.input.buttons).toBe(0x8000);
    expect(parsed.frames[0]?.ports[0]?.state).toBeUndefined();
  });

  it("parses an unrecognized future gameFamily as core-only, skipping its extension events by declared size", async () => {
    const matchStartBytes = await realMatchStartBytes();

    // Even if another game family reuses event code 0x04 with a completely
    // different layout/size, parseReplay skips it via EventPayloads rather
    // than trying to decode it as a smash64 StateFrame.
    const w = new BinaryWriter();
    w.writeU8(EventCode.EventPayloads);
    w.writeU8(4);
    w.writeU8(EventCode.MatchStart);
    w.writeU16(132);
    w.writeU8(EventCode.InputFrame);
    w.writeU16(9);
    w.writeU8(0x04);
    w.writeU16(12); // Mario Kart extension event reusing code 0x04
    w.writeU8(EventCode.MatchEnd);
    w.writeU16(5);

    w.writeBytes(matchStartBytes);
    w.writeU8(EventCode.InputFrame);
    w.writeI32(0);
    w.writeU8(0);
    w.writeU16(0x8000);
    w.writeI8(5);
    w.writeI8(-5);
    w.writeU8(0x04);
    w.writeBytes(new Uint8Array(12));
    w.writeU8(EventCode.MatchEnd);
    w.writeI32(0);
    w.writeU8(1);

    const bytes = await buildRawFile(w.toUint8Array(), "mariokart64", {
      familyVersion: 2,
    });
    const parsed = await parseReplay(bytes);

    expect(parsed.header.gameFamily).toBe("mariokart64");
    expect(parsed.header.familyVersion).toBe(2);
    expect(parsed.matchSettings).toBeNull();
    expect(parsed.matchResult).toBeNull();
    expect(parsed.frames[0]?.ports[0]?.input.buttons).toBe(0x8000);
    expect(parsed.frames[0]?.ports[0]?.state).toBeUndefined();
  });

  it("skips trailing bytes appended to known events in a future smash64 familyVersion", async () => {
    const matchStartBytes = await realMatchStartBytes();

    const w = new BinaryWriter();
    w.writeU8(EventCode.EventPayloads);
    w.writeU8(5);
    w.writeU8(EventCode.MatchStart);
    w.writeU16(132);
    w.writeU8(EventCode.InputFrame);
    w.writeU16(9);
    w.writeU8(EventCode.MatchSettings);
    w.writeU16(87 + 4); // 4 trailing bytes from a hypothetical family v5
    w.writeU8(EventCode.MatchEnd);
    w.writeU16(5);
    w.writeU8(EventCode.MatchResult);
    w.writeU16(4);

    w.writeBytes(matchStartBytes);
    w.writeU8(EventCode.MatchSettings);
    w.writeU8(0x06); // stageId: Dream Land
    w.writeBytes(new Uint8Array(86));
    w.writeBytes(new Uint8Array([0xde, 0xad, 0xbe, 0xef])); // future trailing field
    w.writeU8(EventCode.MatchEnd);
    w.writeI32(0);
    w.writeU8(1);
    w.writeU8(EventCode.MatchResult);
    w.writeI8(2);
    w.writeI8(-1);
    w.writeI8(-1);
    w.writeI8(-1);

    const bytes = await buildRawFile(w.toUint8Array(), SMASH_64_FAMILY, {
      familyVersion: 5,
    });
    const parsed = await parseReplay(bytes);

    expect(parsed.header.version).toBe(6);
    expect(parsed.header.familyVersion).toBe(5);
    expect(parsed.matchSettings?.stageId).toBe(0x06);
    expect(parsed.matchSettings?.teamAttack).toBe(false);
    expect(parsed.matchResult?.placements).toEqual([2, -1, -1, -1]);
  });

  it("reads a smash64 family v1 file's 75-byte MatchSettings without teamAttack", async () => {
    const matchStartBytes = await realMatchStartBytes();

    const w = new BinaryWriter();
    w.writeU8(EventCode.EventPayloads);
    w.writeU8(5);
    w.writeU8(EventCode.MatchStart);
    w.writeU16(132);
    w.writeU8(EventCode.InputFrame);
    w.writeU16(9);
    w.writeU8(EventCode.MatchSettings);
    w.writeU16(75);
    w.writeU8(EventCode.MatchEnd);
    w.writeU16(5);
    w.writeU8(EventCode.MatchResult);
    w.writeU16(4);

    w.writeBytes(matchStartBytes);
    w.writeU8(EventCode.MatchSettings);
    w.writeU8(0x06); // stageId: Dream Land
    w.writeBytes(new Uint8Array(31)); // through portCpuLevel
    w.writeI32(0x1234); // rngSeed
    w.writeBytes(new Uint8Array(39)); // gameplay + stage settings
    w.writeU8(EventCode.MatchEnd);
    w.writeI32(0);
    w.writeU8(1);
    w.writeU8(EventCode.MatchResult);
    w.writeI8(2);
    w.writeI8(-1);
    w.writeI8(-1);
    w.writeI8(-1);

    const bytes = await buildRawFile(w.toUint8Array(), SMASH_64_FAMILY, {
      familyVersion: 1,
    });
    const parsed = await parseReplay(bytes);

    expect(parsed.header.familyVersion).toBe(1);
    expect(parsed.matchSettings?.rngSeed).toBe(0x1234);
    expect(parsed.matchSettings?.stageSettings).toBeDefined();
    expect(parsed.matchSettings?.teamAttack).toBeUndefined();
    expect(parsed.matchResult?.placements).toEqual([2, -1, -1, -1]);
  });
});

describe("parseReplay legacy v5 compatibility", () => {
  it("reads a legacy v5 file with a 108-byte header and full (schema 3) event payloads", async () => {
    const v7 = await serializeReplay(makeReplay());
    const compressedLength = new DataView(v7.buffer, v7.byteOffset).getUint32(
      0x84,
      true,
    );
    const eventBytes = await inflate(
      v7.subarray(V7_HEADER_SIZE, V7_HEADER_SIZE + compressedLength),
    );

    const v5Bytes = await buildV5RawFile(eventBytes, SMASH_64_FAMILY, 3);
    const parsed = await parseReplay(v5Bytes);

    expect(parsed.header.version).toBe(5);
    expect(parsed.header.familyVersion).toBe(0);
    expect(parsed.header.gameFamily).toBe(SMASH_64_FAMILY);
    expect(parsed.header.goodName).toBe("SmashRemix2.0.1");
    expect(parsed.header.clientName).toBe("");
    expect(parsed.header.recorderSchemaVersion).toBe(3);
    expect(parsed.matchStart.playerNames[0]).toBe("Alice");
    expect(parsed.matchSettings?.rngSeed).toBe(0);
    expect(parsed.frames).toHaveLength(3);
    expect(parsed.frames[0]?.ports[0]?.state?.scaleX).toBe(1);
    expect(parsed.matchResult?.placements).toEqual([1, -1, -1, -1]);
  });

  it("reads a legacy v5 schema-1 file with smaller 32/50/25-byte payloads without inventing absent fields", async () => {
    const matchStartBytes = await realMatchStartBytes();

    const w = new BinaryWriter();
    w.writeU8(EventCode.EventPayloads);
    w.writeU8(8);
    w.writeU8(EventCode.MatchStart);
    w.writeU16(132);
    w.writeU8(EventCode.InputFrame);
    w.writeU16(9);
    w.writeU8(EventCode.MatchEnd);
    w.writeU16(5);
    w.writeU8(EventCode.StateFrame);
    w.writeU16(50);
    w.writeU8(EventCode.ItemUpdate);
    w.writeU16(25);
    w.writeU8(EventCode.StageHazardUpdate);
    w.writeU16(5);
    w.writeU8(EventCode.MatchSettings);
    w.writeU16(32);
    w.writeU8(EventCode.MatchResult);
    w.writeU16(4);

    w.writeBytes(matchStartBytes);

    // 32-byte MatchSettings (no rngSeed / gameplaySettings / stageSettings)
    w.writeU8(EventCode.MatchSettings);
    w.writeU8(0x06); // stageId: Dream Land
    w.writeU8(2); // gameType: stock
    w.writeU8(2); // stockCountSetting
    w.writeU8(100); // timeLimitMinutes
    w.writeU8(100); // damageRatio
    w.writeU8(0); // itemFrequency
    w.writeU8(0); // teamsEnabled
    w.writeU8(0); // handicapMode
    w.writeBytes(new Uint8Array(24)); // 6x u8[4]

    // Frame 0: InputFrame + 50-byte StateFrame + 25-byte ItemUpdate
    w.writeU8(EventCode.InputFrame);
    w.writeI32(0);
    w.writeU8(0);
    w.writeU16(0x8000);
    w.writeI8(0);
    w.writeI8(0);

    w.writeU8(EventCode.StateFrame);
    w.writeI32(0); // frame
    w.writeU8(0); // port
    w.writeU8(0x01); // characterId: Fox
    w.writeU16(0x000a); // actionStateId: Idle
    w.writeF32(10); // positionX
    w.writeF32(20); // positionY
    w.writeI32(1); // facingDirection
    w.writeF32(0); // velocityX
    w.writeF32(0); // velocityY
    w.writeU32(15); // damagePercent
    w.writeI8(2); // stocksRemaining
    w.writeU8(1); // jumpsRemaining
    w.writeU8(0); // grounded
    w.writeU8(1); // hurtboxState
    w.writeU16(0); // hitstunCounter
    w.writeU32(3); // actionFrameCounter
    w.writeU32(0); // comboHitCount
    w.writeU32(0); // comboDamage

    w.writeU8(EventCode.ItemUpdate);
    w.writeI32(0); // frame
    w.writeU32(0x80100000); // objectAddress
    w.writeU8(5); // linkId: Weapon
    w.writeI32(0x02); // kind: ChargeShot
    w.writeF32(1); // positionX
    w.writeF32(2); // positionY
    w.writeF32(3); // positionZ

    w.writeU8(EventCode.MatchEnd);
    w.writeI32(0);
    w.writeU8(1);
    w.writeU8(EventCode.MatchResult);
    w.writeI8(2);
    w.writeI8(-1);
    w.writeI8(-1);
    w.writeI8(-1);

    const v5Bytes = await buildV5RawFile(w.toUint8Array(), SMASH_64_FAMILY, 1);
    const parsed = await parseReplay(v5Bytes);

    expect(parsed.header.version).toBe(5);
    expect(parsed.header.recorderSchemaVersion).toBe(1);
    expect(parsed.header.familyVersion).toBe(0);
    expect(parsed.header.clientName).toBe("");

    expect(parsed.matchSettings?.stageId).toBe(0x06);
    expect(parsed.matchSettings).not.toHaveProperty("rngSeed");
    expect(parsed.matchSettings).not.toHaveProperty("gameplaySettings");
    expect(parsed.matchSettings).not.toHaveProperty("stageSettings");

    const state = parsed.frames[0]?.ports[0]?.state;
    expect(state?.damagePercent).toBe(15);
    expect(state).not.toHaveProperty("scaleX");
    expect(state).not.toHaveProperty("characterSpecific");

    const item = parsed.frames[0]?.items?.[0];
    expect(item?.kind).toBe(0x02);
    expect(item).not.toHaveProperty("scaleX");
    expect(item).not.toHaveProperty("scaleY");
  });

  it("reads a legacy v5 core-only file", async () => {
    const matchStartBytes = await realMatchStartBytes();

    const w = new BinaryWriter();
    w.writeU8(EventCode.EventPayloads);
    w.writeU8(3);
    w.writeU8(EventCode.MatchStart);
    w.writeU16(132);
    w.writeU8(EventCode.InputFrame);
    w.writeU16(9);
    w.writeU8(EventCode.MatchEnd);
    w.writeU16(5);

    w.writeBytes(matchStartBytes);
    w.writeU8(EventCode.InputFrame);
    w.writeI32(0);
    w.writeU8(0);
    w.writeU16(0x4000);
    w.writeI8(12);
    w.writeI8(-8);
    w.writeU8(EventCode.MatchEnd);
    w.writeI32(0);
    w.writeU8(1);

    const v5Bytes = await buildV5RawFile(w.toUint8Array(), "", 0);
    const parsed = await parseReplay(v5Bytes);

    expect(parsed.header.version).toBe(5);
    expect(parsed.header.recorderSchemaVersion).toBe(0);
    expect(parsed.header.gameFamily).toBe("");
    expect(parsed.matchSettings).toBeNull();
    expect(parsed.matchResult).toBeNull();
    expect(parsed.frames[0]?.ports[0]?.input.buttons).toBe(0x4000);
  });

  it("reads a legacy v5 file whose total size is smaller than the v6 HEADER_SIZE (136 bytes)", async () => {
    const w = new BinaryWriter();
    w.writeU8(EventCode.EventPayloads);
    w.writeU8(2);
    w.writeU8(EventCode.MatchStart);
    w.writeU16(132);
    w.writeU8(EventCode.MatchEnd);
    w.writeU16(5);
    w.writeU8(EventCode.MatchStart);
    w.writeBytes(new Uint8Array(132)); // all-zero names/slots compress very tightly
    w.writeU8(EventCode.MatchEnd);
    w.writeI32(0);
    w.writeU8(1);

    const v5Bytes = await buildV5RawFile(w.toUint8Array(), "", 0);
    expect(v5Bytes.byteLength).toBeLessThan(HEADER_SIZE);

    const parsed = await parseReplay(v5Bytes);
    expect(parsed.header.version).toBe(5);
    expect(parsed.frames).toEqual([]);
  });

  it("wraps corrupt deflate, empty stream, under-declared size, and truncated event stream errors in ReplayParseError", async () => {
    // Corrupt deflate bytes
    const valid = await serializeReplay(makeReplay());
    const corrupt = new Uint8Array(valid);
    corrupt.fill(0xff, V7_HEADER_SIZE);
    await expect(parseReplay(corrupt)).rejects.toThrow(ReplayParseError);

    // Empty stream (compressedLength === 0, uncompressedLength === 0)
    const emptyHeader = new BinaryWriter();
    emptyHeader.writeBytes(new TextEncoder().encode(MAGIC));
    emptyHeader.writeU8(V6_FORMAT_VERSION);
    emptyHeader.writeU16(0);
    emptyHeader.writeU8(0);
    emptyHeader.writeFixedString("", GAME_FAMILY_WIDTH);
    emptyHeader.writeFixedString("Empty", GOOD_NAME_WIDTH);
    emptyHeader.writeFixedString("", CLIENT_NAME_WIDTH);
    emptyHeader.writeU64(0);
    emptyHeader.writeU32(0);
    emptyHeader.writeU32(0);
    await expect(parseReplay(emptyHeader.toUint8Array())).rejects.toThrow(
      ReplayParseError,
    );

    // Under-declared MatchEnd size (2 bytes instead of 5)
    const under = new BinaryWriter();
    under.writeU8(EventCode.EventPayloads);
    under.writeU8(2);
    under.writeU8(EventCode.MatchStart);
    under.writeU16(132);
    under.writeU8(EventCode.MatchEnd);
    under.writeU16(2);
    under.writeU8(EventCode.MatchStart);
    under.writeBytes(new Uint8Array(132));
    under.writeU8(EventCode.MatchEnd);
    under.writeBytes(new Uint8Array(2));
    await expect(
      parseReplay(await buildRawFile(under.toUint8Array(), "")),
    ).rejects.toThrow(ReplayParseError);

    // Truncated inside decompressed event stream (MatchStart cut short)
    const cut = new BinaryWriter();
    cut.writeU8(EventCode.EventPayloads);
    cut.writeU8(1);
    cut.writeU8(EventCode.MatchStart);
    cut.writeU16(132);
    cut.writeU8(EventCode.MatchStart);
    cut.writeBytes(new Uint8Array(10));
    await expect(
      parseReplay(await buildRawFile(cut.toUint8Array(), "")),
    ).rejects.toThrow(ReplayParseError);
  });

  it("skips extra bytes when MatchSettings declares an intermediate size between 32 and 75", async () => {
    const w = new BinaryWriter();
    w.writeU8(EventCode.EventPayloads);
    w.writeU8(4);
    w.writeU8(EventCode.MatchStart);
    w.writeU16(132);
    w.writeU8(EventCode.MatchSettings);
    w.writeU16(40); // between 32 and 75
    w.writeU8(EventCode.MatchEnd);
    w.writeU16(5);
    w.writeU8(EventCode.MatchResult);
    w.writeU16(4);

    w.writeU8(EventCode.MatchStart);
    w.writeBytes(new Uint8Array(132));
    w.writeU8(EventCode.MatchSettings);
    w.writeU8(0x06); // stageId
    w.writeBytes(new Uint8Array(39)); // remaining 31 base + 8 unknown trailing bytes
    w.writeU8(EventCode.MatchEnd);
    w.writeI32(0);
    w.writeU8(1);
    w.writeU8(EventCode.MatchResult);
    w.writeBytes(new Uint8Array(4));

    const parsed = await parseReplay(
      await buildRawFile(w.toUint8Array(), SMASH_64_FAMILY),
    );
    expect(parsed.matchSettings?.stageId).toBe(0x06);
    expect(parsed.matchSettings).not.toHaveProperty("rngSeed");
  });
});

describe("parseReplay smash64 familyVersion 3 and 4 (countdown & pauses)", () => {
  /** Helper to write a minimal 71-byte StateFrame into `w`. */
  function writeRawStateFrame(
    w: BinaryWriter,
    frame: number,
    port: number,
    actionStateId = 0x000a,
  ): void {
    w.writeU8(EventCode.StateFrame);
    w.writeI32(frame);
    w.writeU8(port);
    w.writeU8(0x01); // Fox
    w.writeU16(actionStateId);
    w.writeF32(0); // positionX
    w.writeF32(0); // positionY
    w.writeI32(1); // facingDirection
    w.writeF32(0); // velocityX
    w.writeF32(0); // velocityY
    w.writeU32(0); // damagePercent
    w.writeI8(2); // stocksRemaining
    w.writeU8(0); // jumpsRemaining
    w.writeU8(0); // grounded
    w.writeU8(1); // hurtboxState
    w.writeU16(0); // hitstunCounter
    w.writeU32(0); // actionFrameCounter
    w.writeU32(0); // comboHitCount
    w.writeU32(0); // comboDamage
    w.writeF32(1); // scaleX
    w.writeF32(1); // scaleY
    w.writeI32(0); // characterSpecific
    w.writeI32(55); // shieldHealth
    w.writeU8(1); // specialHitStatus
    w.writeF32(0); // knockbackResist
  }

  function writeRawInputFrame(
    w: BinaryWriter,
    frame: number,
    port: number,
    buttons = 0,
    stickX = 0,
    stickY = 0,
  ): void {
    w.writeU8(EventCode.InputFrame);
    w.writeI32(frame);
    w.writeU8(port);
    w.writeU16(buttons);
    w.writeI8(stickX);
    w.writeI8(stickY);
  }

  function writeRawPauseFrame(
    w: BinaryWriter,
    frame: number,
    pauseIndex: number,
    port: number,
    buttons: number,
    stickX: number,
    stickY: number,
    pausingPort: number,
  ): void {
    w.writeU8(EventCode.PauseFrame);
    w.writeI32(frame);
    w.writeU32(pauseIndex);
    w.writeU8(port);
    w.writeU16(buttons);
    w.writeI8(stickX);
    w.writeI8(stickY);
    w.writeU8(pausingPort);
  }

  function writeRawMatchSettings87(
    w: BinaryWriter,
    options: {
      stageId?: number;
      teamAttack?: boolean;
      sceneSeed?: number;
      sceneSeedValid?: boolean;
      sceneSeedDraws?: number;
      sceneSeedPrev?: number;
    } = {},
  ): void {
    w.writeU8(EventCode.MatchSettings);
    w.writeU8(options.stageId ?? 0x06); // Dream Land
    w.writeBytes(new Uint8Array(74)); // rest of v1 75-byte MatchSettings
    w.writeU8(options.teamAttack ? 1 : 0); // 0x4B: teamAttack
    w.writeI32(options.sceneSeed ?? 0); // 0x4C: sceneSeed
    w.writeU8(options.sceneSeedValid ? 1 : 0); // 0x50: sceneSeedValid
    w.writeU16(options.sceneSeedDraws ?? 0); // 0x51: sceneSeedDraws
    w.writeI32(options.sceneSeedPrev ?? 0); // 0x53: sceneSeedPrev
  }

  it("parses a familyVersion 3 file (with SessionSettings/CheatCode/RngSeed, no PauseFrame) without regression", async () => {
    const matchStartBytes = await realMatchStartBytes();
    const w = new BinaryWriter();

    w.writeU8(EventCode.EventPayloads);
    w.writeU8(11);
    w.writeU8(EventCode.MatchStart);
    w.writeU16(132);
    w.writeU8(EventCode.InputFrame);
    w.writeU16(9);
    w.writeU8(EventCode.MatchEnd);
    w.writeU16(5);
    w.writeU8(0x0a); // SessionSettings (core)
    w.writeU16(16);
    w.writeU8(0x0b); // CheatCode (core)
    w.writeU16(14);
    w.writeU8(EventCode.StateFrame);
    w.writeU16(71);
    w.writeU8(EventCode.ItemUpdate);
    w.writeU16(33);
    w.writeU8(EventCode.StageHazardUpdate);
    w.writeU16(5);
    w.writeU8(EventCode.MatchSettings);
    w.writeU16(87);
    w.writeU8(EventCode.MatchResult);
    w.writeU16(4);
    w.writeU8(EventCode.RngSeed);
    w.writeU16(8);

    w.writeBytes(matchStartBytes);
    // SessionSettings (0x0A, 16 bytes) and CheatCode (0x0B, 14 bytes) skipped via EventPayloads
    w.writeU8(0x0a);
    w.writeBytes(new Uint8Array(16));
    w.writeU8(0x0b);
    w.writeBytes(new Uint8Array(14));

    writeRawMatchSettings87(w, {
      stageId: 0x06,
      teamAttack: true,
      sceneSeed: 0x0badc0de,
      sceneSeedValid: true,
      sceneSeedDraws: 7,
      sceneSeedPrev: 0x0badc0de,
    });

    for (let f = 0; f < 3; f++) {
      writeRawInputFrame(w, f, 0, f === 1 ? 0x8000 : 0, 10, -10);
      writeRawStateFrame(w, f, 0);
      if (f === 0 || f === 2) {
        w.writeU8(EventCode.RngSeed);
        w.writeI32(f);
        w.writeI32(0x1000 + f);
      }
    }

    w.writeU8(EventCode.MatchEnd);
    w.writeI32(2);
    w.writeU8(1);
    w.writeU8(EventCode.MatchResult);
    w.writeI8(2);
    w.writeI8(-1);
    w.writeI8(-1);
    w.writeI8(-1);

    const bytes = await buildRawFile(w.toUint8Array(), SMASH_64_FAMILY, {
      familyVersion: 3,
    });
    const parsed = await parseReplay(bytes);

    expect(parsed.header.familyVersion).toBe(3);
    expect(parsed.matchSettings?.teamAttack).toBe(true);
    expect(parsed.matchSettings?.sceneSeed).toBe(0x0badc0de);
    expect(parsed.matchSettings?.sceneSeedValid).toBe(true);
    expect(parsed.matchSettings?.sceneSeedDraws).toBe(7);
    expect(parsed.matchSettings?.sceneSeedPrev).toBe(0x0badc0de);
    expect(parsed.frames).toHaveLength(3);
    expect(parsed.frames.map((f) => f.frame)).toEqual([0, 1, 2]);
    expect(parsed.frames[0]?.rngSeed).toBe(0x1000);
    expect(parsed.frames[1]?.rngSeed).toBeUndefined();
    expect(parsed.frames[2]?.rngSeed).toBe(0x1002);
    expect(parsed.countdownFrames).toEqual([]);
    expect(parsed.pauses).toEqual([]);
    // Distinguishes "pauses unknown in v3" from "0 pauses recorded in v4"
    expect(parsed.hasPauseData).toBe(false);
  });

  it("distinguishes v4 with zero pauses (hasPauseData: true) from v3 (hasPauseData: false)", async () => {
    const parsedV4 = await parseReplay(
      await serializeReplay(makeReplay({ hasPauseData: true })),
    );
    expect(parsedV4.header.familyVersion).toBe(4);
    expect(parsedV4.hasPauseData).toBe(true);
    expect(parsedV4.pauses).toEqual([]);
    expect(parsedV4.countdownFrames).toEqual([]);
    expect(parsedV4.frames).toHaveLength(3);

    const parsedV3 = await parseReplay(await serializeReplay(makeReplay()));
    expect(parsedV3.header.familyVersion).toBe(3);
    expect(parsedV3.hasPauseData).toBe(false);
    expect(parsedV3.pauses).toEqual([]);
    expect(parsedV3.countdownFrames).toEqual([]);
    expect(parsedV3.frames).toHaveLength(3);
  });

  it("parses v4 negative countdown frames (-N..-1) into countdownFrames while keeping frames strictly >= 0", async () => {
    const matchStartBytes = await realMatchStartBytes();
    const w = new BinaryWriter();

    w.writeU8(EventCode.EventPayloads);
    w.writeU8(10);
    w.writeU8(EventCode.MatchStart);
    w.writeU16(132);
    w.writeU8(EventCode.InputFrame);
    w.writeU16(9);
    w.writeU8(EventCode.MatchEnd);
    w.writeU16(5);
    w.writeU8(EventCode.StateFrame);
    w.writeU16(71);
    w.writeU8(EventCode.ItemUpdate);
    w.writeU16(33);
    w.writeU8(EventCode.StageHazardUpdate);
    w.writeU16(5);
    w.writeU8(EventCode.MatchSettings);
    w.writeU16(87);
    w.writeU8(EventCode.MatchResult);
    w.writeU16(4);
    w.writeU8(EventCode.RngSeed);
    w.writeU16(8);
    w.writeU8(EventCode.PauseFrame);
    w.writeU16(14);

    w.writeBytes(matchStartBytes);
    writeRawMatchSettings87(w);

    // Countdown frames -3, -2, -1 (with raw device inputs, StateFrame, RngSeed, ItemUpdate, StageHazardUpdate)
    for (const f of [-3, -2, -1]) {
      writeRawInputFrame(w, f, 0, 0x1000, 100, -100); // Start held + raw stick > 80
      writeRawStateFrame(w, f, 0, 0x0005); // Entry
      writeRawInputFrame(w, f, 1, 0, 0, 0);
      writeRawStateFrame(w, f, 1, 0x0005);
      if (f === -3) {
        w.writeU8(EventCode.RngSeed);
        w.writeI32(f);
        w.writeI32(0x11111111);
      }
      if (f === -2) {
        w.writeU8(EventCode.ItemUpdate);
        w.writeI32(f);
        w.writeU32(0x80200000);
        w.writeU8(4); // Item
        w.writeI32(0x00); // Crate
        w.writeF32(5);
        w.writeF32(6);
        w.writeF32(0);
        w.writeF32(1);
        w.writeF32(1);
      }
      if (f === -1) {
        w.writeU8(EventCode.StageHazardUpdate);
        w.writeI32(f);
        w.writeU8(0x01); // Whispy blowing left
      }
    }

    // Ongoing frames 0, 1, 2
    for (const f of [0, 1, 2]) {
      writeRawInputFrame(w, f, 0, 0x8000, 40, 0);
      writeRawStateFrame(w, f, 0, 0x000a);
      writeRawInputFrame(w, f, 1, 0, -40, 0);
      writeRawStateFrame(w, f, 1, 0x000a);
    }

    w.writeU8(EventCode.MatchEnd);
    w.writeI32(2);
    w.writeU8(1);
    w.writeU8(EventCode.MatchResult);
    w.writeI8(2);
    w.writeI8(1);
    w.writeI8(-1);
    w.writeI8(-1);

    const parsed = await parseReplay(
      await buildRawFile(w.toUint8Array(), SMASH_64_FAMILY, {
        familyVersion: 4,
      }),
    );

    expect(parsed.header.familyVersion).toBe(4);
    // CRITICAL: frames (and frames.length) MUST contain ONLY frame >= 0
    expect(parsed.frames).toHaveLength(3);
    expect(parsed.frames.map((f) => f.frame)).toEqual([0, 1, 2]);

    // Countdown frames are sorted ascending -3..-1 with full event data
    expect(parsed.countdownFrames).toHaveLength(3);
    expect(parsed.countdownFrames?.map((f) => f.frame)).toEqual([-3, -2, -1]);
    expect(parsed.countdownFrames?.[0]?.ports[0]?.input.stickX).toBe(100);
    expect(parsed.countdownFrames?.[0]?.ports[0]?.input.stickY).toBe(-100);
    expect(parsed.countdownFrames?.[0]?.ports[0]?.state?.actionStateId).toBe(
      0x0005,
    );
    expect(parsed.countdownFrames?.[0]?.rngSeed).toBe(0x11111111);
    expect(parsed.countdownFrames?.[1]?.items).toHaveLength(1);
    expect(parsed.countdownFrames?.[1]?.items?.[0]?.frame).toBe(-2);
    expect(parsed.countdownFrames?.[2]?.hazardFlags).toBe(0x01);
    expect(parsed.hasPauseData).toBe(true);
    expect(parsed.pauses).toEqual([]);
  });

  it("parses v4 PauseFrame (0x0D, 14 bytes) across all 4 ports, multiple pauses, and 20-frame unpause restore", async () => {
    const matchStartBytes = await realMatchStartBytes();
    const w = new BinaryWriter();

    w.writeU8(EventCode.EventPayloads);
    w.writeU8(10);
    w.writeU8(EventCode.MatchStart);
    w.writeU16(132);
    w.writeU8(EventCode.InputFrame);
    w.writeU16(9);
    w.writeU8(EventCode.MatchEnd);
    w.writeU16(5);
    w.writeU8(EventCode.StateFrame);
    w.writeU16(71);
    w.writeU8(EventCode.ItemUpdate);
    w.writeU16(33);
    w.writeU8(EventCode.StageHazardUpdate);
    w.writeU16(5);
    w.writeU8(EventCode.MatchSettings);
    w.writeU16(87);
    w.writeU8(EventCode.MatchResult);
    w.writeU16(4);
    w.writeU8(EventCode.RngSeed);
    w.writeU16(8);
    w.writeU8(EventCode.PauseFrame);
    w.writeU16(14);

    w.writeBytes(matchStartBytes);
    writeRawMatchSettings87(w);

    // Frame 0
    writeRawInputFrame(w, 0, 0);
    writeRawStateFrame(w, 0, 0);
    writeRawInputFrame(w, 0, 1);
    writeRawStateFrame(w, 0, 1);

    // Pause 1 after frame 0: port 1 pauses (2 paused frames + 1 unpause START + 20 restore frames = 23 total)
    for (let idx = 0; idx < 23; idx++) {
      for (let port = 0; port < 4; port++) {
        const buttons =
          port === 1 && (idx === 0 || idx === 2)
            ? 0x1000
            : port === 3
              ? 0x0010
              : 0;
        const stickX = port === 1 && idx === 1 ? 105 : 0; // raw unclamped camera pan
        const stickY = port === 1 && idx === 1 ? -95 : 0;
        writeRawPauseFrame(w, 0, idx, port, buttons, stickX, stickY, 1);
      }
    }

    // Frame 1 & Frame 2
    for (const f of [1, 2]) {
      writeRawInputFrame(w, f, 0);
      writeRawStateFrame(w, f, 0);
      writeRawInputFrame(w, f, 1);
      writeRawStateFrame(w, f, 1);
    }

    // Pause 2 after frame 2: unseated port 2 pauses (PlayerNA -> 0 restore frames: entry + unpause = 2 frames)
    for (let idx = 0; idx < 2; idx++) {
      for (let port = 0; port < 4; port++) {
        writeRawPauseFrame(w, 2, idx, port, port === 2 ? 0x1000 : 0, 0, 0, 2);
      }
    }

    // Frame 3
    writeRawInputFrame(w, 3, 0);
    writeRawStateFrame(w, 3, 0);
    writeRawInputFrame(w, 3, 1);
    writeRawStateFrame(w, 3, 1);

    w.writeU8(EventCode.MatchEnd);
    w.writeI32(3);
    w.writeU8(1);
    w.writeU8(EventCode.MatchResult);
    w.writeI8(2);
    w.writeI8(1);
    w.writeI8(-1);
    w.writeI8(-1);

    const parsed = await parseReplay(
      await buildRawFile(w.toUint8Array(), SMASH_64_FAMILY, {
        familyVersion: 4,
      }),
    );

    // Ongoing frames unaffected by pauses
    expect(parsed.frames).toHaveLength(4);
    expect(parsed.frames.map((f) => f.frame)).toEqual([0, 1, 2, 3]);
    expect(parsed.hasPauseData).toBe(true);
    expect(parsed.pauses).toHaveLength(2);

    const p1 = parsed.pauses![0]!;
    expect(p1.afterFrame).toBe(0);
    expect(p1.pausingPort).toBe(1);
    expect(p1.frames).toHaveLength(23);
    expect(p1.frames[0]?.pauseIndex).toBe(0);
    expect(p1.frames[0]?.ports[1]?.buttons).toBe(0x1000);
    expect(p1.frames[1]?.ports[1]?.stickX).toBe(105);
    expect(p1.frames[1]?.ports[1]?.stickY).toBe(-95);
    expect(p1.frames[0]?.ports[3]?.buttons).toBe(0x0010); // unseated port 3 captured
    expect(p1.frames[22]?.pauseIndex).toBe(22);

    const p2 = parsed.pauses![1]!;
    expect(p2.afterFrame).toBe(2);
    expect(p2.pausingPort).toBe(2); // unseated port 2 initiated pause
    expect(p2.frames).toHaveLength(2);
    expect(Object.keys(p2.frames[0]!.ports).sort()).toEqual([
      "0",
      "1",
      "2",
      "3",
    ]);
  });

  it("parses a v4 pre-GO abort (finalFrame === -1, frames.length === 0, countdownFrames populated)", async () => {
    const matchStartBytes = await realMatchStartBytes();
    const w = new BinaryWriter();

    w.writeU8(EventCode.EventPayloads);
    w.writeU8(10);
    w.writeU8(EventCode.MatchStart);
    w.writeU16(132);
    w.writeU8(EventCode.InputFrame);
    w.writeU16(9);
    w.writeU8(EventCode.MatchEnd);
    w.writeU16(5);
    w.writeU8(EventCode.StateFrame);
    w.writeU16(71);
    w.writeU8(EventCode.ItemUpdate);
    w.writeU16(33);
    w.writeU8(EventCode.StageHazardUpdate);
    w.writeU16(5);
    w.writeU8(EventCode.MatchSettings);
    w.writeU16(87);
    w.writeU8(EventCode.MatchResult);
    w.writeU16(4);
    w.writeU8(EventCode.RngSeed);
    w.writeU16(8);
    w.writeU8(EventCode.PauseFrame);
    w.writeU16(14);

    w.writeBytes(matchStartBytes);
    writeRawMatchSettings87(w);

    for (const f of [-3, -2, -1]) {
      writeRawInputFrame(w, f, 0);
      writeRawStateFrame(w, f, 0, 0x0005);
      writeRawInputFrame(w, f, 1);
      writeRawStateFrame(w, f, 1, 0x0005);
    }

    w.writeU8(EventCode.MatchEnd);
    w.writeI32(-1); // pre-GO abort sentinel
    w.writeU8(0); // aborted
    w.writeU8(EventCode.MatchResult);
    w.writeI8(2);
    w.writeI8(2);
    w.writeI8(-1);
    w.writeI8(-1);

    const parsed = await parseReplay(
      await buildRawFile(w.toUint8Array(), SMASH_64_FAMILY, {
        familyVersion: 4,
      }),
    );

    expect(parsed.frames).toEqual([]);
    expect(parsed.frames).toHaveLength(0);
    expect(parsed.countdownFrames?.map((f) => f.frame)).toEqual([-3, -2, -1]);
    expect(parsed.matchEnd).toEqual({ finalFrame: -1, endReason: "aborted" });
    expect(parsed.hasPauseData).toBe(true);
    expect(parsed.pauses).toEqual([]);
  });

  it("handles forward-compat sizing and error cases for PauseFrame (0x0D)", async () => {
    const matchStartBytes = await realMatchStartBytes();

    // 1. Extra trailing bytes (18 bytes instead of 14) are skipped cleanly
    const wExtra = new BinaryWriter();
    wExtra.writeU8(EventCode.EventPayloads);
    wExtra.writeU8(7);
    wExtra.writeU8(EventCode.MatchStart);
    wExtra.writeU16(132);
    wExtra.writeU8(EventCode.InputFrame);
    wExtra.writeU16(9);
    wExtra.writeU8(EventCode.StateFrame);
    wExtra.writeU16(71);
    wExtra.writeU8(EventCode.MatchSettings);
    wExtra.writeU16(87);
    wExtra.writeU8(EventCode.PauseFrame);
    wExtra.writeU16(18); // 14 + 4 future trailing bytes
    wExtra.writeU8(EventCode.MatchEnd);
    wExtra.writeU16(5);
    wExtra.writeU8(EventCode.MatchResult);
    wExtra.writeU16(4);

    wExtra.writeBytes(matchStartBytes);
    writeRawMatchSettings87(wExtra);
    writeRawInputFrame(wExtra, 0, 0);
    writeRawStateFrame(wExtra, 0, 0);
    writeRawPauseFrame(wExtra, 0, 0, 0, 0x1000, 12, -12, 0);
    wExtra.writeBytes(new Uint8Array([0xaa, 0xbb, 0xcc, 0xdd])); // trailing bytes
    wExtra.writeU8(EventCode.MatchEnd);
    wExtra.writeI32(0);
    wExtra.writeU8(1);
    wExtra.writeU8(EventCode.MatchResult);
    wExtra.writeI8(1);
    wExtra.writeI8(-1);
    wExtra.writeI8(-1);
    wExtra.writeI8(-1);

    const parsedExtra = await parseReplay(
      await buildRawFile(wExtra.toUint8Array(), SMASH_64_FAMILY, {
        familyVersion: 5,
      }),
    );
    expect(parsedExtra.hasPauseData).toBe(true);
    expect(parsedExtra.pauses).toHaveLength(1);
    expect(parsedExtra.pauses?.[0]?.frames[0]?.ports[0]).toEqual({
      frame: 0,
      pauseIndex: 0,
      port: 0,
      buttons: 0x1000,
      stickX: 12,
      stickY: -12,
      pausingPort: 0,
    });

    // 2. Under-declared PauseFrame size (< 14 bytes) throws ReplayParseError
    const wUnder = new BinaryWriter();
    wUnder.writeU8(EventCode.EventPayloads);
    wUnder.writeU8(5);
    wUnder.writeU8(EventCode.MatchStart);
    wUnder.writeU16(132);
    wUnder.writeU8(EventCode.MatchSettings);
    wUnder.writeU16(87);
    wUnder.writeU8(EventCode.PauseFrame);
    wUnder.writeU16(10); // too small (< 14)
    wUnder.writeU8(EventCode.MatchEnd);
    wUnder.writeU16(5);
    wUnder.writeU8(EventCode.MatchResult);
    wUnder.writeU16(4);
    wUnder.writeBytes(matchStartBytes);
    writeRawMatchSettings87(wUnder);
    wUnder.writeU8(EventCode.PauseFrame);
    wUnder.writeBytes(new Uint8Array(10));
    wUnder.writeU8(EventCode.MatchEnd);
    wUnder.writeI32(0);
    wUnder.writeU8(1);
    wUnder.writeU8(EventCode.MatchResult);
    wUnder.writeBytes(new Uint8Array(4));

    await expect(
      parseReplay(
        await buildRawFile(wUnder.toUint8Array(), SMASH_64_FAMILY, {
          familyVersion: 4,
        }),
      ),
    ).rejects.toThrow(ReplayParseError);
  });

  it("throws when a negative countdown frame has a StateFrame with no matching InputFrame", async () => {
    const matchStartBytes = await realMatchStartBytes();
    const w = new BinaryWriter();
    w.writeU8(EventCode.EventPayloads);
    w.writeU8(5);
    w.writeU8(EventCode.MatchStart);
    w.writeU16(132);
    w.writeU8(EventCode.StateFrame);
    w.writeU16(71);
    w.writeU8(EventCode.MatchSettings);
    w.writeU16(87);
    w.writeU8(EventCode.MatchEnd);
    w.writeU16(5);
    w.writeU8(EventCode.MatchResult);
    w.writeU16(4);

    w.writeBytes(matchStartBytes);
    writeRawMatchSettings87(w);
    writeRawStateFrame(w, -5, 0);
    w.writeU8(EventCode.MatchEnd);
    w.writeI32(-1);
    w.writeU8(0);
    w.writeU8(EventCode.MatchResult);
    w.writeBytes(new Uint8Array(4));

    await expect(
      parseReplay(
        await buildRawFile(w.toUint8Array(), SMASH_64_FAMILY, {
          familyVersion: 4,
        }),
      ),
    ).rejects.toThrow(/frame -5 port 0 has a StateFrame but no InputFrame/);
  });

  it("throws ReplayParseError on duplicate (frame, pauseIndex, port) PauseFrame entries", async () => {
    const matchStartBytes = await realMatchStartBytes();
    const w = new BinaryWriter();

    w.writeU8(EventCode.EventPayloads);
    w.writeU8(7);
    w.writeU8(EventCode.MatchStart);
    w.writeU16(132);
    w.writeU8(EventCode.InputFrame);
    w.writeU16(9);
    w.writeU8(EventCode.StateFrame);
    w.writeU16(71);
    w.writeU8(EventCode.MatchSettings);
    w.writeU16(87);
    w.writeU8(EventCode.PauseFrame);
    w.writeU16(14);
    w.writeU8(EventCode.MatchEnd);
    w.writeU16(5);
    w.writeU8(EventCode.MatchResult);
    w.writeU16(4);

    w.writeBytes(matchStartBytes);
    writeRawMatchSettings87(w);
    writeRawInputFrame(w, 0, 0);
    writeRawStateFrame(w, 0, 0);
    // Two PauseFrame events with identical (frame=0, pauseIndex=0, port=0)
    writeRawPauseFrame(w, 0, 0, 0, 0x1000, 0, 0, 0);
    writeRawPauseFrame(w, 0, 0, 0, 0x0000, 0, 0, 0);
    w.writeU8(EventCode.MatchEnd);
    w.writeI32(0);
    w.writeU8(1);
    w.writeU8(EventCode.MatchResult);
    w.writeBytes(new Uint8Array(4));

    const bytes = await buildRawFile(w.toUint8Array(), SMASH_64_FAMILY, {
      familyVersion: 4,
    });
    await expect(parseReplay(bytes)).rejects.toThrow(ReplayParseError);
    await expect(parseReplay(bytes)).rejects.toThrow(
      /duplicate PauseFrame for frame 0 pauseIndex 0 port 0/,
    );
  });

  it("does not create synthetic frames from orphan RngSeed events", async () => {
    const matchStartBytes = await realMatchStartBytes();
    const w = new BinaryWriter();

    w.writeU8(EventCode.EventPayloads);
    w.writeU8(7);
    w.writeU8(EventCode.MatchStart);
    w.writeU16(132);
    w.writeU8(EventCode.InputFrame);
    w.writeU16(9);
    w.writeU8(EventCode.StateFrame);
    w.writeU16(71);
    w.writeU8(EventCode.MatchSettings);
    w.writeU16(87);
    w.writeU8(EventCode.RngSeed);
    w.writeU16(8);
    w.writeU8(EventCode.MatchEnd);
    w.writeU16(5);
    w.writeU8(EventCode.MatchResult);
    w.writeU16(4);

    w.writeBytes(matchStartBytes);
    writeRawMatchSettings87(w);
    writeRawInputFrame(w, 0, 0);
    writeRawStateFrame(w, 0, 0);
    w.writeU8(EventCode.RngSeed);
    w.writeI32(0);
    w.writeI32(0x11111111);
    // Orphan RngSeed for frame 99 (no InputFrame/StateFrame) and -50
    w.writeU8(EventCode.RngSeed);
    w.writeI32(99);
    w.writeI32(0x22222222);
    w.writeU8(EventCode.RngSeed);
    w.writeI32(-50);
    w.writeI32(0x33333333);
    w.writeU8(EventCode.MatchEnd);
    w.writeI32(0);
    w.writeU8(1);
    w.writeU8(EventCode.MatchResult);
    w.writeBytes(new Uint8Array(4));

    const parsed = await parseReplay(
      await buildRawFile(w.toUint8Array(), SMASH_64_FAMILY, {
        familyVersion: 3,
      }),
    );

    expect(parsed.frames).toHaveLength(1);
    expect(parsed.frames[0]?.frame).toBe(0);
    expect(parsed.frames[0]?.rngSeed).toBe(0x11111111);
    expect(parsed.countdownFrames).toEqual([]);
  });

  it("parses a real trimmed RMG-K v4 recording with countdown frames and a 4-port pause span", async () => {
    const bytes = new Uint8Array(
      readFileSync(new URL("./fixtures/real-v4-trimmed.rmgr", import.meta.url)),
    );
    const parsed = await parseReplay(bytes);

    expect(parsed.header.version).toBe(6);
    expect(parsed.header.familyVersion).toBe(4);
    expect(parsed.header.gameFamily).toBe(SMASH_64_FAMILY);
    expect(parsed.header.goodName).toBe(
      "Nintendo All-Star! Dairantou Smash Brothers (J) [!]",
    );
    expect(parsed.matchStart.playerNames).toEqual([
      "Player 1",
      "Player 2",
      "",
      "",
    ]);
    expect(parsed.matchSettings?.sceneSeedValid).toBe(true);
    expect(parsed.matchSettings?.sceneSeed).toBe(-1009147660);
    expect(parsed.matchSettings?.sceneSeedDraws).toBe(3);

    expect(parsed.countdownFrames?.map((f) => f.frame)).toEqual([
      -391, -390, -2, -1,
    ]);
    expect(parsed.countdownFrames?.[0]?.rngSeed).toBe(357323161);
    expect(parsed.frames.map((f) => f.frame)).toEqual([0, 1, 18829, 18830]);

    expect(parsed.hasPauseData).toBe(true);
    expect(parsed.pauses).toHaveLength(1);
    const pause = parsed.pauses![0]!;
    expect(pause.afterFrame).toBe(18829);
    expect(pause.pausingPort).toBe(0);
    expect(pause.frames).toHaveLength(11);
    expect(Object.keys(pause.frames[0]!.ports).sort()).toEqual([
      "0",
      "1",
      "2",
      "3",
    ]);
    expect(pause.frames[0]?.ports[0]?.buttons).toBe(0x1000); // START
    expect(parsed.matchEnd).toEqual({
      finalFrame: 19003,
      endReason: "normal",
    });

    // Re-serializing preserves v4, countdownFrames, pauses, and hasPauseData
    const resaved = await parseReplay(
      await serializeReplay({
        fileId: parsed.header.fileId,
        gameFamily: parsed.header.gameFamily,
        goodName: parsed.header.goodName,
        clientName: parsed.header.clientName,
        recordedAtEpochMillis: parsed.header.recordedAtEpochMillis,
        matchStart: parsed.matchStart,
        matchSettings: parsed.matchSettings,
        frames: parsed.frames,
        ...(parsed.countdownFrames !== undefined
          ? { countdownFrames: parsed.countdownFrames }
          : {}),
        ...(parsed.pauses !== undefined ? { pauses: parsed.pauses } : {}),
        ...(parsed.hasPauseData !== undefined
          ? { hasPauseData: parsed.hasPauseData }
          : {}),
        matchEnd: parsed.matchEnd,
        matchResult: parsed.matchResult,
      }),
    );
    expect(resaved.header.familyVersion).toBe(4);
    expect(resaved.hasPauseData).toBe(true);
    expect(resaved.countdownFrames).toEqual(parsed.countdownFrames);
    expect(resaved.frames).toEqual(parsed.frames);
    expect(resaved.pauses).toEqual(parsed.pauses);
    // real-v4-trimmed.rmgr declares 0x0A without 0x0E, so byte 0x0F is legacy saveLoadingDisabled
    expect(parsed.hasSaveData).toBe(false);
    expect(parsed.sessionSettings).toEqual({
      countPerOp: 1,
      countPerOpDenomPot: 0,
      siDmaDuration: 2304,
      expansionPak: true,
      saveType: 2,
      randomizeInterrupt: false,
      legacySaveLoadingDisabled: true,
    });
    expect(parsed.sessionSettings?.saveSource).toBeUndefined();
    expect(parsed.cheatCodes).toEqual([]);
    expect(parsed.malformedSaveDataKinds).toEqual([]);
    expect(parsed.remixSettings).toBeNull();
    expect(parsed.hasRemixSettings).toBe(false);
  });

  it("throws ReplayParseError on out-of-range PauseFrame frame, port, pausingPort, or mid-span pausingPort change", async () => {
    const matchStartBytes = await realMatchStartBytes();

    async function buildWithPauseEvents(
      pauseEvents: Array<{
        frame: number;
        pauseIndex: number;
        port: number;
        pausingPort: number;
      }>,
    ): Promise<Uint8Array> {
      const w = new BinaryWriter();
      w.writeU8(EventCode.EventPayloads);
      w.writeU8(7);
      w.writeU8(EventCode.MatchStart);
      w.writeU16(132);
      w.writeU8(EventCode.InputFrame);
      w.writeU16(9);
      w.writeU8(EventCode.StateFrame);
      w.writeU16(71);
      w.writeU8(EventCode.MatchSettings);
      w.writeU16(87);
      w.writeU8(EventCode.PauseFrame);
      w.writeU16(14);
      w.writeU8(EventCode.MatchEnd);
      w.writeU16(5);
      w.writeU8(EventCode.MatchResult);
      w.writeU16(4);

      w.writeBytes(matchStartBytes);
      writeRawMatchSettings87(w);
      writeRawInputFrame(w, 0, 0);
      writeRawStateFrame(w, 0, 0);
      for (const ev of pauseEvents) {
        writeRawPauseFrame(
          w,
          ev.frame,
          ev.pauseIndex,
          ev.port,
          0,
          0,
          0,
          ev.pausingPort,
        );
      }
      w.writeU8(EventCode.MatchEnd);
      w.writeI32(0);
      w.writeU8(1);
      w.writeU8(EventCode.MatchResult);
      w.writeBytes(new Uint8Array(4));

      return buildRawFile(w.toUint8Array(), SMASH_64_FAMILY, {
        familyVersion: 4,
      });
    }

    // Negative frame
    const negFrameBytes = await buildWithPauseEvents([
      { frame: -1, pauseIndex: 0, port: 0, pausingPort: 0 },
    ]);
    await expect(parseReplay(negFrameBytes)).rejects.toThrow(ReplayParseError);
    await expect(parseReplay(negFrameBytes)).rejects.toThrow(
      /invalid PauseFrame frame -1/,
    );

    // Invalid port (> 3)
    const badPortBytes = await buildWithPauseEvents([
      { frame: 0, pauseIndex: 0, port: 7, pausingPort: 0 },
    ]);
    await expect(parseReplay(badPortBytes)).rejects.toThrow(ReplayParseError);
    await expect(parseReplay(badPortBytes)).rejects.toThrow(
      /invalid PauseFrame port 7/,
    );

    // Invalid pausingPort (> 3)
    const badPausingPortBytes = await buildWithPauseEvents([
      { frame: 0, pauseIndex: 0, port: 0, pausingPort: 4 },
    ]);
    await expect(parseReplay(badPausingPortBytes)).rejects.toThrow(
      ReplayParseError,
    );
    await expect(parseReplay(badPausingPortBytes)).rejects.toThrow(
      /invalid PauseFrame pausingPort 4/,
    );

    // pausingPort changes within one pause span (across ports on same pauseIndex)
    const changedSameIndexBytes = await buildWithPauseEvents([
      { frame: 0, pauseIndex: 0, port: 0, pausingPort: 0 },
      { frame: 0, pauseIndex: 0, port: 1, pausingPort: 2 },
    ]);
    await expect(parseReplay(changedSameIndexBytes)).rejects.toThrow(
      ReplayParseError,
    );
    await expect(parseReplay(changedSameIndexBytes)).rejects.toThrow(
      /pausingPort changed within pause after frame 0/,
    );

    // pausingPort changes within one pause span (across pauseIndex 0 -> 1)
    const changedNextIndexBytes = await buildWithPauseEvents([
      { frame: 0, pauseIndex: 0, port: 0, pausingPort: 1 },
      { frame: 0, pauseIndex: 1, port: 0, pausingPort: 3 },
    ]);
    await expect(parseReplay(changedNextIndexBytes)).rejects.toThrow(
      ReplayParseError,
    );
    await expect(parseReplay(changedNextIndexBytes)).rejects.toThrow(
      /pausingPort changed within pause after frame 0/,
    );
  });

  it("parses a synthetic Smash Remix 2.0.1 fv5 fixture produced by the C++ writer with SessionSettings, SaveData, MatchSettings (99 B), RemixSettings, masked hitstun, countdown, and pause", async () => {
    const bytes = new Uint8Array(
      readFileSync(new URL("./fixtures/writer-v5-remix.rmgr", import.meta.url)),
    );
    const parsed = await parseReplay(bytes);

    expect(parsed.header.version).toBe(6);
    expect(parsed.header.familyVersion).toBe(5);
    expect(parsed.header.gameFamily).toBe(SMASH_64_FAMILY);
    expect(parsed.header.goodName).toBe("SmashRemix2.0.1");
    // A 99-byte (familyVersion 5) MatchSettings has no backupErrorFlags.
    expect(parsed.matchSettings?.backupErrorFlags).toBeUndefined();
    expect(parsed.header.clientName).toBe("RMG-K test-fixture");
    expect(parsed.matchStart.playerNames).toEqual(["Alice", "Bob", "", ""]);

    expect(parsed.sessionSettings).not.toBeNull();
    expect(parsed.sessionSettings?.saveSource).toBe(SaveSource.Blank);
    expect(parsed.sessionSettings?.legacySaveLoadingDisabled).toBeUndefined();
    expect(parsed.sessionSettings?.saveType).toBe(2);
    expect(parsed.sessionSettings?.countPerOp).toBe(1);

    expect(parsed.hasCheatCodeData).toBe(true);
    expect(parsed.cheatCodes).toEqual([]);

    expect(parsed.hasSaveData).toBe(true);
    expect(parsed.malformedSaveDataKinds).toEqual([]);
    // RMG-K writes all 3 cartridge kinds (EEPROM=0 bytes, SRAM=512 bytes, FlashRAM=0 bytes)
    expect(parsed.saveData).toHaveLength(3);
    expect(getSaveData(parsed, SaveDataKind.Eeprom)).toEqual(new Uint8Array(0));
    expect(getSaveData(parsed, SaveDataKind.FlashRam)).toEqual(
      new Uint8Array(0),
    );
    const sram = getSaveData(parsed, SaveDataKind.Sram);
    expect(sram).toBeDefined();
    expect(sram?.byteLength).toBe(512);
    // Replay.cpp unswizzles mupen64plus-core's host-word-order SRAM (^3 per §4.6)
    expect([...sram!.subarray(0, 4)]).toEqual([0x4d, 0x41, 0x52, 0x53]);
    expect(sram![4]).toBe(0xff);
    expect(sram![511]).toBe(0xff);

    expect(parsed.matchSettings?.sceneSeedValid).toBe(true);
    expect(parsed.matchSettings?.sceneFrameCounter).toBe(707);
    expect(parsed.matchSettings?.itemToggles).toBe(0x0000_0001_000f_1234n);

    expect(parsed.hasRemixSettings).toBe(true);
    expect(parsed.remixSettings).not.toBeNull();
    expect(parsed.remixSettings?.malformedKinds).toEqual([]);
    expect(parsed.remixSettings?.toggles).toHaveLength(
      REMIX_2_0_1_TOGGLE_COUNT,
    );
    expect(parsed.remixSettings?.togglesCaptureSource).toBe(
      RemixSettingsCaptureSource.SceneSwitch,
    );
    expect(getRemix201Toggle(parsed, "holdToPause")).toBe(1);
    expect(getRemix201Toggle(parsed, "saltyRunback")).toBe(1);
    expect(getRemix201Toggle(parsed, "hitstun")).toBe(1);
    expect(getRemix201Toggle(parsed, "stopwatchItem")).toBe(4);
    expect(getRemix201Toggle(parsed, "playMusic")).toBe(1);
    expect(getRemix201Toggle(parsed, "stageSelectLayout")).toBe(1);
    expect(getRemix201Toggle(parsed, "pokemonSfx")).toBe(2);
    expect(getRemix201Toggle(parsed, "mew")).toBe(1);

    expect(parsed.remixSettings?.cssDebugMenu).toHaveLength(76);
    expect(parsed.remixSettings?.cssDebugMenuCaptureSource).toBe(0);
    const cssMenu = getRemixCssDebugMenu(parsed.remixSettings);
    expect(cssMenu?.shield).toEqual([5, 0, 0, 0]);
    expect(cssMenu?.size).toEqual([0, 1, 0, 0]);
    expect(cssMenu?.damage).toEqual([150, 999, 0, 0]);
    expect(
      getRemixCssDebugMenuValue(
        parsed.remixSettings,
        RemixCssDebugMenuItem.Damage,
        1,
      ),
    ).toBe(999);

    expect(parsed.remixSettings?.modeGlobals).toHaveLength(22);
    expect(parsed.remixSettings?.modeGlobalsCaptureSource).toBe(0);
    const globals = getRemixModeGlobals(parsed.remixSettings);
    expect(globals?.sramRevision).toBe(REMIX_2_0_1_SRAM_REVISION);
    expect(globals?.vsModeFlag).toBe(3);
    expect(globals?.kothTime).toBe(45);
    expect(globals?.staminaTotalHp).toBe(199);
    expect(globals?.staminaHp).toBe(200);
    expect(globals?.stockModeStockCount).toEqual([0xff, 5, 0xff, 0xff]);
    expect(globals?.tagTeamStocks).toBe(3);
    expect(globals?.smashketballWinningScore).toBe(10);
    expect(globals?.tugOfWarStocks).toBe(3);

    // Countdown, ongoing frames, pause span, and fv5 hitstunCounter masking
    expect(parsed.countdownFrames?.map((f) => f.frame)).toEqual([-2, -1]);
    expect(parsed.frames.map((f) => f.frame)).toEqual([0, 1, 2]);
    expect(parsed.frames[0]?.ports[0]?.state?.hitstunCounter).toBe(0);
    expect(parsed.frames[1]?.ports[0]?.state?.hitstunCounter).toBe(27);
    expect(parsed.frames[2]?.ports[0]?.state?.hitstunCounter).toBe(14);
    expect(parsed.hasPauseData).toBe(true);
    expect(parsed.pauses).toHaveLength(1);
    expect(parsed.pauses?.[0]?.afterFrame).toBe(1);
    expect(parsed.pauses?.[0]?.pausingPort).toBe(0);
    expect(parsed.pauses?.[0]?.frames).toHaveLength(2);
    expect(parsed.matchEnd).toEqual({ finalFrame: 2, endReason: "normal" });

    // Re-serializing preserves familyVersion 5 and all fields
    const resaved = await parseReplay(
      await serializeReplay({
        fileId: parsed.header.fileId,
        gameFamily: parsed.header.gameFamily,
        goodName: parsed.header.goodName,
        clientName: parsed.header.clientName,
        recordedAtEpochMillis: parsed.header.recordedAtEpochMillis,
        matchStart: parsed.matchStart,
        sessionSettings: parsed.sessionSettings ?? null,
        cheatCodes: parsed.cheatCodes ?? [],
        hasCheatCodeData: parsed.hasCheatCodeData ?? false,
        saveData: parsed.saveData ?? [],
        hasSaveData: parsed.hasSaveData ?? false,
        matchSettings: parsed.matchSettings,
        remixSettings: parsed.remixSettings ?? null,
        hasRemixSettings: parsed.hasRemixSettings ?? false,
        frames: parsed.frames,
        countdownFrames: parsed.countdownFrames ?? [],
        pauses: parsed.pauses ?? [],
        hasPauseData: parsed.hasPauseData ?? false,
        matchEnd: parsed.matchEnd,
        matchResult: parsed.matchResult,
      }),
    );
    expect(resaved.header.familyVersion).toBe(5);
    expect(resaved.sessionSettings).toEqual(parsed.sessionSettings);
    expect(resaved.saveData).toEqual(parsed.saveData);
    expect(resaved.matchSettings).toEqual(parsed.matchSettings);
    expect(resaved.remixSettings).toEqual(parsed.remixSettings);
    expect(resaved.countdownFrames).toEqual(parsed.countdownFrames);
    expect(resaved.frames).toEqual(parsed.frames);
    expect(resaved.pauses).toEqual(parsed.pauses);
  });

  it("parses a synthetic Vanilla NA fv5 fixture produced by the C++ writer (0x0F declared with 0 RemixSettings events)", async () => {
    const bytes = new Uint8Array(
      readFileSync(
        new URL("./fixtures/writer-v5-vanilla.rmgr", import.meta.url),
      ),
    );
    const parsed = await parseReplay(bytes);

    expect(parsed.header.version).toBe(6);
    expect(parsed.header.familyVersion).toBe(5);
    expect(parsed.header.gameFamily).toBe(SMASH_64_FAMILY);
    expect(parsed.header.goodName).toBe("Super Smash Bros. (U) [!]");
    expect(parsed.header.clientName).toBe("RMG-K test-fixture");
    expect(parsed.hasRemixSettings).toBe(true);
    expect(parsed.remixSettings).toBeNull();
    expect(parsed.matchSettings?.sceneFrameCounter).toBe(0);
    expect(parsed.matchSettings?.itemToggles).toBe(0x0000_0000_000a_55aan);
    expect(parsed.countdownFrames?.map((f) => f.frame)).toEqual([-1]);
    expect(parsed.frames.map((f) => f.frame)).toEqual([0, 1]);
    expect(parsed.frames[0]?.ports[0]?.state?.hitstunCounter).toBe(0);
    expect(parsed.frames[1]?.ports[0]?.state?.hitstunCounter).toBe(18);
    expect(getRemix201Toggle(parsed, "holdToPause")).toBeUndefined();
  });

  it("decodes SessionSettings byte 0x0F as legacySaveLoadingDisabled without 0x0E and saveSource with 0x0E, and skips non-99 intermediate MatchSettings bytes", async () => {
    const matchStartBytes = await realMatchStartBytes();

    const buildWithOptions = async (options: {
      declareSaveData: boolean;
      byte0F: number;
      sessionSize?: number;
      matchSettingsSize: number;
    }) => {
      const sessionSize = options.sessionSize ?? 16;
      const w = new BinaryWriter();
      w.writeU8(EventCode.EventPayloads);
      w.writeU8(options.declareSaveData ? 8 : 7);
      w.writeU8(EventCode.MatchStart);
      w.writeU16(132);
      w.writeU8(EventCode.SessionSettings);
      w.writeU16(sessionSize);
      if (options.declareSaveData) {
        w.writeU8(EventCode.SaveData);
        w.writeU16(272);
      }
      w.writeU8(EventCode.InputFrame);
      w.writeU16(9);
      w.writeU8(EventCode.StateFrame);
      w.writeU16(71);
      w.writeU8(EventCode.MatchSettings);
      w.writeU16(options.matchSettingsSize);
      w.writeU8(EventCode.MatchEnd);
      w.writeU16(5);
      w.writeU8(EventCode.MatchResult);
      w.writeU16(4);

      w.writeBytes(matchStartBytes);
      w.writeU8(EventCode.SessionSettings);
      w.writeU32(2); // countPerOp
      w.writeU32(0); // countPerOpDenomPot
      w.writeI32(1280); // siDmaDuration
      w.writeU8(1); // expansionPak
      w.writeU8(2); // saveType
      w.writeU8(1); // randomizeInterrupt
      if (sessionSize >= 16) w.writeU8(options.byte0F);
      if (sessionSize > 16) w.writeBytes(new Uint8Array(sessionSize - 16));

      writeRawMatchSettings87(w);
      if (options.matchSettingsSize >= 99) {
        w.writeU32(444); // sceneFrameCounter
        w.writeBigU64(0x0000_0001_0000_000fn); // itemToggles
        if (options.matchSettingsSize > 99) {
          w.writeBytes(new Uint8Array(options.matchSettingsSize - 99));
        }
      } else if (options.matchSettingsSize > 87) {
        w.writeBytes(new Uint8Array(options.matchSettingsSize - 87));
      }

      writeRawInputFrame(w, 0, 0);
      writeRawStateFrame(w, 0, 0);
      w.writeU8(EventCode.MatchEnd);
      w.writeI32(0);
      w.writeU8(1);
      w.writeU8(EventCode.MatchResult);
      w.writeBytes(new Uint8Array(4));
      return parseReplay(
        await buildRawFile(w.toUint8Array(), SMASH_64_FAMILY, {
          familyVersion: 5,
        }),
      );
    };

    // Legacy 0x0A without 0x0E: byte 0x0F is legacySaveLoadingDisabled (saveSource undefined)
    const parsedLegacyTrue = await buildWithOptions({
      declareSaveData: false,
      byte0F: 1,
      matchSettingsSize: 91,
    });
    expect(parsedLegacyTrue.hasSaveData).toBe(false);
    expect(parsedLegacyTrue.sessionSettings).toEqual({
      countPerOp: 2,
      countPerOpDenomPot: 0,
      siDmaDuration: 1280,
      expansionPak: true,
      saveType: 2,
      randomizeInterrupt: true,
      legacySaveLoadingDisabled: true,
    });
    expect(parsedLegacyTrue.sessionSettings?.saveSource).toBeUndefined();
    // 91-byte intermediate MatchSettings is NOT partially parsed
    expect(parsedLegacyTrue.matchSettings?.sceneFrameCounter).toBeUndefined();
    expect(parsedLegacyTrue.matchSettings?.itemToggles).toBeUndefined();

    const parsedLegacyFalse = await buildWithOptions({
      declareSaveData: false,
      byte0F: 0,
      matchSettingsSize: 87,
    });
    expect(parsedLegacyFalse.sessionSettings?.legacySaveLoadingDisabled).toBe(
      false,
    );
    expect(parsedLegacyFalse.sessionSettings?.saveSource).toBeUndefined();

    // Modern 0x0A with 0x0E + forward-compat trailing bytes on both events
    const parsedModern = await buildWithOptions({
      declareSaveData: true,
      byte0F: SaveSource.EmulatorState,
      sessionSize: 20,
      matchSettingsSize: 103,
    });
    expect(parsedModern.hasSaveData).toBe(true);
    expect(parsedModern.sessionSettings?.saveSource).toBe(
      SaveSource.EmulatorState,
    );
    expect(
      parsedModern.sessionSettings?.legacySaveLoadingDisabled,
    ).toBeUndefined();
    expect(parsedModern.matchSettings?.sceneFrameCounter).toBe(444);
    expect(parsedModern.matchSettings?.itemToggles).toBe(
      0x0000_0001_0000_000fn,
    );

    // Under-declared SessionSettings (< 16 bytes) throws ReplayParseError
    await expect(
      buildWithOptions({
        declareSaveData: true,
        byte0F: 0,
        sessionSize: 15,
        matchSettingsSize: 87,
      }),
    ).rejects.toThrow(ReplayParseError);
  });

  it("validates SaveData (0x0E) chunk reassembly: valid multi-chunk, totalSize == 0, unknown kinds, and malformed groups", async () => {
    const matchStartBytes = await realMatchStartBytes();

    interface RawSaveEv {
      frame: number;
      kind: number;
      reserved?: [number, number, number];
      totalSize: number;
      offset: number;
      data?: Uint8Array;
    }

    const buildWithSaveEvents = async (
      events: RawSaveEv[],
      interleaveIndex?: number,
    ) => {
      const w = new BinaryWriter();
      w.writeU8(EventCode.EventPayloads);
      w.writeU8(5);
      w.writeU8(EventCode.MatchStart);
      w.writeU16(132);
      w.writeU8(EventCode.SaveData);
      w.writeU16(272);
      w.writeU8(EventCode.CheatCode);
      w.writeU16(14);
      w.writeU8(EventCode.InputFrame);
      w.writeU16(9);
      w.writeU8(EventCode.MatchEnd);
      w.writeU16(5);

      w.writeBytes(matchStartBytes);
      events.forEach((ev, idx) => {
        if (interleaveIndex === idx) {
          // Interrupt consecutive SaveData stream with a CheatCode event
          w.writeU8(EventCode.CheatCode);
          w.writeI32(0);
          w.writeU16(0);
          w.writeU32(0x80000000);
          w.writeU32(1);
        }
        w.writeU8(EventCode.SaveData);
        w.writeI32(ev.frame);
        w.writeU8(ev.kind);
        const res = ev.reserved ?? [0, 0, 0];
        w.writeU8(res[0]);
        w.writeU8(res[1]);
        w.writeU8(res[2]);
        w.writeU32(ev.totalSize);
        w.writeU32(ev.offset);
        const buf = new Uint8Array(256);
        if (ev.data) buf.set(ev.data.subarray(0, 256));
        w.writeBytes(buf);
      });
      writeRawInputFrame(w, 0, 0);
      w.writeU8(EventCode.MatchEnd);
      w.writeI32(0);
      w.writeU8(1);
      return parseReplay(await buildRawFile(w.toUint8Array(), ""));
    };

    // Valid multi-chunk (300 bytes) + totalSize == 0 + unknown kind 99 skipped
    const chunk0 = new Uint8Array(256).fill(0x11);
    const chunk1 = new Uint8Array(256);
    chunk1.fill(0x22, 0, 44);
    const validParsed = await buildWithSaveEvents([
      { frame: 0, kind: 1, totalSize: 300, offset: 0, data: chunk0 },
      { frame: 0, kind: 1, totalSize: 300, offset: 256, data: chunk1 },
      { frame: 0, kind: 0, totalSize: 0, offset: 0 },
      {
        frame: 0,
        kind: 99,
        totalSize: 10,
        offset: 0,
        data: new Uint8Array(256).fill(0x55),
      },
    ]);
    expect(validParsed.hasSaveData).toBe(true);
    expect(validParsed.malformedSaveDataKinds).toEqual([]);
    expect(validParsed.saveData).toHaveLength(2);
    expect(getSaveData(validParsed, SaveDataKind.Sram)?.byteLength).toBe(300);
    expect(getSaveData(validParsed, SaveDataKind.Sram)?.[0]).toBe(0x11);
    expect(getSaveData(validParsed, SaveDataKind.Sram)?.[299]).toBe(0x22);
    expect(getSaveData(validParsed, SaveDataKind.Eeprom)).toEqual(
      new Uint8Array(0),
    );

    // Malformed cases — each drops the invalid kind cleanly and records it in malformedSaveDataKinds
    // 1. Bad offset (starts at 256 instead of 0)
    const badStart = await buildWithSaveEvents([
      { frame: 0, kind: 1, totalSize: 256, offset: 256 },
    ]);
    expect(badStart.saveData).toEqual([]);
    expect(badStart.malformedSaveDataKinds).toEqual([1]);

    // 2. Gap in offset (0 -> 512)
    const gapOffset = await buildWithSaveEvents([
      { frame: 0, kind: 1, totalSize: 768, offset: 0 },
      { frame: 0, kind: 1, totalSize: 768, offset: 512 },
    ]);
    expect(gapOffset.saveData).toEqual([]);
    expect(gapOffset.malformedSaveDataKinds).toEqual([1]);

    // 3. Mismatched totalSize mid-group
    const badTotal = await buildWithSaveEvents([
      { frame: 0, kind: 1, totalSize: 512, offset: 0 },
      { frame: 0, kind: 1, totalSize: 300, offset: 256 },
    ]);
    expect(badTotal.saveData).toEqual([]);
    expect(badTotal.malformedSaveDataKinds).toEqual([1]);

    // 4. Non-zero padding past totalSize
    const badPadData = new Uint8Array(256);
    badPadData[200] = 0x01;
    const badPad = await buildWithSaveEvents([
      { frame: 0, kind: 1, totalSize: 100, offset: 0, data: badPadData },
    ]);
    expect(badPad.saveData).toEqual([]);
    expect(badPad.malformedSaveDataKinds).toEqual([1]);

    // 5. Non-zero reserved byte
    const badRes = await buildWithSaveEvents([
      { frame: 0, kind: 1, reserved: [0, 1, 0], totalSize: 10, offset: 0 },
    ]);
    expect(badRes.saveData).toEqual([]);
    expect(badRes.malformedSaveDataKinds).toEqual([1]);

    // 6. Truncated group (1 of 2 chunks)
    const truncated = await buildWithSaveEvents([
      { frame: 0, kind: 1, totalSize: 512, offset: 0 },
    ]);
    expect(truncated.saveData).toEqual([]);
    expect(truncated.malformedSaveDataKinds).toEqual([1]);

    // 7. Non-consecutive duplicate for same (frame, kind)
    const nonConsec = await buildWithSaveEvents(
      [
        { frame: 0, kind: 1, totalSize: 16, offset: 0 },
        { frame: 0, kind: 1, totalSize: 16, offset: 0 },
      ],
      1,
    );
    expect(nonConsec.saveData).toEqual([]);
    expect(nonConsec.malformedSaveDataKinds).toEqual([1]);

    // 8. One malformed group for a kind invalidates ALL groups for that kind (leaving other kinds intact)
    const partialKindInvalid = await buildWithSaveEvents([
      {
        frame: 0,
        kind: 0,
        totalSize: 4,
        offset: 0,
        data: new Uint8Array([1, 2, 3, 4]),
      },
      {
        frame: 0,
        kind: 1,
        totalSize: 4,
        offset: 0,
        data: new Uint8Array([9, 8, 7, 6]),
      },
      { frame: 50, kind: 1, totalSize: 512, offset: 0 }, // truncated group for kind 1
    ]);
    expect(partialKindInvalid.saveData).toHaveLength(1);
    expect(partialKindInvalid.saveData?.[0]?.kind).toBe(0);
    expect(getSaveData(partialKindInvalid, SaveDataKind.Sram)).toBeUndefined();
    expect(partialKindInvalid.malformedSaveDataKinds).toEqual([1]);
  });

  it("validates RemixSettings (0x0F) chunk reassembly: valid, captureSource 0/1, kind 0 totalCount == 0 (unknown), unknown kinds, and malformed groups", async () => {
    const matchStartBytes = await realMatchStartBytes();

    interface RawRemixEv {
      kind: number;
      captureSource: number;
      reserved?: [number, number];
      totalCount: number;
      offset: number;
      data?: number[];
    }

    const buildWithRemixEvents = async (
      events: RawRemixEv[],
      interleaveIndex?: number,
    ) => {
      const w = new BinaryWriter();
      w.writeU8(EventCode.EventPayloads);
      w.writeU8(8);
      w.writeU8(EventCode.MatchStart);
      w.writeU16(132);
      w.writeU8(EventCode.InputFrame);
      w.writeU16(9);
      w.writeU8(EventCode.StateFrame);
      w.writeU16(71);
      w.writeU8(EventCode.MatchSettings);
      w.writeU16(99);
      w.writeU8(EventCode.RemixSettings);
      w.writeU16(268);
      w.writeU8(EventCode.PauseFrame);
      w.writeU16(14);
      w.writeU8(EventCode.MatchEnd);
      w.writeU16(5);
      w.writeU8(EventCode.MatchResult);
      w.writeU16(4);

      w.writeBytes(matchStartBytes);
      writeRawMatchSettings87(w);
      w.writeU32(0); // sceneFrameCounter
      w.writeBigU64(0n); // itemToggles

      events.forEach((ev, idx) => {
        if (interleaveIndex === idx) {
          // Interrupt RemixSettings run with an InputFrame+StateFrame
          writeRawInputFrame(w, 0, 0);
          writeRawStateFrame(w, 0, 0);
        }
        w.writeU8(EventCode.RemixSettings);
        w.writeU8(ev.kind);
        w.writeU8(ev.captureSource);
        const res = ev.reserved ?? [0, 0];
        w.writeU8(res[0]);
        w.writeU8(res[1]);
        w.writeU32(ev.totalCount);
        w.writeU32(ev.offset);
        for (let i = 0; i < 64; i++) {
          w.writeU32(ev.data?.[i] ?? 0);
        }
      });

      if (interleaveIndex === undefined) {
        writeRawInputFrame(w, 0, 0);
        writeRawStateFrame(w, 0, 0);
      }
      w.writeU8(EventCode.MatchEnd);
      w.writeI32(0);
      w.writeU8(1);
      w.writeU8(EventCode.MatchResult);
      w.writeBytes(new Uint8Array(4));
      return parseReplay(
        await buildRawFile(w.toUint8Array(), SMASH_64_FAMILY, {
          familyVersion: 5,
        }),
      );
    };

    // 1. kind 0 totalCount == 0 -> toggles: null (NOT []), captureSource preserved, not malformed;
    //    unknown kind 7 skipped cleanly; kind 2 valid
    const parsedUnknownToggles = await buildWithRemixEvents([
      { kind: 0, captureSource: 1, totalCount: 0, offset: 0 },
      { kind: 7, captureSource: 0, totalCount: 1, offset: 0, data: [1234] },
      {
        kind: 2,
        captureSource: 1,
        totalCount: 2,
        offset: 0,
        data: [0x00f7, 3],
      },
    ]);
    expect(parsedUnknownToggles.remixSettings).toEqual({
      toggles: null,
      togglesCaptureSource: 1,
      cssDebugMenu: null,
      cssDebugMenuCaptureSource: null,
      modeGlobals: [0x00f7, 3],
      modeGlobalsCaptureSource: 1,
      malformedKinds: [],
    });

    // 2. Malformed kind 0 (non-zero reserved) does not corrupt valid kind 2
    const badReserved = await buildWithRemixEvents([
      {
        kind: 0,
        captureSource: 0,
        reserved: [1, 0],
        totalCount: 1,
        offset: 0,
        data: [1],
      },
      { kind: 2, captureSource: 0, totalCount: 1, offset: 0, data: [0x00f7] },
    ]);
    expect(badReserved.remixSettings?.toggles).toBeNull();
    expect(badReserved.remixSettings?.togglesCaptureSource).toBeNull();
    expect(badReserved.remixSettings?.modeGlobals).toEqual([0x00f7]);
    expect(badReserved.remixSettings?.malformedKinds).toEqual([0]);

    // 3. Mismatched totalCount across chunks
    const badTotal = await buildWithRemixEvents([
      { kind: 1, captureSource: 0, totalCount: 76, offset: 0 },
      { kind: 1, captureSource: 0, totalCount: 75, offset: 64 },
    ]);
    expect(badTotal.remixSettings?.cssDebugMenu).toBeNull();
    expect(badTotal.remixSettings?.malformedKinds).toEqual([1]);

    // 4. Mismatched captureSource across chunks
    const badCap = await buildWithRemixEvents([
      { kind: 1, captureSource: 0, totalCount: 76, offset: 0 },
      { kind: 1, captureSource: 1, totalCount: 76, offset: 64 },
    ]);
    expect(badCap.remixSettings?.cssDebugMenu).toBeNull();
    expect(badCap.remixSettings?.malformedKinds).toEqual([1]);

    // 5. Bad offset (gap / wrong start)
    const badOffset = await buildWithRemixEvents([
      { kind: 1, captureSource: 0, totalCount: 76, offset: 64 },
    ]);
    expect(badOffset.remixSettings?.cssDebugMenu).toBeNull();
    expect(badOffset.remixSettings?.malformedKinds).toEqual([1]);

    // 6. Non-zero trailing words past totalCount
    const trailingWord = new Array<number>(64).fill(0);
    trailingWord[0] = 0x00f7;
    trailingWord[5] = 1; // past totalCount=1
    const badTrailing = await buildWithRemixEvents([
      {
        kind: 2,
        captureSource: 0,
        totalCount: 1,
        offset: 0,
        data: trailingWord,
      },
    ]);
    expect(badTrailing.remixSettings?.modeGlobals).toBeNull();
    expect(badTrailing.remixSettings?.malformedKinds).toEqual([2]);

    // 7. Duplicate non-consecutive group for same kind
    const dupNonConsec = await buildWithRemixEvents(
      [
        { kind: 2, captureSource: 0, totalCount: 1, offset: 0, data: [0x00f7] },
        { kind: 2, captureSource: 0, totalCount: 1, offset: 0, data: [0x00f7] },
      ],
      1,
    );
    expect(dupNonConsec.remixSettings?.modeGlobals).toBeNull();
    expect(dupNonConsec.remixSettings?.malformedKinds).toEqual([2]);
  });
});
