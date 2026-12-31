import { BinaryReader } from "./binary.js";
import { inflate } from "./compression.js";
import { FILE_ID_WIDTH, formatFileId } from "./fileId.js";
import {
  CLIENT_NAME_WIDTH,
  EventCode,
  FORMAT_VERSION,
  GAME_FAMILY_WIDTH,
  GOOD_NAME_WIDTH,
  HEADER_SIZE,
  ITEM_UPDATE_SIZE_FAMILY_V7,
  PLUGIN_ID_WIDTH,
  SESSION_SETTINGS_SIZE_FAMILY_V7,
  ITEM_UPDATE_SIZE_WITHOUT_SCALE,
  MAGIC,
  MATCH_SETTINGS_SIZE_FAMILY_V1,
  MATCH_SETTINGS_SIZE_FAMILY_V2,
  MATCH_SETTINGS_SIZE_FAMILY_V3,
  MATCH_SETTINGS_SIZE_FAMILY_V5,
  MATCH_SETTINGS_SIZE_FAMILY_V6,
  MIN_READABLE_FORMAT_VERSION,
  PLAYER_NAME_WIDTH,
  REMIX_SETTINGS_CHUNK_ELEMENTS,
  ROM_PATCH_ID_WIDTH,
  ROM_PATCH_PARAM_WIDTH,
  SAVE_DATA_CHUNK_BYTES,
  SMASH_64_FAMILY,
  STATE_FRAME_SIZE_SCHEMA_1,
  SaveDataKind,
  RemixSettingsKind,
  V5_HEADER_SIZE,
  V7_HEADER_SIZE,
  gameEndReasonFromWire,
  handicapModeFromWire,
  slotTypeFromWire,
} from "./constants.js";
import type {
  CheatCode,
  Frame,
  FramePortData,
  InputFrame,
  ItemUpdate,
  MatchEnd,
  MatchResult,
  MatchSettings,
  MatchStart,
  PauseFrame,
  PauseSpan,
  PausedFrame,
  PortIndex,
  RemixGameplaySettings,
  RemixSettingsData,
  RemixStageSettings,
  Replay,
  ReplayHeader,
  RomPatch,
  SaveDataGroup,
  SessionSettings,
  StateFrame,
} from "./types.js";

/** Thrown for any malformed or unparseable `.rmgr` data. */
export class ReplayParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReplayParseError";
  }
}

/** Reads four values in port order (0-3) into a tuple. */
function readPortTuple<T>(read: () => T): readonly [T, T, T, T] {
  return [read(), read(), read(), read()];
}

function parseHeader(reader: BinaryReader): ReplayHeader {
  if (reader.length < 5) {
    throw new ReplayParseError(
      `file is truncated: expected at least 5 bytes for magic and version, got ${reader.length}`,
    );
  }
  const magic = new TextDecoder("ascii").decode(reader.readBytes(4));
  if (magic !== MAGIC) {
    throw new ReplayParseError(
      `bad magic bytes: expected "${MAGIC}", got "${magic}"`,
    );
  }
  const version = reader.readU8();
  if (version < MIN_READABLE_FORMAT_VERSION || version > FORMAT_VERSION) {
    throw new ReplayParseError(
      `unsupported format version ${version} - this package reads versions ` +
        `${MIN_READABLE_FORMAT_VERSION}-${FORMAT_VERSION}. There is no migration path from earlier versions; ` +
        `re-record, or convert with a dedicated migration tool if one exists. ` +
        `A newer version needs a newer release of this package.`,
    );
  }

  const expectedHeaderSize =
    version === 5
      ? V5_HEADER_SIZE
      : version === 6
        ? HEADER_SIZE
        : V7_HEADER_SIZE;
  if (reader.length < expectedHeaderSize) {
    throw new ReplayParseError(
      `file is truncated: format version ${version} requires a ${expectedHeaderSize}-byte header, got ${reader.length}`,
    );
  }

  if (version === 5) {
    // Legacy v5 108-byte header: 3 reserved bytes, no familyVersion or
    // clientName, and a u32 recorderSchemaVersion at offset 0x58.
    reader.skip(3); // reserved
    const gameFamily = reader.readFixedString(GAME_FAMILY_WIDTH);
    const goodName = reader.readFixedUtf8String(GOOD_NAME_WIDTH);
    const recorderSchemaVersion = reader.readU32();
    const recordedAtEpochMillis = reader.readU64();
    const uncompressedLength = reader.readU32();
    const compressedLength = reader.readU32();

    return {
      version,
      familyVersion: 0,
      gameFamily,
      goodName,
      clientName: "",
      recorderSchemaVersion,
      recordedAtEpochMillis,
      uncompressedLength,
      compressedLength,
      fileId: null,
    };
  }

  // Format v6 136-byte header / v7 152-byte header (`docs/RMGR_SPEC.md` §3.1).
  const familyVersion = reader.readU16();
  reader.skip(1); // reserved
  const gameFamily = reader.readFixedString(GAME_FAMILY_WIDTH);
  const goodName = reader.readFixedUtf8String(GOOD_NAME_WIDTH);
  const clientName = reader.readFixedUtf8String(CLIENT_NAME_WIDTH);
  const recordedAtEpochMillis = reader.readU64();
  const uncompressedLength = reader.readU32();
  const compressedLength = reader.readU32();
  // v7 appends a 16-byte fileId (RFC 4122 v4 UUID, canonical byte order).
  const fileId =
    version >= 7 ? formatFileId(reader.readBytes(FILE_ID_WIDTH)) : null;

  return {
    version,
    familyVersion,
    gameFamily,
    goodName,
    clientName,
    recordedAtEpochMillis,
    uncompressedLength,
    compressedLength,
    fileId,
  };
}

/** Returns a map of event code -> declared payload size. */
function parseEventPayloads(reader: BinaryReader): Map<number, number> {
  const count = reader.readU8();
  const sizes = new Map<number, number>();
  for (let i = 0; i < count; i++) {
    const code = reader.readU8();
    const size = reader.readU16();
    sizes.set(code, size);
  }
  return sizes;
}

function parseMatchStart(reader: BinaryReader): MatchStart {
  const playerNames = readPortTuple(() =>
    reader.readFixedUtf8String(PLAYER_NAME_WIDTH),
  );
  const slotType = readPortTuple(() => slotTypeFromWire(reader.readU8()));
  return { playerNames, slotType };
}

function parseSessionSettings(
  reader: BinaryReader,
  hasSaveData: boolean,
  declaredSize: number,
): SessionSettings {
  const countPerOp = reader.readU32();
  const countPerOpDenomPot = reader.readU32();
  const siDmaDuration = reader.readI32();
  const expansionPak = reader.readU8() !== 0;
  const saveType = reader.readU8();
  const randomizeInterrupt = reader.readU8() !== 0;
  const rawByte0F = reader.readU8();
  const base: SessionSettings = {
    countPerOp,
    countPerOpDenomPot,
    siDmaDuration,
    expansionPak,
    saveType,
    randomizeInterrupt,
  };
  // Per docs/RMGR_SPEC.md §4.4, byte 0x0F is `saveSource` when `SaveData`
  // (0x0E) is declared in `EventPayloads`, and the legacy `saveLoadingDisabled`
  // flag when `0x0A` is declared without `0x0E`.
  const withSave: SessionSettings = hasSaveData
    ? { ...base, saveSource: rawByte0F }
    : { ...base, legacySaveLoadingDisabled: rawByte0F !== 0 };
  // The diagnostic fields exist only when the file declares the 81-byte event.
  if (declaredSize < SESSION_SETTINGS_SIZE_FAMILY_V7) return withSave;
  const gfxPlugin = reader.readFixedUtf8String(PLUGIN_ID_WIDTH);
  const rspPlugin = reader.readFixedUtf8String(PLUGIN_ID_WIDTH);
  const frameBufferEmulation = reader.readU8();
  return { ...withSave, gfxPlugin, rspPlugin, frameBufferEmulation };
}

function parseCheatCode(reader: BinaryReader): CheatCode {
  const frame = reader.readI32();
  const cheatIndex = reader.readU16();
  const address = reader.readU32();
  const value = reader.readU32();
  return { frame, cheatIndex, address, value };
}

function parseRomPatch(reader: BinaryReader): RomPatch {
  const kind = reader.readU8();
  const fixNumber = reader.readU8();
  reader.skip(2); // reserved
  const hash = reader.readBigU64();
  const id = reader.readFixedUtf8String(ROM_PATCH_ID_WIDTH);
  const param = reader.readFixedUtf8String(ROM_PATCH_PARAM_WIDTH);
  return { kind, fixNumber, hash, id, param };
}

interface RawSaveDataChunk {
  readonly frame: number;
  readonly kind: number;
  readonly reservedNonZero: boolean;
  readonly totalSize: number;
  readonly offset: number;
  readonly data: Uint8Array;
}

function parseSaveDataChunk(reader: BinaryReader): RawSaveDataChunk {
  const frame = reader.readI32();
  const kind = reader.readU8();
  const r0 = reader.readU8();
  const r1 = reader.readU8();
  const r2 = reader.readU8();
  const totalSize = reader.readU32();
  const offset = reader.readU32();
  const data = reader.readBytes(SAVE_DATA_CHUNK_BYTES);
  return {
    frame,
    kind,
    reservedNonZero: r0 !== 0 || r1 !== 0 || r2 !== 0,
    totalSize,
    offset,
    data,
  };
}

interface RawRemixSettingsChunk {
  readonly kind: number;
  readonly captureSource: number;
  readonly reservedNonZero: boolean;
  readonly totalCount: number;
  readonly offset: number;
  readonly data: readonly number[];
}

function parseRemixSettingsChunk(reader: BinaryReader): RawRemixSettingsChunk {
  const kind = reader.readU8();
  const captureSource = reader.readU8();
  const r0 = reader.readU8();
  const r1 = reader.readU8();
  const totalCount = reader.readU32();
  const offset = reader.readU32();
  const data: number[] = new Array<number>(REMIX_SETTINGS_CHUNK_ELEMENTS);
  for (let i = 0; i < REMIX_SETTINGS_CHUNK_ELEMENTS; i++) {
    data[i] = reader.readU32();
  }
  return {
    kind,
    captureSource,
    reservedNonZero: r0 !== 0 || r1 !== 0,
    totalCount,
    offset,
    data,
  };
}

/**
 * `declaredSize` is this file's own EventPayloads size for MatchSettings:
 * trailing fields added across schema 3 / family v1 (75 bytes: rngSeed +
 * Remix toggles), family v2 (76 bytes: teamAttack), family v3/v4 (87 bytes:
 * sceneSeed*), family v5 (99 bytes: sceneFrameCounter + itemToggles), and
 * family v6 (100 bytes: backupErrorFlags) are only read when `declaredSize`
 * includes them, so older files parse without inventing absent fields.
 */
function parseMatchSettings(
  reader: BinaryReader,
  declaredSize: number,
): MatchSettings {
  const stageId = reader.readU8();
  const gameType = reader.readU8();
  const stockCountSetting = reader.readU8();
  const timeLimitMinutes = reader.readU8();
  const damageRatio = reader.readU8();
  const itemFrequency = reader.readU8();
  const teamsEnabled = reader.readU8() !== 0;
  const handicapMode = handicapModeFromWire(reader.readU8());
  const characterId = readPortTuple(() => reader.readU8());
  const costumeId = readPortTuple(() => reader.readU8());
  const teamColor = readPortTuple(() => reader.readU8());
  const portTeam = readPortTuple(() => reader.readU8());
  const portHandicap = readPortTuple(() => reader.readU8());
  const portCpuLevel = readPortTuple(() => reader.readU8());

  const base: MatchSettings = {
    stageId,
    gameType,
    stockCountSetting,
    timeLimitMinutes,
    damageRatio,
    itemFrequency,
    teamsEnabled,
    handicapMode,
    characterId,
    costumeId,
    teamColor,
    portTeam,
    portHandicap,
    portCpuLevel,
  };
  if (declaredSize < MATCH_SETTINGS_SIZE_FAMILY_V1) return base;

  const rngSeed = reader.readI32();
  const gameplaySettings: RemixGameplaySettings = {
    hitstun: reader.readU8(),
    hitlag: reader.readU8(),
    di: reader.readU8(),
    japaneseSounds: reader.readU8(),
    japaneseStunSleep: reader.readU8(),
    momentumSlide: reader.readU8(),
    shieldStun: reader.readU8(),
    zCancel: reader.readU8(),
    punishFailedZCancel: reader.readU8(),
    improvedAI: reader.readU8(),
    tripping: reader.readU8(),
    rage: reader.readU8(),
    footstoolJumping: reader.readU8(),
    airDodging: reader.readU8(),
    jabLocking: reader.readU8(),
    edgeCJumping: reader.readU8(),
    perfectShielding: reader.readU8(),
    parrying: reader.readU8(),
    spotDodging: reader.readU8(),
    fastFallAerials: reader.readU8(),
    ledgeTrumping: reader.readU8(),
    wallTeching: reader.readU8(),
    chargeSmashes: reader.readU8(),
    itemContainers: reader.readU8(),
    gameSpeed: reader.readU8(),
    specialZoom: reader.readU8(),
    blastzoneWarp: reader.readU8(),
    singleButtonMode: reader.readU8(),
    allItemsRDropAerial: reader.readU8(),
    moveStaling: reader.readU8(),
    stopwatchItem: reader.readU8(),
  };
  const stageSettings: RemixStageSettings = {
    stageSelectLayout: reader.readU8(),
    hazardMode: reader.readU8(),
    whispyMode: reader.readU8(),
    saffronPokemonRate: reader.readU8(),
    pokemonAnnouncer: reader.readU8(),
    dragonKingHUD: reader.readU8(),
    cameraMode: reader.readU8(),
    yoshiIslandCloudAnims: reader.readU8(),
  };

  const withRemixSettings: MatchSettings = {
    ...base,
    rngSeed,
    gameplaySettings,
    stageSettings,
  };
  if (declaredSize < MATCH_SETTINGS_SIZE_FAMILY_V2) return withRemixSettings;

  const teamAttack = reader.readU8() !== 0;
  const withTeamAttack: MatchSettings = { ...withRemixSettings, teamAttack };
  if (declaredSize < MATCH_SETTINGS_SIZE_FAMILY_V3) return withTeamAttack;

  const sceneSeed = reader.readI32();
  const sceneSeedValid = reader.readU8() !== 0;
  const sceneSeedDraws = reader.readU16();
  const sceneSeedPrev = reader.readI32();
  const withSceneSeed: MatchSettings = {
    ...withTeamAttack,
    sceneSeed,
    sceneSeedValid,
    sceneSeedDraws,
    sceneSeedPrev,
  };
  if (declaredSize < MATCH_SETTINGS_SIZE_FAMILY_V5) {
    return withSceneSeed;
  }

  const sceneFrameCounter = reader.readU32();
  const itemToggles = reader.readBigU64();
  const withV5Fields: MatchSettings = {
    ...withSceneSeed,
    sceneFrameCounter,
    itemToggles,
  };
  if (declaredSize < MATCH_SETTINGS_SIZE_FAMILY_V6) return withV5Fields;

  const backupErrorFlags = reader.readU8();
  return { ...withV5Fields, backupErrorFlags };
}

function parseInputFrame(reader: BinaryReader): InputFrame {
  const frame = reader.readI32();
  const port = reader.readU8() as PortIndex;
  const buttons = reader.readU16();
  const stickX = reader.readI8();
  const stickY = reader.readI8();
  return { frame, port, buttons, stickX, stickY };
}

/**
 * `declaredSize` is this file's own EventPayloads size for StateFrame: the
 * trailing scaleX/scaleY/characterSpecific/shieldHealth/specialHitStatus/
 * knockbackResist fields (v5 recorder schema 2+, v6 smash64 family v1+) are
 * only read when it includes them, so legacy v5 schema-1 files (50 bytes)
 * parse without them.
 */
function parseStateFrame(
  reader: BinaryReader,
  declaredSize: number,
): StateFrame {
  const frame = reader.readI32();
  const port = reader.readU8() as PortIndex;
  const characterId = reader.readU8();
  const actionStateId = reader.readU16();
  const positionX = reader.readF32();
  const positionY = reader.readF32();
  // The wire value is always exactly 1 or -1; read directly rather than
  // deriving from a sign check, so a corrupted value surfaces as-is
  // instead of being silently coerced to 1.
  const facingDirection = reader.readI32() as 1 | -1;
  const velocityX = reader.readF32();
  const velocityY = reader.readF32();
  const damagePercent = reader.readU32();
  const stocksRemaining = reader.readI8();
  const jumpsRemaining = reader.readU8();
  const grounded = reader.readU8() === 0;
  const hurtboxState = reader.readU8();
  const hitstunCounter = reader.readU16();
  const actionFrameCounter = reader.readU32();
  const comboHitCount = reader.readU32();
  const comboDamage = reader.readU32();
  const extras =
    declaredSize >= STATE_FRAME_SIZE_SCHEMA_1 + 21
      ? {
          scaleX: reader.readF32(),
          scaleY: reader.readF32(),
          characterSpecific: reader.readI32(),
          shieldHealth: reader.readI32(),
          specialHitStatus: reader.readU8(),
          knockbackResist: reader.readF32(),
        }
      : {};

  return {
    frame,
    port,
    characterId,
    actionStateId,
    positionX,
    positionY,
    facingDirection,
    velocityX,
    velocityY,
    damagePercent,
    stocksRemaining,
    jumpsRemaining,
    grounded,
    hurtboxState,
    hitstunCounter,
    actionFrameCounter,
    comboHitCount,
    comboDamage,
    ...extras,
  };
}

function parseMatchEnd(reader: BinaryReader): MatchEnd {
  const finalFrame = reader.readI32();
  const endReason = gameEndReasonFromWire(reader.readU8());
  return { finalFrame, endReason };
}

function parseMatchResult(reader: BinaryReader): MatchResult {
  const placements = readPortTuple(() => reader.readI8());
  return { placements };
}

/**
 * `declaredSize` is this file's own EventPayloads size for ItemUpdate: the
 * trailing scaleX/scaleY (v5 recorder schema 2+, v6 smash64 family v1+) are
 * only read when it includes them, so legacy v5 schema-1 files (25 bytes)
 * parse without them; likewise `holderPort` (`smash64` family v7, 34 bytes)
 * is only read when declared, so v6 and earlier files leave it `undefined`.
 */
function parseItemUpdate(
  reader: BinaryReader,
  declaredSize: number,
): ItemUpdate {
  const frame = reader.readI32();
  const objectAddress = reader.readU32();
  const linkId = reader.readU8();
  const kind = reader.readI32();
  const positionX = reader.readF32();
  const positionY = reader.readF32();
  const positionZ = reader.readF32();
  const item: ItemUpdate = {
    frame,
    objectAddress,
    linkId,
    kind,
    positionX,
    positionY,
    positionZ,
  };
  if (declaredSize < ITEM_UPDATE_SIZE_WITHOUT_SCALE + 8) return item;
  const scaleX = reader.readF32();
  const scaleY = reader.readF32();
  if (declaredSize < ITEM_UPDATE_SIZE_FAMILY_V7) {
    return { ...item, scaleX, scaleY };
  }
  const holderPort = reader.readU8();
  return { ...item, scaleX, scaleY, holderPort };
}

function parseStageHazardUpdate(reader: BinaryReader): {
  frame: number;
  hazardFlags: number;
} {
  const frame = reader.readI32();
  const hazardFlags = reader.readU8();
  return { frame, hazardFlags };
}

function parseRngSeed(reader: BinaryReader): {
  frame: number;
  seed: number;
} {
  const frame = reader.readI32();
  const seed = reader.readI32();
  return { frame, seed };
}

function parsePauseFrame(reader: BinaryReader): PauseFrame {
  const frame = reader.readI32();
  if (frame < 0) {
    throw new ReplayParseError(
      `invalid PauseFrame frame ${frame}: expected >= 0`,
    );
  }
  const pauseIndex = reader.readU32();
  const port = reader.readU8();
  if (port > 3) {
    throw new ReplayParseError(`invalid PauseFrame port ${port}: expected 0-3`);
  }
  const buttons = reader.readU16();
  const stickX = reader.readI8();
  const stickY = reader.readI8();
  const pausingPort = reader.readU8();
  if (pausingPort > 3) {
    throw new ReplayParseError(
      `invalid PauseFrame pausingPort ${pausingPort}: expected 0-3`,
    );
  }
  return {
    frame,
    pauseIndex,
    port: port as PortIndex,
    buttons,
    stickX,
    stickY,
    pausingPort: pausingPort as PortIndex,
  };
}

interface MutableFrameEntry {
  input?: InputFrame;
  state?: StateFrame;
}

/**
 * Reads a single event's payload from a slice bounded to `declaredSize` bytes,
 * automatically advancing past any trailing bytes this parser doesn't know
 * yet (forward compatibility for future family versions) and preventing
 * `parseFn` from ever reading into adjacent events if `declaredSize` is too
 * small. `declaredSize` comes from this file's own `EventPayloads` event.
 */
function readKnownPayload<T>(
  reader: BinaryReader,
  declaredSize: number,
  parseFn: (reader: BinaryReader) => T,
): T {
  const start = reader.position;
  const payloadBytes = reader.readBytes(declaredSize);
  const payloadReader = new BinaryReader(payloadBytes);
  try {
    return parseFn(payloadReader);
  } catch (err) {
    if (err instanceof ReplayParseError) throw err;
    throw new ReplayParseError(
      `failed to parse ${declaredSize}-byte event payload at offset ${start}: ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
  }
}

function requireDeclaredSize(
  declaredSizes: ReadonlyMap<number, number>,
  code: EventCode,
  name: string,
): number {
  const size = declaredSizes.get(code);
  if (size === undefined) {
    throw new ReplayParseError(
      `EventPayloads doesn't declare a size for ${name}`,
    );
  }
  return size;
}

/**
 * Parses a complete `.rmgr` file from a byte buffer (supports format versions
 * 5, 6 and 7). Async because the event stream is zlib-compressed
 * (`docs/RMGR_SPEC.md` §3.4) and decompression goes through the async Web
 * Streams API - see `compression.ts`.
 *
 * A valid v5/v6/v7 file is always the complete output of a match that reached
 * `MatchEnd` - the writer buffers the whole match in memory and only writes
 * anything once, at match end (see `docs/RMGR_SPEC.md` §2). There is no
 * "truncated recording" case to tolerate here; a file that doesn't parse
 * cleanly is corrupt, not a crash artifact.
 *
 * Extension events are decoded using each file's `EventPayloads` declared
 * sizes (skipping unknown event codes and trailing fields from newer family
 * versions). Callers interpreting extension fields should still check
 * `header.gameFamily` and `header.familyVersion` (plus `goodName` and
 * `clientName`) per `docs/RMGR_SPEC.md` §3.2.
 *
 * @throws {ReplayParseError} if the magic bytes or version are wrong, the
 *   header or event stream is truncated or corrupt, an unrecognized event
 *   code has no declared size to skip by, a `MatchStart`/`MatchEnd` is
 *   missing, or a `StateFrame` has no matching `InputFrame`.
 */
export async function parseReplay(data: Uint8Array): Promise<Replay> {
  const headerReader = new BinaryReader(data);
  const header = parseHeader(headerReader);
  // 108 bytes for v5, 136 bytes for v6, 152 bytes for v7.
  const headerSize = headerReader.position;

  if (data.byteLength < headerSize + header.compressedLength) {
    throw new ReplayParseError(
      `file is truncated: header declares compressedLength ${header.compressedLength} ` +
        `after ${headerSize}-byte header, but only ${data.byteLength - headerSize} bytes remain`,
    );
  }

  const compressed = data.subarray(
    headerSize,
    headerSize + header.compressedLength,
  );
  let eventBytes: Uint8Array;
  try {
    eventBytes =
      header.compressedLength === 0
        ? new Uint8Array(0)
        : await inflate(compressed);
  } catch (err) {
    throw new ReplayParseError(
      `failed to decompress event stream: ${
        err instanceof Error && err.message ? err.message : String(err)
      }`,
    );
  }
  if (eventBytes.byteLength !== header.uncompressedLength) {
    throw new ReplayParseError(
      `header declares uncompressedLength ${header.uncompressedLength}, but decompressing ` +
        `the event stream produced ${eventBytes.byteLength} bytes`,
    );
  }
  if (eventBytes.byteLength === 0) {
    throw new ReplayParseError("decompressed event stream is empty");
  }

  const isSmash64 = header.gameFamily === SMASH_64_FAMILY;

  const reader = new BinaryReader(eventBytes);

  let matchStart: MatchStart | undefined;
  let sessionSettings: SessionSettings | null = null;
  const cheatCodes: CheatCode[] = [];
  let hasCheatCodeData: boolean;
  let hasSaveData: boolean;
  const romPatches: RomPatch[] = [];
  let hasRomPatchData: boolean;
  let matchSettings: MatchSettings | null = null;
  let hasRemixSettings: boolean;
  let matchEnd: MatchEnd | undefined;
  let matchResult: MatchResult | null = null;
  let hasPauseData: boolean;
  let hasItemHolderData: boolean;
  const frameEntries = new Map<number, Map<PortIndex, MutableFrameEntry>>();
  const itemsByFrame = new Map<number, ItemUpdate[]>();
  const hazardFlagsByFrame = new Map<number, number>();
  const rngSeedByFrame = new Map<number, number>();
  const pauseEventsByAfterFrame = new Map<number, Map<number, PauseFrame[]>>();

  // SaveData (0x0E) chunk reassembly state (§4.6)
  interface ActiveSaveRun {
    readonly key: string;
    readonly frame: number;
    readonly kind: number;
    readonly totalSize: number;
    readonly expectedChunks: number;
    readonly chunks: Uint8Array[];
    valid: boolean;
  }
  const saveGroups: SaveDataGroup[] = [];
  const seenSaveKeys = new Set<string>();
  const invalidSaveKinds = new Set<number>();
  let activeSaveRun: ActiveSaveRun | null = null;

  const finalizeActiveSaveRun = (): void => {
    if (!activeSaveRun) return;
    const run = activeSaveRun;
    activeSaveRun = null;
    if (
      !run.valid ||
      run.chunks.length !== run.expectedChunks ||
      invalidSaveKinds.has(run.kind)
    ) {
      invalidSaveKinds.add(run.kind);
      return;
    }
    const data = new Uint8Array(run.totalSize);
    for (let i = 0; i < run.chunks.length; i++) {
      data.set(run.chunks[i]!, i * SAVE_DATA_CHUNK_BYTES);
    }
    saveGroups.push({ frame: run.frame, kind: run.kind, data });
  };

  // RemixSettings (0x0F) chunk reassembly state (§5.8)
  interface ActiveRemixRun {
    readonly kind: number;
    readonly captureSource: number;
    readonly totalCount: number;
    readonly expectedChunks: number;
    readonly chunks: number[][];
    valid: boolean;
  }
  interface AssembledRemixKind {
    readonly values: readonly number[];
    readonly totalCount: number;
    readonly captureSource: number;
  }
  const assembledRemixKinds = new Map<number, AssembledRemixKind>();
  const seenRemixKinds = new Set<number>();
  const malformedRemixKinds = new Set<number>();
  let sawKnownRemixSettings = false;
  let activeRemixRun: ActiveRemixRun | null = null;

  const finalizeActiveRemixRun = (): void => {
    if (!activeRemixRun) return;
    const run = activeRemixRun;
    activeRemixRun = null;
    if (
      !run.valid ||
      run.chunks.length !== run.expectedChunks ||
      malformedRemixKinds.has(run.kind)
    ) {
      malformedRemixKinds.add(run.kind);
      assembledRemixKinds.delete(run.kind);
      return;
    }
    const values: number[] = [];
    for (const chunk of run.chunks) {
      for (let i = 0; i < chunk.length; i++) {
        values.push(chunk[i]!);
      }
    }
    assembledRemixKinds.set(run.kind, {
      values,
      totalCount: run.totalCount,
      captureSource: run.captureSource,
    });
  };

  const entryFor = (
    frameNumber: number,
    port: PortIndex,
  ): MutableFrameEntry => {
    let ports = frameEntries.get(frameNumber);
    if (!ports) {
      ports = new Map();
      frameEntries.set(frameNumber, ports);
    }
    let entry = ports.get(port);
    if (!entry) {
      entry = {};
      ports.set(port, entry);
    }
    return entry;
  };

  try {
    const firstCode = reader.readU8();
    if (firstCode !== EventCode.EventPayloads) {
      throw new ReplayParseError(
        `expected EventPayloads (0x${EventCode.EventPayloads.toString(16)}) as the first event, ` +
          `got 0x${firstCode.toString(16)}`,
      );
    }
    const declaredSizes = parseEventPayloads(reader);
    hasCheatCodeData = declaredSizes.has(EventCode.CheatCode);
    hasSaveData = declaredSizes.has(EventCode.SaveData);
    hasRomPatchData = declaredSizes.has(EventCode.RomPatch);
    hasPauseData = isSmash64 && declaredSizes.has(EventCode.PauseFrame);
    hasRemixSettings = isSmash64 && declaredSizes.has(EventCode.RemixSettings);
    hasItemHolderData =
      isSmash64 &&
      (declaredSizes.get(EventCode.ItemUpdate) ?? 0) >=
        ITEM_UPDATE_SIZE_FAMILY_V7;

    const skipUnknownEvent = (code: number): void => {
      const size = declaredSizes.get(code);
      if (size === undefined) {
        throw new ReplayParseError(
          `unrecognized event code 0x${code.toString(16)} with no declared size in EventPayloads`,
        );
      }
      reader.skip(size);
    };

    const isKnownSaveKind = (kind: number): boolean =>
      kind >= SaveDataKind.Eeprom && kind <= SaveDataKind.ControllerPak4;

    const isKnownRemixKind = (kind: number): boolean =>
      kind === RemixSettingsKind.Toggles ||
      kind === RemixSettingsKind.CssDebugMenu ||
      kind === RemixSettingsKind.ModeGlobals;

    const hasZeroSavePadding = (
      data: Uint8Array,
      validLen: number,
    ): boolean => {
      for (let i = validLen; i < SAVE_DATA_CHUNK_BYTES; i++) {
        if (data[i] !== 0) return false;
      }
      return true;
    };

    const hasZeroRemixPadding = (
      data: readonly number[],
      validLen: number,
    ): boolean => {
      for (let i = validLen; i < REMIX_SETTINGS_CHUNK_ELEMENTS; i++) {
        if (data[i] !== 0) return false;
      }
      return true;
    };

    while (reader.hasMore()) {
      const code = reader.readU8();
      if (code !== EventCode.SaveData) {
        finalizeActiveSaveRun();
      }
      if (code !== EventCode.RemixSettings) {
        finalizeActiveRemixRun();
      }
      switch (code) {
        case EventCode.MatchStart:
          matchStart = readKnownPayload(
            reader,
            requireDeclaredSize(
              declaredSizes,
              EventCode.MatchStart,
              "MatchStart",
            ),
            parseMatchStart,
          );
          break;
        case EventCode.SessionSettings: {
          const sessionSettingsSize = requireDeclaredSize(
            declaredSizes,
            EventCode.SessionSettings,
            "SessionSettings",
          );
          sessionSettings = readKnownPayload(reader, sessionSettingsSize, (r) =>
            parseSessionSettings(r, hasSaveData, sessionSettingsSize),
          );
          break;
        }
        case EventCode.CheatCode: {
          const cheat = readKnownPayload(
            reader,
            requireDeclaredSize(
              declaredSizes,
              EventCode.CheatCode,
              "CheatCode",
            ),
            parseCheatCode,
          );
          cheatCodes.push(cheat);
          break;
        }
        case EventCode.SaveData: {
          const chunk = readKnownPayload(
            reader,
            requireDeclaredSize(declaredSizes, EventCode.SaveData, "SaveData"),
            parseSaveDataChunk,
          );
          if (!isKnownSaveKind(chunk.kind)) {
            finalizeActiveSaveRun();
            break;
          }
          const key = `${chunk.frame}:${chunk.kind}`;
          if (activeSaveRun !== null && activeSaveRun.key !== key) {
            finalizeActiveSaveRun();
          }
          if (activeSaveRun === null) {
            if (seenSaveKeys.has(key)) {
              invalidSaveKinds.add(chunk.kind);
              break;
            }
            seenSaveKeys.add(key);
            const expectedChunks =
              chunk.totalSize === 0
                ? 1
                : Math.ceil(chunk.totalSize / SAVE_DATA_CHUNK_BYTES);
            const validLen =
              chunk.totalSize === 0
                ? 0
                : Math.min(SAVE_DATA_CHUNK_BYTES, chunk.totalSize);
            const valid =
              !chunk.reservedNonZero &&
              chunk.offset === 0 &&
              hasZeroSavePadding(chunk.data, validLen);
            activeSaveRun = {
              key,
              frame: chunk.frame,
              kind: chunk.kind,
              totalSize: chunk.totalSize,
              expectedChunks,
              chunks: valid
                ? [new Uint8Array(chunk.data.subarray(0, validLen))]
                : [],
              valid,
            };
            if (!valid) {
              invalidSaveKinds.add(chunk.kind);
            }
          } else {
            if (!activeSaveRun.valid) {
              break;
            }
            const expectedOffset =
              activeSaveRun.chunks.length * SAVE_DATA_CHUNK_BYTES;
            const validLen =
              chunk.totalSize === 0
                ? 0
                : Math.min(
                    SAVE_DATA_CHUNK_BYTES,
                    Math.max(0, chunk.totalSize - chunk.offset),
                  );
            const valid =
              !chunk.reservedNonZero &&
              chunk.totalSize === activeSaveRun.totalSize &&
              activeSaveRun.chunks.length < activeSaveRun.expectedChunks &&
              chunk.offset === expectedOffset &&
              hasZeroSavePadding(chunk.data, validLen);
            if (valid) {
              activeSaveRun.chunks.push(
                new Uint8Array(chunk.data.subarray(0, validLen)),
              );
            } else {
              activeSaveRun.valid = false;
              invalidSaveKinds.add(chunk.kind);
            }
          }
          break;
        }
        case EventCode.RomPatch: {
          const patch = readKnownPayload(
            reader,
            requireDeclaredSize(declaredSizes, EventCode.RomPatch, "RomPatch"),
            parseRomPatch,
          );
          romPatches.push(patch);
          break;
        }
        case EventCode.InputFrame: {
          const input = readKnownPayload(
            reader,
            requireDeclaredSize(
              declaredSizes,
              EventCode.InputFrame,
              "InputFrame",
            ),
            parseInputFrame,
          );
          entryFor(input.frame, input.port).input = input;
          break;
        }
        case EventCode.MatchEnd:
          matchEnd = readKnownPayload(
            reader,
            requireDeclaredSize(declaredSizes, EventCode.MatchEnd, "MatchEnd"),
            parseMatchEnd,
          );
          break;
        case EventCode.MatchSettings: {
          if (!isSmash64) {
            skipUnknownEvent(code);
            break;
          }
          const matchSettingsSize = requireDeclaredSize(
            declaredSizes,
            EventCode.MatchSettings,
            "MatchSettings",
          );
          matchSettings = readKnownPayload(reader, matchSettingsSize, (r) =>
            parseMatchSettings(r, matchSettingsSize),
          );
          break;
        }
        case EventCode.StateFrame: {
          if (!isSmash64) {
            skipUnknownEvent(code);
            break;
          }
          const stateFrameSize = requireDeclaredSize(
            declaredSizes,
            EventCode.StateFrame,
            "StateFrame",
          );
          const state = readKnownPayload(reader, stateFrameSize, (r) =>
            parseStateFrame(r, stateFrameSize),
          );
          entryFor(state.frame, state.port).state = state;
          break;
        }
        case EventCode.MatchResult:
          if (!isSmash64) {
            skipUnknownEvent(code);
            break;
          }
          matchResult = readKnownPayload(
            reader,
            requireDeclaredSize(
              declaredSizes,
              EventCode.MatchResult,
              "MatchResult",
            ),
            parseMatchResult,
          );
          break;
        case EventCode.ItemUpdate: {
          if (!isSmash64) {
            skipUnknownEvent(code);
            break;
          }
          const itemUpdateSize = requireDeclaredSize(
            declaredSizes,
            EventCode.ItemUpdate,
            "ItemUpdate",
          );
          const item = readKnownPayload(reader, itemUpdateSize, (r) =>
            parseItemUpdate(r, itemUpdateSize),
          );
          let items = itemsByFrame.get(item.frame);
          if (!items) {
            items = [];
            itemsByFrame.set(item.frame, items);
          }
          items.push(item);
          break;
        }
        case EventCode.StageHazardUpdate: {
          if (!isSmash64) {
            skipUnknownEvent(code);
            break;
          }
          const hazard = readKnownPayload(
            reader,
            requireDeclaredSize(
              declaredSizes,
              EventCode.StageHazardUpdate,
              "StageHazardUpdate",
            ),
            parseStageHazardUpdate,
          );
          hazardFlagsByFrame.set(hazard.frame, hazard.hazardFlags);
          break;
        }
        case EventCode.RngSeed: {
          if (!isSmash64) {
            skipUnknownEvent(code);
            break;
          }
          const rng = readKnownPayload(
            reader,
            requireDeclaredSize(declaredSizes, EventCode.RngSeed, "RngSeed"),
            parseRngSeed,
          );
          rngSeedByFrame.set(rng.frame, rng.seed);
          break;
        }
        case EventCode.PauseFrame: {
          if (!isSmash64) {
            skipUnknownEvent(code);
            break;
          }
          const pf = readKnownPayload(
            reader,
            requireDeclaredSize(
              declaredSizes,
              EventCode.PauseFrame,
              "PauseFrame",
            ),
            parsePauseFrame,
          );
          let byIndex = pauseEventsByAfterFrame.get(pf.frame);
          if (!byIndex) {
            byIndex = new Map();
            pauseEventsByAfterFrame.set(pf.frame, byIndex);
          }
          let events = byIndex.get(pf.pauseIndex);
          if (!events) {
            events = [];
            byIndex.set(pf.pauseIndex, events);
          }
          events.push(pf);
          break;
        }
        case EventCode.RemixSettings: {
          if (!isSmash64) {
            skipUnknownEvent(code);
            break;
          }
          const chunk = readKnownPayload(
            reader,
            requireDeclaredSize(
              declaredSizes,
              EventCode.RemixSettings,
              "RemixSettings",
            ),
            parseRemixSettingsChunk,
          );
          if (!isKnownRemixKind(chunk.kind)) {
            finalizeActiveRemixRun();
            break;
          }
          sawKnownRemixSettings = true;
          if (activeRemixRun !== null && activeRemixRun.kind !== chunk.kind) {
            finalizeActiveRemixRun();
          }
          if (activeRemixRun === null) {
            if (seenRemixKinds.has(chunk.kind)) {
              malformedRemixKinds.add(chunk.kind);
              assembledRemixKinds.delete(chunk.kind);
              break;
            }
            seenRemixKinds.add(chunk.kind);
            const expectedChunks =
              chunk.totalCount === 0
                ? 1
                : Math.ceil(chunk.totalCount / REMIX_SETTINGS_CHUNK_ELEMENTS);
            const validLen =
              chunk.totalCount === 0
                ? 0
                : Math.min(REMIX_SETTINGS_CHUNK_ELEMENTS, chunk.totalCount);
            const valid =
              !chunk.reservedNonZero &&
              chunk.offset === 0 &&
              hasZeroRemixPadding(chunk.data, validLen);
            activeRemixRun = {
              kind: chunk.kind,
              captureSource: chunk.captureSource,
              totalCount: chunk.totalCount,
              expectedChunks,
              chunks: valid ? [chunk.data.slice(0, validLen)] : [],
              valid,
            };
            if (!valid) {
              malformedRemixKinds.add(chunk.kind);
            }
          } else {
            if (!activeRemixRun.valid) {
              break;
            }
            const expectedOffset =
              activeRemixRun.chunks.length * REMIX_SETTINGS_CHUNK_ELEMENTS;
            const validLen =
              chunk.totalCount === 0
                ? 0
                : Math.min(
                    REMIX_SETTINGS_CHUNK_ELEMENTS,
                    Math.max(0, chunk.totalCount - chunk.offset),
                  );
            const valid =
              !chunk.reservedNonZero &&
              chunk.totalCount === activeRemixRun.totalCount &&
              chunk.captureSource === activeRemixRun.captureSource &&
              activeRemixRun.chunks.length < activeRemixRun.expectedChunks &&
              chunk.offset === expectedOffset &&
              hasZeroRemixPadding(chunk.data, validLen);
            if (valid) {
              activeRemixRun.chunks.push(chunk.data.slice(0, validLen));
            } else {
              activeRemixRun.valid = false;
              malformedRemixKinds.add(chunk.kind);
            }
          }
          break;
        }
        default:
          skipUnknownEvent(code);
          break;
      }
    }
    finalizeActiveSaveRun();
    finalizeActiveRemixRun();
  } catch (err) {
    if (err instanceof ReplayParseError) throw err;
    throw new ReplayParseError(
      `malformed event stream: ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
  }

  if (!matchStart) {
    throw new ReplayParseError("file has no MatchStart event");
  }
  if (!matchEnd) {
    throw new ReplayParseError("file has no MatchEnd event");
  }
  if (isSmash64 && !matchSettings) {
    throw new ReplayParseError(
      "file declares a recognized gameFamily but has no MatchSettings event",
    );
  }
  if (isSmash64 && !matchResult) {
    throw new ReplayParseError(
      "file declares a recognized gameFamily but has no MatchResult event",
    );
  }

  // Attach RngSeed only to frames that already exist; never let an orphan
  // RngSeed event fabricate a frame and shift frames.length.
  const frameNumbers = [
    ...new Set([
      ...frameEntries.keys(),
      ...itemsByFrame.keys(),
      ...hazardFlagsByFrame.keys(),
    ]),
  ].sort((a, b) => a - b);

  const buildFrame = (frameNumber: number): Frame => {
    const portEntries = frameEntries.get(frameNumber);
    const ports: Partial<Record<PortIndex, FramePortData>> = {};
    if (portEntries) {
      for (const [port, entry] of portEntries) {
        if (!entry.input) {
          throw new ReplayParseError(
            `frame ${frameNumber} port ${port} has a StateFrame but no InputFrame`,
          );
        }
        ports[port] = entry.state
          ? { input: entry.input, state: entry.state }
          : { input: entry.input };
      }
    }
    const items = itemsByFrame.get(frameNumber) ?? [];
    const hazardFlags = hazardFlagsByFrame.get(frameNumber) ?? 0;
    const rngSeed = rngSeedByFrame.get(frameNumber);
    return rngSeed !== undefined
      ? { frame: frameNumber, ports, items, hazardFlags, rngSeed }
      : { frame: frameNumber, ports, items, hazardFlags };
  };

  const countdownFrames: Frame[] = [];
  const frames: Frame[] = [];
  for (const frameNumber of frameNumbers) {
    const frame = buildFrame(frameNumber);
    if (frameNumber < 0) {
      countdownFrames.push(frame);
    } else {
      frames.push(frame);
    }
  }

  const pauses: PauseSpan[] = [];
  const sortedAfterFrames = [...pauseEventsByAfterFrame.keys()].sort(
    (a, b) => a - b,
  );
  for (const afterFrame of sortedAfterFrames) {
    const byIndex = pauseEventsByAfterFrame.get(afterFrame)!;
    const sortedIndices = [...byIndex.keys()].sort((a, b) => a - b);
    const pausedFrames: PausedFrame[] = [];
    let spanPausingPort: PortIndex | undefined;
    for (const pauseIndex of sortedIndices) {
      const events = byIndex.get(pauseIndex)!;
      const ports: Partial<Record<PortIndex, PauseFrame>> = {};
      for (const ev of events) {
        if (ports[ev.port] !== undefined) {
          throw new ReplayParseError(
            `duplicate PauseFrame for frame ${afterFrame} pauseIndex ${pauseIndex} port ${ev.port}`,
          );
        }
        if (spanPausingPort === undefined) {
          spanPausingPort = ev.pausingPort;
        } else if (ev.pausingPort !== spanPausingPort) {
          throw new ReplayParseError(
            `PauseFrame pausingPort changed within pause after frame ${afterFrame}: ` +
              `expected ${spanPausingPort}, got ${ev.pausingPort} at pauseIndex ${pauseIndex} port ${ev.port}`,
          );
        }
        ports[ev.port] = ev;
      }
      pausedFrames.push({
        frame: afterFrame,
        pauseIndex,
        pausingPort: spanPausingPort!,
        ports,
      });
    }
    if (pausedFrames.length > 0) {
      pauses.push({
        afterFrame,
        pausingPort: spanPausingPort!,
        frames: pausedFrames,
      });
    }
  }

  const saveData: SaveDataGroup[] = saveGroups.filter(
    (g) => !invalidSaveKinds.has(g.kind),
  );
  const malformedSaveDataKinds: readonly number[] = [...invalidSaveKinds].sort(
    (a, b) => a - b,
  );

  let remixSettings: RemixSettingsData | null = null;
  if (sawKnownRemixSettings) {
    const kind0 = assembledRemixKinds.get(RemixSettingsKind.Toggles);
    const kind1 = assembledRemixKinds.get(RemixSettingsKind.CssDebugMenu);
    const kind2 = assembledRemixKinds.get(RemixSettingsKind.ModeGlobals);
    remixSettings = {
      // Per docs/RMGR_SPEC.md §5.8, kind 0 with totalCount === 0 means "unknown"
      // (not an empty list); preserve captureSource while storing toggles: null.
      toggles: kind0 && kind0.totalCount > 0 ? kind0.values : null,
      togglesCaptureSource: kind0 ? kind0.captureSource : null,
      cssDebugMenu: kind1 ? kind1.values : null,
      cssDebugMenuCaptureSource: kind1 ? kind1.captureSource : null,
      modeGlobals: kind2 ? kind2.values : null,
      modeGlobalsCaptureSource: kind2 ? kind2.captureSource : null,
      malformedKinds: [...malformedRemixKinds].sort((a, b) => a - b),
    };
  }

  return {
    header,
    matchStart,
    sessionSettings,
    cheatCodes,
    hasCheatCodeData,
    saveData,
    hasSaveData,
    malformedSaveDataKinds,
    romPatches,
    hasRomPatchData,
    matchSettings,
    remixSettings,
    hasRemixSettings,
    frames,
    countdownFrames,
    pauses,
    hasPauseData,
    hasItemHolderData,
    matchEnd,
    matchResult,
  };
}
