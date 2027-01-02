#!/usr/bin/env node
/**
 * Cold-Start Multimodal Critic — Real Playthrough Recorder (Video + Live Web Audio)
 *
 * Captures real headless Chrome screen frames (CDP Page.startScreencast) AND
 * live Web Audio output (AudioContext destination tap -> stereo 16-bit PCM WAV),
 * then muxes them in exact wall-clock sync into an H.264 + AAC MP4 via ffmpeg.
 *
 * Usage:
 *   node record-playthrough.mjs --url https://example.com/play/my-game/ --preset mobile --out ./out.mp4
 *   node record-playthrough.mjs --dist ./my-game/dist --preset desktop --scenario ./scenarios/example-card-game.mjs --out ./out.mp4
 */

import fs from "node:fs";
import fsp from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const PRESETS = {
  mobile: {
    width: 390,
    height: 844,
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  },
  desktop: {
    width: 1366,
    height: 820,
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
    userAgent:
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  },
};

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".wav": "audio/wav",
  ".toml": "text/plain; charset=utf-8",
};

function parseArgs(argv) {
  const args = {
    url: null,
    dist: null,
    preset: "mobile",
    out: null,
    scenario: null,
    duration: 26,
    fps: 30,
    keyframes: null,
    chrome: process.env.CHROME_PATH || null,
  };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = argv[i + 1];
    if (k === "--url" && v) { args.url = v; i++; }
    else if (k === "--dist" && v) { args.dist = path.resolve(v); i++; }
    else if (k === "--preset" && v) { args.preset = v; i++; }
    else if (k === "--out" && v) { args.out = path.resolve(v); i++; }
    else if (k === "--scenario" && v) { args.scenario = path.resolve(v); i++; }
    else if (k === "--duration" && v) { args.duration = Number(v); i++; }
    else if (k === "--fps" && v) { args.fps = Number(v); i++; }
    else if (k === "--keyframes" && v) { args.keyframes = path.resolve(v); i++; }
    else if (k === "--chrome" && v) { args.chrome = v; i++; }
    else if (k === "-h" || k === "--help") {
      console.log(`Usage:
  node record-playthrough.mjs (--url <url> | --dist <dir>) --out <file.mp4> [options]

Options:
  --url <url>          Live URL to record
  --dist <dir>         Local static dist directory (served over ephemeral 127.0.0.1 HTTP)
  --preset <name>      Viewport preset: mobile (390x844 @2x, default) | desktop (1366x820)
  --out <path.mp4>     Output MP4 path (required)
  --scenario <file>    Optional ESM scenario module exporting async function run(page, helpers)
  --duration <sec>     Target duration for default click-through (default: 26)
  --fps <n>            Output video framerate (default: 30)
  --keyframes <dir>    Optional directory to save keyframe PNGs at major transitions
  --chrome <path>      Optional path to Chrome/Chromium binary`);
      process.exit(0);
    }
  }
  if (!args.url && !args.dist) {
    throw new Error("Must pass --url <url> or --dist <dir>");
  }
  if (!args.out) {
    throw new Error("Must pass --out <path.mp4>");
  }
  if (!PRESETS[args.preset]) {
    throw new Error(`Unknown --preset "${args.preset}". Use mobile or desktop.`);
  }
  return args;
}

async function loadPlaywright() {
  for (const name of ["playwright-core", "playwright"]) {
    try {
      const mod = await import(name);
      if (mod?.chromium) return mod;
    } catch {}
  }
  const candidates = [];
  if (process.env.PLAYWRIGHT_CORE_PATH) candidates.push(process.env.PLAYWRIGHT_CORE_PATH);
  candidates.push("/usr/local/lib/node_modules/playwright-core/index.js");
  // Scan global pnpm store if present
  try {
    const pnpmBase = "/usr/local/lib/pnpm/5/.pnpm";
    if (fs.existsSync(pnpmBase)) {
      for (const entry of fs.readdirSync(pnpmBase)) {
        if (entry.startsWith("playwright-core@")) {
          candidates.push(path.join(pnpmBase, entry, "node_modules/playwright-core/index.js"));
        }
      }
    }
  } catch {}
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      const mod = await import(pathToFileURL(p).href);
      if (mod?.chromium) return mod;
      if (mod?.default?.chromium) return mod.default;
    }
  }
  throw new Error("Could not locate playwright-core. Install playwright-core or set PLAYWRIGHT_CORE_PATH.");
}

function findChrome(explicitPath) {
  const candidates = [
    explicitPath,
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return undefined;
}

function startStaticServer(distDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      try {
        const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
        let rel = decodeURIComponent(reqUrl.pathname).replace(/^\/+/, "");
        if (!rel || rel.endsWith("/")) rel += "index.html";
        let filePath = path.resolve(distDir, rel);
        if (!filePath.startsWith(distDir)) {
          res.writeHead(403);
          res.end("Forbidden");
          return;
        }
        if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
          filePath = path.join(distDir, "index.html");
        }
        const ext = path.extname(filePath).toLowerCase();
        const data = await fsp.readFile(filePath);
        res.writeHead(200, {
          "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
          "Cache-Control": "no-store",
        });
        res.end(data);
      } catch (err) {
        res.writeHead(500);
        res.end(String(err));
      }
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}/` });
    });
  });
}

/**
 * Injected BEFORE page load: taps every AudioContext's destination so all live
 * Web Audio BGM + SFX played during real interaction are captured as stereo PCM.
 */
function buildAudioTapInitScript() {
  return () => {
    if (window.__criticAudioInstalled) return;
    window.__criticAudioInstalled = true;

    const state = {
      t0: performance.now(),
      sampleRate: 48000,
      recorders: [], // { ctx, dest, recorder, blobs, startOffsetMs, started, mimeType }
      connectCount: 0,
    };
    window.__criticAudio = state;

    const OrigAudioContext = window.AudioContext || window.webkitAudioContext;
    if (!OrigAudioContext) return;

    const origConnect = AudioNode.prototype.connect;

    function pickMimeType() {
      if (typeof MediaRecorder === "undefined") return "";
      const candidates = [
        "audio/webm;codecs=opus",
        "audio/webm",
      ];
      for (const m of candidates) {
        try {
          if (MediaRecorder.isTypeSupported(m)) return m;
        } catch {}
      }
      return "";
    }

    function startRecorderEntry(entry) {
      if (entry.started) return;
      if (entry.ctx.state !== "running") return;
      try {
        const mimeType = pickMimeType();
        const opts = mimeType ? { mimeType, audioBitsPerSecond: 192000 } : { audioBitsPerSecond: 192000 };
        const rec = new MediaRecorder(entry.dest.stream, opts);
        entry.mimeType = rec.mimeType || mimeType || "audio/webm";
        entry.blobs = [];
        rec.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) entry.blobs.push(ev.data);
        };
        entry.startOffsetMs = Math.max(0, performance.now() - state.t0);
        entry.recorder = rec;
        entry.started = true;
        rec.start(250);
      } catch {}
    }

    function installTapOnContext(ctx) {
      if (ctx.__criticTap) return ctx.__criticTap;
      try {
        state.sampleRate = ctx.sampleRate || 48000;
        const tap = ctx.createGain();
        tap.gain.value = 1;
        const dest = ctx.createMediaStreamDestination();
        origConnect.call(tap, dest);

        const entry = {
          ctx,
          dest,
          recorder: null,
          blobs: [],
          startOffsetMs: 0,
          started: false,
          mimeType: "audio/webm",
        };
        state.recorders.push(entry);

        if (ctx.state === "running") {
          startRecorderEntry(entry);
        }
        ctx.addEventListener("statechange", () => {
          if (ctx.state === "running") {
            startRecorderEntry(entry);
          }
        });

        ctx.__criticTap = tap;
        ctx.__criticDest = dest;
        return tap;
      } catch {
        return null;
      }
    }

    AudioNode.prototype.connect = function patchedConnect(destination, ...rest) {
      const result = origConnect.call(this, destination, ...rest);
      try {
        const ctx = this.context;
        const isOffline =
          typeof OfflineAudioContext !== "undefined" && ctx instanceof OfflineAudioContext;
        if (
          ctx &&
          !isOffline &&
          destination === ctx.destination &&
          this !== ctx.__criticTap &&
          this !== ctx.__criticDest
        ) {
          const tap = installTapOnContext(ctx);
          if (tap) {
            const outIdx = typeof rest[0] === "number" ? rest[0] : 0;
            origConnect.call(this, tap, outIdx, 0);
            state.connectCount++;
          }
        }
      } catch {}
      return result;
    };

    class PatchedAudioContext extends OrigAudioContext {
      constructor(...args) {
        super(...args);
        installTapOnContext(this);
      }
    }
    window.AudioContext = PatchedAudioContext;
    if (window.webkitAudioContext) {
      window.webkitAudioContext = PatchedAudioContext;
    }

    window.__criticResetAudioClock = () => {
      state.t0 = performance.now();
      for (const entry of state.recorders) {
        if (entry.started && entry.recorder && entry.recorder.state === "recording") {
          try { entry.recorder.stop(); } catch {}
          entry.started = false;
          entry.blobs = [];
          startRecorderEntry(entry);
        }
      }
    };

    window.__criticExportAudioTracks = async () => {
      const tracks = [];
      for (const entry of state.recorders) {
        if (!entry.started || !entry.recorder) continue;
        if (entry.recorder.state !== "inactive") {
          await new Promise((resolve) => {
            entry.recorder.addEventListener("stop", resolve, { once: true });
            try { entry.recorder.stop(); } catch { resolve(); }
          });
        }
        const blob = new Blob(entry.blobs, { type: entry.mimeType || "audio/webm" });
        if (blob.size === 0) continue;
        const buf = await blob.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let binary = "";
        const step = 0x8000;
        for (let i = 0; i < bytes.length; i += step) {
          binary += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
        }
        tracks.push({
          startOffsetMs: entry.startOffsetMs,
          mimeType: entry.mimeType,
          base64: btoa(binary),
          bytes: bytes.length,
        });
      }
      return {
        tracks,
        sampleRate: state.sampleRate,
        connectCount: state.connectCount,
      };
    };
  };
}

/**
 * Default game-agnostic heuristic playthrough when no --scenario is supplied.
 */
async function defaultPlaythrough(page, helpers) {
  await helpers.mark("01-intro");
  await helpers.wait(2200);

  // 1. Click primary start/play button on Intro screen if present
  const startClicked = await helpers.clickFirstVisible([
    "button.v10-cta-primary",
    'button:has-text("开始")',
    'button:has-text("Start")',
    'button:has-text("Play")',
    'button:has-text("PLAY")',
    'button:has-text("进入")',
  ]);
  if (startClicked) {
    await helpers.wait(2400);
    await helpers.mark("02-after-start");
  }

  // 2. Play interactive cards/elements across ~14s
  const deadline = Date.now() + Math.max(8, helpers.duration - 11) * 1000;
  let step = 0;
  while (Date.now() < deadline && step < 12) {
    step++;
    const guided = page.locator(".v10-card-guided.card-playable, [data-guided='true']").first();
    if (await guided.isVisible().catch(() => false)) {
      await helpers.hoverThenClick(guided, 600);
      await helpers.wait(1500);
      continue;
    }
    const playable = page.locator(".card-playable, button.game-card:not([disabled])");
    const count = await playable.count().catch(() => 0);
    if (count > 0) {
      const target = playable.nth(Math.min(1, count - 1));
      await helpers.hoverThenClick(target, 700);
      await helpers.wait(1400);
      continue;
    }
    // Try ending turn or advancing encounter
    const advanced = await helpers.clickFirstVisible([
      'button:has-text("结束回合")',
      'button:has-text("End Turn")',
      'button:has-text("继续")',
      'button:has-text("下一")',
      'button:has-text("Continue")',
      'button:has-text("Next")',
    ]);
    await helpers.wait(advanced ? 1600 : 1000);
  }

  await helpers.mark("03-mid-play");

  // 3. Open Settings modal to inspect controls
  const openedSettings = await helpers.clickFirstVisible([
    'button[aria-label*="设置"]',
    'button[aria-label*="Settings"]',
    'button[title*="设置"]',
    'button[title*="Settings"]',
  ]);
  if (openedSettings) {
    await helpers.wait(2400);
    await helpers.mark("04-settings");
    await page.keyboard.press("Escape").catch(() => {});
    await helpers.wait(1000);
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const preset = PRESETS[args.preset];
  const pw = await loadPlaywright();
  const executablePath = findChrome(args.chrome);

  await fsp.mkdir(path.dirname(args.out), { recursive: true });
  if (args.keyframes) {
    await fsp.mkdir(args.keyframes, { recursive: true });
  }

  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), "critic-rec-"));
  const framesDir = path.join(tmpDir, "frames");
  await fsp.mkdir(framesDir, { recursive: true });

  let staticSrv = null;
  let targetUrl = args.url;
  if (args.dist) {
    staticSrv = await startStaticServer(args.dist);
    targetUrl = staticSrv.url;
  }

  console.log(`[critic-recorder] target=${targetUrl} preset=${args.preset} (${preset.width}x${preset.height}@${preset.deviceScaleFactor}x)`);

  const browser = await pw.chromium.launch({
    headless: true,
    executablePath,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--autoplay-policy=no-user-gesture-required",
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
      "--disable-backgrounding-occluded-windows",
    ],
  });

  const consoleErrors = [];
  const pageErrors = [];
  const frames = []; // { file, tSec }
  let recordStartMs = 0;

  try {
    const context = await browser.newContext({
      viewport: { width: preset.width, height: preset.height },
      deviceScaleFactor: preset.deviceScaleFactor,
      isMobile: preset.isMobile,
      hasTouch: preset.hasTouch,
      userAgent: preset.userAgent,
      locale: "zh-CN",
    });

    await context.addInitScript(buildAudioTapInitScript());
    const page = await context.newPage();

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(String(err)));

    await page.goto(targetUrl, { waitUntil: "networkidle", timeout: 30000 });
    await page.waitForTimeout(500);

    // Sync audio clock & start CDP screencast simultaneously
    const cdp = await context.newCDPSession(page);
    await page.evaluate(() => window.__criticResetAudioClock?.());
    recordStartMs = performance.now();

    let frameIdx = 0;
    cdp.on("Page.screencastFrame", async (ev) => {
      const tSec = Math.max(0, (performance.now() - recordStartMs) / 1000);
      const idx = ++frameIdx;
      const file = path.join(framesDir, `frame_${String(idx).padStart(5, "0")}.jpg`);
      try {
        await fsp.writeFile(file, Buffer.from(ev.data, "base64"));
        frames.push({ file, tSec });
      } catch {}
      try {
        await cdp.send("Page.screencastFrameAck", { sessionId: ev.sessionId });
      } catch {}
    });

    await cdp.send("Page.startScreencast", {
      format: "jpeg",
      quality: 88,
      everyNthFrame: 1,
    });

    // Capture an immediate initial frame so t=0 is never empty
    const initShot = path.join(framesDir, "frame_00000.jpg");
    await page.screenshot({ path: initShot, type: "jpeg", quality: 88 });
    frames.unshift({ file: initShot, tSec: 0 });

    const helpers = {
      duration: args.duration,
      preset: args.preset,
      async wait(ms) {
        await page.waitForTimeout(ms);
      },
      async mark(label) {
        if (!args.keyframes) return;
        const p = path.join(args.keyframes, `${label}.png`);
        await page.screenshot({ path: p }).catch(() => {});
      },
      async clickFirstVisible(selectors) {
        for (const sel of selectors) {
          const loc = page.locator(sel).first();
          if (await loc.isVisible().catch(() => false)) {
            await loc.click({ timeout: 4000 }).catch(() => {});
            return sel;
          }
        }
        return null;
      },
      async hoverThenClick(locator, hoverMs = 650) {
        const box = await locator.boundingBox().catch(() => null);
        if (box) {
          const cx = box.x + box.width / 2;
          const cy = box.y + box.height / 2;
          await page.mouse.move(cx, cy, { steps: 10 });
          await page.waitForTimeout(hoverMs);
          await page.mouse.click(cx, cy);
        } else {
          await locator.click({ timeout: 4000 }).catch(() => {});
        }
      },
    };

    if (args.scenario) {
      const mod = await import(pathToFileURL(args.scenario).href);
      if (typeof mod.run !== "function") {
        throw new Error(`Scenario ${args.scenario} must export async function run(page, helpers)`);
      }
      await mod.run(page, helpers);
    } else {
      await defaultPlaythrough(page, helpers);
    }

    // Small tail hold so trailing SFX/reverb rings out cleanly
    await page.waitForTimeout(600);
    const totalDurationSec = Math.max(1, (performance.now() - recordStartMs) / 1000);

    await cdp.send("Page.stopScreencast").catch(() => {});

    // Export captured live Web Audio tracks (native MediaRecorder -> exact-length 48kHz stereo WAV)
    const audioResult = await page.evaluate(() => window.__criticExportAudioTracks?.());
    const wavPath = path.join(tmpDir, "audio.wav");
    const tracks = audioResult?.tracks || [];

    if (tracks.length === 0) {
      // Generate clean silent track if page never started Web Audio
      const sil = spawnSync(
        "ffmpeg",
        [
          "-y",
          "-f", "lavfi",
          "-i", "anullsrc=r=48000:cl=stereo",
          "-t", totalDurationSec.toFixed(3),
          "-c:a", "pcm_s16le",
          wavPath,
        ],
        { encoding: "utf8" }
      );
      if (sil.status !== 0) throw new Error(`ffmpeg silence failed: ${sil.stderr}`);
    } else {
      const ffInputs = [];
      const filterParts = [];
      const mixLabels = [];
      for (let i = 0; i < tracks.length; i++) {
        const tr = tracks[i];
        const trackFile = path.join(tmpDir, `track_${i}.webm`);
        await fsp.writeFile(trackFile, Buffer.from(tr.base64, "base64"));
        ffInputs.push("-i", trackFile);
        const delayMs = Math.max(0, Math.round(tr.startOffsetMs));
        const label = `a${i}`;
        filterParts.push(
          `[${i}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,adelay=${delayMs}|${delayMs},apad=whole_dur=${totalDurationSec.toFixed(3)}[${label}]`
        );
        mixLabels.push(`[${label}]`);
      }
      let filterComplex = filterParts.join(";");
      let outMap = mixLabels[0];
      if (mixLabels.length > 1) {
        filterComplex += `;${mixLabels.join("")}amix=inputs=${mixLabels.length}:duration=longest:normalize=0[amixed]`;
        outMap = "[amixed]";
      }
      const mixProc = spawnSync(
        "ffmpeg",
        [
          "-y",
          ...ffInputs,
          "-filter_complex", filterComplex,
          "-map", outMap,
          "-t", totalDurationSec.toFixed(3),
          "-ar", "48000",
          "-ac", "2",
          "-c:a", "pcm_s16le",
          wavPath,
        ],
        { encoding: "utf8" }
      );
      if (mixProc.status !== 0) {
        throw new Error(`ffmpeg audio mix failed: ${mixProc.stderr}`);
      }
    }

    console.log(
      `[critic-recorder] captured frames=${frames.length}, duration=${totalDurationSec.toFixed(2)}s, audioTracks=${tracks.length} (mime=${tracks[0]?.mimeType || "none"}, bytes=${tracks.reduce((s, t) => s + t.bytes, 0)}, connects=${audioResult?.connectCount || 0}, sr=${audioResult?.sampleRate || 48000})`
    );

    // Build ffmpeg concat manifest with exact real-time durations
    frames.sort((a, b) => a.tSec - b.tSec);
    const concatLines = [];
    for (let i = 0; i < frames.length; i++) {
      const cur = frames[i];
      const nextT = i + 1 < frames.length ? frames[i + 1].tSec : totalDurationSec;
      const dur = Math.max(1 / 60, nextT - cur.tSec);
      concatLines.push(`file '${cur.file.replace(/'/g, "'\\''")}'`);
      concatLines.push(`duration ${dur.toFixed(6)}`);
    }
    // ffmpeg concat demuxer requires repeating the final file line
    concatLines.push(`file '${frames[frames.length - 1].file.replace(/'/g, "'\\''")}'`);
    const concatPath = path.join(tmpDir, "frames.txt");
    await fsp.writeFile(concatPath, concatLines.join("\n") + "\n", "utf8");

    // Mux H.264 + AAC MP4
    const ff = spawnSync(
      "ffmpeg",
      [
        "-y",
        "-f", "concat",
        "-safe", "0",
        "-i", concatPath,
        "-i", wavPath,
        "-c:v", "libx264",
        "-preset", "medium",
        "-crf", "20",
        "-pix_fmt", "yuv420p",
        "-r", String(args.fps),
        "-vsync", "cfr",
        "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2",
        "-c:a", "aac",
        "-b:a", "160k",
        "-ar", String(audioResult.sampleRate || 48000),
        "-movflags", "+faststart",
        "-t", totalDurationSec.toFixed(3),
        args.out,
      ],
      { encoding: "utf8" }
    );
    if (ff.status !== 0) {
      throw new Error(`ffmpeg failed (exit ${ff.status}):\n${ff.stderr}`);
    }

    // Verify with ffprobe + volumedetect
    const probeJson = execFileSync(
      "ffprobe",
      ["-v", "error", "-show_streams", "-show_format", "-of", "json", args.out],
      { encoding: "utf8" }
    );
    const probe = JSON.parse(probeJson);
    const vStream = probe.streams?.find((s) => s.codec_type === "video");
    const aStream = probe.streams?.find((s) => s.codec_type === "audio");

    const volProc = spawnSync(
      "ffmpeg",
      ["-i", args.out, "-af", "volumedetect", "-f", "null", "-"],
      { encoding: "utf8" }
    );
    const meanMatch = volProc.stderr.match(/mean_volume:\s*([-\d.]+)\s*dB/);
    const maxMatch = volProc.stderr.match(/max_volume:\s*([-\d.]+)\s*dB/);
    const meanDb = meanMatch ? Number(meanMatch[1]) : null;
    const maxDb = maxMatch ? Number(maxMatch[1]) : null;

    const summary = {
      output: args.out,
      durationSec: Number(probe.format?.duration || totalDurationSec),
      sizeBytes: Number(probe.format?.size || 0),
      video: vStream
        ? { codec: vStream.codec_name, width: vStream.width, height: vStream.height, fps: vStream.r_frame_rate }
        : null,
      audio: aStream
        ? { codec: aStream.codec_name, sampleRate: Number(aStream.sample_rate), channels: aStream.channels, meanDb, maxDb }
        : null,
      consoleErrors,
      pageErrors,
    };

    console.log("[critic-recorder] DONE:", JSON.stringify(summary, null, 2));
    if (!vStream || !aStream) {
      throw new Error("Verification failed: missing video or audio stream in output MP4.");
    }
    if (maxDb === null || maxDb <= -70) {
      console.warn("[critic-recorder] WARNING: audio track appears silent (max_volume <= -70 dB).");
    }
  } finally {
    await browser.close().catch(() => {});
    if (staticSrv) staticSrv.server.close();
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

main().catch((err) => {
  console.error("[critic-recorder] ERROR:", err);
  process.exit(1);
});
