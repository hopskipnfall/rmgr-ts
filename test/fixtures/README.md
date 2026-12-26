# Fixtures

- `writer-v7-cpp.rmgr`: a synthetic `smash64` `familyVersion` 7 file produced by
  compiling the RMG-K C++ writer (RMG-K commit `e63437c9`, `Source/RMG-Core/Replay`)
  with a small generator program (`writer-v7-cpp.gen.cpp`, kept here for reference and not built by this repo: two ports, three frames, a held
  Link bomb held by port 1, a free item and a weapon per frame; a 32-byte
  `gfxPlugin` ending in `é`, a 31-byte `rspPlugin`, `frameBufferEmulation` 1). It
  holds no real match data.
- `writer-v5-*.rmgr`, `real-v4-trimmed.rmgr`: earlier writer outputs.
- `synthetic-v7-replayable.rmgr`: a synthetic `smash64` `familyVersion` 7 file
  with a real-style RMG-K client string, a countdown frame, and placeholder
  player names, shared with `rmgr-rs` to cover the `"replayable"` tier.
