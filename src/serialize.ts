import { BinaryWriter } from "./binary.js";
import { deflate } from "./compression.js";
import { fileIdToBytes } from "./fileId.js";
import {
  CLIENT_NAME_WIDTH,
  EVENT_PAYLOAD_SIZES,
  ITEM_NOT_HELD,
  FRAME_BUFFER_EMULATION_UNKNOWN,
  ITEM_UPDATE_SIZE_FAMILY_V7,
  PLUGIN_ID_WIDTH,
  SESSION_SETTINGS_SIZE_FAMILY_V7,
  EventCode,
  FORMAT_VERSION,
  GAME_FAMILY_WIDTH,
  GOOD_NAME_WIDTH,
  HEADER_SIZE,
  V6_FORMAT_VERSION,
  V7_HEADER_SIZE,
  MAGIC,
  MATCH_SETTINGS_SIZE_FAMILY_V4,
  MATCH_SETTINGS_SIZE_FAMILY_V5,
  MATCH_SETTINGS_SIZE_FAMILY_V6,
  PLAYER_NAME_WIDTH,
  REMIX_SETTINGS_CHUNK_ELEMENTS,
  ROM_PATCH_ID_WIDTH,
  ROM_PATCH_PARAM_WIDTH,
  SAVE_DATA_CHUNK_BYTES,
  SMASH_64_FAMILY,
  SMASH_64_FAMILY_VERSION,
  RemixSettingsKind,
  SaveDataKind,
  SaveSource,
  gameEndReasonToWire,
  handicapModeToWire,
  slotTypeToWire,
} from "./constants.js";
import type {
  CheatCode,
  ItemUpdate,
  MatchEnd,
  MatchResult,
  MatchSettings,
  MatchStart,
  PauseFrame,
  PauseSpan,
  PortIndex,
  RemixSettingsData,
  RomPatch,
  SaveDataGroup,
  SerializableReplay,
  SessionSettings,
  StateFrame,
} from "./types.js";

const PORT_ORDER: readonly PortIndex[] = [0, 1, 2, 3];
const MIN_I32 = -0x8000_0000;
const MAX_I32 = 0x7fff_ffff;
const MAX_U8 = 0xff;
const MAX_U16 = 0xffff;
const MAX_U32 = 0xffff_ffff;
const MAX_U64 = 0xffff_ffff_ffff_ffffn;

function isValidPort(value: number): value is PortIndex {
  return Number.isInteger(value) && value >= 0 && value <= 3;
}

function isValidI32(value: number): boolean {
  return Number.isInteger(value) && value >= MIN_I32 && value <= MAX_I32;
}

function isValidNonNegativeI32(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= MAX_I32;
}

function isValidU8(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= MAX_U8;
}

function isValidU16(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= MAX_U16;
}

function isValidU32(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= MAX_U32;
}

interface EventPayloadsOptions {
  readonly isSmash64: boolean;
  readonly familyVersion: number;
  readonly includeSessionSettings: boolean;
  readonly extendedSessionSettings: boolean;
  readonly includeCheatCode: boolean;
  readonly includeSaveData: boolean;
  readonly includeRomPatch: boolean;
}

/** Declares each event's payload size (`docs/RMGR_SPEC.md` §5.0). */
function writeEventPayloads(
  w: BinaryWriter,
  options: EventPayloadsOptions,
): void {
  const entries: Array<readonly [EventCode, number]> = [
    [EventCode.MatchStart, EVENT_PAYLOAD_SIZES[EventCode.MatchStart]],
    [EventCode.InputFrame, EVENT_PAYLOAD_SIZES[EventCode.InputFrame]],
    [EventCode.MatchEnd, EVENT_PAYLOAD_SIZES[EventCode.MatchEnd]],
  ];
  if (options.includeSessionSettings) {
    entries.push([
      EventCode.SessionSettings,
      options.extendedSessionSettings
        ? SESSION_SETTINGS_SIZE_FAMILY_V7
        : EVENT_PAYLOAD_SIZES[EventCode.SessionSettings],
    ]);
  }
  if (options.includeCheatCode) {
    entries.push([
      EventCode.CheatCode,
      EVENT_PAYLOAD_SIZES[EventCode.CheatCode],
    ]);
  }
  if (options.includeSaveData) {
    entries.push([EventCode.SaveData, EVENT_PAYLOAD_SIZES[EventCode.SaveData]]);
  }
  if (options.includeRomPatch) {
    entries.push([EventCode.RomPatch, EVENT_PAYLOAD_SIZES[EventCode.RomPatch]]);
  }
  if (options.isSmash64) {
    entries.push(
      [EventCode.StateFrame, EVENT_PAYLOAD_SIZES[EventCode.StateFrame]],
      [
        EventCode.ItemUpdate,
        options.familyVersion >= 7
          ? ITEM_UPDATE_SIZE_FAMILY_V7
          : EVENT_PAYLOAD_SIZES[EventCode.ItemUpdate],
      ],
      [
        EventCode.StageHazardUpdate,
        EVENT_PAYLOAD_SIZES[EventCode.StageHazardUpdate],
      ],
      [
        EventCode.MatchSettings,
        options.familyVersion >= 6
          ? MATCH_SETTINGS_SIZE_FAMILY_V6
          : options.familyVersion >= 5
            ? MATCH_SETTINGS_SIZE_FAMILY_V5
            : MATCH_SETTINGS_SIZE_FAMILY_V4,
      ],
      [EventCode.MatchResult, EVENT_PAYLOAD_SIZES[EventCode.MatchResult]],
      [EventCode.RngSeed, EVENT_PAYLOAD_SIZES[EventCode.RngSeed]],
    );
    if (options.familyVersion >= 4) {
      entries.push([
        EventCode.PauseFrame,
        EVENT_PAYLOAD_SIZES[EventCode.PauseFrame],
      ]);
    }
    if (options.familyVersion >= 5) {
      entries.push([
        EventCode.RemixSettings,
        EVENT_PAYLOAD_SIZES[EventCode.RemixSettings],
      ]);
    }
  }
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

function hasPluginFields(settings: SessionSettings | null): boolean {
  return (
    settings !== null &&
    (settings.gfxPlugin !== undefined ||
      settings.rspPlugin !== undefined ||
      settings.frameBufferEmulation !== undefined)
  );
}

function checkPluginId(name: string, value: string | undefined): string {
  const id = value ?? "";
  // NUL would end the name early on read. A name longer than 32 UTF-8 bytes
  // is cut at a character boundary by writeFixedString, as the C++ writer does.
  if (id.includes("\0")) {
    throw new Error(
      `invalid SessionSettings.${name} (${JSON.stringify(id)}): must not contain NUL`,
    );
  }
  return id;
}

function writeSessionSettings(
  w: BinaryWriter,
  settings: SessionSettings,
  extended: boolean,
): void {
  const gfxPlugin = extended
    ? checkPluginId("gfxPlugin", settings.gfxPlugin)
    : "";
  const rspPlugin = extended
    ? checkPluginId("rspPlugin", settings.rspPlugin)
    : "";
  const frameBufferEmulation =
    settings.frameBufferEmulation ?? FRAME_BUFFER_EMULATION_UNKNOWN;
  if (extended && !isValidU8(frameBufferEmulation)) {
    throw new Error(
      `invalid SessionSettings.frameBufferEmulation (${frameBufferEmulation}): must be an integer in 0..${MAX_U8}`,
    );
  }
  if (!extended && hasPluginFields(settings)) {
    throw new Error(
      "SessionSettings plugin fields cannot be written below familyVersion 7",
    );
  }
  if (!isValidU32(settings.countPerOp)) {
    throw new Error(
      `invalid SessionSettings.countPerOp (${settings.countPerOp}): must be an integer in 0..${MAX_U32}`,
    );
  }
  if (!isValidU32(settings.countPerOpDenomPot)) {
    throw new Error(
      `invalid SessionSettings.countPerOpDenomPot (${settings.countPerOpDenomPot}): must be an integer in 0..${MAX_U32}`,
    );
  }
  if (!isValidI32(settings.siDmaDuration)) {
    throw new Error(
      `invalid SessionSettings.siDmaDuration (${settings.siDmaDuration}): must be an integer in ${MIN_I32}..${MAX_I32}`,
    );
  }
  if (!isValidU8(settings.saveType)) {
    throw new Error(
      `invalid SessionSettings.saveType (${settings.saveType}): must be an integer in 0..${MAX_U8}`,
    );
  }
  if (settings.saveSource !== undefined && !isValidU8(settings.saveSource)) {
    throw new Error(
      `invalid SessionSettings.saveSource (${settings.saveSource}): must be an integer in 0..${MAX_U8}`,
    );
  }

  const byte0F =
    settings.legacySaveLoadingDisabled !== undefined
      ? settings.legacySaveLoadingDisabled
        ? 1
        : 0
      : (settings.saveSource ?? SaveSource.Own);

  w.writeU8(EventCode.SessionSettings);
  w.writeU32(settings.countPerOp);
  w.writeU32(settings.countPerOpDenomPot);
  w.writeI32(settings.siDmaDuration);
  w.writeU8(settings.expansionPak ? 1 : 0);
  w.writeU8(settings.saveType);
  w.writeU8(settings.randomizeInterrupt ? 1 : 0);
  w.writeU8(byte0F);
  if (extended) {
    w.writeFixedString(gfxPlugin, PLUGIN_ID_WIDTH);
    w.writeFixedString(rspPlugin, PLUGIN_ID_WIDTH);
    w.writeU8(frameBufferEmulation);
  }
}

function writeCheatCode(w: BinaryWriter, cheat: CheatCode): void {
  if (!isValidI32(cheat.frame)) {
    throw new Error(
      `invalid CheatCode.frame (${cheat.frame}): must be an integer in ${MIN_I32}..${MAX_I32}`,
    );
  }
  if (!isValidU16(cheat.cheatIndex)) {
    throw new Error(
      `invalid CheatCode.cheatIndex (${cheat.cheatIndex}): must be an integer in 0..${MAX_U16}`,
    );
  }
  if (!isValidU32(cheat.address)) {
    throw new Error(
      `invalid CheatCode.address (${cheat.address}): must be an integer in 0..${MAX_U32}`,
    );
  }
  if (!isValidU32(cheat.value)) {
    throw new Error(
      `invalid CheatCode.value (${cheat.value}): must be an integer in 0..${MAX_U32}`,
    );
  }
  w.writeU8(EventCode.CheatCode);
  w.writeI32(cheat.frame);
  w.writeU16(cheat.cheatIndex);
  w.writeU32(cheat.address);
  w.writeU32(cheat.value);
}

function writeSaveDataGroup(w: BinaryWriter, group: SaveDataGroup): void {
  if (!isValidI32(group.frame)) {
    throw new Error(
      `invalid SaveDataGroup.frame (${group.frame}): must be an integer in ${MIN_I32}..${MAX_I32}`,
    );
  }
  if (
    !Number.isInteger(group.kind) ||
    group.kind < SaveDataKind.Eeprom ||
    group.kind > SaveDataKind.ControllerPak4
  ) {
    throw new Error(
      `invalid SaveDataGroup.kind (${group.kind}): must be an integer in ${SaveDataKind.Eeprom}..${SaveDataKind.ControllerPak4}`,
    );
  }
  const totalSize = group.data.byteLength;
  if (totalSize === 0) {
    w.writeU8(EventCode.SaveData);
    w.writeI32(group.frame);
    w.writeU8(group.kind);
    w.writeU8(0);
    w.writeU8(0);
    w.writeU8(0);
    w.writeU32(0);
    w.writeU32(0);
    w.writeBytes(new Uint8Array(SAVE_DATA_CHUNK_BYTES));
    return;
  }
  for (let offset = 0; offset < totalSize; offset += SAVE_DATA_CHUNK_BYTES) {
    const chunk = new Uint8Array(SAVE_DATA_CHUNK_BYTES);
    const slice = group.data.subarray(
      offset,
      Math.min(totalSize, offset + SAVE_DATA_CHUNK_BYTES),
    );
    chunk.set(slice);
    w.writeU8(EventCode.SaveData);
    w.writeI32(group.frame);
    w.writeU8(group.kind);
    w.writeU8(0);
    w.writeU8(0);
    w.writeU8(0);
    w.writeU32(totalSize);
    w.writeU32(offset);
    w.writeBytes(chunk);
  }
}

const utf8Encoder = new TextEncoder();

function writeRomPatch(w: BinaryWriter, patch: RomPatch): void {
  if (!isValidU8(patch.kind)) {
    throw new Error(
      `invalid RomPatch.kind (${patch.kind}): must be an integer in 0..${MAX_U8}`,
    );
  }
  if (!isValidU8(patch.fixNumber)) {
    throw new Error(
      `invalid RomPatch.fixNumber (${patch.fixNumber}): must be an integer in 0..${MAX_U8}`,
    );
  }
  if (typeof patch.hash !== "bigint") {
    throw new TypeError(
      `invalid RomPatch.hash (${String(patch.hash)}): expected a bigint in 0n..${MAX_U64}n`,
    );
  }
  if (patch.hash < 0n || patch.hash > MAX_U64) {
    throw new RangeError(
      `invalid RomPatch.hash (${patch.hash}): must be a bigint in 0n..${MAX_U64}n`,
    );
  }
  if (typeof patch.id !== "string") {
    throw new TypeError(
      `invalid RomPatch.id (${String(patch.id)}): expected a string`,
    );
  }
  if (patch.id.includes("\0")) {
    throw new Error(
      `invalid RomPatch.id (${JSON.stringify(patch.id)}): must not contain NUL`,
    );
  }
  const idBytes = utf8Encoder.encode(patch.id).byteLength;
  if (idBytes > ROM_PATCH_ID_WIDTH) {
    throw new Error(
      `invalid RomPatch.id (${JSON.stringify(patch.id)}): ${idBytes} UTF-8 bytes exceeds ${ROM_PATCH_ID_WIDTH}-byte limit`,
    );
  }
  if (typeof patch.param !== "string") {
    throw new TypeError(
      `invalid RomPatch.param (${String(patch.param)}): expected a string`,
    );
  }
  if (patch.param.includes("\0")) {
    throw new Error(
      `invalid RomPatch.param (${JSON.stringify(patch.param)}): must not contain NUL`,
    );
  }
  const paramBytes = utf8Encoder.encode(patch.param).byteLength;
  if (paramBytes > ROM_PATCH_PARAM_WIDTH) {
    throw new Error(
      `invalid RomPatch.param: ${paramBytes} UTF-8 bytes exceeds ${ROM_PATCH_PARAM_WIDTH}-byte limit`,
    );
  }

  w.writeU8(EventCode.RomPatch);
  w.writeU8(patch.kind);
  w.writeU8(patch.fixNumber);
  w.writeU8(0);
  w.writeU8(0);
  w.writeBigU64(patch.hash);
  w.writeFixedString(patch.id, ROM_PATCH_ID_WIDTH);
  w.writeFixedString(patch.param, ROM_PATCH_PARAM_WIDTH);
}

function writeRemixSettingsKind(
  w: BinaryWriter,
  kind: number,
  captureSource: number,
  values: readonly number[],
): void {
  if (!isValidU8(captureSource)) {
    throw new Error(
      `invalid RemixSettings captureSource (${captureSource}) for kind ${kind}: must be an integer in 0..${MAX_U8}`,
    );
  }
  const totalCount = values.length;
  if (totalCount === 0) {
    w.writeU8(EventCode.RemixSettings);
    w.writeU8(kind);
    w.writeU8(captureSource);
    w.writeU8(0);
    w.writeU8(0);
    w.writeU32(0);
    w.writeU32(0);
    for (let i = 0; i < REMIX_SETTINGS_CHUNK_ELEMENTS; i++) {
      w.writeU32(0);
    }
    return;
  }
  for (
    let offset = 0;
    offset < totalCount;
    offset += REMIX_SETTINGS_CHUNK_ELEMENTS
  ) {
    w.writeU8(EventCode.RemixSettings);
    w.writeU8(kind);
    w.writeU8(captureSource);
    w.writeU8(0);
    w.writeU8(0);
    w.writeU32(totalCount);
    w.writeU32(offset);
    for (let i = 0; i < REMIX_SETTINGS_CHUNK_ELEMENTS; i++) {
      const idx = offset + i;
      if (idx < totalCount) {
        const val = values[idx]!;
        if (!isValidU32(val)) {
          throw new Error(
            `invalid RemixSettings value (${val}) at kind ${kind} index ${idx}: must be an integer in 0..${MAX_U32}`,
          );
        }
        w.writeU32(val);
      } else {
        w.writeU32(0);
      }
    }
  }
}

function writeRemixSettings(w: BinaryWriter, rs: RemixSettingsData): void {
  const malformed = new Set(rs.malformedKinds);
  if (
    malformed.has(RemixSettingsKind.CssDebugMenu) ||
    malformed.has(RemixSettingsKind.ModeGlobals)
  ) {
    const blocked = [
      ...(malformed.has(RemixSettingsKind.CssDebugMenu) ? [1] : []),
      ...(malformed.has(RemixSettingsKind.ModeGlobals) ? [2] : []),
    ];
    throw new Error(
      `refusing to serialize RemixSettings with malformed kind(s) [${blocked.join(", ")}]: ` +
        `kind 1 and kind 2 have no on-wire invalid marker and cannot be silently dropped`,
    );
  }

  // Emit kinds 0, 1, 2 in that order directly after MatchSettings (§5.8).
  if (malformed.has(RemixSettingsKind.Toggles)) {
    // Emit kind 0 as totalCount = 0 (1 all-zero chunk — the spec's invalid marker).
    writeRemixSettingsKind(
      w,
      RemixSettingsKind.Toggles,
      rs.togglesCaptureSource ?? 0,
      [],
    );
  } else if (rs.toggles !== null) {
    writeRemixSettingsKind(
      w,
      RemixSettingsKind.Toggles,
      rs.togglesCaptureSource ?? 0,
      rs.toggles,
    );
  } else if (rs.togglesCaptureSource !== null) {
    // Preserve explicit kind 0 totalCount == 0 ("unknown") with its captureSource.
    writeRemixSettingsKind(
      w,
      RemixSettingsKind.Toggles,
      rs.togglesCaptureSource,
      [],
    );
  }
  if (rs.cssDebugMenu !== null) {
    writeRemixSettingsKind(
      w,
      RemixSettingsKind.CssDebugMenu,
      rs.cssDebugMenuCaptureSource ?? 0,
      rs.cssDebugMenu,
    );
  }
  if (rs.modeGlobals !== null) {
    writeRemixSettingsKind(
      w,
      RemixSettingsKind.ModeGlobals,
      rs.modeGlobalsCaptureSource ?? 0,
      rs.modeGlobals,
    );
  }
}

/**
 * Writes `MatchSettings` for `smash64` family v3/v4 (87 bytes) or v5 (99 bytes)
 * (`docs/RMGR_SPEC.md` §3.2, §5.1). Any omitted optional fields (for example
 * when re-saving a legacy v5 or family v1-v2 replay, or a vanilla ROM with no
 * Smash Remix toggles) are zero-filled per spec §3.2. Values are written as
 * given: re-saving a parsed pre-v2 file keeps its (wrong) `teamColor` and
 * writes a missing `teamAttack` as off.
 */
function writeMatchSettings(
  w: BinaryWriter,
  settings: MatchSettings,
  includeV5Fields: boolean,
  includeV6Fields: boolean,
): void {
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
  if (includeV5Fields) {
    const sceneFrameCounter = settings.sceneFrameCounter ?? 0;
    if (!isValidU32(sceneFrameCounter)) {
      throw new Error(
        `invalid MatchSettings.sceneFrameCounter (${sceneFrameCounter}): must be an integer in 0..${MAX_U32}`,
      );
    }
    const itemToggles = settings.itemToggles ?? 0n;
    if (typeof itemToggles !== "bigint") {
      throw new TypeError(
        `invalid MatchSettings.itemToggles (${String(itemToggles)}): expected a bigint in 0n..${MAX_U64}n`,
      );
    }
    if (itemToggles < 0n || itemToggles > MAX_U64) {
      throw new RangeError(
        `invalid MatchSettings.itemToggles (${itemToggles}): must be a bigint in 0n..${MAX_U64}n`,
      );
    }
    w.writeU32(sceneFrameCounter);
    w.writeBigU64(itemToggles);
  }
  if (includeV6Fields) {
    const backupErrorFlags = settings.backupErrorFlags ?? 0;
    if (
      !Number.isInteger(backupErrorFlags) ||
      backupErrorFlags < 0 ||
      backupErrorFlags > 0xff
    ) {
      throw new RangeError(
        `invalid MatchSettings.backupErrorFlags (${backupErrorFlags}): must be an integer in 0..255`,
      );
    }
    w.writeU8(backupErrorFlags);
  }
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

function writeItemUpdate(
  w: BinaryWriter,
  item: ItemUpdate,
  withHolderPort: boolean,
): void {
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
  if (withHolderPort) {
    const holderPort = item.holderPort ?? ITEM_NOT_HELD;
    if (!isValidHolderPort(holderPort)) {
      throw new Error(
        `invalid ItemUpdate.holderPort (${holderPort}): must be 0-3 or ${ITEM_NOT_HELD} (not held)`,
      );
    }
    w.writeU8(holderPort);
  }
}

function isValidHolderPort(value: number): boolean {
  return (
    Number.isInteger(value) &&
    ((value >= 0 && value <= 3) || value === ITEM_NOT_HELD)
  );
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
 * Serializes a replay to a complete format version 7 `.rmgr` file buffer in
 * one pass (version 6 when `fileId` is `null`; see
 * `SerializableReplay.fileId`). Async because the event stream is
 * zlib-compressed (`docs/RMGR_SPEC.md` §3.4) and compression goes through the
 * async Web Streams API - see `compression.ts`.
 *
 * Pass `gameFamily: "smash64"` (see `SMASH_64_FAMILY`) with `matchSettings`/
 * `matchResult` to write a `smash64` family file:
 * - `familyVersion` is written as `SMASH_64_FAMILY_VERSION` (`7`: raw input
 *   like 6, the 100-byte `MatchSettings`, and a 34-byte `ItemUpdate` with a
 *   trailing `holderPort`, and the 81-byte `SessionSettings`) when any item
 *   sets `holderPort`, `hasItemHolderData` is `true`, or a `SessionSettings`
 *   plugin field is set. This requires `inputKind: "raw"` and every item
 *   setting `holderPort` (0-3 or 0xFF), else it throws naming the cause, so a
 *   pre-v7 replay cannot be upgraded by adding v7 data. `hasRemixSettings`/
 *   `hasPauseData: false` with this data also throws;
 * - `6` (raw controller input, writing the 100-byte `MatchSettings`) when
 *   `inputKind` is `"raw"` or `matchSettings.backupErrorFlags` is set. With
 *   `inputKind: "raw"` an unset `backupErrorFlags` is written as `0` (unknown
 *   is not representable). `inputKind: "processed"` with `backupErrorFlags`
 *   set throws; with `inputKind` omitted only `backupErrorFlags` decides, so
 *   re-saving a parsed v6 replay should forward
 *   `inputKind: header.familyVersion >= 6 ? "raw" : undefined`
 *   (required for version 7);
 * - `5` (declaring `PauseFrame` `0x0D` and `RemixSettings` `0x0F`, and
 *   writing the 99-byte `MatchSettings`) when the replay carries v5 data (`hasRemixSettings:
 *   true`, non-null `remixSettings`, `matchSettings.sceneFrameCounter`, or
 *   `matchSettings.itemToggles`);
 * - `4` (declaring `PauseFrame` `0x0D` and writing the 87-byte
 *   `MatchSettings`) when no v5 data is present but v4 data (`hasPauseData:
 *   true`, non-empty `countdownFrames` or `pauses`, or `matchEnd.finalFrame
 *   < 0`) is present;
 * - `3` (without declaring `0x0D` or `0x0F`) otherwise so re-serializing a v3
 *   file preserves v3 semantics.
 * Core optional events (`sessionSettings`, `cheatCodes`/`hasCheatCodeData`,
 * `saveData`/`hasSaveData`) are declared and emitted immediately after
 * `MatchStart` when present, for both `smash64` and core-only files. Per
 * `docs/RMGR_SPEC.md` §4.4, non-legacy `sessionSettings` (when
 * `legacySaveLoadingDisabled` is omitted) always declares `SaveData` (`0x0E`)
 * even with zero `SaveData` events and defaults an omitted `saveSource` to
 * `SaveSource.Own` (`0`). Passing `remixSettings` whose `malformedKinds`
 * contains `1` or `2` throws rather than silently dropping those kinds;
 * `malformedKinds` containing `0` emits `kind 0` as `totalCount = 0`.
 * `sessionSettings` is 16 bytes, except 81 bytes (appended `gfxPlugin`,
 * `rspPlugin`, `frameBufferEmulation`, written as `""`/`""`/`0xFF` when
 * unset) in a `familyVersion` 7 file. Setting any of those three fields
 * therefore makes a `smash64` file version 7 (with all that implies), and
 * makes a core-only file's event 81 bytes. A plugin name is UTF-8, cut at 32
 * bytes on a character boundary if longer; a name with NUL throws.
 * Omit `gameFamily`, `matchSettings`, and `matchResult` (or pass
 * `gameFamily: ""`) to write a core-only (game-agnostic) file - in that case
 * `familyVersion` is written as `0`, and every frame's `state`/`items`/
 * `hazardFlags` (plus `countdownFrames`/`pauses`/`remixSettings`) are ignored
 * (only `input` and core events are written).
 *
 * Omitted optional fields on `MatchSettings`, `StateFrame`, or `ItemUpdate`
 * (for example when re-saving a legacy container-version-5 schema-1/2 replay;
 * the writer emits container version 7, or 6 with `fileId: null`, which is
 * unrelated to `familyVersion`) are zero-filled per `docs/RMGR_SPEC.md`
 * §3.2/§5.2. Note that re-saving such a file permanently loses the
 * distinction between "absent" and "0".
 *
 * `replay.frames` does not need to be pre-sorted — this function sorts by
 * frame number before writing.
 *
 * @throws {Error} if `gameFamily` is neither `""` nor `SMASH_64_FAMILY`, or
 *   if `gameFamily` is `SMASH_64_FAMILY` without `matchSettings`/`matchResult`
 *   (or vice versa), or if `inputKind` is `"processed"` while
 *   `matchSettings.backupErrorFlags` is set (or `inputKind` is not `"raw"`/
 *   `"processed"`).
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

  const hasCheats =
    replay.cheatCodes !== undefined && replay.cheatCodes.length > 0;
  if (replay.hasCheatCodeData === false && hasCheats) {
    throw new Error(
      "cannot set hasCheatCodeData to false when cheatCodes is non-empty",
    );
  }
  const includeCheatCode = replay.hasCheatCodeData === true || hasCheats;

  const hasSaveDataGroups =
    replay.saveData !== undefined && replay.saveData.length > 0;
  if (replay.hasSaveData === false && hasSaveDataGroups) {
    throw new Error(
      "cannot set hasSaveData to false when saveData is non-empty",
    );
  }

  const sessionSettings = replay.sessionSettings ?? null;
  const isLegacySessionSettings =
    sessionSettings !== null &&
    sessionSettings.legacySaveLoadingDisabled !== undefined;
  if (
    sessionSettings !== null &&
    sessionSettings.saveSource !== undefined &&
    sessionSettings.legacySaveLoadingDisabled !== undefined
  ) {
    throw new Error(
      "SessionSettings cannot specify both saveSource and legacySaveLoadingDisabled",
    );
  }
  if (
    isLegacySessionSettings &&
    (replay.hasSaveData === true || hasSaveDataGroups)
  ) {
    throw new Error(
      "SessionSettings.legacySaveLoadingDisabled cannot be combined with SaveData (0x0E) — use saveSource instead",
    );
  }
  if (
    sessionSettings !== null &&
    !isLegacySessionSettings &&
    replay.hasSaveData === false
  ) {
    throw new Error(
      "cannot set hasSaveData to false when writing non-legacy SessionSettings (docs/RMGR_SPEC.md §4.4 requires declaring 0x0E for saveSource)",
    );
  }
  // Per docs/RMGR_SPEC.md §4.4, any writer that writes `saveSource` (including
  // non-legacy SessionSettings defaulting to SaveSource.Own) must declare 0x0E
  // in EventPayloads, even when zero SaveData events are emitted.
  const includeSaveData =
    replay.hasSaveData === true ||
    hasSaveDataGroups ||
    (sessionSettings !== null && !isLegacySessionSettings);

  const hasRomPatches =
    replay.romPatches !== undefined && replay.romPatches.length > 0;
  if (replay.hasRomPatchData === false && hasRomPatches) {
    throw new Error(
      "cannot set hasRomPatchData to false when romPatches is non-empty",
    );
  }
  const includeRomPatch = replay.hasRomPatchData === true || hasRomPatches;

  const hasRemixSettingsObj =
    replay.remixSettings !== undefined && replay.remixSettings !== null;
  if (
    isSmash64 &&
    replay.inputKind !== undefined &&
    replay.inputKind !== "raw" &&
    replay.inputKind !== "processed"
  ) {
    throw new Error(
      `invalid inputKind (${String(replay.inputKind)}): must be "raw" or "processed"`,
    );
  }
  if (
    isSmash64 &&
    replay.inputKind === "processed" &&
    replay.matchSettings?.backupErrorFlags !== undefined
  ) {
    throw new Error(
      'inputKind "processed" conflicts with matchSettings.backupErrorFlags: that byte exists only in raw-input (familyVersion 6) files',
    );
  }
  const allItems = isSmash64
    ? [...(replay.countdownFrames ?? []), ...replay.frames].flatMap(
        (f) => f.items ?? [],
      )
    : [];
  const hasHolderPortItem = allItems.some(
    (item) => item.holderPort !== undefined,
  );
  // What asks for familyVersion 7, named for the error messages.
  const v7Trigger = !isSmash64
    ? null
    : hasHolderPortItem
      ? "ItemUpdate.holderPort"
      : hasPluginFields(sessionSettings)
        ? "SessionSettings gfxPlugin/rspPlugin/frameBufferEmulation"
        : replay.hasItemHolderData === true
          ? "hasItemHolderData: true"
          : null;
  if (
    isSmash64 &&
    replay.hasItemHolderData === false &&
    (hasHolderPortItem || hasPluginFields(sessionSettings))
  ) {
    throw new Error(
      `cannot set hasItemHolderData to false when v7 data is present (${v7Trigger})`,
    );
  }
  const hasV7Data = v7Trigger !== null;
  if (hasV7Data && replay.inputKind !== "raw") {
    throw new Error(
      `${v7Trigger} requires familyVersion 7, which holds raw input: pass inputKind "raw" (only for input that really is raw; a replay parsed from a file before familyVersion 7 holds processed input and cannot be upgraded by adding v7 data)`,
    );
  }
  if (hasV7Data) {
    const missing = allItems.findIndex((item) => item.holderPort === undefined);
    if (missing !== -1) {
      throw new Error(
        `familyVersion 7 requires every ItemUpdate to set holderPort (0-3, or ${ITEM_NOT_HELD} for not held); item ${missing} has none, as items from a file before familyVersion 7 do`,
      );
    }
  }
  // familyVersion 7 is raw like 6 (and carries everything v6 does).
  const hasV6Data =
    isSmash64 &&
    (hasV7Data ||
      replay.inputKind === "raw" ||
      replay.matchSettings?.backupErrorFlags !== undefined);
  const hasV5MatchSettings =
    replay.matchSettings?.sceneFrameCounter !== undefined ||
    replay.matchSettings?.itemToggles !== undefined ||
    hasV6Data;
  if (
    isSmash64 &&
    replay.hasRemixSettings === false &&
    (hasRemixSettingsObj || hasV5MatchSettings)
  ) {
    throw new Error(
      "cannot set hasRemixSettings to false when v5+ data (remixSettings, sceneFrameCounter, itemToggles, backupErrorFlags, holderPort, plugin fields, or inputKind 'raw') is present",
    );
  }

  const hasV5Data =
    isSmash64 &&
    (replay.hasRemixSettings === true ||
      hasRemixSettingsObj ||
      hasV5MatchSettings);

  if (
    isSmash64 &&
    replay.hasPauseData === false &&
    (hasCountdown || hasPauses || isPreGoAbort || hasV5Data)
  ) {
    throw new Error(
      "cannot set hasPauseData to false when v4/v5 data (countdownFrames, pauses, finalFrame < 0, or v5 fields) is present",
    );
  }

  const hasV4Data =
    isSmash64 &&
    (hasV5Data ||
      replay.hasPauseData === true ||
      hasCountdown ||
      hasPauses ||
      isPreGoAbort);

  const familyVersion = !isSmash64
    ? 0
    : hasV7Data
      ? SMASH_64_FAMILY_VERSION
      : hasV6Data
        ? 6
        : hasV5Data
          ? 5
          : hasV4Data
            ? 4
            : 3;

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

  // 81-byte SessionSettings: always in a smash64 familyVersion 7 file (as the
  // C++ writer does, defaulting the plugin fields to "" and 0xFF), and in a
  // core-only file only when a plugin field is set (parsed 81-byte events
  // always carry all three).
  const extendedSessionSettings =
    sessionSettings !== null &&
    (isSmash64 ? familyVersion >= 7 : hasPluginFields(sessionSettings));

  // string -> v7 with that id; null -> v6 (no id).
  const fileIdBytes =
    replay.fileId === null ? null : fileIdToBytes(replay.fileId);

  const eventStream = new BinaryWriter();

  writeEventPayloads(eventStream, {
    isSmash64,
    familyVersion,
    includeSessionSettings: sessionSettings !== null,
    extendedSessionSettings,
    includeCheatCode,
    includeSaveData,
    includeRomPatch,
  });
  writeMatchStart(eventStream, replay.matchStart);
  if (sessionSettings !== null) {
    writeSessionSettings(eventStream, sessionSettings, extendedSessionSettings);
  }
  for (const cheat of replay.cheatCodes ?? []) {
    writeCheatCode(eventStream, cheat);
  }
  for (const group of replay.saveData ?? []) {
    writeSaveDataGroup(eventStream, group);
  }
  for (const patch of replay.romPatches ?? []) {
    writeRomPatch(eventStream, patch);
  }
  if (isSmash64 && replay.matchSettings) {
    writeMatchSettings(
      eventStream,
      replay.matchSettings,
      familyVersion >= 5,
      familyVersion >= 6,
    );
  }
  if (isSmash64 && replay.remixSettings) {
    writeRemixSettings(eventStream, replay.remixSettings);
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
        writeItemUpdate(eventStream, item, familyVersion >= 7);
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
  header.writeU8(fileIdBytes ? FORMAT_VERSION : V6_FORMAT_VERSION);
  header.writeU16(familyVersion);
  header.writeU8(0); // reserved
  header.writeFixedString(gameFamily, GAME_FAMILY_WIDTH);
  header.writeFixedString(replay.goodName, GOOD_NAME_WIDTH);
  header.writeFixedString(replay.clientName ?? "", CLIENT_NAME_WIDTH);
  header.writeU64(replay.recordedAtEpochMillis);
  header.writeU32(eventBytes.byteLength);
  header.writeU32(compressed.byteLength);
  if (fileIdBytes) {
    header.writeBytes(fileIdBytes);
  }
  const headerBytes = header.toUint8Array();
  const expectedHeaderSize = fileIdBytes ? V7_HEADER_SIZE : HEADER_SIZE;
  if (headerBytes.byteLength !== expectedHeaderSize) {
    throw new Error(
      `internal error: wrote a ${headerBytes.byteLength}-byte header, expected ${expectedHeaderSize}`,
    );
  }

  const result = new Uint8Array(headerBytes.byteLength + compressed.byteLength);
  result.set(headerBytes, 0);
  result.set(compressed, headerBytes.byteLength);
  return result;
}
