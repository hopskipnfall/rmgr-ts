import {
  BACKUP_ERROR_HALF_STICK_RANGE,
  ButtonBit,
  SMASH_64_FAMILY,
} from "./constants.js";
import type { Replay } from "./types.js";

/**
 * Which representation an `InputFrame` holds (`docs/RMGR_SPEC.md` §4.2):
 * - `"raw"`: the controller state the game read (`gSYControllerDevices`);
 * - `"processed"`: the game's fighter input (`FTStruct->input.pl`), where
 *   `R` also sets `A|Z`, the stick is clamped to +-80 (halved under the
 *   anti-piracy half-stick flag) and CPU ports carry the AI's output.
 */
export type InputKind = "raw" | "processed";

/** Input values as recorded in `InputFrame` / returned by `deriveProcessedInput`. */
export interface ControllerInput {
  readonly buttons: number;
  readonly stickX: number;
  readonly stickY: number;
}

/**
 * Which representation the `InputFrame`s at `frame` hold in `replay`.
 * `frame` uses the `InputFrame.frame` numbering (negative = pre-match
 * countdown). Per `docs/RMGR_SPEC.md` §4.2:
 * - non-`smash64` files: `"raw"` (the default meaning);
 * - `smash64` `familyVersion` >= 6: `"raw"` on every frame (version 7 is raw like 6, and
 *   versions above 7 that this library has never seen are assumed raw too,
 *   unless a later `docs/RMGR_SPEC.md` says otherwise);
 * - `familyVersion` 4-5: `"raw"` for `frame <= 0`, `"processed"` for
 *   `frame >= 1`;
 * - `familyVersion` <= 3 (including legacy format v5 files, whose header has
 *   no `familyVersion` and so reads as `0`): `"processed"` on every frame.
 */
export function inputKind(replay: Replay, frame: number): InputKind {
  const { gameFamily, familyVersion } = replay.header;
  if (gameFamily !== SMASH_64_FAMILY) return "raw";
  if (familyVersion >= 6) return "raw";
  if (familyVersion >= 4) return frame <= 0 ? "raw" : "processed";
  return "processed";
}

/**
 * Derives the game's processed input for a human fighter from a raw
 * `InputFrame` value, the way `ftMainProcUpdateInterrupt` does
 * (`docs/RMGR_SPEC.md` §4.2), in this order:
 * 1. if `R` (`0x0010`) is held, `A|Z` (`0x8000 | 0x2000`) are also set;
 * 2. each stick axis is clamped to `[-80, 80]`;
 * 3. if `backupErrorFlags & 0x02` (`MatchSettings.backupErrorFlags`, half
 *    stick range), each clamped axis is halved, truncating toward zero.
 *
 * `backupErrorFlags` defaults to `0` (no halving); pass
 * `replay.matchSettings?.backupErrorFlags`, which is `undefined` for files
 * before `smash64` familyVersion 6, in which case the flag is unknown.
 *
 * Validity: the derivation holds only when the port's Smash Remix
 * `DpadControl` and `DpadFunctions` are both `0`. With `DpadControl != 0`
 * Remix expands `R` to `A|L` (`0x8020`) instead of `A|Z`, and `DpadFunctions`
 * adds macro input.
 *
 * Not exact during hitlag: the game's tap/release masks accumulate while the
 * fighter is in hitlag, so frame-to-frame differences of derived holds do not
 * reproduce the game's taps and releases there.
 *
 * Not modeled:
 * - control-locked frames: a fighter with `is_control_disable` (the whole
 *   pre-match countdown and frame `0`, and other lock states) does not update
 *   its input, so the game's processed input there is zero or frozen.
 *
 * CPU ports: familyVersion 6 records the port's pad (normally neutral), not
 * the AI's output; the fighter's input comes from `ftComputerProcessAll`, so
 * this derivation does not apply.
 *
 * Smash Remix's `InputDelay` is already baked into the recorded raw value
 * (the press happened `InputDelay` frames earlier), and `DpadControl` and
 * Single Button Mode have already rewritten it (spec §4.2).
 *
 * @throws {RangeError} if `raw.stickX`/`raw.stickY` is not an integer in
 *   `-128..127`, or `backupErrorFlags` is not an integer in `0..255`.
 */
export function deriveProcessedInput(
  raw: ControllerInput,
  backupErrorFlags = 0,
): ControllerInput {
  checkInteger("stickX", raw.stickX, -128, 127);
  checkInteger("stickY", raw.stickY, -128, 127);
  checkInteger("backupErrorFlags", backupErrorFlags, 0, 0xff);
  let buttons = raw.buttons;
  if ((buttons & ButtonBit.R) !== 0) buttons |= ButtonBit.A | ButtonBit.Z;
  let stickX = clampStick(raw.stickX);
  let stickY = clampStick(raw.stickY);
  if ((backupErrorFlags & BACKUP_ERROR_HALF_STICK_RANGE) !== 0) {
    stickX = halve(stickX);
    stickY = halve(stickY);
  }
  return { buttons, stickX, stickY };
}

function checkInteger(
  name: string,
  value: number,
  min: number,
  max: number,
): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(
      `invalid ${name} (${value}): must be an integer in ${min}..${max}`,
    );
  }
}

function clampStick(value: number): number {
  return Math.max(-80, Math.min(80, value));
}

/** Halves toward zero (like the game's float-to-integer cast); never `-0`. */
function halve(value: number): number {
  return Math.trunc(value * 0.5) || 0;
}
