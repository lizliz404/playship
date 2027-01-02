# Cold-Start Multimodal Critic

Real audiovisual playthrough recorder + zero-context review rubric for games and interactive web products.

Static builds, 0 console errors, audio RMS numbers, and desktop screenshots do **not** catch ugly BGM, janky card curves, misaligned VFX on 3-card hands, confusing first-5-second UX, or AI-slop chrome. This harness records a real player click-through (live screen frames + live Web Audio BGM/SFX) into an H.264 + AAC MP4 so an isolated multimodal critic can watch and listen like a skeptical first-time user.

## Usage

```bash
# Record live URL in mobile preset (390x844 @2x)
node critic/record-playthrough.mjs \
  --url https://example.com/play/my-game/ \
  --preset mobile \
  --scenario critic/scenarios/example-card-game.mjs \
  --out ./tmp/critic/mobile-playthrough.mp4

# Record local dist directory in desktop preset (1366x820)
node critic/record-playthrough.mjs \
  --dist ./my-game/dist \
  --preset desktop \
  --out ./tmp/critic/desktop-playthrough.mp4
```

### Flags
- `--url <url>` or `--dist <dir>`: Target live URL or local static build directory (served over ephemeral `127.0.0.1` HTTP).
- `--preset mobile|desktop`: `mobile` = 390×844 @2x touch, `desktop` = 1366×820.
- `--out <path.mp4>`: Output MP4 path (H.264 + AAC, `+faststart`).
- `--scenario <file.mjs>`: Optional ESM module exporting `export async function run(page, helpers)`. If omitted, runs a built-in heuristic playthrough (Intro → Start → play cards/elements → Settings).
- `--duration <sec>`: Target duration for the default heuristic playthrough (default `26`).
- `--keyframes <dir>`: Optional directory to also dump PNG keyframes at major transitions.

### How Audio + Video Sync Works
1. Before page load, an init script wraps `AudioContext` (and `webkitAudioContext`) plus `AudioNode.prototype.connect` to mirror every node connected to `ctx.destination` through a unity `GainNode` tap into a `MediaStreamAudioDestinationNode` recorded by native `MediaRecorder` Opus (`audio/webm;codecs=opus` @ 192 kbps, falling back to `audio/webm`, 250 ms chunks) — zero `ScriptProcessorNode` crackle. Recording starts automatically when `ctx.state === "running"` (and tracks each context's exact `startOffsetMs`).
2. Simultaneously, CDP `Page.startScreencast` captures real browser frames with exact wall-clock timestamps.
3. On completion, the recorded WebM/Opus tracks are exported, decoded/resampled to 48 kHz stereo float, time-aligned via `adelay`, padded/mixed into an exact-length 48 kHz stereo PCM WAV with `ffmpeg`, and muxed with the timestamped frames (`concat` demuxer) into a synced H.264 + AAC MP4 (`+faststart`), then verified via `ffprobe` and `ffmpeg -af volumedetect`.

## Cold-Start Critic Review Rubric (Hostile First-Time User Lens)

Pass the recorded MP4 to a **fresh, zero-context multimodal reviewer** (no implementation history, no author excuses — only the video, `KERNEL.md`, and relevant `standards/` documents). Grade strictly on:

1. **Audio Pleasantness (Listen, Don't Just Check RMS)**: Is the BGM genuinely pleasant to loop for 5 minutes? Any harsh highs, piercing synth timbre, jarring volume jumps, clipping, or dead silence? Do click/play/shatter SFX feel crisp and cohesive?
2. **First-5-Second Comprehension**: On Intro and Turn 1, does a stranger immediately know what to tap and why—without reading a wall of text? Is the first-run guide light, non-blocking, and obvious?
3. **Motion, Curves & Dynamic Edge Cases**: Watch card fan curves, hover lifts, targeting arcs, and particle origins across changing hand sizes (5 → 4 → 3 → 2 cards). Do effects originate from the actual card position? Any layout jump, jitter, or clipped animation?
4. **Zero Dev Jargon & Zero AI-Slop**: Flag exposed seeds, debug strings, mixed-language titles, unexplained progress bars, mystery wide buttons, over-glowing gold gradients, or cluttered chrome that cannot justify its existence.
5. **Mobile Ergonomics (390×844)**: Are touch targets comfortable, text legible without squinting, bottom trays clear, and zero elements overlapping or clipped?
6. **Settings & Basics**: Are audio controls sane (Music + SFX, not fragmented sub-knobs), with basic essentials (language, speed, replay guide, restart, return to title)?

## Auto-Reject Loop

- **Verdict**: `PASS` (ready to deploy/notify) or `REJECT` (concrete timestamped defects with severity).
- On `REJECT`: feed the timestamped defect list back to the implementation worker, fix root causes, re-record both affected viewports, and re-run a fresh Cold-Start Critic pass.
- **Pre-Deploy Gate**: No user-facing game or page ships to production or gets announced until the Cold-Start Critic returns `PASS` on the actual recorded audiovisual playthrough.
