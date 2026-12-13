import { describe, expect, it } from "vitest";
import { inflate } from "../src/compression.js";
import {
  EventCode,
  FRAME_BUFFER_EMULATION_UNKNOWN,
  HEADER_SIZE,
} from "../src/constants.js";
import { parseReplay } from "../src/parse.js";
import { serializeReplay } from "../src/serialize.js";
import type { SerializableReplay, SessionSettings } from "../src/types.js";
import {
  makeCoreOnlyReplay,
  makeFrame,
  makeItemUpdate,
  makeReplay,
} from "./fixtures.js";

const BASE: SessionSettings = {
  countPerOp: 2,
  countPerOpDenomPot: 0,
  siDmaDuration: 1,
  expansionPak: true,
  saveType: 2,
  randomizeInterrupt: false,
  saveSource: 1,
};

/** The declared size and payload of the SessionSettings event (container v6, 136-byte header). */
async function sessionEvent(file: Uint8Array) {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const events = await inflate(
    file.subarray(HEADER_SIZE, HEADER_SIZE + view.getUint32(0x84, true)),
  );
  const count = events[1]!;
  let size = -1;
  for (let i = 0; i < count; i++) {
    if (events[2 + i * 3] === EventCode.SessionSettings) {
      size = events[3 + i * 3]! | (events[4 + i * 3]! << 8);
    }
  }
  const at = 2 + count * 3 + 1 + 132; // after EventPayloads and MatchStart
  expect(events[at]).toBe(EventCode.SessionSettings);
  return { size, payload: events.subarray(at + 1, at + 1 + size) };
}

const smash = (s: SessionSettings): SerializableReplay =>
  makeReplay({ fileId: null, inputKind: "raw", sessionSettings: s });

function ascii(bytes: Uint8Array): string {
  return String.fromCharCode(...bytes);
}

describe("SessionSettings plugin fields (familyVersion 7)", () => {
  it("writes the 81-byte layout and makes a smash64 file v7", async () => {
    const file = await serializeReplay(
      smash({
        ...BASE,
        gfxPlugin: "mupen64plus-video-GLideN64",
        rspPlugin: "mupen64plus-rsp-hle",
        frameBufferEmulation: 1,
      }),
    );
    const { size, payload } = await sessionEvent(file);
    expect(size).toBe(81);
    expect(ascii(payload.subarray(0x10, 0x30))).toBe(
      "mupen64plus-video-GLideN64".padEnd(32, "\0"),
    );
    expect(ascii(payload.subarray(0x30, 0x50))).toBe(
      "mupen64plus-rsp-hle".padEnd(32, "\0"),
    );
    expect(payload[0x50]).toBe(1);
    const parsed = await parseReplay(file);
    expect(parsed.header.familyVersion).toBe(7);
    expect(parsed.sessionSettings).toEqual({
      ...BASE,
      gfxPlugin: "mupen64plus-video-GLideN64",
      rspPlugin: "mupen64plus-rsp-hle",
      frameBufferEmulation: 1,
    });
    expect(parsed.matchSettings?.backupErrorFlags).toBe(0);
  });

  it("round-trips frame buffer emulation 0, 1 and 0xFF", async () => {
    for (const fb of [0, 1, 0xff]) {
      const parsed = await parseReplay(
        await serializeReplay(
          smash({ ...BASE, gfxPlugin: "g", frameBufferEmulation: fb }),
        ),
      );
      expect(parsed.sessionSettings?.frameBufferEmulation).toBe(fb);
    }
  });

  it("defaults unset fields to empty names and 0xFF in an 81-byte event", async () => {
    const parsed = await parseReplay(
      await serializeReplay(smash({ ...BASE, rspPlugin: "rsp" })),
    );
    expect(parsed.sessionSettings).toMatchObject({
      gfxPlugin: "",
      rspPlugin: "rsp",
      frameBufferEmulation: FRAME_BUFFER_EMULATION_UNKNOWN,
    });
  });

  it("a v7 file (via holderPort) always carries the 81-byte event with defaults", async () => {
    const file = await serializeReplay(
      makeReplay({
        fileId: null,
        inputKind: "raw",
        sessionSettings: BASE,
        frames: [makeFrame(0, [0, 1], [makeItemUpdate({ holderPort: 0 })])],
      }),
    );
    expect((await sessionEvent(file)).size).toBe(81);
    const parsed = await parseReplay(file);
    expect(parsed.sessionSettings).toMatchObject({
      gfxPlugin: "",
      rspPlugin: "",
      frameBufferEmulation: 0xff,
    });
  });

  it("trims at the first NUL and keeps a name of exactly 32 bytes whole", async () => {
    const name32 = "a".repeat(32);
    const parsed = await parseReplay(
      await serializeReplay(
        smash({ ...BASE, gfxPlugin: name32, rspPlugin: "x" }),
      ),
    );
    expect(parsed.sessionSettings?.gfxPlugin).toBe(name32);
    expect(parsed.sessionSettings?.rspPlugin).toBe("x");
    const file = await serializeReplay(smash({ ...BASE, gfxPlugin: name32 }));
    const { payload } = await sessionEvent(file);
    expect(ascii(payload.subarray(0x10, 0x30))).toBe(name32);
    expect(payload[0x30]).toBe(0);
  });

  it("keeps a multibyte character that ends exactly at byte 32", async () => {
    const name = "a".repeat(30) + "é";
    const file = await serializeReplay(smash({ ...BASE, gfxPlugin: name }));
    expect(new TextEncoder().encode(name)).toHaveLength(32);
    const { payload } = await sessionEvent(file);
    expect(payload[0x2f]).toBe(0xa9);
    expect((await parseReplay(file)).sessionSettings?.gfxPlugin).toBe(name);
  });

  it("encodes UTF-8, cuts long names on a character boundary, rejects NUL and a bad frameBufferEmulation", async () => {
    const utf8 = await parseReplay(
      await serializeReplay(
        smash({ ...BASE, gfxPlugin: "Gfx-é-日本", rspPlugin: "RSP-HLE" }),
      ),
    );
    expect(utf8.sessionSettings?.gfxPlugin).toBe("Gfx-é-日本");
    expect(utf8.sessionSettings?.rspPlugin).toBe("RSP-HLE");
    // 31 ASCII bytes + a 2-byte character would straddle byte 32: cut before it.
    const cut = await parseReplay(
      await serializeReplay(
        smash({ ...BASE, gfxPlugin: "a".repeat(31) + "é" }),
      ),
    );
    expect(cut.sessionSettings?.gfxPlugin).toBe("a".repeat(31));
    const long = await parseReplay(
      await serializeReplay(smash({ ...BASE, rspPlugin: "b".repeat(40) })),
    );
    expect(long.sessionSettings?.rspPlugin).toBe("b".repeat(32));
    await expect(
      serializeReplay(smash({ ...BASE, gfxPlugin: "a\0b" })),
    ).rejects.toThrow(/gfxPlugin/);
    await expect(
      serializeReplay(smash({ ...BASE, rspPlugin: "a\0" })),
    ).rejects.toThrow(/rspPlugin/);
    await expect(
      serializeReplay(
        smash({ ...BASE, gfxPlugin: "g", frameBufferEmulation: 256 }),
      ),
    ).rejects.toThrow(/frameBufferEmulation/);
  });

  it("conflicts with processed input and hasItemHolderData: false", async () => {
    const r = smash({ ...BASE, gfxPlugin: "g" });
    await expect(
      serializeReplay({ ...r, inputKind: "processed" }),
    ).rejects.toThrow(/familyVersion 7/);
    await expect(
      serializeReplay({ ...r, hasItemHolderData: false }),
    ).rejects.toThrow(/hasItemHolderData/);
  });

  it("re-saves a parsed v7 file with an identical SessionSettings event", async () => {
    const original = await serializeReplay(
      smash({
        ...BASE,
        gfxPlugin: "g",
        rspPlugin: "r",
        frameBufferEmulation: 0,
      }),
    );
    const parsed = await parseReplay(original);
    const resaved = await serializeReplay({
      ...parsed,
      gameFamily: parsed.header.gameFamily,
      goodName: parsed.header.goodName,
      clientName: parsed.header.clientName,
      recordedAtEpochMillis: parsed.header.recordedAtEpochMillis,
      fileId: null,
      inputKind: "raw",
    } as SerializableReplay);
    expect(await sessionEvent(resaved)).toEqual(await sessionEvent(original));
  });

  it("leaves 16-byte SessionSettings files at their version without plugin fields", async () => {
    const file = await serializeReplay(
      makeReplay({ fileId: null, sessionSettings: BASE }),
    );
    expect((await sessionEvent(file)).size).toBe(16);
    const parsed = await parseReplay(file);
    expect(parsed.header.familyVersion).toBe(3);
    expect(parsed.sessionSettings).toEqual(BASE);
    expect(parsed.sessionSettings?.gfxPlugin).toBeUndefined();
    expect(parsed.sessionSettings?.frameBufferEmulation).toBeUndefined();
  });

  it("core-only files get the 81-byte event only when a plugin field is set", async () => {
    const plain = await serializeReplay(
      makeCoreOnlyReplay({ fileId: null, sessionSettings: BASE }),
    );
    expect((await sessionEvent(plain)).size).toBe(16);
    const withFields = await serializeReplay(
      makeCoreOnlyReplay({
        fileId: null,
        sessionSettings: { ...BASE, gfxPlugin: "g", frameBufferEmulation: 0 },
      }),
    );
    expect((await sessionEvent(withFields)).size).toBe(81);
    const parsed = await parseReplay(withFields);
    expect(parsed.header.familyVersion).toBe(0);
    expect(parsed.sessionSettings).toMatchObject({
      gfxPlugin: "g",
      rspPlugin: "",
      frameBufferEmulation: 0,
    });
  });
});
