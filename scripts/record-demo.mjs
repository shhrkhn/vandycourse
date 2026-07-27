#!/usr/bin/env node
/**
 * record-demo.mjs — automated GIF recorder for the Vandy RMP demo page.
 *
 * Implements SPEC.md sections 7, 7.1, 7.2 and 7.3.
 *
 *   node scripts/record-demo.mjs                 # full pipeline -> docs/demo/demo.gif
 *   node scripts/record-demo.mjs --serve-only    # static server on fixed port 4173
 *
 * Pipeline:
 *   1. Serve docs/ over a dependency-free node:http server (ephemeral port).
 *   2. Drive the page with Playwright Chromium (1000x680, recordVideo -> .webm),
 *      waiting on document.body.dataset.demoState — never on a fixed sleep for
 *      correctness (short cosmetic holds only, per SPEC 7.1).
 *   3. Convert the .webm to a looping GIF with a two-pass ffmpeg palette,
 *      automatically retrying at lower fps / fewer colors until it fits 5 MB.
 *   4. Copy the finished GIF to docs/demo/demo.gif and delete every intermediate.
 */

import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

// ---------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const DOCS_DIR = path.join(REPO_ROOT, 'docs');
const DEMO_DIR = path.join(DOCS_DIR, 'demo');
const DEMO_HTML = path.join(DEMO_DIR, 'index.html');
const OUTPUT_GIF = path.join(DEMO_DIR, 'demo.gif');

// ---------------------------------------------------------------------------
// Tunables (pinned by SPEC 7.1)
// ---------------------------------------------------------------------------

const VIEWPORT = { width: 1000, height: 680 }; // SPEC 7.1 (rev 3)
const HOLD_BEFORE_MS = 1200; // cosmetic hold on the "before" state
const HOLD_AFTER_MS = 2000; // cosmetic hold on the "after" state
const STATE_TIMEOUT_MS = 15000; // hard cap on any demoState wait
const GIF_WIDTH = 1000;
const MAX_BYTES = 5 * 1024 * 1024;
const SERVE_ONLY_PORT = 4173;

/** Retry ladder, applied in order until the GIF fits under MAX_BYTES (SPEC 7.1). */
const ENCODE_LADDER = [
  { fps: 13, maxColors: 256, label: '13 fps / 256 colors' },
  { fps: 12, maxColors: 256, label: '12 fps / 256 colors' },
  { fps: 12, maxColors: 128, label: '12 fps / 128 colors' },
];

const MIME_TYPES = new Map(
  Object.entries({
    '.html': 'text/html; charset=utf-8',
    '.htm': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.gif': 'image/gif',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.webm': 'video/webm',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.txt': 'text/plain; charset=utf-8',
    '.md': 'text/plain; charset=utf-8',
  }),
);

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const log = (msg) => console.log(`[record-demo] ${msg}`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class RecorderError extends Error {}

function fmtBytes(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB (${bytes.toLocaleString('en-US')} bytes)`;
}

/**
 * Reads width/height straight out of the GIF logical screen descriptor
 * (bytes 6..9, little-endian uint16 each). Avoids needing ffprobe, which
 * ffmpeg-static does not ship.
 */
async function readGifDimensions(gifPath) {
  const handle = await fsp.open(gifPath, 'r');
  try {
    const buf = Buffer.alloc(10);
    const { bytesRead } = await handle.read(buf, 0, 10, 0);
    if (bytesRead < 10) throw new RecorderError(`${gifPath} is too small to be a GIF.`);
    const sig = buf.toString('latin1', 0, 6);
    if (sig !== 'GIF87a' && sig !== 'GIF89a') {
      throw new RecorderError(`${gifPath} does not start with a GIF signature (got "${sig}").`);
    }
    return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8), signature: sig };
  } finally {
    await handle.close();
  }
}

// ---------------------------------------------------------------------------
// Static server (node:http only — no express, no `serve`; SPEC 7.2)
// ---------------------------------------------------------------------------

function createStaticServer(rootDir) {
  return http.createServer(async (req, res) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('400 Bad Request');
      return;
    }

    // Normalize to an OS path and refuse anything that escapes rootDir.
    const relative = pathname.replace(/^\/+/, '');
    let filePath = path.resolve(rootDir, relative);
    if (filePath !== rootDir && !filePath.startsWith(rootDir + path.sep)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('403 Forbidden');
      return;
    }

    try {
      let stat = await fsp.stat(filePath).catch(() => null);
      if (stat?.isDirectory()) {
        // Directory URLs without a trailing slash would break relative asset
        // refs in the served HTML, so redirect first.
        if (!pathname.endsWith('/')) {
          res.writeHead(301, { Location: `${pathname}/` });
          res.end();
          return;
        }
        filePath = path.join(filePath, 'index.html');
        stat = await fsp.stat(filePath).catch(() => null);
      }

      if (!stat || !stat.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(`404 Not Found: ${pathname}`);
        return;
      }

      const type = MIME_TYPES.get(path.extname(filePath).toLowerCase()) ?? 'application/octet-stream';
      res.writeHead(200, {
        'Content-Type': type,
        'Content-Length': stat.size,
        'Cache-Control': 'no-store',
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      fs.createReadStream(filePath).pipe(res);
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(`500 Internal Server Error: ${err.message}`);
    }
  });
}

function listen(server, port) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.off('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.off('error', onError);
      resolve(server.address());
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, '127.0.0.1');
  });
}

function closeServer(server) {
  return new Promise((resolve) => {
    if (!server.listening) return resolve();
    server.closeAllConnections?.();
    server.close(() => resolve());
  });
}

// ---------------------------------------------------------------------------
// ffmpeg resolution (SPEC 7.2: FFMPEG_PATH -> PATH -> ffmpeg-static)
// ---------------------------------------------------------------------------

function probeFfmpeg(bin) {
  const result = spawnSync(bin, ['-version'], {
    stdio: 'ignore',
    windowsHide: true,
    shell: false,
  });
  return result.status === 0;
}

async function resolveFfmpeg() {
  const tried = [];

  // 1. $FFMPEG_PATH
  const envPath = process.env.FFMPEG_PATH?.trim();
  if (envPath) {
    const resolved = path.resolve(envPath);
    if (fs.existsSync(resolved) && probeFfmpeg(resolved)) {
      return { bin: resolved, source: '$FFMPEG_PATH' };
    }
    tried.push(`$FFMPEG_PATH="${envPath}" (not runnable)`);
  } else {
    tried.push('$FFMPEG_PATH (not set)');
  }

  // 2. system ffmpeg on PATH — spawn resolves PATH natively on win32 and posix.
  if (probeFfmpeg('ffmpeg')) {
    return { bin: 'ffmpeg', source: 'system PATH' };
  }
  tried.push('ffmpeg on PATH (not found)');

  // 3. ffmpeg-static devDependency
  try {
    const mod = await import('ffmpeg-static');
    const staticPath = mod.default ?? mod;
    if (typeof staticPath === 'string' && staticPath && fs.existsSync(staticPath)) {
      if (process.platform !== 'win32') {
        try {
          await fsp.chmod(staticPath, 0o755);
        } catch {
          /* best effort */
        }
      }
      if (probeFfmpeg(staticPath)) {
        return { bin: staticPath, source: 'ffmpeg-static' };
      }
      tried.push(`ffmpeg-static at ${staticPath} (present but not runnable)`);
    } else {
      tried.push('ffmpeg-static (module resolved but binary missing on disk)');
    }
  } catch (err) {
    tried.push(`ffmpeg-static (import failed: ${err.message})`);
  }

  throw new RecorderError(
    [
      'Could not resolve an ffmpeg binary. Tried, in order:',
      ...tried.map((t) => `  - ${t}`),
      '',
      'Fix one of these:',
      '  1. Set FFMPEG_PATH to a full ffmpeg executable path, e.g.',
      '       PowerShell:  $env:FFMPEG_PATH = "C:\\ffmpeg\\bin\\ffmpeg.exe"',
      '       bash:        export FFMPEG_PATH=/usr/bin/ffmpeg',
      '  2. Install ffmpeg system-wide and make sure it is on PATH.',
      '  3. Install project devDependencies so ffmpeg-static is available:',
      '       npm install',
    ].join('\n'),
  );
}

function runFfmpeg(bin, args, { label }) {
  return new Promise((resolve, reject) => {
    // shell:false — Windows paths with backslashes/spaces are passed through
    // verbatim as argv entries, so no quoting or escaping is needed.
    const child = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true, shell: false });
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > 64_000) stderr = stderr.slice(-32_000);
    });
    child.on('error', (err) =>
      reject(new RecorderError(`Failed to launch ffmpeg for ${label}: ${err.message}`)),
    );
    child.on('close', (code) => {
      if (code === 0) return resolve();
      reject(
        new RecorderError(
          `ffmpeg failed during ${label} (exit code ${code}).\n--- ffmpeg stderr (tail) ---\n${stderr
            .split('\n')
            .slice(-30)
            .join('\n')}`,
        ),
      );
    });
  });
}

/** Two-pass palette encode: palettegen, then paletteuse. */
async function encodeGif({ ffmpeg, videoPath, palettePath, gifPath, fps, maxColors }) {
  const scale = `scale=${GIF_WIDTH}:-1:flags=lanczos`;

  await fsp.rm(palettePath, { force: true });
  await runFfmpeg(
    ffmpeg,
    [
      '-hide_banner',
      '-loglevel', 'error',
      '-y',
      '-i', videoPath,
      // Default stats_mode (full) samples the whole clip, so the static table
      // text keeps its palette share as well as the badges that fade in later.
      '-vf', `fps=${fps},${scale},palettegen=max_colors=${maxColors}`,
      '-frames:v', '1',
      palettePath,
    ],
    { label: `palettegen (${fps} fps, ${maxColors} colors)` },
  );

  await fsp.rm(gifPath, { force: true });
  await runFfmpeg(
    ffmpeg,
    [
      '-hide_banner',
      '-loglevel', 'error',
      '-y',
      '-i', videoPath,
      '-i', palettePath,
      '-lavfi', `fps=${fps},${scale}[v];[v][1:v]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle`,
      '-loop', '0',
      '-f', 'gif',
      gifPath,
    ],
    { label: `paletteuse (${fps} fps, ${maxColors} colors)` },
  );

  const { size } = await fsp.stat(gifPath);
  return size;
}

// ---------------------------------------------------------------------------
// Playwright capture (SPEC 7.1)
// ---------------------------------------------------------------------------

async function loadPlaywright() {
  try {
    const mod = await import('playwright');
    return mod.chromium;
  } catch (err) {
    throw new RecorderError(
      [
        `Could not load the "playwright" package: ${err.message}`,
        '',
        'Install project devDependencies and the Chromium build:',
        '  npm install',
        '  npx playwright install chromium',
      ].join('\n'),
    );
  }
}

async function captureVideo({ url, videoDir }) {
  const chromium = await loadPlaywright();

  let browser;
  try {
    browser = await chromium.launch({ headless: true });
  } catch (err) {
    throw new RecorderError(
      [
        `Failed to launch Chromium: ${err.message}`,
        '',
        'The Playwright browser binary is downloaded separately. Run:',
        '  npx playwright install chromium',
      ].join('\n'),
    );
  }

  let context;
  try {
    context = await browser.newContext({
      viewport: { ...VIEWPORT },
      deviceScaleFactor: 1,
      // SPEC 7.1: force motion on so headless/CI machines still play the animation.
      reducedMotion: 'no-preference',
      recordVideo: { dir: videoDir, size: { ...VIEWPORT } },
    });

    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    const response = await page.goto(url, { waitUntil: 'load', timeout: 30000 });
    if (response && !response.ok()) {
      throw new RecorderError(`Demo page returned HTTP ${response.status()} for ${url}`);
    }

    // --- Shot 1: the "before" state. Real state wait, then a cosmetic hold. ---
    try {
      await page.waitForFunction(
        () => document.body.dataset.demoState === 'plain',
        undefined,
        { timeout: STATE_TIMEOUT_MS },
      );
    } catch {
      const seen = await page.evaluate(() => document.body.dataset.demoState ?? '<unset>');
      throw new RecorderError(
        `Timed out waiting for document.body.dataset.demoState === "plain" ` +
          `(saw "${seen}"). The demo page must set the state signal on load — see SPEC 7.` +
          (pageErrors.length ? `\nPage errors:\n  ${pageErrors.join('\n  ')}` : ''),
      );
    }
    log('demoState = "plain"; holding the "before" shot');
    await sleep(HOLD_BEFORE_MS);

    // --- Shot 2: toggle on, wait for the injection to finish. ---
    const toggle = page.locator('#demo-toggle');
    await toggle.waitFor({ state: 'visible', timeout: 10000 });
    await toggle.click();
    log('clicked #demo-toggle');

    try {
      await page.waitForFunction(
        () => document.body.dataset.demoState === 'injected',
        undefined,
        { timeout: STATE_TIMEOUT_MS },
      );
    } catch {
      const seen = await page.evaluate(() => document.body.dataset.demoState ?? '<unset>');
      throw new RecorderError(
        `Timed out waiting for document.body.dataset.demoState === "injected" ` +
          `(saw "${seen}"). The entrance animation must resolve the state signal — see SPEC 7.` +
          (pageErrors.length ? `\nPage errors:\n  ${pageErrors.join('\n  ')}` : ''),
      );
    }
    const badgeCount = await page.locator('.rmp-badge').count();
    log(`demoState = "injected" (${badgeCount} badges); holding the "after" shot`);

    // --- Shot 3: hold on the "after" so a viewer can read the badges. ---
    await sleep(HOLD_AFTER_MS);

    if (pageErrors.length) {
      throw new RecorderError(`Demo page raised JS errors:\n  ${pageErrors.join('\n  ')}`);
    }

    // --- Shot 4: stop capture. The video only finalizes on context close. ---
    const video = page.video();
    if (!video) throw new RecorderError('Playwright did not attach a video to the page.');
    await page.close();
    await context.close();
    context = undefined;

    const videoPath = await video.path();
    const { size } = await fsp.stat(videoPath);
    log(`captured ${path.basename(videoPath)} (${fmtBytes(size)})`);
    return videoPath;
  } finally {
    if (context) await context.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// Modes
// ---------------------------------------------------------------------------

async function serveOnly() {
  if (!fs.existsSync(DOCS_DIR)) {
    throw new RecorderError(`docs/ directory not found at ${DOCS_DIR}.`);
  }
  const server = createStaticServer(DOCS_DIR);
  try {
    await listen(server, SERVE_ONLY_PORT);
  } catch (err) {
    if (err.code === 'EADDRINUSE') {
      throw new RecorderError(
        `Port ${SERVE_ONLY_PORT} is already in use. Stop the other process (or free the port) and retry.`,
      );
    }
    throw err;
  }

  console.log(`http://localhost:${SERVE_ONLY_PORT}/demo/`);
  log(`serving ${DOCS_DIR} — press Ctrl+C to stop`);
  if (!fs.existsSync(DEMO_HTML)) {
    log(`WARNING: ${path.relative(REPO_ROOT, DEMO_HTML)} does not exist yet; /demo/ will 404.`);
  }

  await new Promise((resolve) => {
    const stop = () => {
      closeServer(server).then(resolve);
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  });
}

async function recordGif() {
  if (!fs.existsSync(DEMO_HTML)) {
    throw new RecorderError(
      [
        `Demo page not found at ${DEMO_HTML}.`,
        'The recorder does not generate the demo page — it only records it.',
        'Expected files per SPEC section 2: docs/demo/index.html, styles.css, demo.js, seed-data.js',
      ].join('\n'),
    );
  }

  const ffmpegInfo = await resolveFfmpeg();
  log(`ffmpeg: ${ffmpegInfo.bin} (via ${ffmpegInfo.source})`);

  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'vandy-rmp-demo-'));
  log(`temp dir: ${tmpDir}`);

  const server = createStaticServer(DOCS_DIR);
  let cleanedUp = false;
  const cleanup = async () => {
    if (cleanedUp) return;
    cleanedUp = true;
    await closeServer(server).catch(() => {});
    await fsp.rm(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});
  };
  const onSignal = () => {
    cleanup().finally(() => process.exit(130));
  };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  try {
    const address = await listen(server, 0); // ephemeral port for the recording run
    const baseUrl = `http://127.0.0.1:${address.port}`;
    const demoUrl = `${baseUrl}/demo/`;
    log(`serving ${DOCS_DIR} at ${baseUrl}`);

    const videoDir = path.join(tmpDir, 'video');
    await fsp.mkdir(videoDir, { recursive: true });
    const videoPath = await captureVideo({ url: demoUrl, videoDir });

    await closeServer(server);

    const palettePath = path.join(tmpDir, 'palette.png');
    const workingGif = path.join(tmpDir, 'demo.gif');

    let finalSize = 0;
    let usedStep = null;
    for (const [index, step] of ENCODE_LADDER.entries()) {
      log(`encoding GIF: ${step.label}`);
      finalSize = await encodeGif({
        ffmpeg: ffmpegInfo.bin,
        videoPath,
        palettePath,
        gifPath: workingGif,
        fps: step.fps,
        maxColors: step.maxColors,
      });
      usedStep = step;
      log(`  -> ${fmtBytes(finalSize)}`);
      if (finalSize <= MAX_BYTES) break;
      if (index < ENCODE_LADDER.length - 1) {
        log(`  over the ${fmtBytes(MAX_BYTES)} budget; retrying with the next fallback`);
      }
    }

    if (finalSize > MAX_BYTES) {
      throw new RecorderError(
        `GIF is still ${fmtBytes(finalSize)} after exhausting the fallback ladder ` +
          `(${ENCODE_LADDER.map((s) => s.label).join(' -> ')}). SPEC 7.1 forbids shrinking below ` +
          `${GIF_WIDTH} px wide, so shorten the shot list or simplify the page instead.`,
      );
    }

    await fsp.mkdir(DEMO_DIR, { recursive: true });
    await fsp.copyFile(workingGif, OUTPUT_GIF);

    const dims = await readGifDimensions(OUTPUT_GIF);
    const { size } = await fsp.stat(OUTPUT_GIF);

    log('');
    log(`wrote ${path.relative(REPO_ROOT, OUTPUT_GIF).split(path.sep).join('/')}`);
    log(`  size:       ${fmtBytes(size)}  (budget ${fmtBytes(MAX_BYTES)})`);
    log(`  dimensions: ${dims.width}x${dims.height} (${dims.signature})`);
    log(`  encode:     ${usedStep.label}, -loop 0, two-pass palette`);
    log(`  url:        ${pathToFileURL(OUTPUT_GIF).href}`);
  } finally {
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
    await cleanup();
    log('temp files cleaned up');
  }
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

async function main() {
  const args = process.argv.slice(2);
  const unknown = args.filter((a) => a !== '--serve-only');
  if (unknown.length) {
    throw new RecorderError(
      `Unknown argument(s): ${unknown.join(', ')}\nUsage: node scripts/record-demo.mjs [--serve-only]`,
    );
  }
  if (args.includes('--serve-only')) {
    await serveOnly();
  } else {
    await recordGif();
  }
}

main().catch((err) => {
  const message = err instanceof RecorderError ? err.message : (err?.stack ?? String(err));
  console.error(`\n[record-demo] FAILED\n${message}\n`);
  process.exitCode = 1;
  // Give any pending async cleanup a tick, then make sure we really exit non-zero.
  setTimeout(() => process.exit(1), 50).unref();
});
