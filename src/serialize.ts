import { BinaryWriter } from "./binary.js";
import { deflate } from "./compression.js";
import {
  CLIENT_NAME_WIDTH,
  EVENT_PAYLOAD_SIZES,
  EventCode,
  FORMAT_VERSION,
  GAME_FAMILY_WIDTH,
  GOOD_NAME_WIDTH,
  HEADER_SIZE,
  MAGIC,
  PLAYER_NAME_WIDTH,
  SMASH_64_FAMILY,
  SMASH_64_FAMILY_VERSION,
  gameEndReasonToWire,
  handicapModeToWire,
  slotTypeToWire,
} from "./constants.js";
import type {
  ItemUpdate,
  MatchEnd,
  MatchResult,
  MatchSettings,
  MatchStart,
  PauseFrame,
  PauseSpan,
  PortIndex,
  SerializableReplay,
  StateFrame,
} from "./types.js";

const PORT_ORDER: readonly PortIndex[] = [0, 1, 2, 3];
const MAX_I32 = 0x7fff_ffff;
const MAX_U32 = 0xffff_ffff;

function isValidPort(value: number): value is PortIndex {
  return Number.isInteger(value) && value >= 0 && value <= 3;
}

function isValidNonNegativeI32(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= MAX_I32;
}

function isValidU32(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= MAX_U32;
}

/** Core event codes/sizes - always declared. */
const CORE_EVENT_PAYLOADS_ENTRIES: ReadonlyArray<readonly [EventCode, number]> =
  [
    [EventCode.MatchStart, EVENT_PAYLOAD_SIZES[EventCode.MatchStart]],
    [EventCode.InputFrame, EVENT_PAYLOAD_SIZES[EventCode.InputFrame]],
    [EventCode.MatchEnd, EVENT_PAYLOAD_SIZES[EventCode.MatchEnd]],
  ];

/** `smash64` family v3 event codes/sizes (no `PauseFrame` `0x0D`). */
const SMASH_64_V3_EVENT_PAYLOADS_ENTRIES: ReadonlyArray<
  readonly [EventCode, number]
> = [
  [EventCode.StateFrame, EVENT_PAYLOAD_SIZES[EventCode.StateFrame]],
  [EventCode.ItemUpdate, EVENT_PAYLOAD_SIZES[EventCode.ItemUpdate]],
  [
    EventCode.StageHazardUpdate,
    EVENT_PAYLOAD_SIZES[EventCode.StageHazardUpdate],
  ],
  [EventCode.MatchSettings, EVENT_PAYLOAD_SIZES[EventCode.MatchSettings]],
  [EventCode.MatchResult, EVENT_PAYLOAD_SIZES[EventCode.MatchResult]],
  [EventCode.RngSeed, EVENT_PAYLOAD_SIZES[EventCode.RngSeed]],
];

/** `smash64` family v4 event codes/sizes (adds `PauseFrame` `0x0D`). */
const SMASH_64_V4_EVENT_PAYLOADS_ENTRIES: ReadonlyArray<
  readonly [EventCode, number]
> = [
  ...SMASH_64_V3_EVENT_PAYLOADS_ENTRIES,
  [EventCode.PauseFrame, EVENT_PAYLOAD_SIZES[EventCode.PauseFrame]],
];

/** Declares each event's payload size (`docs/RMGR_SPEC.md` §5.0). */
function writeEventPayloads(
  w: BinaryWriter,
  isSmash64: boolean,
  isV4: boolean,
): void {
  const entries = isSmash64
    ? [
        ...CORE_EVENT_PAYLOADS_ENTRIES,
        ...(isV4
          ? SMASH_64_V4_EVENT_PAYLOADS_ENTRIES
          : SMASH_64_V3_EVENT_PAYLOADS_ENTRIES),
      ]
    : CORE_EVENT_PAYLOADS_ENTRIES;
  w.writeU8(EventCode.EventPayloads);
  w.writeU8(entries.length);
  for (const [code, size] of entries) {
    w.writeU8(code);
    w.writeU16(size);
  }
}

function writeMatchStart(w: BinaryWriter, matchStart: MatchStart): void {
  w.writeU8(EventCode.MatchStart);
  for (const name of matchStart.playerNames) {
    w.writeFixedString(name, PLAYER_NAME_WIDTH);
  }
  for (const slotType of matchStart.slotType) {
    w.writeU8(slotTypeToWire(slotType));
  }
}

/**
 * Writes the full 87-byte `MatchSettings` payload for `smash64` family v3/v4
 * (`docs/RMGR_SPEC.md` §3.2, §5.1). Any omitted optional fields (for example
 * when re-saving a legacy v5 or family v1-v2 replay, or a vanilla ROM with no
 * Smash Remix toggles) are zero-filled per spec §3.2. Values are written as
 * given: re-saving a parsed pre-v2 file keeps its (wrong) `teamColor` and
 * writes a missing `teamAttack` as off.
 */
function writeMatchSettings(w: BinaryWriter, settings: MatchSettings): void {
  w.writeU8(EventCode.MatchSettings);
  w.writeU8(settings.stageId);
  w.writeU8(settings.gameType);
  w.writeU8(settings.stockCountSetting);
  w.writeU8(settings.timeLimitMinutes);
  w.writeU8(settings.damageRatio);
  w.writeU8(settings.itemFrequency);
  w.writeU8(settings.teamsEnabled ? 1 : 0);
  w.writeU8(handicapModeToWire(settings.handicapMode));
  for (const v of settings.characterId) w.writeU8(v);
  for (const v of settings.costumeId) w.writeU8(v);
  for (const v of settings.teamColor) w.writeU8(v);
  for (const v of settings.portTeam) w.writeU8(v);
  for (const v of settings.portHandicap) w.writeU8(v);
  for (const v of settings.portCpuLevel) w.writeU8(v);

  w.writeI32(settings.rngSeed ?? 0);
  const gp = settings.gameplaySettings;
  w.writeU8(gp?.hitstun ?? 0);
  w.writeU8(gp?.hitlag ?? 0);
  w.writeU8(gp?.di ?? 0);
  w.writeU8(gp?.japaneseSounds ?? 0);
  w.writeU8(gp?.japaneseStunSleep ?? 0);
  w.writeU8(gp?.momentumSlide ?? 0);
  w.writeU8(gp?.shieldStun ?? 0);
  w.writeU8(gp?.zCancel ?? 0);
  w.writeU8(gp?.punishFailedZCancel ?? 0);
  w.writeU8(gp?.improvedAI ?? 0);
  w.writeU8(gp?.tripping ?? 0);
  w.writeU8(gp?.rage ?? 0);
  w.writeU8(gp?.footstoolJumping ?? 0);
  w.writeU8(gp?.airDodging ?? 0);
  w.writeU8(gp?.jabLocking ?? 0);
  w.writeU8(gp?.edgeCJumping ?? 0);
  w.writeU8(gp?.perfectShielding ?? 0);
  w.writeU8(gp?.parrying ?? 0);
  w.writeU8(gp?.spotDodging ?? 0);
  w.writeU8(gp?.fastFallAerials ?? 0);
  w.writeU8(gp?.ledgeTrumping ?? 0);
  w.writeU8(gp?.wallTeching ?? 0);
  w.writeU8(gp?.chargeSmashes ?? 0);
  w.writeU8(gp?.itemContainers ?? 0);
  w.writeU8(gp?.gameSpeed ?? 0);
  w.writeU8(gp?.specialZoom ?? 0);
  w.writeU8(gp?.blastzoneWarp ?? 0);
  w.writeU8(gp?.singleButtonMode ?? 0);
  w.writeU8(gp?.allItemsRDropAerial ?? 0);
  w.writeU8(gp?.moveStaling ?? 0);
  w.writeU8(gp?.stopwatchItem ?? 0);
  const sp = settings.stageSettings;
  w.writeU8(sp?.stageSelectLayout ?? 0);
  w.writeU8(sp?.hazardMode ?? 0);
  w.writeU8(sp?.whispyMode ?? 0);
  w.writeU8(sp?.saffronPokemonRate ?? 0);
  w.writeU8(sp?.pokemonAnnouncer ?? 0);
  w.writeU8(sp?.dragonKingHUD ?? 0);
  w.writeU8(sp?.cameraMode ?? 0);
  w.writeU8(sp?.yoshiIslandCloudAnims ?? 0);
  w.writeU8(settings.teamAttack ? 1 : 0);
  w.writeI32(settings.sceneSeed ?? 0);
  w.writeU8(settings.sceneSeedValid ? 1 : 0);
  w.writeU16(settings.sceneSeedDraws ?? 0);
  w.writeI32(settings.sceneSeedPrev ?? 0);
}

function writeInputFrame(
  w: BinaryWriter,
  frame: number,
  port: PortIndex,
  input: { buttons: number; stickX: number; stickY: number },
): void {
  w.writeU8(EventCode.InputFrame);
  w.writeI32(frame);
  w.writeU8(port);
  w.writeU16(input.buttons);
  w.writeI8(input.stickX);
  w.writeI8(input.stickY);
}

function writeStateFrame(w: BinaryWriter, state: StateFrame): void {
  w.writeU8(EventCode.StateFrame);
  w.writeI32(state.frame);
  w.writeU8(state.port);
  w.writeU8(state.characterId);
  w.writeU16(state.actionStateId);
  w.writeF32(state.positionX);
  w.writeF32(state.positionY);
  w.writeI32(state.facingDirection);
  w.writeF32(state.velocityX);
  w.writeF32(state.velocityY);
  w.writeU32(state.damagePercent);
  w.writeI8(state.stocksRemaining);
  w.writeU8(state.jumpsRemaining);
  w.writeU8(state.grounded ? 0 : 1);
  w.writeU8(state.hurtboxState);
  w.writeU16(state.hitstunCounter);
  w.writeU32(state.actionFrameCounter);
  w.writeU32(state.comboHitCount);
  w.writeU32(state.comboDamage);
  // Zero-fill any omitted optional fields per docs/RMGR_SPEC.md §3.2/§5.2
  // (`scale = 0` means unreadable; avoids fabricating measured values when
  // re-saving a legacy v5 schema-1 replay).
  w.writeF32(state.scaleX ?? 0);
  w.writeF32(state.scaleY ?? 0);
  w.writeI32(state.characterSpecific ?? 0);
  w.writeI32(state.shieldHealth ?? 0);
  w.writeU8(state.specialHitStatus ?? 0);
  w.writeF32(state.knockbackResist ?? 0);
}

function writeItemUpdate(w: BinaryWriter, item: ItemUpdate): void {
  w.writeU8(EventCode.ItemUpdate);
  w.writeI32(item.frame);
  w.writeU32(item.objectAddress);
  w.writeU8(item.linkId);
  w.writeI32(item.kind);
  w.writeF32(item.positionX);
  w.writeF32(item.positionY);
  w.writeF32(item.positionZ);
  w.writeF32(item.scaleX ?? 0);
  w.writeF32(item.scaleY ?? 0);
}

function writeStageHazardUpdate(
  w: BinaryWriter,
  frame: number,
  hazardFlags: number,
): void {
  w.writeU8(EventCode.StageHazardUpdate);
  w.writeI32(frame);
  w.writeU8(hazardFlags);
}

function writeRngSeed(w: BinaryWriter, frame: number, seed: number): void {
  w.writeU8(EventCode.RngSeed);
  w.writeI32(frame);
  w.writeI32(seed);
}

function writePauseFrame(w: BinaryWriter, pf: PauseFrame): void {
  w.writeU8(EventCode.PauseFrame);
  w.writeI32(pf.frame);
  w.writeU32(pf.pauseIndex);
  w.writeU8(pf.port);
  w.writeU16(pf.buttons);
  w.writeI8(pf.stickX);
  w.writeI8(pf.stickY);
  w.writeU8(pf.pausingPort);
}

function writePauseSpan(w: BinaryWriter, span: PauseSpan): void {
  if (!isValidNonNegativeI32(span.afterFrame)) {
    throw new Error(
      `invalid PauseSpan.afterFrame (${span.afterFrame}): must be an integer in 0..${MAX_I32}`,
    );
  }
  if (!isValidPort(span.pausingPort)) {
    throw new Error(
      `invalid PauseSpan.pausingPort (${span.pausingPort}): must be an integer 0-3`,
    );
  }

  const sortedFrames = [...span.frames].sort(
    (a, b) => a.pauseIndex - b.pauseIndex,
  );
  const seenPauseIndices = new Set<number>();
  for (const pf of sortedFrames) {
    if (!isValidU32(pf.pauseIndex)) {
      throw new Error(
        `invalid PausedFrame.pauseIndex (${pf.pauseIndex}) at frame ${span.afterFrame}: ` +
          `must be an integer in 0..${MAX_U32}`,
      );
    }
    if (pf.frame !== span.afterFrame) {
      throw new Error(
        `PauseSpan mismatch: PausedFrame.frame (${pf.frame}) does not match PauseSpan.afterFrame (${span.afterFrame})`,
      );
    }
    if (pf.pausingPort !== span.pausingPort) {
      throw new Error(
        `PauseSpan mismatch at frame ${span.afterFrame} pauseIndex ${pf.pauseIndex}: ` +
          `PausedFrame.pausingPort (${pf.pausingPort}) does not match PauseSpan.pausingPort (${span.pausingPort})`,
      );
    }
    if (seenPauseIndices.has(pf.pauseIndex)) {
      throw new Error(
        `duplicate PausedFrame pauseIndex ${pf.pauseIndex} in PauseSpan at afterFrame ${span.afterFrame}`,
      );
    }
    seenPauseIndices.add(pf.pauseIndex);

    for (const key of Object.keys(pf.ports)) {
      const parsedPort = Number(key);
      if (!isValidPort(parsedPort) || String(parsedPort) !== key) {
        throw new Error(
          `invalid PausedFrame port key "${key}" at frame ${span.afterFrame} pauseIndex ${pf.pauseIndex}: ` +
            "must be an integer 0-3",
        );
      }
    }

    for (const port of PORT_ORDER) {
      const portEvent = pf.ports[port];
      if (!portEvent) {
        continue;
      }
      if (portEvent.frame !== span.afterFrame) {
        throw new Error(
          `PauseFrame mismatch at frame ${span.afterFrame} pauseIndex ${pf.pauseIndex} port ${port}: ` +
            `PauseFrame.frame (${portEvent.frame}) does not match PauseSpan.afterFrame (${span.afterFrame})`,
        );
      }
      if (portEvent.pauseIndex !== pf.pauseIndex) {
        throw new Error(
          `PauseFrame mismatch at frame ${span.afterFrame} pauseIndex ${pf.pauseIndex} port ${port}: ` +
            `PauseFrame.pauseIndex (${portEvent.pauseIndex}) does not match PausedFrame.pauseIndex (${pf.pauseIndex})`,
        );
      }
      if (!isValidPort(portEvent.port) || portEvent.port !== port) {
        throw new Error(
          `PauseFrame mismatch at frame ${span.afterFrame} pauseIndex ${pf.pauseIndex} port ${port}: ` +
            `PauseFrame.port (${portEvent.port}) does not match port key (${port})`,
        );
      }
      if (
        !isValidPort(portEvent.pausingPort) ||
        portEvent.pausingPort !== span.pausingPort
      ) {
        throw new Error(
          `PauseFrame mismatch at frame ${span.afterFrame} pauseIndex ${pf.pauseIndex} port ${port}: ` +
            `PauseFrame.pausingPort (${portEvent.pausingPort}) does not match PauseSpan.pausingPort (${span.pausingPort})`,
        );
      }
      writePauseFrame(w, portEvent);
    }
  }
}

function writeMatchEnd(w: BinaryWriter, matchEnd: MatchEnd): void {
  w.writeU8(EventCode.MatchEnd);
  w.writeI32(matchEnd.finalFrame);
  w.writeU8(gameEndReasonToWire(matchEnd.endReason));
}

function writeMatchResult(w: BinaryWriter, result: MatchResult): void {
  w.writeU8(EventCode.MatchResult);
  for (const placement of result.placements) {
    w.writeI8(placement);
  }
}

/**
 * Serializes a replay to a complete format version 6 `.rmgr` file buffer in
 * one pass. Async because the event stream is zlib-compressed
 * (`docs/RMGR_SPEC.md` §3.4) and compression goes through the async Web
 * Streams API - see `compression.ts`.
 *
 * Pass `gameFamily: "smash64"` (see `SMASH_64_FAMILY`) with `matchSettings`/
 * `matchResult` to write a `smash64` family file: `familyVersion` is written
 * as `SMASH_64_FAMILY_VERSION` (`4`, with `PauseFrame` `0x0D` declared) when
 * the replay carries v4 data (`hasPauseData: true`, non-empty
 * `countdownFrames` or `pauses`, or `matchEnd.finalFrame < 0`), and as `3`
 * (without declaring `0x0D`) otherwise so re-serializing a v3 file preserves
 * v3 semantics. Omit all three (or pass `gameFamily: ""`) to write a core-only
 * (game-agnostic) file - in that case `matchSettings`/`matchResult` must be
 * omitted or `null`, `familyVersion` is written as `0`, and every frame's
 * `state`/`items`/`hazardFlags` (plus `countdownFrames`/`pauses`) are ignored
 * (only `input` is ever written).
 *
 * Omitted optional fields on `MatchSettings`, `StateFrame`, or `ItemUpdate`
 * (for example when re-saving a legacy v5 schema-1/2 replay to v6) are
 * zero-filled per `docs/RMGR_SPEC.md` §3.2/§5.2. Note that re-saving a v5
 * file as v6 permanently loses the distinction between "absent" and "0".
 *
 * `replay.frames` does not need to be pre-sorted — this function sorts by
 * frame number before writing.
 *
 * @throws {Error} if `gameFamily` is neither `""` nor `SMASH_64_FAMILY`, or
 *   if `gameFamily` is `SMASH_64_FAMILY` without `matchSettings`/`matchResult`
 *   (or vice versa).
 */
export async function serializeReplay(
  replay: SerializableReplay,
): Promise<Uint8Array> {
  const gameFamily = replay.gameFamily ?? "";
  if (gameFamily !== "" && gameFamily !== SMASH_64_FAMILY) {
    throw new Error(
      `unsupported gameFamily "${gameFamily}" - serializeReplay only supports "" (core-only) or "${SMASH_64_FAMILY}"`,
    );
  }
  const isSmash64 = gameFamily === SMASH_64_FAMILY;

  if (isSmash64 && (!replay.matchSettings || !replay.matchResult)) {
    throw new Error(
      `gameFamily is "${gameFamily}" but matchSettings/matchResult was not provided`,
    );
  }
  if (!isSmash64 && (replay.matchSettings ?? replay.matchResult)) {
    throw new Error(
      "matchSettings/matchResult was provided but gameFamily is empty - " +
        "pass gameFamily (e.g. SMASH_64_FAMILY) to write a family-extension file",
    );
  }

  for (const frame of replay.frames) {
    if (frame.frame < 0) {
      throw new Error(
        `frames must only contain non-negative frame numbers (frame >= 0), got frame ${frame.frame}; pass negative countdown frames in countdownFrames`,
      );
    }
  }
  if (replay.countdownFrames) {
    for (const frame of replay.countdownFrames) {
      if (frame.frame >= 0) {
        throw new Error(
          `countdownFrames must only contain negative frame numbers (frame < 0), got frame ${frame.frame}`,
        );
      }
    }
  }
  const hasCountdown =
    replay.countdownFrames !== undefined && replay.countdownFrames.length > 0;
  const hasPauses = replay.pauses !== undefined && replay.pauses.length > 0;
  const isPreGoAbort = replay.matchEnd.finalFrame < 0;
  if (
    isSmash64 &&
    replay.hasPauseData === false &&
    (hasCountdown || hasPauses || isPreGoAbort)
  ) {
    throw new Error(
      "cannot set hasPauseData to false when v4-only data (countdownFrames, pauses, or finalFrame < 0) is present",
    );
  }

  const hasV4Data =
    isSmash64 &&
    (replay.hasPauseData === true || hasCountdown || hasPauses || isPreGoAbort);

  if (isSmash64 && replay.pauses) {
    const seenAfterFrames = new Set<number>();
    for (const span of replay.pauses) {
      if (seenAfterFrames.has(span.afterFrame)) {
        throw new Error(
          `duplicate PauseSpan for afterFrame ${span.afterFrame}`,
        );
      }
      seenAfterFrames.add(span.afterFrame);
    }
  }

  const eventStream = new BinaryWriter();

  writeEventPayloads(eventStream, isSmash64, hasV4Data);
  writeMatchStart(eventStream, replay.matchStart);
  if (isSmash64 && replay.matchSettings) {
    writeMatchSettings(eventStream, replay.matchSettings);
  }

  const sortedFrames = [
    ...(isSmash64 ? (replay.countdownFrames ?? []) : []),
    ...replay.frames,
  ].sort((a, b) => a.frame - b.frame);
  const sortedPauses = isSmash64
    ? [...(replay.pauses ?? [])].sort((a, b) => a.afterFrame - b.afterFrame)
    : [];
  let pauseCursor = 0;

  for (const frame of sortedFrames) {
    while (
      pauseCursor < sortedPauses.length &&
      sortedPauses[pauseCursor]!.afterFrame < frame.frame
    ) {
      writePauseSpan(eventStream, sortedPauses[pauseCursor]!);
      pauseCursor += 1;
    }

    for (const port of PORT_ORDER) {
      const portData = frame.ports[port];
      if (!portData) {
        continue;
      }
      writeInputFrame(eventStream, frame.frame, port, portData.input);
      if (isSmash64 && portData.state) {
        writeStateFrame(eventStream, portData.state);
      }
    }
    if (isSmash64) {
      if (frame.rngSeed !== undefined) {
        writeRngSeed(eventStream, frame.frame, frame.rngSeed);
      }
      for (const item of frame.items ?? []) {
        writeItemUpdate(eventStream, item);
      }
      if (frame.hazardFlags) {
        writeStageHazardUpdate(eventStream, frame.frame, frame.hazardFlags);
      }
      while (
        pauseCursor < sortedPauses.length &&
        sortedPauses[pauseCursor]!.afterFrame === frame.frame
      ) {
        writePauseSpan(eventStream, sortedPauses[pauseCursor]!);
        pauseCursor += 1;
      }
    }
  }

  while (pauseCursor < sortedPauses.length) {
    writePauseSpan(eventStream, sortedPauses[pauseCursor]!);
    pauseCursor += 1;
  }

  writeMatchEnd(eventStream, replay.matchEnd);
  if (isSmash64 && replay.matchResult) {
    writeMatchResult(eventStream, replay.matchResult);
  }

  const eventBytes = eventStream.toUint8Array();
  const compressed = await deflate(eventBytes);

  const header = new BinaryWriter();
  header.writeBytes(new TextEncoder().encode(MAGIC));
  header.writeU8(FORMAT_VERSION);
  header.writeU16(isSmash64 ? (hasV4Data ? SMASH_64_FAMILY_VERSION : 3) : 0);
  header.writeU8(0); // reserved
  header.writeFixedString(gameFamily, GAME_FAMILY_WIDTH);
  header.writeFixedString(replay.goodName, GOOD_NAME_WIDTH);
  header.writeFixedString(replay.clientName ?? "", CLIENT_NAME_WIDTH);
  header.writeU64(replay.recordedAtEpochMillis);
  header.writeU32(eventBytes.byteLength);
  header.writeU32(compressed.byteLength);
  const headerBytes = header.toUint8Array();
  if (headerBytes.byteLength !== HEADER_SIZE) {
    throw new Error(
      `internal error: wrote a ${headerBytes.byteLength}-byte header, expected ${HEADER_SIZE}`,
    );
  }

  const result = new Uint8Array(headerBytes.byteLength + compressed.byteLength);
  result.set(headerBytes, 0);
  result.set(compressed, headerBytes.byteLength);
  return result;
}
