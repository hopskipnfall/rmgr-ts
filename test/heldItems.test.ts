import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { deflate, inflate } from "../src/compression.js";
import {
  EventCode,
  HEADER_SIZE,
  ITEM_NOT_HELD,
  SMASH_64_FAMILY_VERSION,
} from "../src/constants.js";
import { inputKind } from "../src/input.js";
import { parseReplay } from "../src/parse.js";
import { isItemHeld } from "../src/query.js";
import { serializeReplay } from "../src/serialize.js";
import type { ItemUpdate, Replay, SerializableReplay } from "../src/types.js";
import {
  makeFrame,
  makeItemUpdate,
  makeMatchSettings,
  makeReplay,
} from "./fixtures.js";

const BOMB_POSITION = { positionX: -69.8, positionY: 341.6, positionZ: 113.8 };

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
 * Derives a file shaped like the C++ writer's familyVersion 7 output from a
 * familyVersion 6 file: familyVersion 7, a declared ItemUpdate size of 34, and
 * one `holderPort` byte appended to each ItemUpdate event, taken in order from
 * `holderPorts`.
 */
async function patchToV7(
  v6: Uint8Array,
  holderPorts: readonly number[],
): Promise<Uint8Array> {
  const { header, events } = await split(v6);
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
  expect(sizes.get(EventCode.ItemUpdate)).toBe(33);
  const out: number[] = [];
  const headerEnd = 2 + count * 3;
  out.push(...events.subarray(0, headerEnd));
  const itemOffset = sizeOffsets.get(EventCode.ItemUpdate)!;
  out[itemOffset] = 34;
  out[itemOffset + 1] = 0;
  let pos = headerEnd;
  let itemIndex = 0;
  while (pos < events.length) {
    const code = events[pos]!;
    const size = sizes.get(code);
    if (size === undefined) throw new Error(`no size for code ${code}`);
    out.push(...events.subarray(pos, pos + 1 + size));
    if (code === EventCode.ItemUpdate) out.push(holderPorts[itemIndex++]!);
    pos += 1 + size;
  }
  expect(itemIndex).toBe(holderPorts.length);
  const newEvents = new Uint8Array(out);
  const compressed = await deflate(newEvents);
  const file = new Uint8Array(HEADER_SIZE + compressed.byteLength);
  file.set(header, 0);
  const view = new DataView(file.buffer);
  view.setUint16(5, 7, true);
  view.setUint32(0x80, newEvents.byteLength, true);
  view.setUint32(0x84, compressed.byteLength, true);
  file.set(compressed, HEADER_SIZE);
  return file;
}

/** The documented re-save flow: forward the parsed fields (including `hasItemHolderData`). */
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

const IT_LINK_BOMB = 21;

const BASE_SESSION = {
  countPerOp: 2,
  countPerOpDenomPot: 0,
  siDmaDuration: 1,
  expansionPak: true,
  saveType: 2,
  randomizeInterrupt: false,
  saveSource: 1,
};

/** A familyVersion 6 replay (container v6, no fileId) with three items on frame 1. */
function makeV6Source(): SerializableReplay {
  return makeReplay({
    fileId: null,
    inputKind: "raw",
    matchSettings: makeMatchSettings({ backupErrorFlags: 0x02 }),
    frames: [
      makeFrame(0),
      makeFrame(
        1,
        [0, 1],
        [
          makeItemUpdate({
            frame: 1,
            linkId: 4,
            kind: IT_LINK_BOMB,
            ...BOMB_POSITION,
          }),
          makeItemUpdate({
            frame: 1,
            linkId: 4,
            kind: 5,
            positionX: 10,
            positionY: 20,
          }),
          makeItemUpdate({ frame: 1, linkId: 5, kind: 0, positionX: 30 }),
        ],
      ),
      makeFrame(2),
    ],
  });
}

function items(replay: Replay): readonly ItemUpdate[] {
  return replay.frames.flatMap((f) => f.items ?? []);
}

describe("familyVersion 7 held items", () => {
  it("SMASH_64_FAMILY_VERSION is 7", () => {
    expect(SMASH_64_FAMILY_VERSION).toBe(7);
  });

  it("parses a patched v7 file: holderPort per item, raw input, byte-identical re-save", async () => {
    const v6 = await serializeReplay(makeV6Source());
    const original = await patchToV7(v6, [1, ITEM_NOT_HELD, ITEM_NOT_HELD]);
    const parsed = await parseReplay(original);
    expect(parsed.header.familyVersion).toBe(7);
    expect(parsed.hasItemHolderData).toBe(true);
    expect(items(parsed).map((i) => i.holderPort)).toEqual([1, 0xff, 0xff]);
    expect(items(parsed).map(isItemHeld)).toEqual([true, false, false]);
    expect(items(parsed)[0]).toMatchObject({
      kind: IT_LINK_BOMB,
      scaleX: 1,
      scaleY: 1,
    });
    expect(inputKind(parsed, 1)).toBe("raw");
    expect(parsed.matchSettings?.backupErrorFlags).toBe(0x02);

    const resaved = await serializeReplay(toSerializable(parsed));
    const a = await split(original);
    const b = await split(resaved);
    expect(b.events).toEqual(a.events);
    expect(b.header).toEqual(a.header);
  });

  it("serializes holderPort as a v7 file with a 34-byte ItemUpdate matching the patched layout", async () => {
    const source = makeV6Source();
    const withPorts: SerializableReplay = {
      ...source,
      frames: source.frames.map((f) => ({
        ...f,
        items: f.items?.map((item, i) => ({
          ...item,
          holderPort: i === 0 ? 3 : ITEM_NOT_HELD,
        })),
      })),
    };
    const written = await serializeReplay(withPorts);
    const expected = await patchToV7(await serializeReplay(source), [
      3,
      ITEM_NOT_HELD,
      ITEM_NOT_HELD,
    ]);
    expect((await split(written)).events).toEqual(
      (await split(expected)).events,
    );
    const parsed = await parseReplay(written);
    expect(parsed.header.familyVersion).toBe(7);
    expect(items(parsed).map((i) => i.holderPort)).toEqual([3, 0xff, 0xff]);
  });

  it("distinguishes port 0 from not held", async () => {
    const parsed = await parseReplay(
      await serializeReplay(
        makeReplay({
          inputKind: "raw",
          frames: [
            makeFrame(
              0,
              [0, 1],
              [
                makeItemUpdate({ holderPort: 0 }),
                makeItemUpdate({ holderPort: ITEM_NOT_HELD }),
              ],
            ),
          ],
        }),
      ),
    );
    const [held, free] = items(parsed);
    expect(held!.holderPort).toBe(0);
    expect(isItemHeld(held!)).toBe(true);
    expect(free!.holderPort).toBe(0xff);
    expect(isItemHeld(free!)).toBe(false);
  });

  it("carries everything v6 needs in a v7 file", async () => {
    const parsed = await parseReplay(
      await serializeReplay(
        makeReplay({
          inputKind: "raw",
          frames: [
            makeFrame(
              0,
              [0, 1],
              [
                makeItemUpdate({ holderPort: 2 }),
                makeItemUpdate({ holderPort: ITEM_NOT_HELD }),
              ],
            ),
          ],
        }),
      ),
    );
    expect(parsed.header.familyVersion).toBe(7);
    expect(items(parsed).map((i) => i.holderPort)).toEqual([2, 0xff]);
    expect(inputKind(parsed, 1)).toBe("raw");
    expect(parsed.matchSettings?.backupErrorFlags).toBe(0);
    expect(parsed.hasPauseData).toBe(true);
    expect(parsed.hasRemixSettings).toBe(true);
  });

  it("counts holderPort on countdown frames", async () => {
    const parsed = await parseReplay(
      await serializeReplay(
        makeReplay({
          inputKind: "raw",
          countdownFrames: [
            makeFrame(-1, [0, 1], [makeItemUpdate({ holderPort: 1 })]),
          ],
        }),
      ),
    );
    expect(parsed.header.familyVersion).toBe(7);
  });

  it("keeps a v7 file with no items at v7 through hasItemHolderData", async () => {
    const original = await serializeReplay(
      makeReplay({ hasItemHolderData: true, inputKind: "raw" }),
    );
    const parsed = await parseReplay(original);
    expect(parsed.header.familyVersion).toBe(7);
    expect(parsed.hasItemHolderData).toBe(true);
    expect(items(parsed)).toEqual([]);
    const resaved = await parseReplay(
      await serializeReplay(toSerializable(parsed)),
    );
    expect(resaved).toEqual(parsed);
    const dropped = await parseReplay(
      await serializeReplay(
        toSerializable(parsed, { hasItemHolderData: undefined }),
      ),
    );
    expect(dropped.header.familyVersion).toBe(6);
  });

  it("leaves a v6 file unaffected: no holderPort, 33-byte ItemUpdate, byte-identical re-save", async () => {
    const original = await serializeReplay(makeV6Source());
    const parsed = await parseReplay(original);
    expect(parsed.header.familyVersion).toBe(6);
    expect(parsed.hasItemHolderData).toBe(false);
    expect(items(parsed).every((i) => i.holderPort === undefined)).toBe(true);
    const resaved = await serializeReplay(toSerializable(parsed));
    const a = await split(original);
    const b = await split(resaved);
    expect(b.events).toEqual(a.events);
    expect(b.header).toEqual(a.header);
  });

  it("keeps v3, v4 and v5 files at their version without holderPort", async () => {
    const v3 = await parseReplay(
      await serializeReplay(
        makeReplay({ frames: [makeFrame(0, [0, 1], [makeItemUpdate()])] }),
      ),
    );
    expect(v3.header.familyVersion).toBe(3);
    expect(v3.hasItemHolderData).toBe(false);
    expect(items(v3)[0]!.holderPort).toBeUndefined();
    const v4 = await parseReplay(
      await serializeReplay(makeReplay({ hasPauseData: true })),
    );
    expect(v4.header.familyVersion).toBe(4);
    const v5 = await parseReplay(
      await serializeReplay(makeReplay({ hasRemixSettings: true })),
    );
    expect(v5.header.familyVersion).toBe(5);
  });

  it("throws on conflicting options", async () => {
    const held = makeReplay({
      inputKind: "raw",
      frames: [makeFrame(0, [0, 1], [makeItemUpdate({ holderPort: 1 })])],
    });
    await expect(
      serializeReplay({ ...held, inputKind: "processed" }),
    ).rejects.toThrow(
      /inputKind "raw".*holderPort|holderPort.*inputKind "raw"/,
    );
    await expect(
      serializeReplay({ ...held, hasItemHolderData: false }),
    ).rejects.toThrow(/hasItemHolderData/);
    await expect(
      serializeReplay({ ...held, hasRemixSettings: false }),
    ).rejects.toThrow(/hasRemixSettings/);
    await expect(
      serializeReplay({ ...held, hasPauseData: false }),
    ).rejects.toThrow(/hasPauseData/);
    await expect(
      serializeReplay(
        makeReplay({
          inputKind: "raw",
          frames: [makeFrame(0, [0, 1], [makeItemUpdate({ holderPort: 4 })])],
        }),
      ),
    ).rejects.toThrow(/holderPort/);
  });

  it("v7 data requires inputKind raw, naming the trigger", async () => {
    const withPort = makeReplay({
      frames: [makeFrame(0, [0, 1], [makeItemUpdate({ holderPort: 1 })])],
    });
    await expect(serializeReplay(withPort)).rejects.toThrow(
      /ItemUpdate\.holderPort requires familyVersion 7.*inputKind "raw"/,
    );
    await expect(
      serializeReplay(makeReplay({ hasItemHolderData: true })),
    ).rejects.toThrow(/hasItemHolderData: true requires familyVersion 7/);
  });

  it("every item must set holderPort in a v7 file", async () => {
    await expect(
      serializeReplay(
        makeReplay({
          inputKind: "raw",
          frames: [
            makeFrame(
              0,
              [0, 1],
              [makeItemUpdate({ holderPort: 1 }), makeItemUpdate()],
            ),
          ],
        }),
      ),
    ).rejects.toThrow(/every ItemUpdate to set holderPort/);
  });

  it("cannot upgrade a parsed pre-v7 replay to v7", async () => {
    for (const source of [
      makeV6Source(),
      makeReplay({ frames: [makeFrame(0, [0, 1], [makeItemUpdate()])] }),
    ]) {
      const parsed = await parseReplay(await serializeReplay(source));
      const resave = (overrides: Partial<SerializableReplay>) =>
        serializeReplay(toSerializable(parsed, overrides));
      await expect(resave({ hasItemHolderData: true })).rejects.toThrow(
        /familyVersion 7/,
      );
      await expect(
        resave({
          hasSaveData: undefined,
          sessionSettings: { ...BASE_SESSION, gfxPlugin: "g" },
        }),
      ).rejects.toThrow(/SessionSettings gfxPlugin/);
    }
    // Adding holderPort to some items of a parsed v6 replay throws even with
    // inputKind forwarded, because the other items still lack it (and with the
    // parsed hasItemHolderData: false it throws on that instead).
    const v6 = await parseReplay(await serializeReplay(makeV6Source()));
    const first = v6.frames[1]!;
    await expect(
      serializeReplay(
        toSerializable(v6, {
          hasItemHolderData: undefined,
          frames: [
            v6.frames[0]!,
            {
              ...first,
              items: [
                { ...first.items![0]!, holderPort: 1 },
                ...first.items!.slice(1),
              ],
            },
            v6.frames[2]!,
          ],
        }),
      ),
    ).rejects.toThrow(/every ItemUpdate to set holderPort/);
  });

  it("isItemHeld is true only for ports 0-3", () => {
    expect(isItemHeld(makeItemUpdate())).toBe(false);
    for (const [port, held] of [
      [0, true],
      [3, true],
      [4, false],
      [0x80, false],
      [ITEM_NOT_HELD, false],
    ] as const) {
      expect(isItemHeld(makeItemUpdate({ holderPort: port }))).toBe(held);
    }
  });

  it("parses a larger declared ItemUpdate and SessionSettings, skipping extra bytes", async () => {
    const original = await serializeReplay(
      makeReplay({
        fileId: null,
        inputKind: "raw",
        sessionSettings: { ...BASE_SESSION, gfxPlugin: "g" },
        frames: [makeFrame(0, [0, 1], [makeItemUpdate({ holderPort: 2 })])],
      }),
    );
    const { header, events } = await split(original);
    const count = events[1]!;
    const sizes = new Map<number, number>();
    const offsets = new Map<number, number>();
    for (let i = 0; i < count; i++) {
      const at = 2 + i * 3;
      sizes.set(events[at]!, events[at + 1]! | (events[at + 2]! << 8));
      offsets.set(events[at]!, at + 1);
    }
    const out: number[] = [...events.subarray(0, 2 + count * 3)];
    out[offsets.get(EventCode.ItemUpdate)!] = 35;
    out[offsets.get(EventCode.SessionSettings)!] = 90;
    let pos = 2 + count * 3;
    while (pos < events.length) {
      const code = events[pos]!;
      const size = sizes.get(code)!;
      out.push(...events.subarray(pos, pos + 1 + size));
      if (code === EventCode.ItemUpdate) out.push(0xee);
      if (code === EventCode.SessionSettings)
        out.push(...new Array(9).fill(0xcc));
      pos += 1 + size;
    }
    const newEvents = new Uint8Array(out);
    const compressed = await deflate(newEvents);
    const file = new Uint8Array(HEADER_SIZE + compressed.byteLength);
    file.set(header, 0);
    const view = new DataView(file.buffer);
    view.setUint32(0x80, newEvents.byteLength, true);
    view.setUint32(0x84, compressed.byteLength, true);
    file.set(compressed, HEADER_SIZE);
    const parsed = await parseReplay(file);
    expect(items(parsed).map((i) => i.holderPort)).toEqual([2]);
    expect(parsed.sessionSettings?.gfxPlugin).toBe("g");
    expect(parsed.sessionSettings?.frameBufferEmulation).toBe(0xff);
    expect(parsed.matchEnd).toBeDefined();
  });
});

describe("C++-written familyVersion 7 golden file", () => {
  const bytes = () =>
    new Uint8Array(
      readFileSync(new URL("./fixtures/writer-v7-cpp.rmgr", import.meta.url)),
    );

  it("parses held items and SessionSettings plugin fields", async () => {
    const parsed = await parseReplay(bytes());
    expect(parsed.header.familyVersion).toBe(7);
    expect(parsed.hasItemHolderData).toBe(true);
    expect(parsed.frames).toHaveLength(3);
    for (const frame of parsed.frames) {
      expect(frame.items!.map((i) => i.holderPort)).toEqual([1, 255, 255]);
      expect(frame.items!.map(isItemHeld)).toEqual([true, false, false]);
    }
    const ss = parsed.sessionSettings!;
    expect(ss.gfxPlugin).toBe("abcdefghijklmnopqrstuvwxyz0123\u00e9");
    expect(new TextEncoder().encode(ss.gfxPlugin!)).toHaveLength(32);
    expect(ss.rspPlugin).toBe("abcdefghijklmnopqrstuvwxyz01234");
    expect(ss.frameBufferEmulation).toBe(1);
    expect(inputKind(parsed, 1)).toBe("raw");
  });

  it("re-saves with an identical event stream when inputKind raw is forwarded", async () => {
    const original = bytes();
    const parsed = await parseReplay(original);
    const resaved = await serializeReplay(
      toSerializable(parsed) as SerializableReplay,
    );
    const eventsOf = async (file: Uint8Array) => {
      const view = new DataView(file.buffer, file.byteOffset);
      return inflate(file.subarray(152, 152 + view.getUint32(0x84, true)));
    };
    expect(await eventsOf(resaved)).toEqual(await eventsOf(original));
    await expect(
      serializeReplay(toSerializable(parsed, { inputKind: undefined })),
    ).rejects.toThrow(/inputKind "raw"/);
  });
});
