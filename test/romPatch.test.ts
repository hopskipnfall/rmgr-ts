import { describe, expect, it } from "vitest";
import { HEADER_SIZE, V7_HEADER_SIZE } from "../src/constants.js";
import {
  EventCode,
  GAME_FIX_0_HASH_DEFAULT,
  GAME_FIX_0_HASH_VANILLA_JP,
  GAME_FIX_1_HASH_REMIX_2_0_1,
  GAME_FIX_2_HASH_REMIX_2_0_1,
  GameFixNumber,
  MAGIC,
  REMIX_1_5_2_SRAM_REVISION,
  REMIX_1_5_2_TOGGLE_COUNT,
  REMIX_2_0_0_SRAM_REVISION,
  REMIX_2_0_0_TOGGLE_COUNT,
  REMIX_2_0_1_SRAM_REVISION,
  REMIX_2_0_1_TOGGLE_COUNT,
  ROM_PATCH_ID_WIDTH,
  ROM_PATCH_PARAM_WIDTH,
  ROM_PATCH_SIZE,
  RomPatchKind,
  SaveDataKind,
  V6_FORMAT_VERSION,
  deflate,
  inflate,
  parseReplay,
  serializeReplay,
} from "../src/index.js";
import type { RomPatch } from "../src/index.js";
import { makeCoreOnlyReplay, makeReplay } from "./fixtures.js";

async function buildRawV6File(eventStream: Uint8Array): Promise<Uint8Array> {
  const compressed = await deflate(eventStream);
  const out = new Uint8Array(HEADER_SIZE + compressed.byteLength);
  const view = new DataView(out.buffer);
  const enc = new TextEncoder();
  out.set(enc.encode(MAGIC), 0);
  out[4] = V6_FORMAT_VERSION;
  view.setUint16(5, 0, true); // familyVersion 0 (core-only)
  out[7] = 0;
  out.set(enc.encode("Core"), 24);
  out.set(enc.encode("RMG-K v0.9.16"), 88);
  view.setBigUint64(120, 1766000000000n, true);
  view.setUint32(128, eventStream.byteLength, true);
  view.setUint32(132, compressed.byteLength, true);
  out.set(compressed, HEADER_SIZE);
  return out;
}

describe("RomPatch (0x10) wire layout, round-trip, and validation", () => {
  it("serializes spec §4.7 wire layout byte-for-byte after SaveData and before MatchSettings", async () => {
    const fix0: RomPatch = {
      kind: RomPatchKind.GameFix,
      fixNumber: GameFixNumber.CssControllerSearch,
      hash: GAME_FIX_0_HASH_DEFAULT,
      id: "",
      param: "",
    };
    const fix1: RomPatch = {
      kind: RomPatchKind.GameFix,
      fixNumber: GameFixNumber.RemixCargoPickupDamage,
      hash: GAME_FIX_1_HASH_REMIX_2_0_1,
      id: "",
      param: "",
    };
    const fullId = "a".repeat(ROM_PATCH_ID_WIDTH);
    const fullParam = "p".repeat(ROM_PATCH_PARAM_WIDTH);
    const optionPatch: RomPatch = {
      kind: RomPatchKind.GameOption,
      fixNumber: 0,
      hash: 0x0123_4567_89ab_cdefn,
      id: fullId,
      param: fullParam,
    };
    const reservedPatch: RomPatch = {
      kind: 99,
      fixNumber: 7,
      hash: 0xfedc_ba98_7654_3210n,
      id: "future-日本語",
      param: "v1",
    };

    const replay = makeReplay({
      saveData: [
        {
          frame: 0,
          kind: SaveDataKind.Sram,
          data: new Uint8Array(16).fill(0xaa),
        },
      ],
      romPatches: [fix0, fix1, optionPatch, reservedPatch],
      hasRomPatchData: true,
    });

    const bytes = await serializeReplay(replay);
    const parsed = await parseReplay(bytes);
    expect(parsed.hasRomPatchData).toBe(true);
    expect(parsed.romPatches).toEqual([fix0, fix1, optionPatch, reservedPatch]);

    // Inspect raw decompressed stream to verify EventPayloads, placement, and byte layout.
    const headerSize =
      parsed.header.version === 7 ? V7_HEADER_SIZE : HEADER_SIZE;
    const rawStream = await inflate(bytes.subarray(headerSize));
    const view = new DataView(
      rawStream.buffer,
      rawStream.byteOffset,
      rawStream.byteLength,
    );
    expect(rawStream[0]).toBe(EventCode.EventPayloads);
    const count = rawStream[1]!;
    let pos = 2;
    const sizes = new Map<number, number>();
    for (let i = 0; i < count; i++) {
      const code = rawStream[pos]!;
      const size = view.getUint16(pos + 1, true);
      sizes.set(code, size);
      pos += 3;
    }
    expect(sizes.get(EventCode.RomPatch)).toBe(ROM_PATCH_SIZE);

    const preambleOrder: number[] = [];
    const romPatchPayloads: Uint8Array[] = [];
    while (pos < rawStream.byteLength) {
      const code = rawStream[pos]!;
      pos += 1;
      const size = sizes.get(code)!;
      const payload = rawStream.subarray(pos, pos + size);
      pos += size;
      if (code === EventCode.InputFrame) break;
      preambleOrder.push(code);
      if (code === EventCode.RomPatch) {
        romPatchPayloads.push(payload);
      }
    }
    expect(preambleOrder).toEqual([
      EventCode.MatchStart,
      EventCode.SaveData,
      EventCode.RomPatch,
      EventCode.RomPatch,
      EventCode.RomPatch,
      EventCode.RomPatch,
      EventCode.MatchSettings,
    ]);
    expect(romPatchPayloads).toHaveLength(4);

    const optWire = romPatchPayloads[2]!;
    expect(optWire.byteLength).toBe(300);
    const optView = new DataView(
      optWire.buffer,
      optWire.byteOffset,
      optWire.byteLength,
    );
    expect(optWire[0]).toBe(RomPatchKind.GameOption);
    expect(optWire[1]).toBe(0);
    expect(optWire[2]).toBe(0);
    expect(optWire[3]).toBe(0);
    expect(optView.getBigUint64(4, true)).toBe(0x0123_4567_89ab_cdefn);
    const dec = new TextDecoder();
    expect(dec.decode(optWire.subarray(12, 44))).toBe(fullId);
    expect(dec.decode(optWire.subarray(44, 300))).toBe(fullParam);

    // Re-serializing parsed replay preserves romPatches and hasRomPatchData.
    const resaved = await serializeReplay({
      ...parsed,
      gameFamily: parsed.header.gameFamily,
      goodName: parsed.header.goodName,
      clientName: parsed.header.clientName,
      recordedAtEpochMillis: parsed.header.recordedAtEpochMillis,
      fileId: parsed.header.fileId,
    });
    const reparsed = await parseReplay(resaved);
    expect(reparsed.hasRomPatchData).toBe(true);
    expect(reparsed.romPatches).toEqual(parsed.romPatches);
  });

  it("distinguishes declared-empty (not patched) from undeclared (unknown) in core-only and smash64 files", async () => {
    const unpatched = await serializeReplay(
      makeCoreOnlyReplay({ hasRomPatchData: true }),
    );
    const parsedUnpatched = await parseReplay(unpatched);
    expect(parsedUnpatched.hasRomPatchData).toBe(true);
    expect(parsedUnpatched.romPatches).toEqual([]);

    const legacy = await serializeReplay(makeCoreOnlyReplay());
    const parsedLegacy = await parseReplay(legacy);
    expect(parsedLegacy.hasRomPatchData).toBe(false);
    expect(parsedLegacy.romPatches).toEqual([]);

    const fix0: RomPatch = {
      kind: RomPatchKind.GameFix,
      fixNumber: 0,
      hash: GAME_FIX_0_HASH_DEFAULT,
      id: "",
      param: "",
    };
    const corePatched = await serializeReplay(
      makeCoreOnlyReplay({ romPatches: [fix0] }),
    );
    const parsedCorePatched = await parseReplay(corePatched);
    expect(parsedCorePatched.hasRomPatchData).toBe(true);
    expect(parsedCorePatched.romPatches).toEqual([fix0]);
  });

  it("accepts forward-compatible (>300B) and rejects truncated (<300B) RomPatch payloads", async () => {
    const buildStream = (declaredSize: number): Uint8Array => {
      const buf = new Uint8Array(
        2 + 3 * 3 + 1 + 132 + 1 + declaredSize + 1 + 5,
      );
      const view = new DataView(buf.buffer);
      let p = 0;
      buf[p++] = EventCode.EventPayloads;
      buf[p++] = 3;
      buf[p++] = EventCode.MatchStart;
      view.setUint16(p, 132, true);
      p += 2;
      buf[p++] = EventCode.RomPatch;
      view.setUint16(p, declaredSize, true);
      p += 2;
      buf[p++] = EventCode.MatchEnd;
      view.setUint16(p, 5, true);
      p += 2;

      // MatchStart (132 bytes, all slots empty = 2)
      buf[p++] = EventCode.MatchStart;
      p += 128;
      buf[p++] = 2;
      buf[p++] = 2;
      buf[p++] = 2;
      buf[p++] = 2;

      // RomPatch
      buf[p++] = EventCode.RomPatch;
      if (declaredSize >= 12) {
        buf[p] = RomPatchKind.GameFix;
        buf[p + 1] = 0;
        view.setBigUint64(p + 4, GAME_FIX_0_HASH_DEFAULT, true);
      }
      p += declaredSize;

      // MatchEnd
      buf[p++] = EventCode.MatchEnd;
      view.setInt32(p, 0, true);
      p += 4;
      buf[p] = 1;
      return buf;
    };

    const oversized = await parseReplay(await buildRawV6File(buildStream(308)));
    expect(oversized.hasRomPatchData).toBe(true);
    expect(oversized.romPatches).toEqual([
      {
        kind: RomPatchKind.GameFix,
        fixNumber: 0,
        hash: GAME_FIX_0_HASH_DEFAULT,
        id: "",
        param: "",
      },
    ]);

    await expect(
      parseReplay(await buildRawV6File(buildStream(299))),
    ).rejects.toThrow();
  });

  it("rejects invalid RomPatch serializer inputs", async () => {
    const fix0: RomPatch = {
      kind: RomPatchKind.GameFix,
      fixNumber: 0,
      hash: GAME_FIX_0_HASH_DEFAULT,
      id: "",
      param: "",
    };

    await expect(
      serializeReplay(
        makeCoreOnlyReplay({ hasRomPatchData: false, romPatches: [fix0] }),
      ),
    ).rejects.toThrow(/hasRomPatchData/);

    await expect(
      serializeReplay(
        makeCoreOnlyReplay({
          romPatches: [
            {
              kind: RomPatchKind.GameOption,
              fixNumber: 0,
              hash: 1n,
              id: "x".repeat(ROM_PATCH_ID_WIDTH + 1),
              param: "",
            },
          ],
        }),
      ),
    ).rejects.toThrow(/RomPatch\.id/);

    await expect(
      serializeReplay(
        makeCoreOnlyReplay({
          romPatches: [
            {
              kind: RomPatchKind.GameOption,
              fixNumber: 0,
              hash: 1n,
              id: "opt",
              param: "x".repeat(ROM_PATCH_PARAM_WIDTH + 1),
            },
          ],
        }),
      ),
    ).rejects.toThrow(/RomPatch\.param/);

    // Multi-byte UTF-8 byte-length overflow (11 chars = 33 bytes > 32; 86 chars = 258 bytes > 256)
    await expect(
      serializeReplay(
        makeCoreOnlyReplay({
          romPatches: [
            {
              kind: RomPatchKind.GameOption,
              fixNumber: 0,
              hash: 1n,
              id: "あ".repeat(11),
              param: "",
            },
          ],
        }),
      ),
    ).rejects.toThrow(/RomPatch\.id/);

    await expect(
      serializeReplay(
        makeCoreOnlyReplay({
          romPatches: [
            {
              kind: RomPatchKind.GameOption,
              fixNumber: 0,
              hash: 1n,
              id: "opt",
              param: "あ".repeat(86),
            },
          ],
        }),
      ),
    ).rejects.toThrow(/RomPatch\.param/);

    await expect(
      serializeReplay(
        makeCoreOnlyReplay({
          romPatches: [
            {
              kind: RomPatchKind.GameFix,
              fixNumber: 0,
              hash: 1n,
              id: undefined as unknown as string,
              param: "",
            },
          ],
        }),
      ),
    ).rejects.toThrow(TypeError);

    await expect(
      serializeReplay(
        makeCoreOnlyReplay({
          romPatches: [
            {
              kind: RomPatchKind.GameOption,
              fixNumber: 0,
              hash: 1n,
              id: "bad\0id",
              param: "",
            },
          ],
        }),
      ),
    ).rejects.toThrow(/NUL/);

    await expect(
      serializeReplay(
        makeCoreOnlyReplay({
          romPatches: [
            {
              kind: RomPatchKind.GameOption,
              fixNumber: 0,
              hash: 1n,
              id: "opt",
              param: "bad\0param",
            },
          ],
        }),
      ),
    ).rejects.toThrow(/NUL/);

    await expect(
      serializeReplay(
        makeCoreOnlyReplay({
          romPatches: [
            {
              kind: 256,
              fixNumber: 0,
              hash: 1n,
              id: "",
              param: "",
            },
          ],
        }),
      ),
    ).rejects.toThrow(/RomPatch\.kind/);

    await expect(
      serializeReplay(
        makeCoreOnlyReplay({
          romPatches: [
            {
              kind: 1,
              fixNumber: 0,
              hash: -1n,
              id: "",
              param: "",
            },
          ],
        }),
      ),
    ).rejects.toThrow(/RomPatch\.hash/);
  });

  it("matches literal spec §4.7 and §5.8 constants", () => {
    expect(ROM_PATCH_SIZE).toBe(300);
    expect(ROM_PATCH_ID_WIDTH).toBe(32);
    expect(ROM_PATCH_PARAM_WIDTH).toBe(256);
    expect(GAME_FIX_0_HASH_DEFAULT).toBe(0x9e715e6be0cba88cn);
    expect(GAME_FIX_0_HASH_VANILLA_JP).toBe(0xfeac955eed3527f7n);
    expect(GAME_FIX_1_HASH_REMIX_2_0_1).toBe(0xb88d4079c74378cbn);
    expect(GAME_FIX_2_HASH_REMIX_2_0_1).toBe(0x5033ac26e99b921cn);
    expect(REMIX_2_0_1_TOGGLE_COUNT).toBe(531);
    expect(REMIX_2_0_1_SRAM_REVISION).toBe(0x00f7);
    expect(REMIX_2_0_0_TOGGLE_COUNT).toBe(525);
    expect(REMIX_2_0_0_SRAM_REVISION).toBe(0x00f5);
    expect(REMIX_1_5_2_TOGGLE_COUNT).toBe(464);
    expect(REMIX_1_5_2_SRAM_REVISION).toBe(0x00c2);
  });
});
