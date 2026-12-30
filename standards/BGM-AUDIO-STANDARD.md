# Studio BGM & Adaptive Audio Standard

Status: permanent studio standard, established 2026-12-13. Companion to [INPUT-AND-UX-STANDARD.md](./INPUT-AND-UX-STANDARD.md) and [ADAPTIVE-VIEWPORT-STANDARD.md](./ADAPTIVE-VIEWPORT-STANDARD.md). Full due diligence: [evidence/2026-12-13-brainrush-bgm-global-dd.md](./evidence/2026-12-13-brainrush-bgm-global-dd.md).

This standard governs background music (BGM), adaptive audio, and promo soundtrack alignment for mobile Web arcade titles and mini-games built with **playship**.

## 1. Core Paradigm: Hybrid Bed + Adaptive Buffer/DSP + In-Key Procedural SFX

Do not ship pure real-time procedural BGM (`setTimeout` + dozens of `OscillatorNode`s/bar), and do not ship flat long stock MP3s that cannot react to gameplay or fit tight WeChat sub-400 KB main packages.

```mermaid
flowchart LR
    M["First-Party DAW / Synth Master (Exact BPM & Key)"] -->|"Lossless WAV Stems"| P["22s Promo Video Mix (-14 LUFS)"]
    M -->|"4-8 Bar Mono MP3 Bed (<= 65 KB)"| B["AudioBufferSourceNode (loop=true, 0 timers)"]
    G["Boot Pre-baked Procedural Pulse Buffer (0 KB disk)"] -->|"Sample-locked start(t0)"| F["FEVER GainNode"]
    B --> BG["BGM Bus (Ducking Gain)"]
    F --> BG
    BG --> LP["BiquadFilter (lowpass: Menu/Pause/Tension)"]
    LP --> OUT["Master Out (-18 LUFS bed / SFX +6..10 dB)"]
    S["Finite Procedural In-Key SFX (0 timers)"] --> OUT
```

1. **Pre-rendered compressed bed (`bgm-bed.mp3`)**: Carry real drum transients, bass weight, and harmonic warmth in one short loop (`4` or `8` bars) decoded once into an `AudioBufferSourceNode`.
2. **Sample-locked adaptive intensity layer**: Start a second `AudioBufferSourceNode` at the exact same `ctx.currentTime` (`t0`). For strict `<= 350 KiB` budgets, synthesize a 2-bar percussion/pulse `AudioBuffer` once at boot (`0 KB` bundle); for budgets `>= 420 KiB`, a second short compressed stem (`bgm-fever.mp3`) may be substituted with no API change.
3. **Zero-asset DSP layer**: Use one `BiquadFilterNode` (lowpass) for Menu/Pause/Countdown states and one `GainNode` for instant event ducking (`miss`, `unlock`, `record`).
4. **Finite procedural in-key SFX**: Keep one-shot gameplay SFX procedural and tuned to the BGM key (e.g., C-major pentatonic `STREAK_SCALE_HZ`). Each tone must schedule finite `start(t)` + `stop(t + d)` and disconnect `onended`.
5. **Single creative master for game + promo**: Export compressed runtime loops (`-18 LUFS`) and lossless `48 kHz / 24-bit WAV` promo stems (`-14 LUFS`) from the same composition, tempo, and key so marketing videos and the real game share one sonic identity.

## 2. Format, Loop Seam, and Loudness Contract

1. **Universal format**: Ship **MP3 with preserved LAME/Xing gapless header** (`48 kbps` CBR/ABR, `channels = 1` mono, `22050 Hz` or `24000 Hz`).
   - Never ship `.ogg` as a required single format (`InnerAudioContext` on iOS does not support `.ogg`).
   - Avoid unverified ffmpeg `.m4a` loops without CoreAudio/WebAudio trim verification (ffmpeg AAC muxing commonly leaves `10–31 ms` trailing padding).
2. **Mandatory loop-seam guard**: Wrap the `N`-second exact bar loop with `0.500 s` tail-wrap before `t=0` and `0.500 s` lead-wrap after the end (`N + 1.000 s` total), and set `source.loop = true`, `source.loopStart = 0.500`, `source.loopEnd = N + 0.500`, starting both bed and adaptive sources at `start(t0, 0.500)`. Playback stays strictly inside continuous audio regardless of decoder priming variance.
3. **Frequency pocket**: Carve **`-3 to -4 dB` around `600–2400 Hz`** in the BGM bed master so mobile speakers do not mask in-key SFX or UI chimes.
4. **Loudness & headroom**:
   - In-game BGM asset master: **`-18 LUFS (±1 LU)`**, true peak **`<= -1.0 dBTP`**. Relative mix: critical SFX `6–10 dB` above BGM bed.
   - Short-form promo video master (Douyin / Channels / Bilibili / YouTube): **`-14 LUFS (±1 LU)`**, true peak **`<= -1.0 dBTP`**.

## 3. Runtime Lifecycle & Platform Contract

1. **Single context, zero pre-gesture construction**: Never create `AudioContext` / `wx.createWebAudioContext()` before the first user gesture.
2. **Web lazy loading**: Never bundle BGM files into Web's initial JS/CSS payload (`0 KB` impact on `130 KB` initial budget). Fetch and decode asynchronously after first gesture.
3. **WeChat local read + detached buffer guard**: Read packaged BGM with `wx.getFileSystemManager().readFile`, retain the compressed `ArrayBuffer` in memory (`~54 KB`), and pass `rawBuffer.slice(0)` to `decodeAudioData` (since `decodeAudioData` detaches its input `ArrayBuffer`).
4. **WeChat iOS >= 17.5 High-Performance Mode recovery**: On `onShow`, if iOS `>= 17.5` high-performance mode is active, call `ctx.close()`, recreate `wx.createWebAudioContext()`, re-decode from `rawBuffer.slice(0)`, and restart synced `AudioBufferSourceNode` stems. Wire all lifecycle hooks (`onShow`, `onHide`, `onAudioInterruptionBegin`, `onAudioInterruptionEnd`) through `_system/wechat-kit/runtime/audioLifecycle.ts`.
5. **Graceful fallback**: If `wx.createWebAudioContext` is absent (`SDKVersion < 2.19.0`) or `decodeAudioData` fails, fall back to one reused `wx.createInnerAudioContext({ useWebAudioImplement: false })` playing `bgm-bed.mp3` with `loop = true`.
6. **Android 10-stream rule**: Never leave silent `gain = 0` oscillators running, and cap concurrent active SFX voices to `<= 6` so total streams stay under Android's 10-stream lossy threshold.

## 4. BrainRush Canonical Target Spec (120 BPM Dual-Use)

| Parameter | Canonical Value | Notes |
|---|---|---|
| **Tempo & Grid** | **`120 BPM`** (`2.000 s/bar`, `0.500 s/beat`, `0.250 s` 8th grid) | Aligns gameplay and `PROMO-22s.md` (`44 beats = 22.000 s`) |
| **Key & Palette** | **C Major / A Minor Pentatonic** | Matches `STREAK_SCALE_HZ` (`C5–G6`, `523.25–1567.98 Hz`) |
| **Loop Length** | **`4 bars (8.000 s)`** + `±0.500 s` seam wrap = `9.000 s` | `48 kbps` mono MP3 ≈ **`54 KB`** (`dist/` `~329 KiB < 350 KiB`) |
| **Menu Mode** | Same `bgm-bed` at `gain = 0.50`, `lowpass = 1100 Hz` | `0 KB` extra asset; seamless filter-open transition into Play |
| **Flow / FEVER** | `streak >= 5`: `feverGain = 0.45`; `streak >= 10`: `feverGain = 1.00` | Driven by pre-baked 2-bar `4.000 s` procedural `AudioBuffer` (`0.35 MB` RAM, `0 KB` disk) |
| **Miss / Pause** | `playMiss`: duck `bgmBus` `-12 dB` for `250 ms`, zero `feverGain`; Pause: `lowpass = 750 Hz`, `gain = 0.42` | Leaves tactile `playMiss` thud audible every time |
| **22s Promo Capabilities** | Flexible stem pack on `120 BPM` (`0.250 s` grid): `0.00` cold start; modular `1–2 beat` dropout window (e.g. `~7.00` for `playMiss`); `FEVER` drop window (e.g. `~8.25`); `600–2400 Hz` `-4 dB` SFX pocket; lowpass transition window; `17.00` conversion-section transition beat (keeping groove alive through dynamic gameplay/kinetic CTA); **`20.50–21.00` CTA sonic logo / final C-major hit** with clean tail by `22.00` | Lossless `48 kHz / 24-bit WAV` stems (`bed`, `drums`, `fever`, `riser`, `cta-hit`). **Visual editing owns final exact timestamps**; this is a modular audio-capability contract, not a static-end-card mandate |

## 5. Mandatory Acceptance Gates

Every game adopting this standard must enforce these bounds in automated audio verification and build gates:

| Metric | Hard Ceiling / Target | Gate Method |
|---|---|---|
| BGM JS timers / min | **`0`** (current BrainRush baseline: `500`) | Harness spy on `schedule` / `setTimeout` during playback |
| BGM `OscillatorNode`s / min | **`0`** (current BrainRush baseline: `413–492`) | Harness spy on `createOscillator` (allowed for finite SFX only) |
| Active BGM graph nodes | **`<= 6`** static nodes (`<= 2` `BufferSource`, `<= 3` `Gain`, `1` `BiquadFilter`) | Audio graph unit assertion |
| Steady-state JS audio CPU | **`< 0.1 ms/s`** | DevTools Performance / headless timing check |
| Decoded `AudioBuffer` RAM | **`<= 2.5 MB`** (BrainRush target: **`~1.94 MB`**) | Exact `length * channels * 4` byte budget assertion |
| WeChat audio bundle delta | **`<= 65 KB`** for `350 KiB` cap (total `dist/ <= 350 KiB`) | `verify-wechat-purity.mjs` |
| Web initial JS+CSS delta | **`0 KB`** | `verify-arch-gates.ts` (`<= 130 KB` raw) |
| Loudness & True Peak | Game BGM **`-18 LUFS (±1)`**; Promo **`-14 LUFS (±1)`**; Peak **`<= -1.0 dBTP`** | `ffmpeg -af ebur128=peak=true` check |
| Licensing & Chain of Title | **100% first-party owned** or documented Pro commercial buyout with stem + promo rights; **0 unverified AI free-tier / platform-library audio** | `THIRD-PARTY-LICENSES.txt` / studio asset manifest |
