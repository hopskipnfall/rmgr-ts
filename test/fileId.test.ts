import { describe, expect, it } from "vitest";
import { BinaryReader } from "../src/binary.js";
import {
  FILE_ID_WIDTH,
  fileIdToBytes,
  formatFileId,
  generateFileId,
} from "../src/fileId.js";
import {
  FORMAT_VERSION,
  HEADER_SIZE,
  V6_FORMAT_VERSION,
  V7_HEADER_SIZE,
} from "../src/constants.js";
import { ReplayParseError, parseReplay } from "../src/parse.js";
import { serializeReplay } from "../src/serialize.js";
import type { Replay, SerializableReplay } from "../src/types.js";
import { inflate, deflate } from "../src/compression.js";
import { makeCoreOnlyReplay, makeReplay } from "./fixtures.js";

/** Reuses a real serialized event stream so the hand-built header has a valid body. */
async function realEventBytes(): Promise<Uint8Array> {
  const full = await serializeReplay(makeReplay({ fileId: null }));
  const len = new DataView(full.buffer, full.byteOffset).getUint32(0x84, true);
  return inflate(full.subarray(HEADER_SIZE, HEADER_SIZE + len));
}

const ID = "123e4567-e89b-42d3-a456-426614174000";
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** The metadata-editing flow: parse, change player names, re-serialize with the same fileId. */
function toSerializable(parsed: Replay): SerializableReplay {
  return {
    ...parsed,
    gameFamily: parsed.header.gameFamily,
    goodName: parsed.header.goodName,
    clientName: parsed.header.clientName,
    recordedAtEpochMillis: parsed.header.recordedAtEpochMillis,
    fileId: parsed.header.fileId,
    frames: [...parsed.countdownFrames, ...parsed.frames],
  } as SerializableReplay;
}

describe("fileId helpers", () => {
  it("generateFileId returns a canonical lowercase RFC 4122 v4 UUID, different each time", () => {
    const ids = new Set(Array.from({ length: 50 }, () => generateFileId()));
    expect(ids.size).toBe(50);
    for (const id of ids) {
      expect(id).toMatch(UUID_V4);
    }
  });

  it("formatFileId and fileIdToBytes are inverses in canonical byte order", () => {
    const bytes = fileIdToBytes(ID);
    expect(Array.from(bytes)).toEqual([
      0x12, 0x3e, 0x45, 0x67, 0xe8, 0x9b, 0x42, 0xd3, 0xa4, 0x56, 0x42, 0x66,
      0x14, 0x17, 0x40, 0x00,
    ]);
    expect(formatFileId(bytes)).toBe(ID);
    expect(formatFileId(fileIdToBytes(ID.toUpperCase()))).toBe(ID);
  });

  it("rejects malformed ids and wrong byte lengths", () => {
    expect(() => fileIdToBytes("not-a-uuid")).toThrow(/invalid fileId/);
    expect(() => fileIdToBytes(ID.replace(/-/g, ""))).toThrow(/invalid fileId/);
    expect(() => fileIdToBytes(ID.replace("0", "g"))).toThrow(/invalid fileId/);
    expect(() => formatFileId(new Uint8Array(FILE_ID_WIDTH - 1))).toThrow();
  });
});

describe("format version 7 fileId", () => {
  it("serializes version 7 with a 152-byte header and the id at 0x88", async () => {
    const bytes = await serializeReplay(makeReplay({ fileId: ID }));
    expect(bytes[4]).toBe(FORMAT_VERSION);
    expect(FORMAT_VERSION).toBe(7);
    const view = new DataView(bytes.buffer, bytes.byteOffset);
    expect(view.getUint32(0x84, true)).toBe(bytes.byteLength - V7_HEADER_SIZE);
    expect(formatFileId(bytes.subarray(0x88, 0x98))).toBe(ID);
    const parsed = await parseReplay(bytes);
    expect(parsed.header.version).toBe(7);
    expect(parsed.header.fileId).toBe(ID);
    expect(parsed.frames).toEqual(makeReplay().frames);
  });

  it("writes a generated id when the caller passes generateFileId()", async () => {
    const a = await parseReplay(
      await serializeReplay(makeReplay({ fileId: generateFileId() })),
    );
    expect(a.header.version).toBe(7);
    expect(a.header.fileId).toMatch(UUID_V4);
  });

  it("parses a v7 header assembled byte by byte, independent of the serializer", async () => {
    const eventBytes = await realEventBytes();
    const compressed = await deflate(eventBytes);
    const header = new Uint8Array(V7_HEADER_SIZE);
    const view = new DataView(header.buffer);
    header.set([0x52, 0x4d, 0x47, 0x52], 0x00); // "RMGR"
    header[0x04] = 7;
    view.setUint16(0x05, 3, true); // familyVersion
    header.set(new TextEncoder().encode("smash64"), 0x08);
    header.set(new TextEncoder().encode("SmashRemix2.0.1"), 0x18);
    header.set(new TextEncoder().encode("test"), 0x58);
    view.setBigUint64(0x78, 1_766_000_000_000n, true);
    view.setUint32(0x80, eventBytes.byteLength, true);
    view.setUint32(0x84, compressed.byteLength, true);
    header.set(
      [
        0xa1, 0xb2, 0xc3, 0xd4, 0xe5, 0xf6, 0x47, 0x08, 0x89, 0x9a, 0xab, 0xbc,
        0xcd, 0xde, 0xef, 0xf0,
      ],
      0x88,
    );
    const file = new Uint8Array(header.byteLength + compressed.byteLength);
    file.set(header, 0);
    file.set(compressed, header.byteLength);

    const parsed = await parseReplay(file);
    expect(parsed.header.version).toBe(7);
    expect(parsed.header.fileId).toBe("a1b2c3d4-e5f6-4708-899a-abbccddeeff0");
    expect(parsed.header.goodName).toBe("SmashRemix2.0.1");
    expect(parsed.header.clientName).toBe("test");
  });

  it("works for core-only files and normalizes uppercase ids to lowercase", async () => {
    const parsed = await parseReplay(
      await serializeReplay(makeCoreOnlyReplay({ fileId: ID.toUpperCase() })),
    );
    expect(parsed.header.fileId).toBe(ID);
    expect(parsed.header.gameFamily).toBe("");
  });

  it("rejects a malformed fileId when serializing", async () => {
    await expect(
      serializeReplay(makeReplay({ fileId: "nope" })),
    ).rejects.toThrow(/invalid fileId/);
  });

  it("reports a truncated v7 header", async () => {
    const bytes = await serializeReplay(makeReplay({ fileId: ID }));
    await expect(
      parseReplay(bytes.subarray(0, V7_HEADER_SIZE - 1)),
    ).rejects.toThrow(/152-byte header/);
  });
});

describe("format version 6 compatibility", () => {
  it("fileId: null writes a 136-byte-header v6 file that parses with fileId null", async () => {
    const bytes = await serializeReplay(makeReplay({ fileId: null }));
    expect(bytes[4]).toBe(V6_FORMAT_VERSION);
    const view = new DataView(bytes.buffer, bytes.byteOffset);
    expect(view.getUint32(0x84, true)).toBe(bytes.byteLength - HEADER_SIZE);
    const parsed = await parseReplay(bytes);
    expect(parsed.header.version).toBe(6);
    expect(parsed.header.fileId).toBeNull();
    expect(parsed.frames).toEqual(makeReplay().frames);
  });

  it("re-serializing a parsed v6 file is byte-identical", async () => {
    const original = await serializeReplay(makeReplay({ fileId: null }));
    const again = await serializeReplay(
      toSerializable(await parseReplay(original)),
    );
    expect(again).toEqual(original);
  });

  it("rejects unknown container versions on both sides", async () => {
    const bytes = await serializeReplay(makeReplay({ fileId: ID }));
    for (const v of [0, 4, 8, 255]) {
      const copy = new Uint8Array(bytes);
      copy[4] = v;
      await expect(parseReplay(copy)).rejects.toThrow(ReplayParseError);
      await expect(parseReplay(copy)).rejects.toThrow(
        new RegExp(`unsupported format version ${v}`),
      );
    }
  });
});

describe("metadata edits preserve the fileId", () => {
  it("re-serializing a parsed v7 file with edited player names keeps the id", async () => {
    const original = await serializeReplay(makeReplay({ fileId: ID }));
    const parsed = await parseReplay(original);
    const edited = toSerializable({
      ...parsed,
      matchStart: {
        ...parsed.matchStart,
        playerNames: ["Renamed", "Also Renamed", "", ""],
      },
    });
    const rewritten = await parseReplay(await serializeReplay(edited));
    expect(rewritten.header.fileId).toBe(ID);
    expect(rewritten.header.version).toBe(7);
    expect(rewritten.matchStart.playerNames[0]).toBe("Renamed");
  });

  it("an unedited v7 round trip is byte-identical", async () => {
    const original = await serializeReplay(makeReplay({ fileId: ID }));
    const again = await serializeReplay(
      toSerializable(await parseReplay(original)),
    );
    expect(again).toEqual(original);
  });

  it("the id field is read straight from the header bytes", async () => {
    const bytes = await serializeReplay(makeReplay({ fileId: ID }));
    const reader = new BinaryReader(bytes);
    reader.skip(0x88);
    expect(formatFileId(reader.readBytes(16))).toBe(ID);
  });
});
