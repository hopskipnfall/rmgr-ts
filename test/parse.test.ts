import { describe, expect, it } from "vitest";
import { BinaryWriter } from "../src/binary.js";
import { deflate, inflate } from "../src/compression.js";
import {
  CLIENT_NAME_WIDTH,
  EventCode,
  FORMAT_VERSION,
  GAME_FAMILY_WIDTH,
  GOOD_NAME_WIDTH,
  HEADER_SIZE,
  MAGIC,
  SMASH_64_FAMILY,
  SMASH_64_FAMILY_VERSION,
  V5_HEADER_SIZE,
} from "../src/constants.js";
import { ReplayParseError, parseReplay } from "../src/parse.js";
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
  header.writeU8(FORMAT_VERSION);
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

/** Slices out the (uncompressed) event stream from a real serialized v6 file. */
async function realEventBytes(): Promise<Uint8Array> {
  const full = await serializeReplay(makeReplay({ frames: [] }));
  const compressedLength = new DataView(full.buffer, full.byteOffset).getUint32(
    0x84,
    true,
  );
  return inflate(full.subarray(HEADER_SIZE, HEADER_SIZE + compressedLength));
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
    bytesNew[4] = 7; // version byte - unknown future format
    await expect(parseReplay(bytesNew)).rejects.toThrow(ReplayParseError);
    await expect(parseReplay(bytesNew)).rejects.toThrow(
      /unsupported format version 7/,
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

    const v6 = await serializeReplay(makeReplay());
    await expect(parseReplay(v6.subarray(0, HEADER_SIZE - 1))).rejects.toThrow(
      ReplayParseError,
    );
    await expect(parseReplay(v6.subarray(0, HEADER_SIZE - 1))).rejects.toThrow(
      /truncated/i,
    );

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
    const eventBytes = await realEventBytes();
    const matchStartStart = 26;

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

    w.writeBytes(
      eventBytes.subarray(matchStartStart, matchStartStart + 1 + 132),
    );
    w.writeU8(EventCode.MatchEnd);
    w.writeI32(0);
    w.writeU8(1);

    const bytes = await buildRawFile(w.toUint8Array(), "");
    const parsed = await parseReplay(bytes);

    expect(parsed.matchStart.playerNames[0]).toBe("Alice");
    expect(parsed.frames).toEqual([]);
  });

  it("throws when a frame+port has a StateFrame with no matching InputFrame", async () => {
    const eventBytes = await realEventBytes();
    const matchStartStart = 26;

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

    w.writeBytes(
      eventBytes.subarray(matchStartStart, matchStartStart + 1 + 132),
    );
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
    const eventBytes = await realEventBytes();
    const matchStartStart = 26;
    const matchStartBytes = eventBytes.subarray(
      matchStartStart,
      matchStartStart + 1 + 132,
    );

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
    const eventBytes = await realEventBytes();
    const matchStartStart = 26;
    const matchStartBytes = eventBytes.subarray(
      matchStartStart,
      matchStartStart + 1 + 132,
    );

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
    const eventBytes = await realEventBytes();
    const matchStartStart = 26;
    const matchStartBytes = eventBytes.subarray(
      matchStartStart,
      matchStartStart + 1 + 132,
    );

    const w = new BinaryWriter();
    w.writeU8(EventCode.EventPayloads);
    w.writeU8(5);
    w.writeU8(EventCode.MatchStart);
    w.writeU16(132);
    w.writeU8(EventCode.InputFrame);
    w.writeU16(9);
    w.writeU8(EventCode.MatchSettings);
    w.writeU16(76 + 4); // 4 trailing bytes from a hypothetical family v3
    w.writeU8(EventCode.MatchEnd);
    w.writeU16(5);
    w.writeU8(EventCode.MatchResult);
    w.writeU16(4);

    w.writeBytes(matchStartBytes);
    w.writeU8(EventCode.MatchSettings);
    w.writeU8(0x06); // stageId: Dream Land
    w.writeBytes(new Uint8Array(75));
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
      familyVersion: 3,
    });
    const parsed = await parseReplay(bytes);

    expect(parsed.header.version).toBe(6);
    expect(parsed.header.familyVersion).toBe(3);
    expect(parsed.matchSettings?.stageId).toBe(0x06);
    expect(parsed.matchSettings?.teamAttack).toBe(false);
    expect(parsed.matchResult?.placements).toEqual([2, -1, -1, -1]);
  });

  it("reads a smash64 family v1 file's 75-byte MatchSettings without teamAttack", async () => {
    const eventBytes = await realEventBytes();
    const matchStartStart = 26;
    const matchStartBytes = eventBytes.subarray(
      matchStartStart,
      matchStartStart + 1 + 132,
    );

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
    const v6 = await serializeReplay(makeReplay());
    const compressedLength = new DataView(v6.buffer, v6.byteOffset).getUint32(
      0x84,
      true,
    );
    const eventBytes = await inflate(
      v6.subarray(HEADER_SIZE, HEADER_SIZE + compressedLength),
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
    const eventBytes = await realEventBytes();
    const matchStartStart = 26;
    const matchStartBytes = eventBytes.subarray(
      matchStartStart,
      matchStartStart + 1 + 132,
    );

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
    const eventBytes = await realEventBytes();
    const matchStartStart = 26;
    const matchStartBytes = eventBytes.subarray(
      matchStartStart,
      matchStartStart + 1 + 132,
    );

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
    corrupt.fill(0xff, HEADER_SIZE);
    await expect(parseReplay(corrupt)).rejects.toThrow(ReplayParseError);

    // Empty stream (compressedLength === 0, uncompressedLength === 0)
    const emptyHeader = new BinaryWriter();
    emptyHeader.writeBytes(new TextEncoder().encode(MAGIC));
    emptyHeader.writeU8(FORMAT_VERSION);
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
