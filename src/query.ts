import { ITEM_NOT_HELD } from "./constants.js";
import { teamColorForTeam } from "./lookups.js";
import type {
  Frame,
  FramePortData,
  ItemUpdate,
  PauseFrame,
  PauseSpan,
  PortIndex,
  Replay,
} from "./types.js";

/**
 * `true` when `item` is carried by a fighter (`holderPort` is a port `0`-`3`).
 * `false` when it is not held, and also `false` when `holderPort` is
 * `undefined` (a file before `smash64` `familyVersion` 7, where whether the
 * item was held is unknown). While `true`, `item.positionX/Y/Z` are not world
 * coordinates: draw the item at `item.holderPort`'s position
 * (`docs/RMGR_SPEC.md` §5.3).
 */
export function isItemHeld(item: ItemUpdate): boolean {
  return item.holderPort !== undefined && item.holderPort !== ITEM_NOT_HELD;
}

const PORT_ORDER: readonly PortIndex[] = [0, 1, 2, 3];

/**
 * Looks up a single frame by number. Searches `replay.countdownFrames` when
 * `frameNumber < 0` and `replay.frames` when `frameNumber >= 0`. O(n) in
 * frame count — fine for ad-hoc lookups, but avoid calling this in a tight
 * per-frame loop over the whole replay; iterate `replay.frames` directly
 * instead.
 */
export function getFrame(
  replay: Replay,
  frameNumber: number,
): Frame | undefined {
  if (frameNumber < 0) {
    return replay.countdownFrames?.find((f) => f.frame === frameNumber);
  }
  return replay.frames.find((f) => f.frame === frameNumber);
}

/**
 * Returns all recorded frames in chronological order: pre-match countdown
 * frames (`-N..-1`, if present) followed by ongoing frames (`0..F`).
 *
 * Prefer iterating `replay.frames` directly when doing match-time analysis so
 * countdown frames are excluded; use `getAllFrames` for playback or full-match
 * inspection that includes the countdown.
 */
export function getAllFrames(replay: Replay): readonly Frame[] {
  const countdown = replay.countdownFrames;
  if (!countdown || countdown.length === 0) {
    return replay.frames;
  }
  return [...countdown, ...replay.frames];
}

/**
 * Looks up the pause span (if any) occurring immediately after ongoing frame
 * `frameNumber`. Returns `undefined` if no pause occurred after that frame or
 * if the file predates `PauseFrame` (`familyVersion` <= 3).
 */
export function getPauseAfterFrame(
  replay: Replay,
  frameNumber: number,
): PauseSpan | undefined {
  return replay.pauses?.find((p) => p.afterFrame === frameNumber);
}

/**
 * Flattens all `PauseFrame` events across `replay.pauses` in canonical wire
 * order (`afterFrame` ascending, `pauseIndex` ascending, `port` `0`-`3`).
 */
export function getPauseFrames(replay: Replay): readonly PauseFrame[] {
  const pauses = replay.pauses;
  if (!pauses || pauses.length === 0) {
    return [];
  }
  const result: PauseFrame[] = [];
  for (const span of pauses) {
    for (const pf of span.frames) {
      for (const port of PORT_ORDER) {
        const event = pf.ports[port];
        if (event) {
          result.push(event);
        }
      }
    }
  }
  return result;
}

/** One port's data for a single frame, plus the frame number it belongs to. */
export interface PortFrame extends FramePortData {
  readonly frame: number;
}

/**
 * The chronological sequence of ongoing frames (`frame >= 0`) in which `port`
 * was seated and live, skipping any frame where it wasn't (e.g. that port
 * hadn't spawned in yet). Excludes pre-match countdown frames (`frame < 0`) so
 * frame-indexed analysis stays unchanged for `familyVersion` 4 files. Returned
 * frames are already in ascending frame-number order, since `replay.frames` is.
 */
export function getPortTimeline(
  replay: Replay,
  port: PortIndex,
): readonly PortFrame[] {
  const timeline: PortFrame[] = [];
  for (const frame of replay.frames) {
    const data = frame.ports[port];
    if (data) {
      timeline.push({ frame: frame.frame, ...data });
    }
  }
  return timeline;
}

/**
 * The set of ports that have at least one recorded frame in this replay
 * (including pre-match countdown frames, so pre-GO aborts still report their
 * seated ports).
 */
export function getSeatedPorts(replay: Replay): readonly PortIndex[] {
  const seated = new Set<PortIndex>();
  for (const frame of replay.countdownFrames ?? []) {
    for (const key of Object.keys(frame.ports)) {
      seated.add(Number(key) as PortIndex);
    }
  }
  for (const frame of replay.frames) {
    for (const key of Object.keys(frame.ports)) {
      seated.add(Number(key) as PortIndex);
    }
  }
  return [...seated].sort((a, b) => a - b);
}

/**
 * The color the game showed for `port` (0 red, 1 blue, 2 yellow, 3 green,
 * 4 grey CPU - see `TEAM_COLOR_NAMES`), or `undefined` for an empty port or
 * a file with no `matchSettings`.
 *
 * From `smash64` family v2 this is the recorded `teamColor`. Older files
 * recorded the wrong byte there, so it's worked out instead: from the team
 * in a team battle, otherwise the port's own color for a human and grey for
 * a CPU. In those older files a team battle's `portTeam` can itself be `0`
 * if recording began before characters spawned, which shows as red.
 */
export function getPortColor(
  replay: Replay,
  port: PortIndex,
): number | undefined {
  const settings = replay.matchSettings;
  const slot = replay.matchStart.slotType[port];
  if (!settings || slot === "empty") return undefined;
  if (replay.header.familyVersion >= 2) return settings.teamColor[port];
  if (settings.teamsEnabled) return teamColorForTeam(settings.portTeam[port]);
  return slot === "cpu" ? 4 : port;
}

/**
 * Returns the reassembled `SaveData` (`0x0E`) bytes in effect at `frame`
 * (defaulting to `0`, the initial save at match start) for `kind`
 * (`SaveDataKind` in `constants.ts`), or `undefined` if no valid group exists
 * for that kind (`docs/RMGR_SPEC.md` §4.6).
 *
 * Per §4.6, selects the group with the greatest `frame <= targetFrame` (for
 * `targetFrame = 0`, the latest group at or before frame 0), or the earliest
 * group overall if `targetFrame` precedes every recorded group.
 */
export function getSaveData(
  replay: Replay,
  kind: number,
  frame = 0,
): Uint8Array | undefined {
  const groups = replay.saveData;
  if (!groups || groups.length === 0) return undefined;

  let bestLe: { readonly frame: number; readonly data: Uint8Array } | undefined;
  let earliest:
    { readonly frame: number; readonly data: Uint8Array } | undefined;

  for (const group of groups) {
    if (group.kind !== kind) continue;
    if (group.frame <= frame) {
      if (bestLe === undefined || group.frame >= bestLe.frame) {
        bestLe = group;
      }
    }
    if (earliest === undefined || group.frame < earliest.frame) {
      earliest = group;
    }
  }

  return bestLe ? bestLe.data : earliest?.data;
}
