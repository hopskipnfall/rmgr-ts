#include "Replay/RmgrWriter.hpp"
#include "Replay/RmgrFormat.hpp"
#include "Replay/Smash64Format.hpp"
#include <zlib.h>
#include <cstdio>
#include <vector>
using namespace rmgk::replay;
using namespace rmgk::replay::smash64;
int main(int argc, char** argv) {
    RmgrWriter w;
    w.Reset();
    if (!w.WriteEventPayloads(kSmash64EventPayloads)) return 1;
    MatchStartData ms;
    ms.playerNames = {"Alice", "Bob", "", ""};
    ms.slotType = {SlotType::Human, SlotType::Human, SlotType::Empty, SlotType::Empty};
    if (!w.WriteMatchStart(ms)) return 2;
    SessionSettingsData ss;
    ss.countPerOp = 2; ss.countPerOpDenomPot = 0; ss.siDmaDuration = 0x900; ss.expansionPak = 1; ss.saveType = 0; ss.randomizeInterrupt = 0; ss.saveSource = 1;
    // 30 ASCII + "é" (2 bytes) + "x" => 33 bytes -> cut to 32 incl é (exactly 32, no terminator)
    ss.gfxPlugin = MakePluginId("C:\\plugins\\abcdefghijklmnopqrstuvwxyz0123\xC3\xA9x.DLL");
    // 31 ASCII + "é" => 33 -> é dropped, 31 bytes
    ss.rspPlugin = MakePluginId("/usr/lib/RMG/abcdefghijklmnopqrstuvwxyz01234\xC3\xA9.so");
    ss.frameBufferEmulation = FrameBufferEmulationByte(1);
    if (!w.WriteSessionSettings(ss)) return 3;
    MatchSettingsInput msi;
    msi.matchInfo.stageId = 1; msi.matchInfo.gameType = 2; msi.matchInfo.stockCountSetting = 3; msi.matchInfo.damageRatio = 100;
    msi.matchInfo.timeLimitMinutes = 100; msi.matchInfo.backupErrorFlags = 0;
    for (int p = 0; p < 2; ++p) { msi.ports[p].slotType = 0; msi.ports[p].seated = true; msi.ports[p].characterId = p; msi.ports[p].team = p; msi.ports[p].stocksRemaining = 4; }
    if (!WriteMatchSettings(w, msi)) return 4;
    for (int f = 0; f < 3; ++f) {
        for (std::uint8_t p = 0; p < 2; ++p) {
            InputFrameData in; in.frame = f; in.port = p; in.buttons = 0x8000; in.stickX = 10; in.stickY = -5;
            if (!w.WriteInputFrame(in)) return 5;
            PortPlayerState st; st.positionX = 1.5f * f; st.facingDirection = 1;
            if (!WriteStateFrame(w, f, p, msi.ports[p], st)) return 6;
        }
        ItemObject held{0x80123450u, 4, 21, -69.8f, 341.6f, 113.8f, 1.0f, 1.0f, 1};
        ItemObject free{0x80123460u, 4, 3, 100.f, 200.f, 0.f, 2.0f, 2.0f, kItemNotHeld};
        ItemObject wp{0x80123470u, 5, 2, 5.f, 6.f, 7.f, 5.0f, 5.0f, kItemNotHeld};
        if (!WriteItemUpdate(w, f, held) || !WriteItemUpdate(w, f, free) || !WriteItemUpdate(w, f, wp)) return 7;
    }
    MatchEndData me; me.finalFrame = 2; me.endReason = MatchEndReason::Normal;
    if (!w.WriteMatchEnd(me)) return 8;
    if (!WriteMatchResult(w, msi.ports)) return 9;
    auto raw = w.CopyBytes();
    uLongf clen = compressBound(raw.size());
    std::vector<std::uint8_t> comp(clen);
    if (compress2(comp.data(), &clen, raw.data(), raw.size(), 9) != Z_OK) return 10;
    HeaderInfo hi; hi.familyVersion = kSmash64FamilyVersion; hi.gameFamily = "smash64"; hi.goodName = "SmashRemix2.0.1"; hi.clientName = "RMG-K vtest"; hi.recordedAtEpochMillis = 1700000000000ull; hi.fileId = GenerateFileId();
    auto hdr = SerializeHeader(hi, raw.size(), clen);
    FILE* fp = std::fopen(argv[1], "wb");
    std::fwrite(hdr.data(), 1, hdr.size(), fp); std::fwrite(comp.data(), 1, clen, fp); std::fclose(fp);
    FILE* fr = std::fopen(argv[2], "wb"); std::fwrite(raw.data(), 1, raw.size(), fr); std::fclose(fr);
    return 0;
}
