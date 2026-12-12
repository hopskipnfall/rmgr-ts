import { describe, expect, it } from "vitest";
import { ButtonBit } from "../src/constants.js";
import { deriveProcessedInput, inputKind } from "../src/input.js";
import { parseReplay } from "../src/parse.js";
import { serializeReplay } from "../src/serialize.js";
import type { Replay } from "../src/types.js";
import { makeCoreOnlyReplay, makeReplay } from "./fixtures.js";

async function withFamilyVersion(familyVersion: number): Promise<Replay> {
  const parsed = await parseReplay(await serializeReplay(makeReplay()));
  return { ...parsed, header: { ...parsed.header, familyVersion } };
}

describe("inputKind", () => {
  it("is raw on every frame for familyVersion 6", async () => {
    const replay = await withFamilyVersion(6);
    for (const frame of [-300, -1, 0, 1, 5000]) {
      expect(inputKind(replay, frame)).toBe("raw");
    }
  });

  it("is raw for frame <= 0 and processed for frame >= 1 in familyVersion 4 and 5", async () => {
    for (const familyVersion of [4, 5]) {
      const replay = await withFamilyVersion(familyVersion);
      expect(inputKind(replay, -10)).toBe("raw");
      expect(inputKind(replay, -1)).toBe("raw");
      expect(inputKind(replay, 0)).toBe("raw");
      expect(inputKind(replay, 1)).toBe("processed");
      expect(inputKind(replay, 999)).toBe("processed");
    }
  });

  it("is processed on every frame for familyVersion 3 and earlier", async () => {
    for (const familyVersion of [0, 1, 2, 3]) {
      const replay = await withFamilyVersion(familyVersion);
      expect(inputKind(replay, 0)).toBe("processed");
      expect(inputKind(replay, 1)).toBe("processed");
    }
  });

  it("is raw for core-only files", async () => {
    const parsed = await parseReplay(
      await serializeReplay(makeCoreOnlyReplay()),
    );
    expect(inputKind(parsed, 0)).toBe("raw");
    expect(inputKind(parsed, 1)).toBe("raw");
  });
});

describe("deriveProcessedInput", () => {
  const raw = (buttons: number, stickX = 0, stickY = 0) => ({
    buttons,
    stickX,
    stickY,
  });

  it("expands R to A|Z and keeps the other buttons", () => {
    expect(deriveProcessedInput(raw(ButtonBit.R)).buttons).toBe(
      ButtonBit.R | ButtonBit.A | ButtonBit.Z,
    );
    expect(deriveProcessedInput(raw(ButtonBit.R | ButtonBit.B)).buttons).toBe(
      ButtonBit.R | ButtonBit.B | ButtonBit.A | ButtonBit.Z,
    );
  });

  it("leaves buttons unchanged without R", () => {
    const buttons = ButtonBit.A | ButtonBit.L | ButtonBit.Start;
    expect(deriveProcessedInput(raw(buttons)).buttons).toBe(buttons);
    expect(deriveProcessedInput(raw(0)).buttons).toBe(0);
  });

  it("clamps each stick axis to [-80, 80]", () => {
    const cases: [number, number][] = [
      [80, 80],
      [81, 80],
      [127, 80],
      [-80, -80],
      [-81, -80],
      [-128, -80],
      [0, 0],
      [79, 79],
      [-79, -79],
    ];
    for (const [input, expected] of cases) {
      const out = deriveProcessedInput(raw(0, input, Math.min(127, 0 - input)));
      expect(out.stickX).toBe(expected);
      expect(out.stickY).toBe(0 - expected);
    }
  });

  it("halves toward zero when backupErrorFlags has bit 0x02, after clamping", () => {
    const half = (x: number, y: number) =>
      deriveProcessedInput(raw(0, x, y), 0x02);
    expect(half(80, -80)).toMatchObject({ stickX: 40, stickY: -40 });
    expect(half(127, -128)).toMatchObject({ stickX: 40, stickY: -40 });
    expect(half(7, -7)).toMatchObject({ stickX: 3, stickY: -3 });
    expect(half(1, -1)).toMatchObject({ stickX: 0, stickY: 0 });
    expect(half(-15, 15)).toMatchObject({ stickX: -7, stickY: 7 });
  });

  it("ignores other backupErrorFlags bits and an omitted flag byte", () => {
    const input = raw(0, 79, -79);
    for (const flags of [0, 0x01, 0x04, 0x08, 0x0d]) {
      expect(deriveProcessedInput(input, flags)).toMatchObject({
        stickX: 79,
        stickY: -79,
      });
    }
    expect(deriveProcessedInput(input)).toMatchObject({
      stickX: 79,
      stickY: -79,
    });
    expect(deriveProcessedInput(input, 0x0f)).toMatchObject({
      stickX: 39,
      stickY: -39,
    });
  });

  it("does not mutate its input", () => {
    const input = raw(ButtonBit.R, 120, -120);
    deriveProcessedInput(input, 0x02);
    expect(input).toEqual(raw(ButtonBit.R, 120, -120));
  });
});

describe("deriveProcessedInput validation", () => {
  it("throws RangeError for non-integer or out-of-s8-range sticks and bad flags", () => {
    expect(() =>
      deriveProcessedInput({ buttons: 0, stickX: 128, stickY: 0 }),
    ).toThrow(RangeError);
    expect(() =>
      deriveProcessedInput({ buttons: 0, stickX: 0, stickY: -129 }),
    ).toThrow(RangeError);
    expect(() =>
      deriveProcessedInput({ buttons: 0, stickX: 1.5, stickY: 0 }),
    ).toThrow(RangeError);
    expect(() =>
      deriveProcessedInput({ buttons: 0, stickX: 0, stickY: 0 }, 256),
    ).toThrow(RangeError);
    expect(
      deriveProcessedInput({ buttons: 0, stickX: -128, stickY: 127 }),
    ).toEqual({ buttons: 0, stickX: -80, stickY: 80 });
  });
});
