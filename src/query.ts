import { teamColorForTeam } from "./lookups.js";
import type { FramePortData, PortIndex, Replay } from "./types.js";

/**
 * Looks up a single frame by number. O(n) in `replay.frames.length` — fine
 * for typical match lengths (single-digit-minutes matches are low
 * thousands of frames), but avoid calling this in a tight per-frame loop
 * over the whole replay; iterate `replay.frames` directly instead.
 */
export function getFrame(
  replay: Replay,
  frameNumber: number,
): Replay["frames"][number] | undefined {
  return replay.frames.find((f) => f.frame === frameNumber);
}

/** One port's data for a single frame, plus the frame number it belongs to. */
export interface PortFrame extends FramePortData {
  readonly frame: number;
}

/**
 * The chronological sequence of frames in which `port` was seated and
 * live, skipping any frame where it wasn't (e.g. that port hadn't spawned
 * in yet). Returned frames are already in ascending frame-number order,
 * since `replay.frames` is.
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

/** The set of ports that have at least one recorded frame in this replay. */
export function getSeatedPorts(replay: Replay): readonly PortIndex[] {
  const seated = new Set<PortIndex>();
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
