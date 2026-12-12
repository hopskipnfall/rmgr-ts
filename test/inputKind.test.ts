import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { deflate, inflate } from "../src/compression.js";
import {
  EventCode,
  HEADER_SIZE,
  SMASH_64_FAMILY_VERSION,
} from "../src/constants.js";
import { inputKind } from "../src/input.js";
import { parseReplay } from "../src/parse.js";
import { serializeReplay } from "../src/serialize.js";
import type { Replay, SerializableReplay } from "../src/types.js";
import { makeMatchSettings, makeReplay } from "./fixtures.js";

function readFixture(name: string): Uint8Array {
  return new Uint8Array(
    readFileSync(new URL(`./fixtures/${name}`, import.meta.url)),
  );
}

/** Splits a version 6 container (136-byte header) into header and inflated event stream. */
async function split(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const compressedLength = view.getUint32(0x84, true);
  const events = await inflate(
    bytes.subarray(HEADER_SIZE, HEADER_SIZE + compressedLength),
  );
  return { header: bytes.slice(0, HEADER_SIZE), events };
}

/**
 * Derives a file shaped like the C++ writer's familyVersion 6 output from the
 * writer-v5-remix fixture: familyVersion 6, a declared MatchSettings size of
 * 100, and a flags byte appended to each MatchSettings event.
 */
async function makeWriterV6(flags: number): Promise<Uint8Array> {
  const { header, events } = await split(readFixture("writer-v5-remix.rmgr"));
  expect(events[0]).toBe(EventCode.EventPayloads);
  const count = events[1]!;
  const sizes = new Map<number, number>();
  const sizeOffsets = new Map<number, number>();
  for (let i = 0; i < count; i++) {
    const at = 2 + i * 3;
    const code = events[at]!;
    sizes.set(code, events[at + 1]! | (events[at + 2]! << 8));
    sizeOffsets.set(code, at + 1);
  }
  const out: number[] = [];
  const msOffset = sizeOffsets.get(EventCode.MatchSettings)!;
  expect(sizes.get(EventCode.MatchSettings)).toBe(99);
  const headerEnd = 2 + count * 3;
  out.push(...events.subarray(0, headerEnd));
  out[msOffset] = 100;
  out[msOffset + 1] = 0;
  let pos = headerEnd;
  while (pos < events.length) {
    const code = events[pos]!;
    const size = sizes.get(code);
    if (size === undefined) throw new Error(`no size for code ${code}`);
    out.push(...events.subarray(pos, pos + 1 + size));
    if (code === EventCode.MatchSettings) out.push(flags);
    pos += 1 + size;
  }
  const newEvents = new Uint8Array(out);
  const compressed = await deflate(newEvents);
  const file = new Uint8Array(HEADER_SIZE + compressed.byteLength);
  file.set(header, 0);
  const view = new DataView(file.buffer);
  view.setUint16(5, SMASH_64_FAMILY_VERSION, true);
  view.setUint32(0x80, newEvents.byteLength, true);
  view.setUint32(0x84, compressed.byteLength, true);
  file.set(compressed, HEADER_SIZE);
  return file;
}

/** The documented re-save flow: forward fields, plus `inputKind` for familyVersion 6. */
function toSerializable(
  parsed: Replay,
  overrides: Partial<SerializableReplay> = {},
): SerializableReplay {
  return {
    ...parsed,
    gameFamily: parsed.header.gameFamily,
    goodName: parsed.header.goodName,
    clientName: parsed.header.clientName,
    recordedAtEpochMillis: parsed.header.recordedAtEpochMillis,
    fileId: parsed.header.fileId,
    inputKind: parsed.header.familyVersion >= 6 ? "raw" : undefined,
    ...overrides,
  } as SerializableReplay;
}

describe("familyVersion 6 fixture shaped like the C++ writer", () => {
  it("parses as raw input with backupErrorFlags and re-saves with an identical event stream", async () => {
    const original = await makeWriterV6(0x02);
    const parsed = await parseReplay(original);
    expect(parsed.header.familyVersion).toBe(6);
    expect(parsed.matchSettings?.backupErrorFlags).toBe(0x02);
    expect(inputKind(parsed, 1)).toBe("raw");
    expect(inputKind(parsed, -3)).toBe("raw");

    const resaved = await serializeReplay(toSerializable(parsed));
    const a = await split(original);
    const b = await split(resaved);
    expect(b.events).toEqual(a.events);
    expect(b.header).toEqual(a.header);
  });

  it("keeps familyVersion 6 with inputKind raw when backupErrorFlags is dropped, writing 0", async () => {
    const parsed = await parseReplay(await makeWriterV6(0x02));
    const dropped = await parseReplay(
      await serializeReplay(
        toSerializable(parsed, {
          matchSettings: {
            ...parsed.matchSettings!,
            backupErrorFlags: undefined,
          },
        }),
      ),
    );
    expect(dropped.header.familyVersion).toBe(6);
    expect(dropped.matchSettings?.backupErrorFlags).toBe(0);
    expect(inputKind(dropped, 1)).toBe("raw");
  });

  it("without inputKind, dropping backupErrorFlags falls back to familyVersion 5 (2.1.0 behavior)", async () => {
    const parsed = await parseReplay(await makeWriterV6(0x02));
    const resaved = await parseReplay(
      await serializeReplay(
        toSerializable(parsed, {
          inputKind: undefined,
          matchSettings: {
            ...parsed.matchSettings!,
            backupErrorFlags: undefined,
          },
        }),
      ),
    );
    expect(resaved.header.familyVersion).toBe(5);
  });
});

describe("SerializableReplay.inputKind", () => {
  it('"raw" writes familyVersion 6 from scratch, with backupErrorFlags 0 when unknown', async () => {
    const parsed = await parseReplay(
      await serializeReplay(makeReplay({ inputKind: "raw" })),
    );
    expect(parsed.header.familyVersion).toBe(6);
    expect(parsed.matchSettings?.backupErrorFlags).toBe(0);
    expect(parsed.hasRemixSettings).toBe(true);
  });

  it('"raw" keeps an explicit backupErrorFlags', async () => {
    const parsed = await parseReplay(
      await serializeReplay(
        makeReplay({
          inputKind: "raw",
          matchSettings: makeMatchSettings({ backupErrorFlags: 0x06 }),
        }),
      ),
    );
    expect(parsed.header.familyVersion).toBe(6);
    expect(parsed.matchSettings?.backupErrorFlags).toBe(0x06);
  });

  it('"processed" with backupErrorFlags throws', async () => {
    await expect(
      serializeReplay(
        makeReplay({
          inputKind: "processed",
          matchSettings: makeMatchSettings({ backupErrorFlags: 0x02 }),
        }),
      ),
    ).rejects.toThrow(/inputKind "processed".*backupErrorFlags/);
  });

  it('"processed" without backupErrorFlags writes the version implied by other data', async () => {
    const parsed = await parseReplay(
      await serializeReplay(makeReplay({ inputKind: "processed" })),
    );
    expect(parsed.header.familyVersion).toBeLessThan(6);
    expect(parsed.matchSettings?.backupErrorFlags).toBeUndefined();
  });

  it("rejects an unknown inputKind", async () => {
    await expect(
      serializeReplay(makeReplay({ inputKind: "cooked" as unknown as "raw" })),
    ).rejects.toThrow(/invalid inputKind/);
  });

  it('"raw" conflicts with hasRemixSettings: false', async () => {
    await expect(
      serializeReplay(
        makeReplay({ inputKind: "raw", hasRemixSettings: false }),
      ),
    ).rejects.toThrow(/hasRemixSettings/);
  });

  it("is ignored for core-only files", async () => {
    const parsed = await parseReplay(
      await serializeReplay({
        goodName: "x",
        recordedAtEpochMillis: 1,
        fileId: null,
        matchStart: makeReplay().matchStart,
        frames: [],
        matchEnd: makeReplay().matchEnd,
        inputKind: "cooked" as unknown as "raw",
      }),
    );
    expect(parsed.header.familyVersion).toBe(0);
  });

  it("a real legacy familyVersion 4 fixture re-saves as processed at familyVersion 4", async () => {
    const parsed = await parseReplay(readFixture("real-v4-trimmed.rmgr"));
    expect(parsed.header.familyVersion).toBe(4);
    const resaved = await parseReplay(
      await serializeReplay(toSerializable(parsed, { inputKind: "processed" })),
    );
    expect(resaved.header.familyVersion).toBe(4);
    expect(inputKind(resaved, 1)).toBe("processed");
  });
});

describe("hasRemixSettings: false conflicts", () => {
  it("throws with a message naming backupErrorFlags when it is present", async () => {
    await expect(
      serializeReplay(
        makeReplay({
          hasRemixSettings: false,
          matchSettings: makeMatchSettings({ backupErrorFlags: 0x02 }),
        }),
      ),
    ).rejects.toThrow(/hasRemixSettings to false.*backupErrorFlags/);
  });
});
