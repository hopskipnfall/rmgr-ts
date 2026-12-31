import { describe, expect, it } from "vitest";
import {
  ACTION_STATE_NAMES,
  ACTION_STATE_NAMES_JA,
  ActionStateId,
  CharacterId,
  getActionStateName,
  getCharacterActionStateNames,
  getCharacterFamily,
  getCharacterGroup,
  getCharacterName,
  getGameDefinitions,
  getRemixSettingValueName,
  getStageName,
  GoodName,
  getRecognizedRomByGoodName,
  getRecognizedRomByMd5,
  RECOGNIZED_ROMS,
  TEAM_COLOR_NAMES,
  TEAM_NAMES,
  teamColorForTeam,
  isAttackState,
  isCaptureState,
  isCrouchState,
  isDamageState,
  isDeadOrRespawningState,
  isDeadState,
  isDownBoundState,
  isDownState,
  isElectricHitState,
  isFoxCharacter,
  isGetUpAttackState,
  isGrabState,
  isHeavyLandingState,
  isJigglypuffCharacter,
  isJPOriginal12,
  isJumpSquatState,
  isJumpState,
  isLandingState,
  isLedgeGrabState,
  isLedgeState,
  isMarioCharacter,
  isNAOriginal12,
  isNessCharacter,
  isProneState,
  isRespawnState,
  isRollForwardState,
  isRollState,
  isShieldBreakState,
  isShieldState,
  isShieldStunState,
  isTechRollState,
  isTechState,
  isTumbleState,
  isYoshiCharacter,
  JP_ORIGINAL_12_IDS,
  NA_ORIGINAL_12_IDS,
  StageId,
} from "../src/index.js";

describe("Character lookups", () => {
  it("resolves English and Japanese names for vanilla and remix characters", () => {
    expect(getCharacterName(CharacterId.Mario, "en")).toBe("Mario");
    expect(getCharacterName(CharacterId.Mario, "ja")).toBe("マリオ");

    expect(getCharacterName(CharacterId.Fox, "en")).toBe("Fox");
    expect(getCharacterName(CharacterId.Fox, "ja")).toBe("フォックス");

    expect(getCharacterName(CharacterId.Jigglypuff, "en")).toBe("Jigglypuff");
    expect(getCharacterName(CharacterId.Jigglypuff, "ja")).toBe("プリン");

    expect(getCharacterName(CharacterId.Ness, "en")).toBe("Ness");
    expect(getCharacterName(CharacterId.Ness, "ja")).toBe("ネス");

    expect(getCharacterName(CharacterId.Yoshi, "en")).toBe("Yoshi");
    expect(getCharacterName(CharacterId.Yoshi, "ja")).toBe("ヨッシー");

    expect(getCharacterName(CharacterId.Falco, "en")).toBe("Falco");
    expect(getCharacterName(CharacterId.Falco, "ja")).toBe("ファルコ");
  });

  it("handles fallback for unknown character IDs", () => {
    expect(getCharacterName(0x99, "en")).toBe("Character 0x99");
    expect(getCharacterName(0x99, "ja")).toBe("キャラクター 0x99");
  });

  it("identifies character variants across regional/polygon IDs", () => {
    expect(isJigglypuffCharacter(CharacterId.Jigglypuff)).toBe(true);
    expect(isJigglypuffCharacter(CharacterId.PolygonJigglypuff)).toBe(true);
    expect(isJigglypuffCharacter(CharacterId.JigglypuffJP)).toBe(true);
    expect(isJigglypuffCharacter(CharacterId.JigglypuffEU)).toBe(true);
    expect(isJigglypuffCharacter(CharacterId.Fox)).toBe(false);

    expect(isNessCharacter(CharacterId.Ness)).toBe(true);
    expect(isNessCharacter(CharacterId.PolygonNess)).toBe(true);
    expect(isNessCharacter(CharacterId.NessJP)).toBe(true);
    expect(isNessCharacter(CharacterId.Kirby)).toBe(false);

    expect(isYoshiCharacter(CharacterId.Yoshi)).toBe(true);
    expect(isYoshiCharacter(CharacterId.PolygonYoshi)).toBe(true);
    expect(isYoshiCharacter(CharacterId.YoshiJP)).toBe(true);
    expect(isYoshiCharacter(CharacterId.Link)).toBe(false);

    expect(isFoxCharacter(CharacterId.Fox)).toBe(true);
    expect(isFoxCharacter(CharacterId.PolygonFox)).toBe(true);
    expect(isFoxCharacter(CharacterId.FoxJP)).toBe(true);
    expect(isFoxCharacter(CharacterId.Mario)).toBe(false);

    expect(isMarioCharacter(CharacterId.Mario)).toBe(true);
    expect(isMarioCharacter(CharacterId.PolygonMario)).toBe(true);
    expect(isMarioCharacter(CharacterId.MarioJP)).toBe(true);
    expect(isMarioCharacter(CharacterId.Luigi)).toBe(false);
  });

  it("classifies NA original 12, JP original 12, and remix character groups", () => {
    expect(NA_ORIGINAL_12_IDS).toHaveLength(12);
    expect(JP_ORIGINAL_12_IDS).toHaveLength(12);

    // NA Original 12
    for (const id of NA_ORIGINAL_12_IDS) {
      expect(isNAOriginal12(id)).toBe(true);
      expect(isJPOriginal12(id)).toBe(false);
      expect(getCharacterGroup(id)).toBe("na");
    }

    // JP Original 12
    for (const id of JP_ORIGINAL_12_IDS) {
      expect(isNAOriginal12(id)).toBe(false);
      expect(isJPOriginal12(id)).toBe(true);
      expect(getCharacterGroup(id)).toBe("jp");
    }

    // Remix / Extra characters
    expect(isNAOriginal12(CharacterId.Falco)).toBe(false);
    expect(isJPOriginal12(CharacterId.Falco)).toBe(false);
    expect(getCharacterGroup(CharacterId.Falco)).toBe("remix");

    expect(getCharacterGroup(CharacterId.MetalMario)).toBe("remix");
    expect(getCharacterGroup(CharacterId.PolygonMario)).toBe("remix");
    expect(getCharacterGroup(CharacterId.Piano)).toBe("remix");
    expect(getCharacterGroup(CharacterId.GiantDK)).toBe("remix");
    expect(getCharacterGroup(CharacterId.Mewtwo)).toBe("remix");
  });
});

describe("Stage lookups", () => {
  it("resolves English and Japanese stage names", () => {
    expect(getStageName(StageId.DreamLand, "en")).toBe("Dream Land");
    expect(getStageName(StageId.DreamLand, "ja")).toBe("プププランド");

    expect(getStageName(StageId.SectorZ, "en")).toBe("Sector Z");
    expect(getStageName(StageId.SectorZ, "ja")).toBe("セクターZ");

    expect(getStageName(StageId.HyruleCastle, "en")).toBe("Hyrule Castle");
    expect(getStageName(StageId.HyruleCastle, "ja")).toBe("ハイラル城");
  });

  it("handles fallback for unknown stage IDs", () => {
    expect(getStageName(0xfe, "en")).toBe("Stage 0xfe");
    expect(getStageName(0xfe, "ja")).toBe("ステージ 0xfe");
  });
});

describe("Action state lookups", () => {
  it("resolves English and Japanese action state names", () => {
    expect(getActionStateName(ActionStateId.Idle, "en")).toBe("Idle");
    expect(getActionStateName(ActionStateId.Idle, "ja")).toBe("待機");

    expect(getActionStateName(ActionStateId.Shield, "en")).toBe("Shield");
    expect(getActionStateName(ActionStateId.Shield, "ja")).toBe("ガード");

    expect(getActionStateName(ActionStateId.ShieldStun, "en")).toBe(
      "ShieldStun",
    );
    expect(getActionStateName(ActionStateId.ShieldStun, "ja")).toBe(
      "ガード硬直",
    );

    expect(getActionStateName(ActionStateId.ShieldBreakFly, "en")).toBe(
      "ShieldBreakFly",
    );
    expect(getActionStateName(ActionStateId.ShieldBreakFly, "ja")).toBe(
      "ガード割れふっとび",
    );

    expect(getActionStateName(ActionStateId.ThrowF, "en")).toBe("ThrowF");
    expect(getActionStateName(ActionStateId.ThrowF, "ja")).toBe("前投げ");
  });

  it("classifies action states accurately", () => {
    expect(isShieldState(ActionStateId.ShieldOn)).toBe(true);
    expect(isShieldState(ActionStateId.Shield)).toBe(true);
    expect(isShieldState(ActionStateId.ShieldOff)).toBe(true);
    expect(isShieldState(ActionStateId.ShieldStun)).toBe(true);
    expect(isShieldState(ActionStateId.Idle)).toBe(false);

    expect(isShieldStunState(ActionStateId.ShieldStun)).toBe(true);
    expect(isShieldStunState(ActionStateId.Shield)).toBe(false);

    expect(isShieldBreakState(ActionStateId.ShieldBreakFly)).toBe(true);
    expect(isShieldBreakState(ActionStateId.ShieldBreakFall)).toBe(true);
    expect(isShieldBreakState(ActionStateId.ShieldBreakDownBound)).toBe(true);
    expect(isShieldBreakState(ActionStateId.ShieldBreakStand)).toBe(true);
    expect(isShieldBreakState(ActionStateId.FuraFura)).toBe(true);
    expect(isShieldBreakState(ActionStateId.ShieldStun)).toBe(false);

    expect(isGrabState(ActionStateId.Grab)).toBe(true);
    expect(isGrabState(ActionStateId.GrabPull)).toBe(true);
    expect(isGrabState(ActionStateId.GrabWait)).toBe(true);
    expect(isGrabState(ActionStateId.ThrowF)).toBe(false);

    expect(isLedgeState(ActionStateId.CliffCatch)).toBe(true);
    expect(isLedgeState(ActionStateId.CliffWait)).toBe(true);
    expect(isLedgeState(ActionStateId.CliffQuick)).toBe(true);
    expect(isLedgeState(ActionStateId.CliffClimbQuick2)).toBe(true);
    expect(isLedgeState(ActionStateId.CliffClimbQuick3)).toBe(true);
    expect(isLedgeState(ActionStateId.CliffSlow)).toBe(true);
    expect(isLedgeState(ActionStateId.CliffClimbSlow2)).toBe(true);
    expect(isLedgeState(ActionStateId.CliffClimbSlow3)).toBe(true);
    expect(isLedgeState(ActionStateId.CliffAttackQuick)).toBe(true);
    expect(isLedgeState(ActionStateId.CliffAttackQuick2)).toBe(true);
    expect(isLedgeState(ActionStateId.CliffAttackSlow)).toBe(true);
    expect(isLedgeState(ActionStateId.CliffAttackSlow2)).toBe(true);
    expect(isLedgeState(ActionStateId.CliffEscapeQuick)).toBe(true);
    expect(isLedgeState(ActionStateId.CliffEscapeQuick2)).toBe(true);
    expect(isLedgeState(ActionStateId.CliffEscapeSlow)).toBe(true);
    expect(isLedgeState(ActionStateId.CliffEscapeSlow2)).toBe(true);
    expect(isLedgeState(ActionStateId.Fall)).toBe(false);
  });

  it("assigns unique numeric IDs to every ActionStateId constant", () => {
    const values = Object.values(ActionStateId);
    expect(new Set(values).size).toBe(values.length);
  });

  it("maps knockdown and tech action states (0x043-0x051) accurately in EN and JA", () => {
    const expected: readonly [number, number, string, string][] = [
      [
        ActionStateId.DownBoundD,
        0x043,
        "DownBoundD",
        "ダウンバウンド (うつ伏せ)",
      ],
      [
        ActionStateId.DownBoundU,
        0x044,
        "DownBoundU",
        "ダウンバウンド (仰向け)",
      ],
      [
        ActionStateId.DownWaitD,
        0x045,
        "DownWaitD (Missed Tech)",
        "倒れ待機 (うつ伏せ / 受け身失敗)",
      ],
      [
        ActionStateId.DownWaitU,
        0x046,
        "DownWaitU (Missed Tech)",
        "倒れ待機 (仰向け / 受け身失敗)",
      ],
      [ActionStateId.DownStandD, 0x047, "DownStandD", "起き上がり (うつ伏せ)"],
      [ActionStateId.DownStandU, 0x048, "DownStandU", "起き上がり (仰向け)"],
      [ActionStateId.TechF, 0x049, "TechF", "前受け身"],
      [ActionStateId.TechB, 0x04a, "TechB", "後受け身"],
      [
        ActionStateId.DownForwardD,
        0x04b,
        "DownForwardD",
        "起き上がり前転 (うつ伏せ)",
      ],
      [
        ActionStateId.DownForwardU,
        0x04c,
        "DownForwardU",
        "起き上がり前転 (仰向け)",
      ],
      [
        ActionStateId.DownBackD,
        0x04d,
        "DownBackD",
        "起き上がり後転 (うつ伏せ)",
      ],
      [ActionStateId.DownBackU, 0x04e, "DownBackU", "起き上がり後転 (仰向け)"],
      [
        ActionStateId.DownAttackD,
        0x04f,
        "DownAttackD",
        "起き上がり攻撃 (うつ伏せ)",
      ],
      [
        ActionStateId.DownAttackU,
        0x050,
        "DownAttackU",
        "起き上がり攻撃 (仰向け)",
      ],
      [ActionStateId.Tech, 0x051, "Tech", "受け身"],
    ];

    for (const [constantVal, hex, en, ja] of expected) {
      expect(constantVal).toBe(hex);
      expect(ACTION_STATE_NAMES[hex]).toBe(en);
      expect(ACTION_STATE_NAMES_JA[hex]).toBe(ja);
      expect(getActionStateName(hex, "en")).toBe(en);
      expect(getActionStateName(hex, "ja")).toBe(ja);
    }
  });

  it("maps aerial landing lag states (0x0d6-0x0db) and CaptureEgg (0x0b2) in EN and JA", () => {
    const expected: readonly [number, number, string, string][] = [
      [ActionStateId.CaptureEgg, 0x0b2, "CaptureEgg", "タマゴ"],
      [ActionStateId.LandingAirN, 0x0d6, "LandingAirN", "空N着地隙"],
      [ActionStateId.LandingAirF, 0x0d7, "LandingAirF", "空前着地隙"],
      [ActionStateId.LandingAirB, 0x0d8, "LandingAirB", "空後着地隙"],
      [ActionStateId.LandingAirHi, 0x0d9, "LandingAirHi", "空上着地隙"],
      [ActionStateId.LandingAirLw, 0x0da, "LandingAirLw", "空下着地隙"],
      [ActionStateId.LandingAirX, 0x0db, "LandingAirX", "着地隙"],
    ];

    for (const [constantVal, hex, en, ja] of expected) {
      expect(constantVal).toBe(hex);
      expect(ACTION_STATE_NAMES[hex]).toBe(en);
      expect(ACTION_STATE_NAMES_JA[hex]).toBe(ja);
      expect(getActionStateName(hex, "en")).toBe(en);
      expect(getActionStateName(hex, "ja")).toBe(ja);
    }

    // FTilt and FSmash range fallbacks remain intact
    for (let id = ActionStateId.FTilt1; id <= ActionStateId.FTilt5; id++) {
      expect(getActionStateName(id, "en")).toBe("FTilt");
      expect(getActionStateName(id, "ja")).toBe("横強");
    }
    for (let id = ActionStateId.FSmash1; id <= ActionStateId.FSmash5; id++) {
      expect(getActionStateName(id, "en")).toBe("FSmash");
      expect(getActionStateName(id, "ja")).toBe("横スマ");
    }
  });

  it("classifies dead, respawn, crouch, and jump states", () => {
    for (let id = 0x000; id <= 0x004; id++) {
      expect(isDeadState(id)).toBe(true);
      expect(isRespawnState(id)).toBe(false);
      expect(isDeadOrRespawningState(id)).toBe(true);
    }
    expect(isDeadState(-1)).toBe(false);
    expect(isDeadState(0x005)).toBe(false);

    for (const id of [0x005, 0x007, 0x008, 0x009]) {
      expect(isRespawnState(id)).toBe(true);
      expect(isDeadState(id)).toBe(false);
      expect(isDeadOrRespawningState(id)).toBe(true);
    }
    expect(isRespawnState(0x006)).toBe(false);
    expect(isDeadOrRespawningState(0x006)).toBe(false);
    expect(isDeadOrRespawningState(ActionStateId.Idle)).toBe(false);

    for (const id of [0x01c, 0x01d, 0x01e]) {
      expect(isCrouchState(id)).toBe(true);
    }
    expect(isCrouchState(0x01b)).toBe(false);
    expect(isCrouchState(0x01f)).toBe(false);
    expect(isCrouchState(0x018)).toBe(false);

    expect(isJumpSquatState(ActionStateId.JumpSquat)).toBe(true);
    expect(isJumpSquatState(ActionStateId.ShieldJumpSquat)).toBe(true);
    expect(isJumpSquatState(ActionStateId.TurnRun)).toBe(false);
    expect(isJumpSquatState(ActionStateId.JumpF)).toBe(false);

    for (let id = 0x014; id <= 0x019; id++) {
      expect(isJumpState(id)).toBe(true);
    }
    expect(isJumpState(0x013)).toBe(false);
    expect(isJumpState(0x01a)).toBe(false);

    // Kirby and Jigglypuff multi-jumps (0x0df-0x0e3)
    for (let id = 0x0df; id <= 0x0e3; id++) {
      expect(isJumpState(id)).toBe(false);
      expect(isJumpState(id, GoodName.SmashRemix2_0_1)).toBe(false);
      expect(isJumpState(id, { characterId: CharacterId.Kirby })).toBe(true);
      expect(isJumpState(id, { characterId: CharacterId.KirbyJP })).toBe(true);
      expect(isJumpState(id, { characterId: CharacterId.PolygonKirby })).toBe(
        true,
      );
      expect(isJumpState(id, { characterId: CharacterId.Jigglypuff })).toBe(
        true,
      );
      expect(isJumpState(id, { characterId: CharacterId.JigglypuffEU })).toBe(
        true,
      );
      expect(isJumpState(id, { characterId: CharacterId.Mario })).toBe(false);
      expect(isJumpState(id, { characterId: CharacterId.Bowser })).toBe(false);
    }
    expect(isJumpState(0x0de, { characterId: CharacterId.Kirby })).toBe(false);
    expect(isJumpState(0x0e4, { characterId: CharacterId.Kirby })).toBe(false);
    expect(isJumpState(0x0e4, { characterId: CharacterId.Jigglypuff })).toBe(
      false,
    );
  });

  it("classifies attack states including character-specific non-attack exclusions", () => {
    // Standard ground/aerial attacks (0x0be-0x0d5)
    for (let id = ActionStateId.Jab1; id <= ActionStateId.Dair; id++) {
      expect(isAttackState(id)).toBe(true);
    }
    expect(isAttackState(ActionStateId.Taunt)).toBe(false);

    // Aerial landing lag (0x0d6-0x0db) is not an attack
    for (
      let id = ActionStateId.LandingAirN;
      id <= ActionStateId.LandingAirX;
      id++
    ) {
      expect(isAttackState(id)).toBe(false);
    }

    // Grabs are attacks, throws are not
    expect(isAttackState(ActionStateId.Grab)).toBe(true);
    expect(isAttackState(ActionStateId.GrabPull)).toBe(true);
    expect(isAttackState(ActionStateId.GrabWait)).toBe(true);
    expect(isAttackState(ActionStateId.ThrowF)).toBe(false);
    expect(isAttackState(ActionStateId.ThrowB)).toBe(false);

    // Character-specific >= 0x0dc defaults to true when characterId omitted or unknown
    expect(isAttackState(0x0dc)).toBe(true);
    expect(isAttackState(0x0df, GoodName.SmashRemix2_0_1)).toBe(true);
    expect(isAttackState(0x0dc, { characterId: CharacterId.Bowser })).toBe(
      true,
    );

    // Verified attacks/specials >= 0x0dc stay true
    expect(isAttackState(0x0dc, { characterId: CharacterId.Mario })).toBe(true); // Attack13
    expect(isAttackState(0x0df, { characterId: CharacterId.Mario })).toBe(true); // SpecialN
    expect(isAttackState(0x0dc, { characterId: CharacterId.Fox })).toBe(true); // Attack100Start
    expect(isAttackState(0x0e6, { characterId: CharacterId.Jigglypuff })).toBe(
      true,
    ); // SpecialN
    expect(isAttackState(0x100, { characterId: CharacterId.Kirby })).toBe(true); // SpecialHi

    // Kirby and Jigglypuff JumpAerialF1..5 are NOT attacks
    for (let id = 0x0df; id <= 0x0e3; id++) {
      expect(isAttackState(id, { characterId: CharacterId.Kirby })).toBe(false);
      expect(isAttackState(id, { characterId: CharacterId.PolygonKirby })).toBe(
        false,
      );
      expect(isAttackState(id, { characterId: CharacterId.Jigglypuff })).toBe(
        false,
      );
      expect(isAttackState(id, { characterId: CharacterId.JigglypuffJP })).toBe(
        false,
      );
    }

    // Appear* stage-entry animations are NOT attacks across all original 12 families
    const appearCases: readonly [number, readonly number[]][] = [
      [CharacterId.Mario, [0x0dd, 0x0de]],
      [CharacterId.Luigi, [0x0dd, 0x0de]],
      [CharacterId.Fox, [0x0df, 0x0e0]],
      [CharacterId.DonkeyKong, [0x0dc, 0x0dd]],
      [CharacterId.Samus, [0x0dc, 0x0dd]],
      [CharacterId.Link, [0x0e0, 0x0e1]],
      [CharacterId.Yoshi, [0x0dc, 0x0dd]],
      [CharacterId.CaptainFalcon, [0x0e0, 0x0e1, 0x0e2, 0x0e3]],
      [CharacterId.Pikachu, [0x0dc, 0x0dd]],
      [CharacterId.Jigglypuff, [0x0e4, 0x0e5]],
      [CharacterId.Ness, [0x0dd, 0x0de, 0x0df, 0x0e0, 0x0e1]],
      [CharacterId.Kirby, [0x0fa, 0x0fb]],
    ];
    for (const [charId, stateIds] of appearCases) {
      for (const stateId of stateIds) {
        expect(isAttackState(stateId, { characterId: charId })).toBe(false);
      }
    }
  });

  it("classifies landing, damage, electric hit, and tumble states", () => {
    expect(isLandingState(ActionStateId.LandingLight)).toBe(true);
    expect(isHeavyLandingState(ActionStateId.LandingLight)).toBe(false);

    for (const id of [
      ActionStateId.LandingHeavy,
      ActionStateId.LandingSpecial,
      ActionStateId.LandingAirN,
      ActionStateId.LandingAirF,
      ActionStateId.LandingAirB,
      ActionStateId.LandingAirHi,
      ActionStateId.LandingAirLw,
      ActionStateId.LandingAirX,
    ]) {
      expect(isLandingState(id)).toBe(true);
      expect(isHeavyLandingState(id)).toBe(true);
    }
    expect(isLandingState(ActionStateId.Dair)).toBe(false);
    expect(isLandingState(ActionStateId.FallSpecial)).toBe(false);
    expect(isLandingState(0x0dc)).toBe(false);
    expect(isHeavyLandingState(ActionStateId.Dair)).toBe(false);

    for (let id = 0x025; id <= 0x039; id++) {
      expect(isDamageState(id)).toBe(true);
    }
    expect(isDamageState(0x024)).toBe(false);
    expect(isDamageState(0x03a)).toBe(false);

    expect(isElectricHitState(ActionStateId.DamageElec1)).toBe(true);
    expect(isElectricHitState(ActionStateId.DamageElec2)).toBe(true);
    expect(isElectricHitState(0x030)).toBe(false);
    expect(isElectricHitState(0x033)).toBe(false);
    expect(isElectricHitState(ActionStateId.DamageFlyRoll)).toBe(false);

    for (const id of [0x033, 0x034, 0x035, 0x036, 0x037, 0x039]) {
      expect(isTumbleState(id)).toBe(true);
    }
    expect(isTumbleState(0x032)).toBe(false);
    expect(isTumbleState(ActionStateId.WallBounce)).toBe(false);
    expect(isTumbleState(0x03a)).toBe(false);
  });

  it("classifies knockdown, prone, tech, getup, roll, ledge grab, and capture states", () => {
    for (const id of [
      ActionStateId.DownBoundD,
      ActionStateId.DownBoundU,
      ActionStateId.ShieldBreakDownBound,
      ActionStateId.WallBounce,
      ActionStateId.CeilingBonk,
    ]) {
      expect(isDownBoundState(id)).toBe(true);
    }
    expect(isDownBoundState(ActionStateId.DownWaitD)).toBe(false);
    expect(isDownBoundState(ActionStateId.TechB)).toBe(false);

    for (const id of [0x043, 0x044, 0x045, 0x046]) {
      expect(isProneState(id)).toBe(true);
    }
    expect(isProneState(0x042)).toBe(false);
    expect(isProneState(ActionStateId.DownStandD)).toBe(false);
    expect(isProneState(ActionStateId.TechB)).toBe(false);
    expect(isProneState(ActionStateId.DownForwardU)).toBe(false);

    for (const id of [
      0x043, 0x044, 0x045, 0x046, 0x047, 0x048, 0x04b, 0x04c, 0x04d, 0x04e,
      0x04f, 0x050,
    ]) {
      expect(isDownState(id)).toBe(true);
    }
    expect(isDownState(0x042)).toBe(false);
    expect(isDownState(ActionStateId.TechF)).toBe(false);
    expect(isDownState(ActionStateId.TechB)).toBe(false);
    expect(isDownState(ActionStateId.Tech)).toBe(false);

    expect(isTechRollState(ActionStateId.TechF)).toBe(true);
    expect(isTechRollState(ActionStateId.TechB)).toBe(true);
    expect(isTechRollState(ActionStateId.Tech)).toBe(false);
    expect(isTechRollState(ActionStateId.DownForwardD)).toBe(false);

    expect(isTechState(ActionStateId.TechF)).toBe(true);
    expect(isTechState(ActionStateId.TechB)).toBe(true);
    expect(isTechState(ActionStateId.Tech)).toBe(true);
    expect(isTechState(ActionStateId.DownStandU)).toBe(false);
    expect(isTechState(ActionStateId.DownForwardD)).toBe(false);
    expect(isTechState(ActionStateId.DownForwardU)).toBe(false);
    expect(isTechState(ActionStateId.Clang)).toBe(false);

    expect(isGetUpAttackState(ActionStateId.DownAttackD)).toBe(true);
    expect(isGetUpAttackState(ActionStateId.DownAttackU)).toBe(true);
    expect(isGetUpAttackState(ActionStateId.DownBackU)).toBe(false);
    expect(isGetUpAttackState(ActionStateId.Tech)).toBe(false);

    // Rolls: shield rolls, tech rolls, getup rolls, ledge escape rolls (NOT CliffClimb*!)
    for (const id of [
      ActionStateId.RollF,
      ActionStateId.RollB,
      ActionStateId.TechF,
      ActionStateId.TechB,
      ActionStateId.DownForwardD,
      ActionStateId.DownForwardU,
      ActionStateId.DownBackD,
      ActionStateId.DownBackU,
      ActionStateId.CliffEscapeQuick,
      ActionStateId.CliffEscapeQuick2,
      ActionStateId.CliffEscapeSlow,
      ActionStateId.CliffEscapeSlow2,
    ]) {
      expect(isRollState(id)).toBe(true);
    }
    expect(isRollState(ActionStateId.DownStandD)).toBe(false);
    expect(isRollState(ActionStateId.DownStandU)).toBe(false);
    expect(isRollState(ActionStateId.CliffClimbQuick3)).toBe(false);
    expect(isRollState(ActionStateId.CliffClimbSlow3)).toBe(false);
    expect(isRollState(ActionStateId.CliffAttackSlow2)).toBe(false);
    expect(isRollState(0x064)).toBe(false);

    for (const id of [
      ActionStateId.RollF,
      ActionStateId.TechF,
      ActionStateId.DownForwardD,
      ActionStateId.DownForwardU,
      ActionStateId.CliffEscapeQuick,
      ActionStateId.CliffEscapeQuick2,
      ActionStateId.CliffEscapeSlow,
      ActionStateId.CliffEscapeSlow2,
    ]) {
      expect(isRollForwardState(id)).toBe(true);
    }
    for (const id of [
      ActionStateId.RollB,
      ActionStateId.TechB,
      ActionStateId.DownBackD,
      ActionStateId.DownBackU,
      ActionStateId.CliffClimbQuick3,
      ActionStateId.CliffClimbSlow3,
    ]) {
      expect(isRollForwardState(id)).toBe(false);
    }

    expect(isLedgeGrabState(ActionStateId.CliffCatch)).toBe(true);
    expect(isLedgeGrabState(ActionStateId.CliffWait)).toBe(true);
    expect(isLedgeGrabState(ActionStateId.ClangRecoil)).toBe(false);
    expect(isLedgeGrabState(ActionStateId.CliffQuick)).toBe(false);

    for (let id = 0x0ab; id <= 0x0bc; id++) {
      expect(isCaptureState(id)).toBe(true);
    }
    expect(isCaptureState(ActionStateId.CaptureEgg)).toBe(true);
    expect(isCaptureState(ActionStateId.ThrowB)).toBe(false);
    expect(isCaptureState(ActionStateId.Taunt)).toBe(false);
  });
});

describe("Character-specific action state lookups (>= 0x0DC)", () => {
  it("resolves the shared table the same way with or without a characterId", () => {
    expect(
      getActionStateName(ActionStateId.Idle, {
        characterId: CharacterId.Mario,
      }),
    ).toBe("Idle");
  });

  it("resolves each of the original 12's own >= 0x0DC states", () => {
    expect(getActionStateName(0x0dc, { characterId: CharacterId.Mario })).toBe(
      "Attack13",
    );
    expect(getActionStateName(0x0df, { characterId: CharacterId.Mario })).toBe(
      "SpecialN",
    );
    expect(getActionStateName(0x0e4, { characterId: CharacterId.Mario })).toBe(
      "SpecialAirLw",
    );

    expect(getActionStateName(0x0e1, { characterId: CharacterId.Fox })).toBe(
      "SpecialN",
    );
    expect(getActionStateName(0x0f5, { characterId: CharacterId.Fox })).toBe(
      "SpecialAirLwTurn",
    );

    expect(
      getActionStateName(0x0f9, { characterId: CharacterId.DonkeyKong }),
    ).toBe("HeavyThrowB4");

    expect(getActionStateName(0x0e6, { characterId: CharacterId.Samus })).toBe(
      "SpecialAirLw",
    );

    expect(getActionStateName(0x0e5, { characterId: CharacterId.Link })).toBe(
      "SpecialN",
    );

    expect(getActionStateName(0x0de, { characterId: CharacterId.Yoshi })).toBe(
      "SpecialHi",
    );

    expect(
      getActionStateName(0x0ee, { characterId: CharacterId.CaptainFalcon }),
    ).toBe("SpecialAirHi");

    expect(
      getActionStateName(0x0e9, { characterId: CharacterId.Pikachu }),
    ).toBe("SpecialHi");

    expect(
      getActionStateName(0x0eb, { characterId: CharacterId.Jigglypuff }),
    ).toBe("SpecialAirLw");

    expect(getActionStateName(0x0f4, { characterId: CharacterId.Ness })).toBe(
      "SpecialAirLwEnd",
    );

    expect(getActionStateName(0x12e, { characterId: CharacterId.Kirby })).toBe(
      "CopyYoshiSpecialAirNRelease",
    );
  });

  it("treats Luigi as identical to Mario, byte-for-byte", () => {
    expect(getActionStateName(0x0e1, { characterId: CharacterId.Luigi })).toBe(
      "SpecialHi",
    );
    expect(getActionStateName(0x0e1, { characterId: CharacterId.Luigi })).toBe(
      getActionStateName(0x0e1, { characterId: CharacterId.Mario }),
    );
  });

  it("resolves same-moveset Polygon/JP/EU variant IDs to the same table", () => {
    expect(
      getActionStateName(0x0df, { characterId: CharacterId.MarioJP }),
    ).toBe("SpecialN");
    expect(
      getActionStateName(0x0df, { characterId: CharacterId.PolygonMario }),
    ).toBe("SpecialN");
    expect(
      getActionStateName(0x0e3, { characterId: CharacterId.SamusEU }),
    ).toBe("SpecialHi");
  });

  it("flags jab-combo continuations sharing the block, not just special moves", () => {
    // Explicitly called out as non-special in the spec/lookups doc comment.
    expect(getActionStateName(0x0dc, { characterId: CharacterId.Ness })).toBe(
      "Attack13",
    );
  });

  it("falls back to the generic placeholder for a character with no table", () => {
    // Bowser is a Remix-added unique character, not one of the original 12.
    expect(getActionStateName(0x0dc, { characterId: CharacterId.Bowser })).toBe(
      "Special 0xdc",
    );
  });

  it("falls back to the generic placeholder when no characterId is given", () => {
    expect(getActionStateName(0x0dc)).toBe("Special 0xdc");
  });

  it("exposes getCharacterFamily and getCharacterActionStateNames for verified movesets", () => {
    expect(getCharacterFamily(CharacterId.Mario)).toBe("mario");
    expect(getCharacterFamily(CharacterId.MarioJP)).toBe("mario");
    expect(getCharacterFamily(CharacterId.PolygonMario)).toBe("mario");
    expect(getCharacterFamily(CharacterId.Luigi)).toBe("luigi");
    expect(getCharacterFamily(CharacterId.Kirby)).toBe("kirby");
    expect(getCharacterFamily(CharacterId.JigglypuffEU)).toBe("jigglypuff");
    expect(getCharacterFamily(CharacterId.Bowser)).toBeNull();
    expect(getCharacterFamily(CharacterId.DrMario)).toBeNull();
    expect(getCharacterFamily(CharacterId.GiantDK)).toBeNull();

    const marioTable = getCharacterActionStateNames(CharacterId.Mario);
    expect(marioTable).toBeDefined();
    expect(marioTable?.[0x0dc]).toBe("Attack13");
    expect(marioTable?.[0x0df]).toBe("SpecialN");
    expect(getCharacterActionStateNames(CharacterId.Luigi)).toBe(marioTable);
    expect(getCharacterActionStateNames(CharacterId.MarioJP)).toBe(marioTable);

    const kirbyTable = getCharacterActionStateNames(CharacterId.Kirby);
    expect(kirbyTable?.[0x0df]).toBe("JumpAerialF1");
    expect(kirbyTable?.[0x12e]).toBe("CopyYoshiSpecialAirNRelease");

    expect(getCharacterActionStateNames(CharacterId.Bowser)).toBeUndefined();
    expect(getCharacterActionStateNames(CharacterId.Falco)).toBeUndefined();
  });
});

describe("Remix Gameplay/Stage Setting lookups", () => {
  it("resolves gameplay and stage setting value names", () => {
    expect(getRemixSettingValueName("hitlag", 2)).toBe("Melee");
    expect(getRemixSettingValueName("zCancel", 3)).toBe("Auto");
    expect(getRemixSettingValueName("gameSpeed", 6)).toBe("3.0x");
    expect(getRemixSettingValueName("hazardMode", 1)).toBe("Hazards Off");
    expect(getRemixSettingValueName("cameraMode", 3)).toBe("Scene");
  });

  it("falls back to a bare-number placeholder for an out-of-range value or unknown field", () => {
    expect(getRemixSettingValueName("hitstun", 9)).toBe("hitstun 9");
    expect(getRemixSettingValueName("notARealField", 0)).toBe(
      "notARealField 0",
    );
  });

  it("resolves SmashRemix2.0.0 and SmashRemix1.5.2 setting overrides when goodName is passed", () => {
    expect(
      getRemixSettingValueName(
        "punishFailedZCancel",
        9,
        GoodName.SmashRemix2_0_1,
      ),
    ).toBe("Sleep");
    expect(
      getRemixSettingValueName(
        "punishFailedZCancel",
        9,
        GoodName.SmashRemix2_0_0,
      ),
    ).toBe("Random");
    expect(
      getRemixSettingValueName(
        "punishFailedZCancel",
        10,
        GoodName.SmashRemix2_0_0,
      ),
    ).toBe("punishFailedZCancel 10");
    expect(
      getRemixSettingValueName(
        "punishFailedZCancel",
        9,
        GoodName.SmashRemix1_5_2,
      ),
    ).toBe("Random");
    expect(
      getRemixSettingValueName("hitlag", 3, GoodName.SmashRemix2_0_1),
    ).toBe("Ultimate");
    expect(
      getRemixSettingValueName("hitlag", 3, GoodName.SmashRemix1_5_2),
    ).toBe("None");
    expect(
      getRemixSettingValueName("hitlag", 4, GoodName.SmashRemix1_5_2),
    ).toBe("hitlag 4");
    expect(getRemixSettingValueName("di", 2, GoodName.SmashRemix1_5_2)).toBe(
      "di 2",
    );
    expect(
      getRemixSettingValueName("shieldStun", 2, GoodName.SmashRemix1_5_2),
    ).toBe("shieldStun 2");
    expect(
      getRemixSettingValueName("chargeSmashes", 2, GoodName.SmashRemix1_5_2),
    ).toBe("chargeSmashes 2");
    expect(getRemixSettingValueName("rage", 0, GoodName.SmashRemix1_5_2)).toBe(
      "Off",
    );
    expect(getRemixSettingValueName("rage", 1, GoodName.SmashRemix1_5_2)).toBe(
      "rage 1",
    );
    expect(
      getRemixSettingValueName(
        "japaneseStunSleep",
        1,
        GoodName.SmashRemix2_0_0,
      ),
    ).toBe("japaneseStunSleep 1");
  });
});

describe("GoodName scoping", () => {
  it("getGameDefinitions returns scoped definitions", () => {
    const defs = getGameDefinitions(GoodName.SmashRemix2_0_1);
    expect(defs.goodName).toBe(GoodName.SmashRemix2_0_1);
    expect(defs.getCharacterName(CharacterId.Mario, "en")).toBe("Mario");
    expect(defs.getStageName(StageId.DreamLand, "en")).toBe("Dream Land");
    expect(defs.getCharacterFamily(CharacterId.Fox)).toBe("fox");
    expect(defs.getCharacterActionStateNames(CharacterId.Fox)?.[0x0e1]).toBe(
      "SpecialN",
    );
    expect(defs.isDeadState(ActionStateId.DeadD)).toBe(true);
    expect(defs.isRespawnState(ActionStateId.ReviveWait)).toBe(true);
    expect(defs.isDeadOrRespawningState(ActionStateId.Entry)).toBe(true);
    expect(defs.isCrouchState(ActionStateId.CrouchIdle)).toBe(true);
    expect(defs.isJumpSquatState(ActionStateId.JumpSquat)).toBe(true);
    expect(defs.isJumpState(0x0df, CharacterId.Kirby)).toBe(true);
    expect(defs.isAttackState(0x0df, CharacterId.Kirby)).toBe(false);
    expect(defs.isAttackState(0x0df, CharacterId.Mario)).toBe(true);
    expect(defs.isLandingState(ActionStateId.LandingAirF)).toBe(true);
    expect(defs.isHeavyLandingState(ActionStateId.LandingAirF)).toBe(true);
    expect(defs.isDamageState(ActionStateId.DamageElec1)).toBe(true);
    expect(defs.isElectricHitState(ActionStateId.DamageElec2)).toBe(true);
    expect(defs.isTumbleState(ActionStateId.Tumble)).toBe(true);
    expect(defs.isDownBoundState(ActionStateId.DownBoundU)).toBe(true);
    expect(defs.isProneState(ActionStateId.DownWaitU)).toBe(true);
    expect(defs.isDownState(ActionStateId.DownStandU)).toBe(true);
    expect(defs.isTechRollState(ActionStateId.TechB)).toBe(true);
    expect(defs.isTechState(ActionStateId.Tech)).toBe(true);
    expect(defs.isGetUpAttackState(ActionStateId.DownAttackD)).toBe(true);
    expect(defs.isRollState(ActionStateId.CliffEscapeQuick)).toBe(true);
    expect(defs.isRollForwardState(ActionStateId.DownForwardU)).toBe(true);
    expect(defs.isLedgeGrabState(ActionStateId.CliffWait)).toBe(true);
    expect(defs.isCaptureState(ActionStateId.CaptureEgg)).toBe(true);
  });

  it("top-level helpers accept goodName in options object", () => {
    expect(
      getCharacterName(CharacterId.Ness, {
        goodName: GoodName.SmashRemix2_0_1,
        lang: "ja",
      }),
    ).toBe("ネス");

    expect(
      getStageName(StageId.DreamLand, {
        goodName: GoodName.SmashRemix2_0_1,
        lang: "ja",
      }),
    ).toBe("プププランド");
  });
});

describe("team lookups", () => {
  it("maps team IDs to the colors the game draws for them", () => {
    expect(teamColorForTeam(0)).toBe(0); // red team -> red
    expect(teamColorForTeam(1)).toBe(1); // blue team -> blue
    expect(teamColorForTeam(2)).toBe(3); // green team -> green
    expect(teamColorForTeam(3)).toBe(2); // yellow team -> yellow
    expect(teamColorForTeam(4)).toBeUndefined();
    for (let team = 0; team <= 3; team++) {
      expect(TEAM_COLOR_NAMES[teamColorForTeam(team)!]).toBe(TEAM_NAMES[team]);
    }
  });
});

describe("recognized ROM builds", () => {
  it("lists the six builds the recorder recognizes, by canonical GoodName", () => {
    expect(RECOGNIZED_ROMS.map((rom) => rom.goodName)).toEqual([
      "SmashRemix2.0.1",
      "SmashRemix2.0.0",
      "SmashRemix1.5.2",
      "Super Smash Bros. (U) [!]",
      "Nintendo All-Star! Dairantou Smash Brothers (J) [!]",
      "19XX TE 1.6",
    ]);
    for (const rom of RECOGNIZED_ROMS) {
      expect(rom.md5).toMatch(/^[0-9a-f]{32}$/);
    }
    expect(new Set(RECOGNIZED_ROMS.map((rom) => rom.md5)).size).toBe(6);
  });

  it("looks a build up by MD5 in any case", () => {
    expect(
      getRecognizedRomByMd5("F7C52568A31AADF26E14DC2B6416B2ED")?.goodName,
    ).toBe(GoodName.SuperSmashBros_U);
    expect(
      getRecognizedRomByMd5("2b2d6b295106c54216b7fc7a2f14346e")?.goodName,
    ).toBe(GoodName.SmashRemix2_0_1);
    expect(
      getRecognizedRomByMd5("43571020FA5DDB138BBD7F64A8C9C0D4")?.goodName,
    ).toBe(GoodName.SmashRemix2_0_0);
    expect(
      getRecognizedRomByMd5("18ec45dd6c723aab1f2d6577c68164f2")?.goodName,
    ).toBe(GoodName.SmashRemix1_5_2);
    expect(getRecognizedRomByMd5("00000000000000000000000000000000")).toBe(
      undefined,
    );
  });

  it("looks a build up by header goodName", () => {
    expect(
      getRecognizedRomByGoodName(GoodName.SmashRemix2_0_0)?.description,
    ).toBe("Smash Remix 2.0.0");
    expect(
      getRecognizedRomByGoodName(GoodName.SmashRemix1_5_2)?.description,
    ).toBe("Smash Remix 1.5.2");
    expect(getRecognizedRomByGoodName(GoodName.Te19XX_1_6)?.description).toBe(
      "19XXTE 1.6 (NA)",
    );
    // The prototype-only JP name is accepted by readers but not recognized.
    expect(getRecognizedRomByGoodName(GoodName.Te19XXJ_1_1)).toBe(undefined);
  });

  it("uses SmashRemix1.5.2 shifted polygon IDs (0x48-0x59) and leaves 0x5A-0x60 unknown", () => {
    const defs152 = getGameDefinitions(GoodName.SmashRemix1_5_2);
    const defs200 = getGameDefinitions(GoodName.SmashRemix2_0_0);

    expect(defs152.getCharacterName(0x47, "en")).toBe("Dragon King");
    expect(defs152.getCharacterName(0x47, "ja")).toBe("竜王");

    const expected152: readonly [number, string, string][] = [
      [0x48, "Polygon Wario", "ポリゴンワリオ"],
      [0x49, "Polygon Lucas", "ポリゴンリュカ"],
      [0x4a, "Polygon Bowser", "ポリゴンクッパ"],
      [0x4b, "Polygon Wolf", "ポリゴンウルフ"],
      [0x4c, "Polygon Dr. Mario", "ポリゴンドクターマリオ"],
      [0x4d, "Polygon Sonic", "ポリゴンソニック"],
      [0x4e, "Polygon Sheik", "ポリゴンシーク"],
      [0x4f, "Polygon Marina", "ポリゴンマリナ"],
      [0x50, "Polygon Falco", "ポリゴンファルコ"],
      [0x51, "Polygon Ganondorf", "ポリゴンガノンドロフ"],
      [0x52, "Polygon Dark Samus", "ポリゴンダークサムス"],
      [0x53, "Polygon Marth", "ポリゴンマルス"],
      [0x54, "Polygon Mewtwo", "ポリゴンミュウツー"],
      [0x55, "Polygon Dedede", "ポリゴンデデデ"],
      [0x56, "Polygon Young Link", "ポリゴンこどもリンク"],
      [0x57, "Polygon Goemon", "ポリゴンゴエモン"],
      [0x58, "Polygon Conker", "ポリゴンコンカー"],
      [0x59, "Polygon Banjo", "ポリゴンバンジョー"],
    ];
    for (const [id, en, ja] of expected152) {
      expect(defs152.characterNames.en[id]).toBe(en);
      expect(defs152.characterNames.ja[id]).toBe(ja);
      expect(
        getCharacterName(id, {
          goodName: GoodName.SmashRemix1_5_2,
          lang: "en",
        }),
      ).toBe(en);
      expect(
        getCharacterName(id, {
          goodName: GoodName.SmashRemix1_5_2,
          lang: "ja",
        }),
      ).toBe(ja);
    }

    for (let id = 0x5a; id <= 0x60; id++) {
      expect(defs152.characterNames.en[id]).toBeUndefined();
      expect(defs152.characterNames.ja[id]).toBeUndefined();
      expect(defs152.getCharacterName(id, "en")).toBe(
        `Character 0x${id.toString(16)}`,
      );
      expect(defs152.getCharacterName(id, "ja")).toBe(
        `キャラクター 0x${id.toString(16)}`,
      );
    }

    expect(defs200.getCharacterName(0x48, "en")).toBe("Crash");
    expect(defs200.getCharacterName(0x4d, "en")).toBe("Polygon Wario");
    expect(defs200.getCharacterName(0x60, "en")).toBe("Polygon Crash");
  });

  it("labels stage 0x0E as Battlefield on 19XXTE and Duel Zone elsewhere", () => {
    expect(getStageName(0x0e, { goodName: GoodName.Te19XX_1_6 })).toBe(
      "Battlefield",
    );
    expect(
      getStageName(0x0e, { goodName: GoodName.Te19XXJ_1_1, lang: "ja" }),
    ).toBe("戦場");
    expect(getStageName(0x0e, { goodName: GoodName.SuperSmashBros_U })).toBe(
      "Duel Zone",
    );
    expect(getStageName(0x0e)).toBe("Duel Zone");
  });

  it("reflects the 19XXTE stage override in the per-game stageNames table", () => {
    const te = getGameDefinitions(GoodName.Te19XX_1_6);
    expect(te.stageNames.en[0x0e]).toBe("Battlefield");
    expect(te.stageNames.ja[0x0e]).toBe("戦場");
    expect(
      getGameDefinitions(GoodName.SuperSmashBros_U).stageNames.en[0x0e],
    ).toBe("Duel Zone");
  });

  it("resolves complete Smash Remix stage tables across 1.5.2, 2.0.0, and 2.0.1", () => {
    const defs201 = getGameDefinitions(GoodName.SmashRemix2_0_1);
    const defs200 = getGameDefinitions(GoodName.SmashRemix2_0_0);
    const defs152 = getGameDefinitions(GoodName.SmashRemix1_5_2);

    expect(Object.keys(defs201.stageNames.en)).toHaveLength(0xd8);
    expect(Object.keys(defs200.stageNames.en)).toHaveLength(0xd7);
    expect(Object.keys(defs152.stageNames.en)).toHaveLength(0xc8);

    const commonRemixStages: readonly [number, string][] = [
      [0x11, "Break the Targets"],
      [0x1d, "Board the Platforms"],
      [0x29, "Deku Tree"],
      [0x2a, "First Destination"],
      [0x2d, "Pokemon Stadium"],
      [0x31, "Battlefield"],
      [0x33, "Dr. Mario"],
      [0x37, "Fray's Stage"],
      [0x39, "Fountain of Dreams"],
      [0x3d, "Spiral Mountain"],
      [0x42, "Mushroom Kingdom Ω"],
      [0x4c, "Smashville"],
      [0x50, "Battlefield DL"],
      [0x5a, "Smashketball"],
      [0x60, "Yoshi's Story"],
      [0x63, "Gerudo Valley"],
      [0x68, "Hyrule Castle Ω"],
      [0x69, "Congo Jungle DL"],
      [0x6a, "Congo Jungle Ω"],
      [0x6b, "Peach's Castle DL"],
      [0x6c, "Peach's Castle Ω"],
      [0x6f, "Goomba Road"],
      [0x72, "Saffron City DL"],
      [0x75, "Sector Z Ω"],
      [0x76, "Saffron City Ω"],
      [0x77, "Yoshi's Island Ω"],
      [0x78, "Dream Land Ω"],
      [0x92, "Duel Zone DL"],
      [0xa4, "Pokemon Stadium 2"],
      [0xa9, "Winter Dream Land"],
      [0xb1, "Reverse Castle"],
      [0xb5, "Deku Tree DL"],
      [0xb6, "Crateria DL"],
      [0xc7, "Big Snowman"],
    ];
    for (const [id, expected] of commonRemixStages) {
      expect(getStageName(id)).toBe(expected);
      expect(defs201.getStageName(id, "en")).toBe(expected);
      expect(defs200.getStageName(id, "en")).toBe(expected);
      expect(defs152.getStageName(id, "en")).toBe(expected);
    }

    // 1.5.2 -> 2.0.x renames
    const renamedStages: readonly [number, string, string][] = [
      [0x5d, "Corneria City", "Raid Blue"],
      [0x5f, "Osohe Castle", "Pigmask Fortress"],
      [0x74, "Zebes DL", "Planet Zebes DL"],
      [0x79, "Zebes Ω", "Planet Zebes Ω"],
    ];
    for (const [id, name152, name20x] of renamedStages) {
      expect(defs152.stageNames.en[id]).toBe(name152);
      expect(
        getStageName(id, { goodName: GoodName.SmashRemix1_5_2, lang: "en" }),
      ).toBe(name152);
      expect(
        getStageName(id, { goodName: GoodName.SmashRemix1_5_2, lang: "ja" }),
      ).toBe(name152);
      expect(defs200.getStageName(id, "en")).toBe(name20x);
      expect(defs201.getStageName(id, "en")).toBe(name20x);
      expect(defs201.getStageName(id, "ja")).toBe(name20x);
    }

    // Stages added in 2.0.0 (0xC8-0xD6): present in 2.0.0/2.0.1, unknown in 1.5.2
    const stages200Plus: readonly [number, string][] = [
      [0xc8, "Dream Land Beta DL"],
      [0xc9, "LMAO Castle"],
      [0xca, "Discovery Falls"],
      [0xd1, "Soccer"],
      [0xd2, "Time Twister"],
      [0xd4, "N. Sanity Beach"],
      [0xd5, "Snow Go"],
      [0xd6, "Future Frenzy"],
    ];
    for (const [id, expected] of stages200Plus) {
      expect(defs201.getStageName(id, "en")).toBe(expected);
      expect(defs200.getStageName(id, "en")).toBe(expected);
      expect(defs152.stageNames.en[id]).toBeUndefined();
      expect(defs152.getStageName(id, "en")).toBe(`Stage 0x${id.toString(16)}`);
      expect(defs152.getStageName(id, "ja")).toBe(
        `ステージ 0x${id.toString(16)}`,
      );
    }
    for (let id = 0xc8; id <= 0xd7; id++) {
      expect(defs152.stageNames.en[id]).toBeUndefined();
      expect(defs152.getStageName(id, "en")).toBe(`Stage 0x${id.toString(16)}`);
    }

    // Stage added in 2.0.1 (0xD7): present in 2.0.1, unknown in 2.0.0 and 1.5.2
    expect(defs201.getStageName(0xd7, "en")).toBe("Autumn How to Play");
    expect(defs201.getStageName(0xd7, "ja")).toBe("Autumn How to Play");
    expect(defs200.stageNames.en[0xd7]).toBeUndefined();
    expect(defs200.getStageName(0xd7, "en")).toBe("Stage 0xd7");
    expect(defs200.getStageName(0xd7, "ja")).toBe("ステージ 0xd7");
    expect(defs152.getStageName(0xd7, "en")).toBe("Stage 0xd7");
    expect(defs152.getStageName(0xd7, "ja")).toBe("ステージ 0xd7");

    // Unknown IDs above 0xD7 (including Random sentinel 0xDE)
    expect(defs201.getStageName(0xd8, "en")).toBe("Stage 0xd8");
    expect(defs201.getStageName(0xde, "en")).toBe("Stage 0xde");
    expect(defs201.getStageName(0xde, "ja")).toBe("ステージ 0xde");

    // Japanese lookup keeps translations and falls back to English for Remix-only stages
    expect(defs201.getStageName(0x31, "ja")).toBe("戦場");
    expect(defs201.getStageName(0x39, "ja")).toBe("夢の泉");
    expect(defs201.getStageName(0xa9, "ja")).toBe("Winter Dream Land");
    expect(defs201.getStageName(0x78, "ja")).toBe("Dream Land Ω");
  });
});
